# -*- coding: utf-8 -*-
"""
KDP Now — Kindle EPUB Converter  (Phase 2)

Converts an uploaded DOCX manuscript into a KDP-ready, reflowable EPUB 3.0
file with EPUB 2 / NCX fallback for Kindle compatibility.

This module is INDEPENDENT of formatter.py (the print DOCX formatter).
It never applies page-specific rules: no page numbers, no running headers,
no mirrored margins, no gutter, no fixed page size.

Public API
  convert_to_epub(file_bytes, author_name, book_title, ...)  -> bytes
  convert_to_epub_full(...)                                   -> dict
"""

import html as _html
import io
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import date
from typing import Optional

from docx import Document
from lxml import etree


# ─── Data model ───────────────────────────────────────────────────────────────

@dataclass
class RunData:
    text: str
    bold: bool = False
    italic: bool = False
    underline: bool = False


@dataclass
class ParagraphData:
    runs: list               # list[RunData]
    style_name: str = ""
    is_heading1: bool = False
    image_rids: list = field(default_factory=list)

    @property
    def raw_text(self) -> str:
        return "".join(r.text for r in self.runs)


@dataclass
class ChapterData:
    number: int
    heading_label: str       # e.g. "Chapter One"
    title: str               # chapter subtitle, if present
    paragraphs: list = field(default_factory=list)
    scene_break_indices: set = field(default_factory=set)
    section_id: str = ""

    def __post_init__(self):
        if not self.section_id:
            self.section_id = f"chapter-{self.number:03d}"


@dataclass
class FrontMatterData:
    dedication: str = ""
    copyright_text: str = ""


@dataclass
class BackMatterSection:
    title: str
    paragraphs: list = field(default_factory=list)
    scene_break_indices: set = field(default_factory=set)
    section_id: str = ""

    def __post_init__(self):
        if not self.section_id:
            slug = re.sub(r"[^\w]+", "-", self.title.lower()).strip("-")[:30]
            self.section_id = f"back-{slug}"


@dataclass
class ImageAsset:
    rid: str
    filename: str
    data: bytes
    media_type: str


@dataclass
class BookMetadata:
    title: str
    author: str
    publisher: str = "Independent"
    language: str = "en"
    description: str = ""
    isbn: str = ""
    book_id: str = field(default_factory=lambda: str(uuid.uuid4()))


@dataclass
class BookModel:
    metadata: BookMetadata
    front_matter: FrontMatterData
    chapters: list
    back_matter: list
    images: list
    cover_image: Optional[bytes] = None
    cover_media_type: str = "image/jpeg"


# ─── Detection patterns ────────────────────────────────────────────────────────

_WORD_NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20,
    "twenty-one": 21, "twenty-two": 22, "twenty-three": 23, "twenty-four": 24,
    "twenty-five": 25, "twenty-six": 26, "twenty-seven": 27, "twenty-eight": 28,
    "twenty-nine": 29, "thirty": 30,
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
    r"also\s+by(?:\s+the\s+author)?|"
    r"glossary|index|epilogue|afterword|discussion\s+questions?)",
    re.IGNORECASE,
)

_SCENE_EXPLICIT = re.compile(r"^(\*{1,3}[\s ]+){1,5}\*{1,3}$")
_SCENE_CHARS    = re.compile(r"^[\s\*#\-_~=•·∗⁎★☆—―\|]+$")
_COPYRIGHT_RE   = re.compile(r"^copyright\s*[©(c)]", re.IGNORECASE)
_DEDICATION_RE  = re.compile(
    r"^(for\s+|dedicated\s+to\s+|in\s+memory\s+of\s+|to\s+my\s+)", re.IGNORECASE
)

_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def _is_scene_break(text: str) -> bool:
    s = text.strip()
    if not s:
        return False
    if _SCENE_EXPLICIT.match(s):
        return True
    if _SCENE_CHARS.match(s) and len(s) <= 20:
        return True
    return False


def _is_subtitle_candidate(text: str) -> bool:
    """
    True when text looks like a chapter subtitle on its own line rather than
    the first sentence of body text.  Heuristics:
      - Short (≤ 80 chars)
      - No mid-text sentence-ending punctuation (., ?, !)
      - Not itself a chapter or back-matter heading
      - Not a scene break
    """
    s = text.strip()
    if not s or len(s) > 80:
        return False
    if _CHAPTER_RE.match(s) or _BACK_MATTER_RE.match(s) or _is_scene_break(s):
        return False
    # Allow trailing sentence-ending punctuation (!, ?, .) on a title but
    # reject them when they appear mid-string (indicates a sentence, not a title).
    inner = s.rstrip(".!?")
    if any(c in inner for c in ".?!"):
        return False
    return True


def _num_word(n: int) -> str:
    return _NUM_WORDS[n] if 1 <= n <= 40 else str(n)


# ─── Typography ───────────────────────────────────────────────────────────────

def _typography(text: str) -> str:
    text = re.sub(r"\s?--\s?", "—", text)
    text = re.sub(r"\. \. \.", "…", text)
    text = re.sub(r"\.\.\.", "…", text)
    text = re.sub(r'(^|[\s—(\[{])"(\S)',
                  lambda m: m.group(1) + "“" + m.group(2), text)
    text = text.replace('"', "”")
    text = re.sub(r"(\w)'(\w)",
                  lambda m: m.group(1) + "’" + m.group(2), text)
    text = re.sub(r"(^|[\s—(\[{])'(\S)",
                  lambda m: m.group(1) + "‘" + m.group(2), text)
    text = text.replace("'", "’")
    return text


