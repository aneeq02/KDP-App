# -*- coding: utf-8 -*-
"""
KDP DOCX formatter — KDP Now formatting reference (June 2026).

Spec (both styles)
  - Trim size: 6×9" (other sizes supported)
  - Font: Garamond 12pt, exact 14.4pt line spacing
  - Outer margin: 0.6"; top/bottom: 1.0"; inner (gutter): per page-count table
  - Mirror margins; evenAndOddHeaders enabled via ZIP post-processing
  - Running headers: Author name left-aligned (verso); Book title italic
    right-aligned (recto); chapter-opening pages have no header
  - Page numbers: centered in footer; start at 1 with Chapter 1
  - Front matter: no headers, no page numbers
  - Front matter order: Title page → Copyright (text at bottom) → Dedication
    → [auto blank if needed] → Chapter 1
  - Each chapter starts on an odd (right-hand) page
  - Scene breaks (* * *) centred, with one line of breathing room above/below
  - Post-scene-break first paragraph: no indent

Style 1 — Traditional Novel
  - Fully justified; 0.5" first-line indent (except chapter opener & post-scene)
Style 2 — Modern Indie
  - Left-aligned; no indent; blank line after every paragraph

Public API
  format_manuscript(file_bytes, author_name, book_title, trim_size, dedication, style) -> bytes
  format_manuscript_full(...)                                                           -> dict
"""

import io
import re
import zipfile
from datetime import date

from docx import Document
from docx.enum.section import WD_SECTION_START
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from lxml import etree

# ─── Layout constants (per updated KDP NOW spec) ──────────────────────────────

TRIM_SIZES: dict = {
    "5x8":       (5.0,   8.0),
    "5.5x8.5":   (5.5,   8.5),
    "6x9":       (6.0,   9.0),
    "6.14x9.21": (6.14,  9.21),
}

# Inner margin (gutter) by page count — per KDP Now reference (June 2026)
# Key = maximum page count for this tier; value = gutter to use
_GUTTER_TABLE = [
    (150, 0.500),   # KDP min 0.375" — using 0.500" for safety
    (400, 0.800),   # KDP min 0.750" — using 0.800"
    (600, 0.875),   # KDP min 0.875"
    (828, 1.000),   # KDP min 1.000"
]

OUTER_MARGIN  = 0.600   # outside margin (non-gutter side)
TOP_MARGIN    = 1.000   # top margin
BOTTOM_MARGIN = 1.000   # bottom margin
HDR_DIST      = 0.300   # header distance from top edge
FTR_DIST      = 0.300   # footer distance from bottom edge

BODY_FONT = "Garamond"
BODY_PT   = 12
LINE_PT   = 14.4   # exact line spacing = 120 % of 12 pt
INDENT_IN = 0.500  # first-line indent for body paragraphs

_CHANGES_COMMON = [
    "Applied Garamond 12 pt body font throughout",
    "Applied exact 14.4 pt line spacing",
    "Standardised chapter headings: centred, bold, 18 pt",
    "Each chapter starts on a new right-facing (odd) page",
    "Page numbers centred in footer, starting at 1 with Chapter 1 — front matter has no page numbers",
    "Running headers: Author Name left-aligned on verso; Book Title italic right-aligned on recto",
    "Chapter-opening pages have no header and no footer page number",
    "Mirror margins with KDP gutter scaled to final page count per reference table",
    "Front matter: title page, copyright page (text at bottom), dedication (if provided)",
    "Scene breaks (* * *) preserved, centred, with breathing room above and below",
    "Back-matter sections (About the Author etc.) start on a right-facing page",
]

_CHANGES_STYLE1 = _CHANGES_COMMON + [
    "Style 1 — Traditional Novel: text fully justified, 0.5\" first-line indent, no blank lines between paragraphs",
    "No indent on chapter openers and first paragraph after scene breaks",
]

_CHANGES_STYLE2 = _CHANGES_COMMON + [
    "Style 2 — Modern Indie: text left-aligned, no indent, blank line between every paragraph",
]


def _style_changes(style: str) -> list:
    return _CHANGES_STYLE2 if style == "2" else _CHANGES_STYLE1


# Backwards-compatible alias
FORMATTING_CHANGES = _CHANGES_STYLE1

# ─── Chapter / back-matter detection ─────────────────────────────────────────

WORD_NUMBERS: dict = {
    "one":1, "two":2, "three":3, "four":4, "five":5,
    "six":6, "seven":7, "eight":8, "nine":9, "ten":10,
    "eleven":11, "twelve":12, "thirteen":13, "fourteen":14, "fifteen":15,
    "sixteen":16, "seventeen":17, "eighteen":18, "nineteen":19, "twenty":20,
    "twenty-one":21, "twenty-two":22, "twenty-three":23, "twenty-four":24,
    "twenty-five":25, "twenty-six":26, "twenty-seven":27, "twenty-eight":28,
    "twenty-nine":29, "thirty":30,
}

_NUM_WORDS = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
    "Eighteen", "Nineteen", "Twenty", "Twenty-One", "Twenty-Two", "Twenty-Three",
    "Twenty-Four", "Twenty-Five", "Twenty-Six", "Twenty-Seven", "Twenty-Eight",
    "Twenty-Nine", "Thirty", "Thirty-One", "Thirty-Two", "Thirty-Three",
    "Thirty-Four", "Thirty-Five", "Thirty-Six", "Thirty-Seven", "Thirty-Eight",
    "Thirty-Nine", "Forty",
]

_CHAPTER_RE = re.compile(
    r"^chapter\s+"
    r"(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|"
    r"thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|"
    r"twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|"
    r"thirty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)"
    r"(.*)",
    re.IGNORECASE,
)

_BACK_MATTER_RE = re.compile(
    r"^(about\s+the\s+authors?|acknowledgments?|acknowledgements?|"
    r"bibliography|references|works\s+cited|appendix|appendices|"
    r"endnotes?|footnotes?|a\s+note|author.{0,4}s?\s+note|"
    r"glossary|index|epilogue|afterword|discussion\s+questions?)",
    re.IGNORECASE,
)

# Scene break: line containing ONLY whitespace, asterisks, hyphens, underscores,
# tildes, equals, hash, bullets, or common decorative Unicode characters.
_SCENE_CHARS = re.compile(
    r"^[\s\*#\-_~=•·∗⁎★☆—―\|]+$"
)

# Explicit common pattern: one or more stars/hashes separated by spaces
_SCENE_EXPLICIT = re.compile(r"^(\*{1,3}[\s ]+){1,5}\*{1,3}$")


def _is_scene_break(text: str) -> bool:
    s = text.strip()
    if not s:
        return False
    # Explicit star patterns: * * *  /  **  /  ***  etc.
    if _SCENE_EXPLICIT.match(s):
        return True
    # Generic: only decorative characters
    if _SCENE_CHARS.match(s) and len(s) <= 20:
        return True
    return False


# ─── Gutter & page-count helpers ─────────────────────────────────────────────

def _gutter(pages: int) -> float:
    """Return the inner margin (gutter) for the given page count — one tier above KDP min."""
    for max_pages, g in _GUTTER_TABLE:
        if pages <= max_pages:
            return g
    return 1.000  # 828+ pages


def _est_page_count(word_count: int, n_chapters: int,
                    inner: float, outer: float,
                    top: float, bottom: float,
                    trim_w: float, trim_h: float,
                    style: str = "1") -> int:
    """
    Estimate final page count using text-area metrics.
    Errs slightly conservative (lower words-per-page) to prefer a larger gutter tier.
    """
    text_w = trim_w - inner - outer          # inches of printable text width
    text_h = trim_h - top - bottom           # inches of printable text height
    line_h = LINE_PT / 72.0                  # line height in inches
    lines_pp = text_h / line_h               # lines per page

    # Garamond 12 pt: empirically ~11 chars per inch on average body text
    chars_pp = text_w * 11.0 * lines_pp
    words_pp = chars_pp / 6.0               # average English word ≈ 5 chars + 1 space

    body_pages = max(word_count / max(words_pp, 1), 1)

    # Style 2 adds a blank line after every paragraph which increases page count.
    # Average fiction paragraph ≈ 75 words; each blank line = 1 extra line of space.
    if style == "2":
        n_paras = max(word_count / 75, 1)
        extra_lines = n_paras
        body_pages += extra_lines / max(lines_pp, 1)

    # Overhead: front matter (5 fixed pages) + chapter openings (~0.5 pg each)
    overhead = 5 + n_chapters * 0.5

    return max(10, int(body_pages + overhead))