def _e(text: str) -> str:
    """HTML-escape text (not attributes)."""
    return _html.escape(str(text), quote=False)


# ─── DOCX parser ──────────────────────────────────────────────────────────────

def _extract_images_from_docx(docx_bytes: bytes) -> dict:
    """Extract all embedded images. Returns {relationship_id: ImageAsset}."""
    images: dict = {}
    try:
        with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as z:
            try:
                rels_xml = z.read("word/_rels/document.xml.rels")
            except KeyError:
                return images

            rels_root = etree.fromstring(rels_xml)
            image_rels: dict = {}
            for rel in rels_root:
                if "/image" in rel.get("Type", ""):
                    rid    = rel.get("Id", "")
                    target = rel.get("Target", "")
                    if rid and target and not target.startswith(("http://", "https://")):
                        image_rels[rid] = target

            for rid, target in image_rels.items():
                path = ("word/" + target) if not target.startswith("/") else target.lstrip("/")
                try:
                    img_data = z.read(path)
                except KeyError:
                    continue
                ext = path.rsplit(".", 1)[-1].lower()
                if ext == "svg":
                    continue  # SVG not reliably supported on Kindle
                media_type = {
                    "jpg": "image/jpeg", "jpeg": "image/jpeg",
                    "png": "image/png",  "gif":  "image/gif",
                    "webp": "image/webp",
                }.get(ext, "image/jpeg")
                images[rid] = ImageAsset(
                    rid=rid,
                    filename=f"img_{rid}.{ext}",
                    data=img_data,
                    media_type=media_type,
                )
    except Exception:
        pass
    return images


def _para_image_rids(para) -> list:
    """Return unique rIds for images embedded in a docx paragraph."""
    rids: list = []
    for elem in para._p.iter():
        tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag
        if tag == "blip":
            rid = elem.get(f"{{{_REL_NS}}}embed")
            if rid:
                rids.append(rid)
        elif tag == "imagedata":
            rid = elem.get(f"{{{_REL_NS}}}id")
            if rid:
                rids.append(rid)
    seen: set = set()
    unique: list = []
    for r in rids:
        if r not in seen:
            seen.add(r)
            unique.append(r)
    return unique


_TEXTBOX_PARA_GAP = 300_000   # EMU; gap threshold between line-wrap and para break
_PAGE_NUM_ONLY_RE  = re.compile(r'^\d+$')

# XML namespace shortcuts used for text-box extraction
_NS_W   = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
_NS_WP  = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
_NS_WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'


def _textbox_paragraphs_from_doc(doc) -> list:
    """
    Extract readable paragraphs from a DOCX whose body content lives entirely
    inside floating text boxes (wps:txbx) — the typical output of PDF-to-DOCX
    converters such as Word's built-in PDF importer.

    Each line of the original PDF becomes one text box anchored at an absolute
    vertical offset (wp:positionV/wp:posOffset, in EMU).  Lines that belong to
    the same paragraph have consecutive small v-gaps (~263 k EMU = normal line
    spacing).  A larger gap (~364 k EMU = 1.5× line spacing) or a v-reset
    across a page boundary marks a new paragraph.

    Page-number-only text boxes ("6", "7", …) are discarded.
    """
    body = doc.element.body
    out: list = []
    current_frags: list = []
    prev_v: int = -1
    page_crossed = False

    for anchor in body.findall(f'.//{{{_NS_WP}}}anchor'):
        posV_el = anchor.find(f'{{{_NS_WP}}}positionV/{{{_NS_WP}}}posOffset')
        v = int(posV_el.text) if (posV_el is not None and posV_el.text) else 0

        txbx = anchor.find(f'.//{{{_NS_WPS}}}txbx')
        if txbx is None:
            continue
        txbx_content = txbx.find(f'{{{_NS_W}}}txbxContent')
        if txbx_content is None:
            continue

        # Collect text from all paragraphs inside the text box
        frags: list = []
        for p in txbx_content.findall(f'{{{_NS_W}}}p'):
            frags.append(''.join(r.text or '' for r in p.findall(f'.//{{{_NS_W}}}t')))
        raw = ''.join(frags)
        stripped = raw.strip()

        if not stripped:
            continue  # empty text box – skip

        if _PAGE_NUM_ONLY_RE.match(stripped):
            # Bare page number – discard and mark next content as new page
            page_crossed = True
            prev_v = -1
            continue

        # Determine whether this starts a new paragraph
        is_new_para = (
            page_crossed
            or prev_v < 0
            or v < prev_v                   # v reset → crossed to new page
            or (v - prev_v) > _TEXTBOX_PARA_GAP
        )

        if is_new_para:
            if current_frags:
                text = ''.join(current_frags).strip()
                if text:
                    out.append(ParagraphData(
                        runs=[RunData(text=text)],
                        style_name='',
                        is_heading1=False,
                        image_rids=[],
                    ))
            current_frags = [raw]
            page_crossed = False
        else:
            current_frags.append(raw)

        prev_v = v

    # Flush last paragraph
    if current_frags:
        text = ''.join(current_frags).strip()
        if text:
            out.append(ParagraphData(
                runs=[RunData(text=text)],
                style_name='',
                is_heading1=False,
                image_rids=[],
            ))

    return out