def _num_word(n: int) -> str:
    return _NUM_WORDS[n] if 1 <= n <= 40 else str(n)


# ─── Typography ───────────────────────────────────────────────────────────────

def _typography(text: str) -> str:
    text = re.sub(r"\s?--\s?", "—", text)
    text = re.sub(r"\. \. \.", "…", text)
    text = re.sub(r"\.\.\.", "…", text)
    text = re.sub(r'(^|[\s—(\[{])"(\S)', lambda m: m.group(1) + "“" + m.group(2), text)
    text = text.replace('"', "”")
    text = re.sub(r"(\w)'(\w)", lambda m: m.group(1) + "’" + m.group(2), text)
    text = re.sub(r"(^|[\s—(\[{])'(\S)", lambda m: m.group(1) + "‘" + m.group(2), text)
    text = text.replace("'", "’")
    return text


# ─── DOCX extraction ──────────────────────────────────────────────────────────

def extract_paragraphs(file_bytes: bytes) -> list:
    doc = Document(io.BytesIO(file_bytes))
    out = []
    for para in doc.paragraphs:
        raw = para.text.strip()
        if not raw:
            continue
        runs = [
            {"text": r.text, "bold": bool(r.bold),
             "italic": bool(r.italic), "underline": bool(r.underline)}
            for r in para.runs if r.text
        ]
        if not runs:
            runs = [{"text": raw, "bold": False, "italic": False, "underline": False}]
        out.append({"raw_text": raw, "runs": runs})
    return out


def extract_paragraphs_from_text(text: str) -> list:
    out = []
    for block in re.split(r"\n{2,}", text):
        raw = block.replace("\n", " ").strip()
        if raw:
            out.append({
                "raw_text": raw,
                "runs": [{"text": raw, "bold": False, "italic": False, "underline": False}],
            })
    return out


# ─── Manuscript parser ────────────────────────────────────────────────────────

def parse_manuscript(paragraphs: list) -> dict:
    """
    Returns:
      {
        "chapters":     [{number, title, paragraphs, scene_breaks}, ...],
        "back_matter":  [{title, paragraphs, scene_breaks}, ...],
      }
    """
    chapters: list = []
    back_matter: list = []
    current: list = []
    current_num = 0
    in_back_matter = False
    current_bm_title = ""

    def _flush_to_last():
        nonlocal current
        if in_back_matter:
            if back_matter:
                back_matter[-1]["paragraphs"] = current
        else:
            if chapters:
                chapters[-1]["paragraphs"] = current
        current = []

    for para in paragraphs:
        raw = para["raw_text"]

        # — Back-matter heading —
        bm_m = _BACK_MATTER_RE.match(raw)
        if bm_m and not _CHAPTER_RE.match(raw):
            _flush_to_last()
            # Use the full raw text as the heading title
            in_back_matter = True
            current_bm_title = raw
            back_matter.append({"title": raw, "paragraphs": [], "scene_breaks": set()})
            continue

        # — Chapter heading —
        ch_m = _CHAPTER_RE.match(raw)
        if ch_m and not in_back_matter:
            raw_num = ch_m.group(1).lower()
            num = int(raw_num) if raw_num.isdigit() else WORD_NUMBERS.get(raw_num, current_num + 1)

            after = re.sub(r"^chapter\s+" + re.escape(raw_num), "", raw, flags=re.IGNORECASE)
            subtitle = re.sub(r"^[\s:—\-–.]+", "", after).rstrip(". ").strip()

            if re.match(r"^\d{1,3}$", subtitle):   # TOC entry — skip
                continue

            _flush_to_last()
            in_back_matter = False
            current_num = num
            chapters.append({"number": num, "title": subtitle, "paragraphs": [], "scene_breaks": set()})
            continue

        # — Scene break —
        if _is_scene_break(raw):
            target = back_matter if in_back_matter else chapters
            if target:
                target[-1]["scene_breaks"].add(len(current))
            continue

        # — Body paragraph —
        current.append(para)

    # Flush the last section
    _flush_to_last()

    # Deduplicate chapters (keep last occurrence of each number, removes TOC)
    if chapters:
        last: dict = {}
        for i, ch in enumerate(chapters):
            last[ch["number"]] = i
        chapters = [ch for i, ch in enumerate(chapters) if last[ch["number"]] == i]
        chapters.sort(key=lambda c: c["number"])

    if not chapters:
        chapters = [{"number": 1, "title": "", "paragraphs": paragraphs, "scene_breaks": set()}]

    return {"chapters": chapters, "back_matter": back_matter}


# ─── XML / section utilities ──────────────────────────────────────────────────

def _set_page_size(section, w_in: float, h_in: float) -> None:
    pgSz = section._sectPr.find(qn("w:pgSz"))
    if pgSz is None:
        pgSz = OxmlElement("w:pgSz")
        section._sectPr.append(pgSz)
    pgSz.set(qn("w:w"), str(int(w_in * 1440)))
    pgSz.set(qn("w:h"), str(int(h_in * 1440)))
    pgSz.attrib.pop(qn("w:orient"), None)


def _set_margins(section, top, bottom, inner, outer) -> None:
    """inner = left margin (gutter side) when mirrorMargins is ON."""
    section.top_margin      = Inches(top)
    section.bottom_margin   = Inches(bottom)
    section.left_margin     = Inches(inner)
    section.right_margin    = Inches(outer)
    section.header_distance = Inches(HDR_DIST)
    section.footer_distance = Inches(FTR_DIST)
    pgMar = section._sectPr.find(qn("w:pgMar"))
    if pgMar is not None:
        pgMar.set(qn("w:gutter"), "0")


def _restart_page_numbers(section, start: int = 1) -> None:
    sectPr = section._sectPr
    pnt = sectPr.find(qn("w:pgNumType"))
    if pnt is None:
        pnt = OxmlElement("w:pgNumType")
        sectPr.append(pnt)
    pnt.set(qn("w:start"), str(start))
    pnt.set(qn("w:fmt"), "decimal")


def _set_right_tab(para, pos_in: float) -> None:
    """Add a right-aligned tab stop at pos_in inches."""
    pPr = para._p.get_or_add_pPr()
    tabs_el = pPr.find(qn("w:tabs"))
    if tabs_el is None:
        tabs_el = OxmlElement("w:tabs")
        pPr.append(tabs_el)
    tab = OxmlElement("w:tab")
    tab.set(qn("w:val"), "right")
    tab.set(qn("w:pos"), str(int(pos_in * 1440)))   # twips
    tabs_el.append(tab)


def _pgnum_run(para, pt: float = 9) -> None:
    """Append a PAGE field to the given paragraph (does not clear the para)."""
    run = para.add_run()
    run.font.name = BODY_FONT
    run.font.size = Pt(pt)
    for fld_type, instr in [("begin", None), (None, " PAGE "), ("end", None)]:
        if fld_type:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), fld_type)
            run._r.append(el)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = instr
            run._r.append(el)


def _tab_run(para) -> None:
    run = para.add_run("\t")
    run.font.name = BODY_FONT
    run.font.size = Pt(9)


def _text_run(para, text: str) -> None:
    run = para.add_run(text)
    run.font.name = BODY_FONT
    run.font.size = Pt(9)


def _clear_hf(hf) -> None:
    for p in hf.paragraphs:
        p.clear()


def _setup_blank_section(section) -> None:
    """No headers, no footers."""
    section.different_first_page_header_footer = False
    for attr in ("header", "even_page_header", "first_page_header",
                 "footer", "even_page_footer", "first_page_footer"):
        hf = getattr(section, attr)
        hf.is_linked_to_previous = False
        _clear_hf(hf)