def _parse_docx_paragraphs(file_bytes: bytes) -> tuple:
    """
    Parse a DOCX into (list[ParagraphData], image_map).
    image_map: {rid: ImageAsset}
    """
    doc       = Document(io.BytesIO(file_bytes))
    image_map = _extract_images_from_docx(file_bytes)
    out: list = []

    for para in doc.paragraphs:
        style_name  = para.style.name if para.style else ""
        is_heading1 = style_name.startswith("Heading 1")
        image_rids  = _para_image_rids(para)
        raw         = para.text.strip()

        if not raw and not image_rids:
            continue

        runs: list = []
        if raw:
            for r in para.runs:
                if r.text:
                    runs.append(RunData(
                        text=r.text,
                        bold=bool(r.bold),
                        italic=bool(r.italic),
                        underline=bool(r.underline),
                    ))
            if not runs:
                runs = [RunData(text=raw)]

        out.append(ParagraphData(
            runs=runs,
            style_name=style_name,
            is_heading1=is_heading1,
            image_rids=image_rids,
        ))

    # If the body paragraphs are all empty the document stores its content in
    # floating text boxes (PDF-to-DOCX conversion output).  Fall back to the
    # text-box extraction path.
    if not out:
        out = _textbox_paragraphs_from_doc(doc)

    return out, image_map


def _parse_text_paragraphs(text: str) -> list:
    """Parse a plain-text manuscript into list[ParagraphData]."""
    out: list = []
    for block in re.split(r"\n{2,}", text):
        raw = block.replace("\n", " ").strip()
        if raw:
            out.append(ParagraphData(runs=[RunData(text=raw)]))
    return out


# ─── Book model builder ────────────────────────────────────────────────────────

def _build_book_model(
    paragraphs: list,
    image_map: dict,
    metadata: BookMetadata,
    dedication: str = "",
) -> BookModel:
    """Segment flat paragraphs into a structured BookModel."""
    chapters: list      = []
    back_matter: list   = []
    pending: list       = []
    pending_breaks: set = set()
    current_num: int    = 0
    in_back_matter      = False
    found_first_ch      = False
    copyright_text      = ""
    dedication_found    = ""

    def _flush() -> None:
        nonlocal pending, pending_breaks
        if in_back_matter:
            if back_matter:
                back_matter[-1].paragraphs          = pending
                back_matter[-1].scene_break_indices = pending_breaks
        else:
            if chapters:
                chapters[-1].paragraphs             = pending
                chapters[-1].scene_break_indices    = pending_breaks
        pending        = []
        pending_breaks = set()

    for para in paragraphs:
        raw = para.raw_text.strip()

        # ── Heading 1 style (Word's built-in heading) ──────────────────────
        if para.is_heading1:
            _flush()
            in_back_matter = False
            found_first_ch = True
            ch_m = _CHAPTER_RE.match(raw)
            if ch_m:
                raw_num = ch_m.group(1).lower()
                num = (int(raw_num) if raw_num.isdigit()
                       else _WORD_NUMBERS.get(raw_num, current_num + 1))
                after = re.sub(r"^chapter\s+" + re.escape(raw_num), "",
                               raw, flags=re.IGNORECASE)
                title = re.sub(r"^[\s:—\-–.]+", "", after).rstrip(". ").strip()
                # Strip trailing tab+page-number from Word-TOC entries styled as Heading 1
                title = re.sub(r"\t\s*\d{1,3}\s*$", "", title).strip()
                current_num = num
                chapters.append(ChapterData(
                    number=num,
                    heading_label=f"Chapter {_num_word(num)}",
                    title=title,
                ))
            elif _BACK_MATTER_RE.match(raw):
                in_back_matter = True
                back_matter.append(BackMatterSection(title=raw))
            else:
                current_num += 1
                chapters.append(ChapterData(
                    number=current_num,
                    heading_label=raw,
                    title="",
                ))
            continue

        # ── Back-matter heading (text-based) ───────────────────────────────
        # Guard with found_first_ch so a "About the Author" entry in the DOCX's
        # built-in Table of Contents doesn't fire this branch before any chapter
        # has been detected, which would silently suppress all chapters.
        # Also guard with "\t" not in raw: real headings never have tab characters,
        # but every Word-TOC entry ends with "\t<page-number>" — this catches the
        # case where a phantom chapter (e.g. "Chapter 5 Geezla\t49") has already
        # set found_first_ch=True before the TOC's "About the Author\t234" is seen.
        if (found_first_ch and "\t" not in raw
                and not in_back_matter
                and _BACK_MATTER_RE.match(raw)
                and not _CHAPTER_RE.match(raw)):
            _flush()
            in_back_matter = True
            back_matter.append(BackMatterSection(title=raw))
            continue

        # ── Chapter heading (text-based) ───────────────────────────────────
        # NOTE: intentionally NOT gated by "not in_back_matter".  A paragraph
        # that starts with "Chapter N" is always a chapter heading — regardless
        # of whether in_back_matter was set (possibly incorrectly) by a printed
        # TOC entry earlier in the document.  This covers PDF-to-DOCX output
        # where all styles are "Normal" and the printed TOC is indistinguishable
        # from real content without style information.
        ch_m = _CHAPTER_RE.match(raw)
        if ch_m:
            raw_num = ch_m.group(1).lower()
            num = (int(raw_num) if raw_num.isdigit()
                   else _WORD_NUMBERS.get(raw_num, current_num + 1))
            after = re.sub(r"^chapter\s+" + re.escape(raw_num), "",
                           raw, flags=re.IGNORECASE)
            title = re.sub(r"^[\s:—\-–.]+", "", after).rstrip(". ").strip()
            # Strip trailing tab+page-number from Word-TOC entries
            # e.g., "Geezla\t49" → "Geezla" so the phantom chapter dedupes cleanly
            title = re.sub(r"\t\s*\d{1,3}\s*$", "", title).strip()
            if re.match(r"^\d{1,3}$", title):
                continue  # skip TOC entries like "Chapter 1\t6"
            # Reset in_back_matter BEFORE flushing so any pending paragraphs
            # accumulated under the false back-matter state go to the previous
            # chapter (where they'll be discarded by deduplication) rather than
            # into a back-matter section.
            in_back_matter = False
            _flush()
            found_first_ch  = True
            current_num     = num
            chapters.append(ChapterData(
                number=num,
                heading_label=f"Chapter {_num_word(num)}",
                title=title,
            ))
            continue

        # ── Scene break ────────────────────────────────────────────────────
        if _is_scene_break(raw):
            target = back_matter if in_back_matter else chapters
            if target:
                pending_breaks.add(len(pending))
            continue

        # ── Pre-chapter: detect copyright / dedication ─────────────────────
        if not found_first_ch and not chapters and not in_back_matter:
            if _COPYRIGHT_RE.match(raw):
                copyright_text = raw
                continue
            if _DEDICATION_RE.match(raw) and not dedication:
                dedication_found = raw
                continue

        pending.append(para)

    _flush()

    # Keep last occurrence of each chapter number (removes TOC duplicates)
    if chapters:
        seen: dict = {}
        for i, ch in enumerate(chapters):
            seen[ch.number] = i
        chapters = [ch for i, ch in enumerate(chapters) if seen[ch.number] == i]
        chapters.sort(key=lambda c: c.number)

    # Keep last occurrence of each back-matter section title (removes the empty
    # phantom section created when the printed TOC's "About the Author" line
    # fires back-matter detection before the real section is reached).
    if back_matter:
        seen_bm: dict = {}
        for i, bm in enumerate(back_matter):
            seen_bm[bm.title.lower()] = i
        back_matter = [bm for i, bm in enumerate(back_matter)
                       if seen_bm[bm.title.lower()] == i]

    if not chapters:
        body = [p for p in paragraphs if not _is_scene_break(p.raw_text)]
        chapters = [ChapterData(
            number=1,
            heading_label="Chapter One",
            title="",
            paragraphs=body,
        )]

    # Post-process: promote a standalone subtitle line to ch.title when the
    # chapter number and title are on separate lines (e.g. "Chapter One" then
    # "The Compound" as a second paragraph).  Only applied when no inline title
    # was already captured and the first paragraph passes the subtitle heuristic.
    for ch in chapters:
        if not ch.title and ch.paragraphs:
            first = ch.paragraphs[0].raw_text.strip()
            if _is_subtitle_candidate(first):
                ch.title = first
                ch.paragraphs = ch.paragraphs[1:]
                # Shift scene-break indices down by 1; discard any that pointed
                # at the now-removed subtitle paragraph (index 0).
                ch.scene_break_indices = {
                    idx - 1 for idx in ch.scene_break_indices if idx > 0
                }

    return BookModel(
        metadata=metadata,
        front_matter=FrontMatterData(
            dedication=dedication or dedication_found,
            copyright_text=copyright_text,
        ),
        chapters=chapters,
        back_matter=back_matter,
        images=list(image_map.values()),
    )