def _setup_chapter_section(section, book_title: str, author: str,
                            text_width: float, restart: bool = False) -> None:
    """
    Running headers (no page numbers in headers):
      - Verso (even): Author name, left-aligned
      - Recto (odd):  Book title, italic, right-aligned
      - First page:   blank header (chapter opener)
    Footers (page numbers):
      - Verso and Recto: centered PAGE field
      - First page: blank (no page number on chapter opener)
    """
    section.different_first_page_header_footer = True

    for attr in ("header", "even_page_header", "first_page_header",
                 "footer", "even_page_footer", "first_page_footer"):
        hf = getattr(section, attr)
        hf.is_linked_to_previous = False
        _clear_hf(hf)

    # Recto (odd / default) header: Book title, italic, right-aligned
    p_odd = section.header.paragraphs[0]
    p_odd.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run_odd = p_odd.add_run(book_title)
    run_odd.font.name  = BODY_FONT
    run_odd.font.size  = Pt(9)
    run_odd.italic     = True

    # Verso (even) header: Author name, left-aligned
    p_even = section.even_page_header.paragraphs[0]
    p_even.alignment = WD_ALIGN_PARAGRAPH.LEFT
    _text_run(p_even, author)

    # Recto (odd / default) footer: centered page number
    f_odd = section.footer.paragraphs[0]
    f_odd.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _pgnum_run(f_odd, pt=10)

    # Verso (even) footer: centered page number
    f_even = section.even_page_footer.paragraphs[0]
    f_even.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _pgnum_run(f_even, pt=10)

    # First-page header and footer: already cleared above (blank on chapter opener)

    if restart:
        _restart_page_numbers(section, 1)
    else:
        # python-docx copies the previous sectPr when add_section() is called,
        # which can inherit a pgNumType restart from the first chapter.
        # Explicitly remove it so page numbers continue uninterrupted.
        pnt = section._sectPr.find(qn("w:pgNumType"))
        if pnt is not None:
            section._sectPr.remove(pnt)


# ─── ZIP post-processing ─────────────────────────────────────────────────────

_W_NS  = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_NSMAP = {
    "w":  _W_NS,
    "r":  "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
}

def _post_process_docx(docx_bytes: bytes) -> bytes:
    """
    Inject settings that python-docx does not apply reliably by directly
    editing word/settings.xml inside the OOXML ZIP:
      - w:mirrorMargins
      - w:evenAndOddHeaders
      - w:embedTrueTypeFonts
      - w:saveSubsetFonts
    """
    buf_in  = io.BytesIO(docx_bytes)
    buf_out = io.BytesIO()

    flags = ["mirrorMargins", "evenAndOddHeaders", "embedTrueTypeFonts", "saveSubsetFonts"]

    with zipfile.ZipFile(buf_in, "r") as zin:
        with zipfile.ZipFile(buf_out, "w", zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)

                if item.filename == "word/settings.xml":
                    root = etree.fromstring(data)
                    for flag in flags:
                        full = f"{{{_W_NS}}}{flag}"
                        if root.find(full) is None:
                            root.insert(0, etree.Element(full))
                    data = etree.tostring(
                        root,
                        xml_declaration=True,
                        encoding="UTF-8",
                        standalone=True,
                    )

                zout.writestr(item, data)

    return buf_out.getvalue()


# ─── Paragraph / content builders ────────────────────────────────────────────

def _spacing(para, before_pt: float = 0, after_pt: float = 0,
             line_pt: float = LINE_PT) -> None:
    pf = para.paragraph_format
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.line_spacing      = Pt(line_pt)
    pf.space_before      = Pt(before_pt)
    pf.space_after       = Pt(after_pt)
    pf.widow_control     = True


def _page_break(doc: Document) -> None:
    para = doc.add_paragraph()
    run  = para.add_run()
    br   = OxmlElement("w:br")
    br.set(qn("w:type"), "page")
    run._r.append(br)
    _spacing(para)


def _centered(doc: Document, text: str, pt: float,
              bold: bool = False, italic: bool = False,
              before: float = 0, after: float = 0) -> None:
    para = doc.add_paragraph()
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _spacing(para, before_pt=before, after_pt=after, line_pt=max(pt * 1.2, LINE_PT))
    run = para.add_run(text)
    run.font.name  = BODY_FONT
    run.font.size  = Pt(pt)
    run.bold       = bold
    run.italic     = italic
    run.font.color.rgb = RGBColor(0, 0, 0)