# ─── CSS generator ────────────────────────────────────────────────────────────

def _build_css(style: str) -> str:
    base = """/* KDP Now — Kindle EPUB Stylesheet */

body { margin: 0; padding: 0; }

/* Chapter / back-matter heading block */
.chapter-heading {
  text-align: center;
  margin-top: 3em;
  margin-bottom: 2em;
}

h1 {
  font-size: 1.5em;
  font-weight: bold;
  text-align: center;
  margin: 0 0 0.3em 0;
  text-indent: 0;
}

.chapter-subtitle {
  font-size: 1em;
  font-style: italic;
  text-align: center;
  text-indent: 0;
  margin: 0.3em 0 0 0;
}

/* Scene breaks */
.scene-break {
  text-align: center;
  text-indent: 0 !important;
  margin: 1.5em auto;
  display: block;
}

/* Images — always responsive on Kindle */
img {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 1em auto;
}

/* Inline formatting */
strong    { font-weight: bold; }
em        { font-style: italic; }
.underline { text-decoration: underline; }

/* Front matter */
.title-page {
  text-align: center;
  margin-top: 30%;
}
.title-page h1    { font-size: 2em; margin-bottom: 0.5em; }
.title-page .author-name { font-size: 1.2em; text-indent: 0; margin: 0; }

.copyright-page   { margin-top: 5em; font-size: 0.85em; }
.copyright-page p { text-indent: 0; text-align: left; margin-bottom: 0.5em; }

.dedication-page   { text-align: center; font-style: italic; margin-top: 30%; }
.dedication-page p { text-indent: 0; text-align: center; }"""

    if style == "2":
        para_css = """

/* Style 2 — Modern Indie */
p {
  text-indent: 0;
  text-align: left;
  margin: 0 0 0.8em 0;
  padding: 0;
}
p.no-indent { text-indent: 0; }"""
    else:
        para_css = """

/* Style 1 — Traditional Novel */
p {
  text-indent: 1.5em;
  text-align: justify;
  margin: 0;
  padding: 0;
}
p.no-indent { text-indent: 0 !important; margin-bottom: 0; }"""

    toc_css = """

/* Visible Table of Contents */
.toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.toc-list li {
  margin: 0.6em 0;
  padding: 0;
  text-indent: 0;
}
.toc-list a {
  text-decoration: none;
  color: inherit;
}"""

    return base + para_css + toc_css + "\n"


# ─── XHTML builders ───────────────────────────────────────────────────────────

def _xhtml_head(lang: str, page_title: str, css_path: str = "../styles/styles.css") -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE html>\n'
        f'<html xmlns="http://www.w3.org/1999/xhtml"'
        f' xmlns:epub="http://www.idpf.org/2007/ops"'
        f' xml:lang="{_e(lang)}">\n'
        '<head>\n'
        '  <meta charset="utf-8"/>\n'
        f'  <title>{_e(page_title)}</title>\n'
        f'  <link rel="stylesheet" type="text/css" href="{css_path}"/>\n'
        '</head>\n'
        '<body>\n'
    )

_XHTML_FOOT = "</body>\n</html>\n"


def _runs_to_html(runs: list) -> str:
    parts: list = []
    for r in runs:
        t = _e(_typography(r.text))
        if r.bold:
            t = f"<strong>{t}</strong>"
        if r.italic:
            t = f"<em>{t}</em>"
        if r.underline:
            t = f'<span class="underline">{t}</span>'
        parts.append(t)
    return "".join(parts)


def _para_lines(paragraphs: list, scene_breaks: set,
                image_by_rid: dict, style: str,
                first_no_indent: bool = True) -> list:
    """Render ParagraphData list → list of XHTML line strings."""
    lines: list = []
    for pi, para in enumerate(paragraphs):
        is_post_scene = pi in scene_breaks
        if is_post_scene:
            lines.append('  <p class="scene-break">* * *</p>\n')

        for rid in para.image_rids:
            asset = image_by_rid.get(rid)
            if asset:
                lines.append(
                    f'  <img src="../images/{_e(asset.filename)}" alt=""/>\n'
                )

        if not para.runs:
            continue

        content = _runs_to_html(para.runs)
        if style == "2":
            lines.append(f"  <p>{content}</p>\n")
        else:
            no_indent = (first_no_indent and pi == 0) or is_post_scene
            cls = ' class="no-indent"' if no_indent else ""
            lines.append(f"  <p{cls}>{content}</p>\n")

    return lines


def _build_title_page(book: BookModel) -> str:
    return (
        _xhtml_head(book.metadata.language, "Title Page")
        + '<div class="title-page">\n'
        + f'  <h1>{_e(book.metadata.title)}</h1>\n'
        + f'  <p class="author-name">{_e(book.metadata.author)}</p>\n'
        + '</div>\n'
        + _XHTML_FOOT
    )


def _build_copyright_page(book: BookModel) -> str:
    yr     = date.today().year
    author = _e(book.metadata.author)
    lines: list = []

    lines.append(f'  <p>Copyright © {yr} by {author}</p>')
    lines.append('  <p>All rights reserved.</p>')
    lines.append(
        '  <p>No part of this publication may be reproduced, distributed, '
        'or transmitted in any form or by any means without the prior '
        'written permission of the author.</p>'
    )

    if book.metadata.isbn:
        lines.append(f'  <p>ISBN: {_e(book.metadata.isbn)}</p>')
    if book.metadata.publisher and book.metadata.publisher != "Independent":
        lines.append(f'  <p>Published by {_e(book.metadata.publisher)}</p>')

    return (
        _xhtml_head(book.metadata.language, "Copyright")
        + '<div class="copyright-page">\n'
        + "\n".join(lines) + "\n"
        + '</div>\n'
        + _XHTML_FOOT
    )


def _build_dedication_page(book: BookModel) -> str:
    return (
        _xhtml_head(book.metadata.language, "Dedication")
        + '<div class="dedication-page">\n'
        + f'  <p>{_e(book.front_matter.dedication)}</p>\n'
        + '</div>\n'
        + _XHTML_FOOT
    )


def _build_cover_xhtml(book: BookModel) -> str:
    ext = "jpg" if "jpeg" in book.cover_media_type else "png"
    return (
        _xhtml_head(book.metadata.language, "Cover")
        + '<div style="text-align:center;margin:0;padding:0;">\n'
        + f'  <img src="../images/cover.{ext}" alt="Cover"'
        f' style="max-width:100%;height:auto;"/>\n'
        + '</div>\n'
        + _XHTML_FOOT
    )


def _build_chapter_xhtml(ch: ChapterData, book: BookModel,
                          image_by_rid: dict, style: str) -> str:
    out = [_xhtml_head(book.metadata.language, ch.heading_label)]
    out.append(f'<section epub:type="chapter" id="{ch.section_id}">\n')
    out.append('  <div class="chapter-heading">\n')
    out.append(f'    <h1>{_e(ch.heading_label)}</h1>\n')
    if ch.title:
        out.append(f'    <p class="chapter-subtitle">{_e(ch.title)}</p>\n')
    out.append('  </div>\n')
    out.extend(_para_lines(ch.paragraphs, ch.scene_break_indices,
                            image_by_rid, style, first_no_indent=True))
    out.append('</section>\n')
    out.append(_XHTML_FOOT)
    return "".join(out)


def _build_back_matter_xhtml(bm: BackMatterSection, book: BookModel,
                               image_by_rid: dict, style: str) -> str:
    out = [_xhtml_head(book.metadata.language, bm.title)]
    out.append(f'<section epub:type="backmatter" id="{bm.section_id}">\n')
    out.append('  <div class="chapter-heading">\n')
    out.append(f'    <h1>{_e(bm.title)}</h1>\n')
    out.append('  </div>\n')
    out.extend(_para_lines(bm.paragraphs, bm.scene_break_indices,
                            image_by_rid, style, first_no_indent=True))
    out.append('</section>\n')
    out.append(_XHTML_FOOT)
    return "".join(out)