def _body_para(doc: Document, runs: list, indent: bool, style: str = "1") -> None:
    para = doc.add_paragraph()
    pf   = para.paragraph_format
    if style == "2":
        # Modern Indie: left-aligned, no indent, blank line after every paragraph
        para.alignment       = WD_ALIGN_PARAGRAPH.LEFT
        pf.first_line_indent = Inches(0)
        _spacing(para, after_pt=LINE_PT)
    else:
        # Traditional Novel: justified, 0.5" first-line indent (where applicable)
        para.alignment       = WD_ALIGN_PARAGRAPH.JUSTIFY
        pf.first_line_indent = Inches(INDENT_IN) if indent else Inches(0)
        _spacing(para)
    for rd in runs:
        run = para.add_run(_typography(rd["text"]))
        run.font.name  = BODY_FONT
        run.font.size  = Pt(BODY_PT)
        run.font.color.rgb = RGBColor(0, 0, 0)
        if rd.get("bold"):      run.bold      = True
        if rd.get("italic"):    run.italic    = True
        if rd.get("underline"): run.underline = True


def _scene_break_para(doc: Document) -> None:
    para = doc.add_paragraph()
    # Must be set BEFORE adding runs or the run might inherit JUSTIFY
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _spacing(para, before_pt=LINE_PT, after_pt=LINE_PT)
    run = para.add_run("* * *")
    run.font.name  = BODY_FONT
    run.font.size  = Pt(BODY_PT)
    run.font.color.rgb = RGBColor(0, 0, 0)
    # Force alignment via direct XML in case style overrides it
    para._p.get_or_add_pPr()
    jc = OxmlElement("w:jc")
    jc.set(qn("w:val"), "center")
    pPr = para._p.pPr
    existing_jc = pPr.find(qn("w:jc"))
    if existing_jc is not None:
        pPr.remove(existing_jc)
    pPr.append(jc)


# ─── Front matter ─────────────────────────────────────────────────────────────

def _front_matter(doc: Document, title: str, author: str, dedication: str) -> None:
    """
    Per KDP Now reference (June 2026):
      p.1  (odd):  Title page — book title + author name
      p.2  (even): Copyright page — text pushed to bottom of page
      p.3  (odd):  Dedication — centred, italic (if provided)
      [p.4 blank inserted automatically by the ODD_PAGE section break for Chapter 1]

    No page numbers or headers in front matter.
    """
    # p.1 — Title page (title + author)
    _centered(doc, title, 28, bold=True, before=108, after=18)
    _centered(doc, author, 16, before=24)
    _page_break(doc)

    # p.2 — Copyright page (text pushed to bottom)
    # before=360pt ≈ 5" — places copyright block in the lower portion of the text area
    yr = date.today().year
    _centered(doc, f"Copyright © {yr} {author}", BODY_PT, before=360, after=6)
    _centered(doc, "All rights reserved.", BODY_PT, after=18)

    notice = doc.add_paragraph()
    notice.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _spacing(notice, after_pt=18)
    nr = notice.add_run(
        "No part of this publication may be reproduced, distributed, or transmitted "
        "in any form or by any means, including photocopying, recording, or other "
        "electronic or mechanical methods, without the prior written permission of "
        "the author, except in the case of brief quotations embodied in critical "
        "reviews and certain other noncommercial uses permitted by copyright law."
    )
    nr.font.name = BODY_FONT
    nr.font.size = Pt(10)
    nr.font.color.rgb = RGBColor(0, 0, 0)

    _centered(doc, "Printed in the United States of America", 10, after=6)
    _centered(doc, "First Edition", 10)
    _page_break(doc)

    # p.3 — Dedication (odd, optional); centred, italic
    # If present, the ODD_PAGE section break for Chapter 1 auto-inserts blank p.4
    if dedication:
        _centered(doc, dedication, BODY_PT, italic=True, before=144)
        _page_break(doc)


# ─── Chapter ──────────────────────────────────────────────────────────────────

def _chapter_content(doc: Document, ch: dict, style: str = "1") -> None:
    """Write chapter heading + body paragraphs into the current section."""
    spacer = doc.add_paragraph()
    _spacing(spacer, after_pt=72)

    _centered(doc, "CHAPTER", 10, after=4)
    after_num = 8 if ch["title"] else 36
    _centered(doc, _num_word(ch["number"]), 18, bold=True, after=after_num)
    if ch["title"]:
        _centered(doc, ch["title"], 14, italic=True, after=36)

    scene_set: set = ch["scene_breaks"]
    for pi, para_data in enumerate(ch["paragraphs"]):
        is_after_scene = (pi in scene_set)
        if is_after_scene:
            _scene_break_para(doc)
        if style == "2":
            # Modern Indie: no indent anywhere; scene break still renders
            use_indent = False
        else:
            # Traditional: no indent on chapter opener or post-scene-break para
            use_indent = (pi != 0) and not is_after_scene
        _body_para(doc, para_data["runs"], indent=use_indent, style=style)