def _build_visible_toc(book: BookModel, toc_entries: list) -> str:
    """
    Generate the visible Table of Contents page (OEBPS/front/contents.xhtml).
    Links use '../' because this file lives inside OEBPS/front/.
    """
    out = [_xhtml_head(book.metadata.language, "Contents")]
    out.append('<section epub:type="toc">\n')
    out.append('  <div class="chapter-heading">\n')
    out.append('    <h1>Contents</h1>\n')
    out.append('  </div>\n')
    out.append('  <nav epub:type="toc">\n')
    out.append('    <ol class="toc-list">\n')
    for label, href in toc_entries:
        # href is relative to OEBPS/ (e.g. "chapters/chapter_001.xhtml#chapter-001")
        # contents.xhtml lives in OEBPS/front/ so needs one level up
        out.append(f'      <li><a href="../{href}">{_e(label)}</a></li>\n')
    out.append('    </ol>\n')
    out.append('  </nav>\n')
    out.append('</section>\n')
    out.append(_XHTML_FOOT)
    return "".join(out)


# ─── OPF builder ──────────────────────────────────────────────────────────────

def _build_opf(book: BookModel, manifest_items: list,
               spine_ids: list, has_cover: bool) -> str:
    uid  = _e(book.metadata.book_id)
    lang = _e(book.metadata.language)

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<package xmlns="http://www.idpf.org/2007/opf"'
        f' version="3.0" unique-identifier="uid" xml:lang="{lang}">',
        '',
        '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
        f'    <dc:identifier id="uid">{uid}</dc:identifier>',
        f'    <dc:title>{_e(book.metadata.title)}</dc:title>',
        f'    <dc:creator>{_e(book.metadata.author)}</dc:creator>',
        f'    <dc:language>{lang}</dc:language>',
        f'    <dc:publisher>{_e(book.metadata.publisher)}</dc:publisher>',
        f'    <meta property="dcterms:modified">{date.today().isoformat()}T00:00:00Z</meta>',
        '    <meta name="generator" content="KDP Now EPUB Converter"/>',
    ]

    if book.metadata.description:
        lines.append(f'    <dc:description>{_e(book.metadata.description)}</dc:description>')
    if book.metadata.isbn:
        lines.append(f'    <dc:identifier>isbn:{_e(book.metadata.isbn)}</dc:identifier>')
    if has_cover:
        lines.append('    <meta name="cover" content="cover-image"/>')

    lines += [
        '  </metadata>',
        '',
        '  <manifest>',
        '    <item id="nav" href="nav.xhtml"'
        ' media-type="application/xhtml+xml" properties="nav"/>',
        '    <item id="ncx" href="toc.ncx"'
        ' media-type="application/x-dtbncx+xml"/>',
        '    <item id="css" href="styles/styles.css" media-type="text/css"/>',
    ]

    if has_cover:
        ext = "jpg" if "jpeg" in book.cover_media_type else "png"
        lines.append(
            f'    <item id="cover-image" href="images/cover.{ext}"'
            f' media-type="{book.cover_media_type}" properties="cover-image"/>'
        )

    for item_id, href, media_type, props in manifest_items:
        prop_attr = f' properties="{props}"' if props else ""
        lines.append(
            f'    <item id="{item_id}" href="{href}"'
            f' media-type="{media_type}"{prop_attr}/>'
        )

    lines += ['  </manifest>', '', '  <spine toc="ncx">']
    for sid in spine_ids:
        lines.append(f'    <itemref idref="{sid}"/>')
    lines += ['  </spine>', '', '</package>']
    return "\n".join(lines)


# ─── NCX + NAV builders ───────────────────────────────────────────────────────

def _build_ncx(book: BookModel, toc_entries: list) -> str:
    """EPUB 2 NCX — required for Kindle compatibility."""
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
        '  <head>',
        f'    <meta name="dtb:uid" content="{_e(book.metadata.book_id)}"/>',
        '    <meta name="dtb:depth" content="1"/>',
        '    <meta name="dtb:totalPageCount" content="0"/>',
        '    <meta name="dtb:maxPageNumber" content="0"/>',
        '  </head>',
        f'  <docTitle><text>{_e(book.metadata.title)}</text></docTitle>',
        f'  <docAuthor><text>{_e(book.metadata.author)}</text></docAuthor>',
        '  <navMap>',
    ]
    for i, (label, href) in enumerate(toc_entries, 1):
        lines += [
            f'    <navPoint id="navpoint-{i}" playOrder="{i}">',
            f'      <navLabel><text>{_e(label)}</text></navLabel>',
            f'      <content src="{href}"/>',
            '    </navPoint>',
        ]
    lines += ['  </navMap>', '</ncx>']
    return "\n".join(lines)


def _build_nav(book: BookModel, toc_entries: list) -> str:
    """EPUB 3 navigation document."""
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<html xmlns="http://www.w3.org/1999/xhtml"'
        f' xmlns:epub="http://www.idpf.org/2007/ops"'
        f' xml:lang="{_e(book.metadata.language)}">',
        '<head>',
        f'  <title>{_e(book.metadata.title)}</title>',
        '  <link rel="stylesheet" type="text/css" href="styles/styles.css"/>',
        '</head>',
        '<body>',
        '  <nav epub:type="toc" id="toc">',
        '    <h1>Table of Contents</h1>',
        '    <ol>',
    ]
    for label, href in toc_entries:
        lines.append(f'      <li><a href="{href}">{_e(label)}</a></li>')
    lines += ['    </ol>', '  </nav>', '</body>', '</html>']
    return "\n".join(lines)


# ─── EPUB assembler ───────────────────────────────────────────────────────────