def _back_matter_content(doc: Document, bm: dict, style: str = "1") -> None:
    """Write back-matter heading + body into the current section."""
    spacer = doc.add_paragraph()
    _spacing(spacer, after_pt=72)
    _centered(doc, bm["title"], 20, bold=True, after=36)

    scene_set: set = bm["scene_breaks"]
    for pi, para_data in enumerate(bm["paragraphs"]):
        is_after_scene = (pi in scene_set)
        if is_after_scene:
            _scene_break_para(doc)
        use_indent = False if style == "2" else ((pi != 0) and not is_after_scene)
        _body_para(doc, para_data["runs"], indent=use_indent, style=style)


# ─── Core builder ─────────────────────────────────────────────────────────────

def _build_core(parsed: dict, author: str, book_title: str,
                trim_w: float, trim_h: float,
                inner: float, dedication: str,
                style: str = "1") -> bytes:
    """
    Build the DOCX with the given geometry and return raw bytes.
    Does NOT apply the ZIP post-processing (kept separate so the page-count
    loop can call this cheaply before the final post-process).
    """
    outer = OUTER_MARGIN
    top   = TOP_MARGIN
    bot   = BOTTOM_MARGIN
    text_width = trim_w - inner - outer   # for header tab stops

    chapters    = parsed["chapters"]
    back_matter = parsed["back_matter"]

    doc = Document()

    # Remove the default empty paragraph
    for p in list(doc.paragraphs):
        p._element.getparent().remove(p._element)

    # — Front matter section (no headers/footers/page numbers) —
    fm = doc.sections[0]
    _set_page_size(fm, trim_w, trim_h)
    _set_margins(fm, top, bot, inner, outer)
    _setup_blank_section(fm)

    _front_matter(doc, book_title, author, dedication)

    # — One section per chapter (ODD_PAGE so each starts right-facing) —
    for ci, ch in enumerate(chapters):
        sec = doc.add_section(WD_SECTION_START.ODD_PAGE)
        _set_page_size(sec, trim_w, trim_h)
        _set_margins(sec, top, bot, inner, outer)
        _setup_chapter_section(sec, book_title, author, text_width, restart=(ci == 0))
        _chapter_content(doc, ch, style=style)

    # — Back matter sections (also ODD_PAGE) —
    for bm in back_matter:
        sec = doc.add_section(WD_SECTION_START.ODD_PAGE)
        _set_page_size(sec, trim_w, trim_h)
        _set_margins(sec, top, bot, inner, outer)
        _setup_chapter_section(sec, book_title, author, text_width, restart=False)
        _back_matter_content(doc, bm, style=style)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ─── Two-pass loop ────────────────────────────────────────────────────────────