def _assemble_epub(book: BookModel, style: str) -> bytes:
    """Pack all components into a valid EPUB 3 ZIP byte stream."""
    buf          = io.BytesIO()
    image_by_rid = {img.rid: img for img in book.images}
    manifest: list  = []
    spine_ids: list = []

    # Pre-compute toc_entries before writing any files so the visible TOC page
    # can be written in reading-order position (before chapters) while remaining
    # identical to what nav.xhtml and toc.ncx will use.
    toc_entries: list = []
    for ch in book.chapters:
        fname = f"chapter_{ch.number:03d}.xhtml"
        label = f"{ch.heading_label} — {ch.title}" if ch.title else ch.heading_label
        toc_entries.append((label, f"chapters/{fname}#{ch.section_id}"))
    for bm in book.back_matter:
        if _BACK_MATTER_RE.match(bm.title):
            slug  = re.sub(r"[^\w]+", "-", bm.title.lower()).strip("-")[:30]
            fname = f"back_{slug}.xhtml"
            toc_entries.append((bm.title, f"back/{fname}#{bm.section_id}"))

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:

        # mimetype — must be first entry, stored uncompressed (EPUB spec)
        info = zipfile.ZipInfo("mimetype")
        info.compress_type = zipfile.ZIP_STORED
        z.writestr(info, "application/epub+zip")

        # META-INF/container.xml
        z.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<container version="1.0"'
            ' xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n'
            '  <rootfiles>\n'
            '    <rootfile full-path="OEBPS/content.opf"'
            ' media-type="application/oebps-package+xml"/>\n'
            '  </rootfiles>\n'
            '</container>\n',
        )

        # Stylesheet
        z.writestr("OEBPS/styles/styles.css", _build_css(style))

        # ── Cover image + cover page ──────────────────────────────────────
        has_cover = book.cover_image is not None
        if has_cover:
            ext = "jpg" if "jpeg" in book.cover_media_type else "png"
            z.writestr(f"OEBPS/images/cover.{ext}", book.cover_image)
            z.writestr("OEBPS/front/cover.xhtml", _build_cover_xhtml(book))
            manifest.append(("cover-page", "front/cover.xhtml",
                              "application/xhtml+xml", ""))
            spine_ids.append("cover-page")

        # ── Title page ────────────────────────────────────────────────────
        z.writestr("OEBPS/front/title.xhtml", _build_title_page(book))
        manifest.append(("title-page", "front/title.xhtml",
                          "application/xhtml+xml", ""))
        spine_ids.append("title-page")

        # ── Copyright page ────────────────────────────────────────────────
        z.writestr("OEBPS/front/copyright.xhtml", _build_copyright_page(book))
        manifest.append(("copyright-page", "front/copyright.xhtml",
                          "application/xhtml+xml", ""))
        spine_ids.append("copyright-page")

        # ── Dedication page (if present) ──────────────────────────────────
        if book.front_matter.dedication:
            z.writestr("OEBPS/front/dedication.xhtml",
                        _build_dedication_page(book))
            manifest.append(("dedication-page", "front/dedication.xhtml",
                              "application/xhtml+xml", ""))
            spine_ids.append("dedication-page")

        # ── Visible Table of Contents ─────────────────────────────────────
        # Appears here in reading order: after front matter, before Chapter 1.
        # Uses the same toc_entries as nav.xhtml and toc.ncx so they are
        # always in sync — changing chapters updates all three automatically.
        if toc_entries:
            z.writestr("OEBPS/front/contents.xhtml",
                        _build_visible_toc(book, toc_entries))
            manifest.append(("contents-page", "front/contents.xhtml",
                              "application/xhtml+xml", ""))
            spine_ids.append("contents-page")

        # ── Chapters ──────────────────────────────────────────────────────
        for ch in book.chapters:
            fname   = f"chapter_{ch.number:03d}.xhtml"
            item_id = f"ch{ch.number:03d}"
            z.writestr(f"OEBPS/chapters/{fname}",
                        _build_chapter_xhtml(ch, book, image_by_rid, style))
            manifest.append((item_id, f"chapters/{fname}",
                              "application/xhtml+xml", ""))
            spine_ids.append(item_id)

        # ── Back matter ───────────────────────────────────────────────────
        for bm in book.back_matter:
            slug    = re.sub(r"[^\w]+", "-", bm.title.lower()).strip("-")[:30]
            fname   = f"back_{slug}.xhtml"
            item_id = f"bm-{slug}"
            z.writestr(f"OEBPS/back/{fname}",
                        _build_back_matter_xhtml(bm, book, image_by_rid, style))
            manifest.append((item_id, f"back/{fname}",
                              "application/xhtml+xml", ""))
            spine_ids.append(item_id)

        # ── Embedded DOCX images ──────────────────────────────────────────
        for img in book.images:
            z.writestr(f"OEBPS/images/{img.filename}", img.data)
            manifest.append((f"img-{img.rid}", f"images/{img.filename}",
                              img.media_type, ""))

        # ── Navigation ────────────────────────────────────────────────────
        z.writestr("OEBPS/toc.ncx", _build_ncx(book, toc_entries))
        z.writestr("OEBPS/nav.xhtml", _build_nav(book, toc_entries))

        # ── OPF — written last so manifest is fully populated ─────────────
        z.writestr("OEBPS/content.opf",
                   _build_opf(book, manifest, spine_ids, has_cover))

    return buf.getvalue()


# ─── Validator ────────────────────────────────────────────────────────────────

class EpubValidationError(Exception):
    pass