def _build(file_bytes: bytes, author: str, book_title: str,
           trim_size: str, dedication: str, style: str = "1") -> dict:
    """
    Full pipeline:
      1. Parse manuscript
      2. Estimate page count (pass 1)
      3. Build with tier-1 gutter
      4. Re-estimate with actual text metrics
      5. If tier changed, rebuild with tier-2 gutter
      6. Inject settings via ZIP post-processing
    """
    paragraphs = extract_paragraphs(file_bytes)
    parsed     = parse_manuscript(paragraphs)
    chapters   = parsed["chapters"]

    word_count = sum(
        len(p["raw_text"].split())
        for ch in chapters
        for p in ch["paragraphs"]
    )

    trim_w, trim_h = TRIM_SIZES.get(trim_size, TRIM_SIZES["6x9"])
    n_ch = len(chapters)

    # Pass 1: rough estimate
    rough_pages = max(10, word_count // 300)
    inner_1 = _gutter(rough_pages)

    docx_raw = _build_core(parsed, author, book_title, trim_w, trim_h, inner_1, dedication, style)

    # Refined estimate using actual text metrics with pass-1 gutter
    final_pages = _est_page_count(
        word_count, n_ch, inner_1, OUTER_MARGIN, TOP_MARGIN, BOTTOM_MARGIN, trim_w, trim_h, style
    )
    inner_2 = _gutter(final_pages)

    # Pass 2: rebuild only if gutter tier changed
    if inner_2 != inner_1:
        docx_raw    = _build_core(parsed, author, book_title, trim_w, trim_h, inner_2, dedication, style)
        final_pages = _est_page_count(
            word_count, n_ch, inner_2, OUTER_MARGIN, TOP_MARGIN, BOTTOM_MARGIN, trim_w, trim_h, style
        )

    # Inject mirror margins and other settings flags via ZIP
    docx_bytes = _post_process_docx(docx_raw)

    style_label = "Style 1 — Traditional Novel" if style != "2" else "Style 2 — Modern Indie"
    summary = (
        f'"{book_title}" formatted for KDP ({style_label}). '
        f'{word_count:,} words, ~{final_pages} pages, '
        f'{n_ch} chapter(s), '
        f'{len(parsed["back_matter"])} back-matter section(s). '
        f'Trim: {trim_size}". Gutter (inner margin): {inner_2}" '
        f'(set one tier above KDP minimum).'
    )

    changes = _style_changes(style)

    return {
        "docx_bytes":      docx_bytes,
        "word_count":      word_count,
        "estimated_pages": final_pages,
        "chapter_count":   n_ch,
        "changes":         changes,
        "summary":         summary,
    }


def _build_from_text(text: str, author_name: str, book_title: str,
                     trim_size: str, dedication: str, style: str = "1") -> dict:
    """Same pipeline for plain-text (.txt) manuscripts."""
    paragraphs = extract_paragraphs_from_text(text)

    parsed   = parse_manuscript(paragraphs)
    chapters = parsed["chapters"]

    word_count = sum(
        len(p["raw_text"].split())
        for ch in chapters
        for p in ch["paragraphs"]
    )

    trim_w, trim_h = TRIM_SIZES.get(trim_size, TRIM_SIZES["6x9"])
    n_ch = len(chapters)

    rough_pages = max(10, word_count // 300)
    inner_1 = _gutter(rough_pages)
    docx_raw = _build_core(parsed, author_name, book_title, trim_w, trim_h, inner_1, dedication, style)

    final_pages = _est_page_count(
        word_count, n_ch, inner_1, OUTER_MARGIN, TOP_MARGIN, BOTTOM_MARGIN, trim_w, trim_h, style
    )
    inner_2 = _gutter(final_pages)

    if inner_2 != inner_1:
        docx_raw    = _build_core(parsed, author_name, book_title, trim_w, trim_h, inner_2, dedication, style)
        final_pages = _est_page_count(
            word_count, n_ch, inner_2, OUTER_MARGIN, TOP_MARGIN, BOTTOM_MARGIN, trim_w, trim_h, style
        )

    docx_bytes = _post_process_docx(docx_raw)

    return {
        "docx_bytes":      docx_bytes,
        "word_count":      word_count,
        "estimated_pages": final_pages,
        "chapter_count":   n_ch,
        "changes":         _style_changes(style),
        "summary":         f'"{book_title}" formatted for KDP. {word_count:,} words, ~{final_pages} pages.',
    }


# ─── Public API ───────────────────────────────────────────────────────────────

def format_manuscript(
    file_bytes: bytes,
    author_name: str,
    book_title: str,
    trim_size: str = "6x9",
    dedication: str = "",
    style: str = "1",
) -> bytes:
    """Format a DOCX manuscript and return formatted DOCX bytes."""
    return _build(file_bytes, author_name, book_title, trim_size, dedication, style)["docx_bytes"]


def format_manuscript_full(
    file_bytes: bytes,
    author_name: str,
    book_title: str,
    trim_size: str = "6x9",
    dedication: str = "",
    style: str = "1",
) -> dict:
    """
    Format a DOCX manuscript and return:
      {docx_bytes, word_count, estimated_pages, chapter_count, changes, summary}
    style: "1" = Traditional Novel, "2" = Modern Indie
    """
    return _build(file_bytes, author_name, book_title, trim_size, dedication, style)