def validate_epub(epub_bytes: bytes) -> list:
    """
    Structural validation of the generated EPUB.
    Returns a list of warning strings (empty = clean).
    Raises EpubValidationError for fatal issues.
    """
    if len(epub_bytes) < 200:
        raise EpubValidationError("EPUB output is too small — likely empty.")

    warnings: list = []

    try:
        with zipfile.ZipFile(io.BytesIO(epub_bytes), "r") as z:
            names = set(z.namelist())

            for req in ("mimetype", "META-INF/container.xml", "OEBPS/content.opf"):
                if req not in names:
                    raise EpubValidationError(f"Missing required file: {req}")

            opf_root = etree.fromstring(z.read("OEBPS/content.opf"))
            ns = {"opf": "http://www.idpf.org/2007/opf"}

            manifest_el = opf_root.find("opf:manifest", ns)
            spine_el    = opf_root.find("opf:spine",    ns)
            metadata_el = opf_root.find("opf:metadata", ns)

            if manifest_el is None:
                raise EpubValidationError("OPF missing <manifest>")
            if spine_el is None:
                raise EpubValidationError("OPF missing <spine>")

            id_to_path: dict = {}
            for item in manifest_el:
                iid  = item.get("id")
                href = item.get("href")
                if iid and href:
                    id_to_path[iid] = "OEBPS/" + href

            for iid, path in id_to_path.items():
                if path not in names:
                    warnings.append(f"Manifest item '{iid}' → missing file: {path}")

            for itemref in spine_el:
                idref = itemref.get("idref")
                if idref and idref not in id_to_path:
                    warnings.append(f"Spine references unknown id: '{idref}'")

            for path in [p for p in id_to_path.values()
                         if p.endswith(".xhtml") and p in names]:
                try:
                    etree.fromstring(z.read(path))
                except etree.XMLSyntaxError as exc:
                    warnings.append(f"Malformed XHTML in {path}: {exc}")

            if metadata_el is not None:
                dc = "http://purl.org/dc/elements/1.1/"
                if metadata_el.find(f"{{{dc}}}title") is None:
                    warnings.append("OPF missing dc:title")
                if metadata_el.find(f"{{{dc}}}language") is None:
                    warnings.append("OPF missing dc:language")

    except zipfile.BadZipFile:
        raise EpubValidationError("Output is not a valid ZIP/EPUB archive.")

    return warnings


# ─── Public API ───────────────────────────────────────────────────────────────

def convert_to_epub(
    file_bytes: bytes,
    author_name: str,
    book_title: str,
    publisher: str = "Independent",
    language: str = "en",
    description: str = "",
    isbn: str = "",
    dedication: str = "",
    style: str = "1",
    cover_bytes: Optional[bytes] = None,
    cover_media_type: str = "image/jpeg",
) -> bytes:
    """
    Convert a DOCX manuscript to a Kindle-ready EPUB and return the bytes.

    style: "1" = Traditional Novel (justified, first-line indent)
           "2" = Modern Indie (left-aligned, blank line between paragraphs)
    """
    return convert_to_epub_full(
        file_bytes=file_bytes,
        author_name=author_name,
        book_title=book_title,
        publisher=publisher,
        language=language,
        description=description,
        isbn=isbn,
        dedication=dedication,
        style=style,
        cover_bytes=cover_bytes,
        cover_media_type=cover_media_type,
    )["epub_bytes"]


def convert_to_epub_full(
    file_bytes: bytes,
    author_name: str,
    book_title: str,
    publisher: str = "Independent",
    language: str = "en",
    description: str = "",
    isbn: str = "",
    dedication: str = "",
    style: str = "1",
    cover_bytes: Optional[bytes] = None,
    cover_media_type: str = "image/jpeg",
) -> dict:
    """
    Convert a DOCX manuscript to EPUB and return full metadata.

    Returns:
      {
        "epub_bytes":        bytes,
        "word_count":        int,
        "chapter_count":     int,
        "back_matter_count": int,
        "image_count":       int,
        "warnings":          list[str],
        "summary":           str,
      }
    """
    if style not in ("1", "2"):
        style = "1"

    paragraphs, image_map = _parse_docx_paragraphs(file_bytes)

    metadata = BookMetadata(
        title       = book_title,
        author      = author_name,
        publisher   = publisher or "Independent",
        language    = language  or "en",
        description = description,
        isbn        = isbn,
    )

    book = _build_book_model(paragraphs, image_map, metadata, dedication=dedication)
    book.cover_image      = cover_bytes
    book.cover_media_type = cover_media_type or "image/jpeg"

    epub_bytes = _assemble_epub(book, style)

    try:
        warnings = validate_epub(epub_bytes)
    except EpubValidationError as exc:
        raise RuntimeError(f"EPUB validation failed: {exc}") from exc

    word_count = sum(
        len(r.text.split())
        for ch in book.chapters
        for p  in ch.paragraphs
        for r  in p.runs
    )

    style_label = "Style 2 — Modern Indie" if style == "2" else "Style 1 — Traditional Novel"
    summary = (
        f'"{book_title}" converted to Kindle EPUB ({style_label}). '
        f'{word_count:,} words, {len(book.chapters)} chapter(s), '
        f'{len(book.back_matter)} back-matter section(s), '
        f'{len(book.images)} embedded image(s).'
    )
    if warnings:
        summary += f' {len(warnings)} validation warning(s).'

    return {
        "epub_bytes":        epub_bytes,
        "word_count":        word_count,
        "chapter_count":     len(book.chapters),
        "back_matter_count": len(book.back_matter),
        "image_count":       len(book.images),
        "warnings":          warnings,
        "summary":           summary,
    }
