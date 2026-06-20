import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@0.36.3";
import JSZip from "npm:jszip@3.10.1";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  PageBreak,
  SectionType,
  convertInchesToTwip,
  PageOrientation,
  Header,
  Footer,
  PageNumber,
  NumberFormat,
  LineRuleType,
} from "npm:docx@9.0.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// KDP trim size specs (in inches)
const TRIM_SIZES: Record<string, { width: number; height: number; innerMargin: number; outerMargin: number }> = {
  "5x8":       { width: 5,    height: 8,    innerMargin: 0.75,  outerMargin: 0.5 },
  "5.5x8.5":   { width: 5.5,  height: 8.5,  innerMargin: 0.75,  outerMargin: 0.5 },
  "6x9":       { width: 6,    height: 9,    innerMargin: 0.875, outerMargin: 0.5 },
  "6.14x9.21": { width: 6.14, height: 9.21, innerMargin: 0.875, outerMargin: 0.5 },
};

const TOP_MARGIN    = 0.75;
const BOTTOM_MARGIN = 0.75;

// Word-number map for chapter heading normalization
const WORD_NUMBERS: Record<string, number> = {
  one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,
  eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,
  seventeen:17,eighteen:18,nineteen:19,twenty:20,
  "twenty-one":21,"twenty-two":22,"twenty-three":23,"twenty-four":24,"twenty-five":25,
  "twenty-six":26,"twenty-seven":27,"twenty-eight":28,"twenty-nine":29,thirty:30,
};
const NUM_TO_WORD = [
  "","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten",
  "Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen",
  "Eighteen","Nineteen","Twenty","Twenty-One","Twenty-Two","Twenty-Three",
  "Twenty-Four","Twenty-Five","Twenty-Six","Twenty-Seven","Twenty-Eight",
  "Twenty-Nine","Thirty","Thirty-One","Thirty-Two","Thirty-Three","Thirty-Four",
  "Thirty-Five","Thirty-Six","Thirty-Seven","Thirty-Eight","Thirty-Nine","Forty",
];

function chapterNumberWord(n: number): string {
  return n <= 40 ? (NUM_TO_WORD[n] ?? String(n)) : String(n);
}

type Run = { text: string; bold: boolean; italic: boolean; underline: boolean };
type DocPara = { runs: Run[]; rawText: string };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { submission_id } = await req.json();
    if (!submission_id) {
      return new Response(JSON.stringify({ error: "Missing submission_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");

    if (!anthropicKey) {
      await markFailed(supabaseUrl, supabaseKey, submission_id);
      return new Response(JSON.stringify({ error: "AI service not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const subRes = await fetch(
      `${supabaseUrl}/rest/v1/submissions?id=eq.${submission_id}&select=*`,
      { headers: { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}` } }
    );
    const subs = await subRes.json();
    if (!subs?.length) {
      return new Response(JSON.stringify({ error: "Submission not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const sub = subs[0];
    const trimKey = sub.trim_size ?? "6x9";
    const trim = TRIM_SIZES[trimKey] ?? TRIM_SIZES["6x9"];

    // Extract and clean plain text from uploaded file
    const rawContent = sub.file_content ?? "";
    const fileName = (sub.file_name ?? "").toLowerCase();
    let manuscript = "";
    let docParas: DocPara[] | null = null;

    if (fileName.endsWith(".docx")) {
      try {
        const binaryStr = atob(rawContent);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
        const zip = await JSZip.loadAsync(bytes.buffer);
        const docXml = await zip.file("word/document.xml")?.async("string");
        if (docXml) {
          docParas = extractDocxContent(docXml);
          manuscript = docParas.map(p => p.rawText).join("\n\n");
        }
      } catch (e) {
        console.error("DOCX parse error:", e);
      }
    } else {
      try {
        const decoded = atob(rawContent);
        if (/^[\x09\x0A\x0D\x20-\x7E\u00A0-\uFFFF]*$/.test(decoded.slice(0, 500))) {
          manuscript = decoded;
        } else {
          manuscript = rawContent;
        }
      } catch {
        manuscript = rawContent;
      }
    }

    if (!manuscript.trim()) {
      await markFailed(supabaseUrl, supabaseKey, submission_id);
      return new Response(JSON.stringify({ error: "Could not extract text from uploaded file" }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Apply text cleanup pass before parsing
    manuscript = cleanText(manuscript);

    const wordCount = manuscript.split(/\s+/).filter(Boolean).length;

    // Ask Claude for front matter metadata only — body parsing is done locally
    const client = new Anthropic({ apiKey: anthropicKey });

    const metaPrompt = `You are a book editor. I will give you the opening of a manuscript.
Extract the front matter metadata and return ONLY a compact JSON object. No markdown, no explanation.

MANUSCRIPT OPENING:
---
${manuscript.slice(0, 8000)}
---

AUTHOR INFO (from submission form):
- Author name: ${sub.author_name}
- Book title: ${sub.book_title}
- Genre: ${sub.genre}

Return ONLY this JSON (no markdown):
{
  "title": "book title",
  "subtitle": "subtitle if present, else empty string",
  "author": "author name",
  "dedication": "dedication text if present in opening pages, else empty string",
  "epigraph": "epigraph quote if present in opening pages, else empty string",
  "epigraph_attribution": "attribution for epigraph if present, else empty string",
  "formatting_changes": [
    "Applied Garamond 12pt font throughout",
    "Set KDP-compliant margins and trim size",
    "Applied 0.3\\" first-line paragraph indent",
    "Standardized chapter heading format (Chapter [Word])",
    "Every chapter starts on a new right-hand (odd-numbered) page",
    "Page numbers begin on Chapter 1 (front matter has no page numbers)",
    "Added title page and copyright page"
  ]
}`;

    const metaMsg = await client.messages.create({
      model: "claude-opus-4-7",
      max_tokens: 1000,
      messages: [{ role: "user", content: metaPrompt }],
    });

    let responseText = "";
    for (const block of metaMsg.content) {
      if (block.type === "text") { responseText = block.text; break; }
    }

    const localParsed = buildFallbackStructure(sub, manuscript, docParas);

    type ParsedMeta = {
      title: string; subtitle: string; author: string;
      dedication: string; epigraph: string; epigraph_attribution: string;
      formatting_changes: string[];
    };
    let meta: ParsedMeta | null = null;
    try {
      const cleaned = responseText
        .replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/, "").trim();
      meta = JSON.parse(cleaned) as ParsedMeta;
    } catch { /* use localParsed defaults */ }

    const parsed = {
      ...localParsed,
      title: meta?.title || localParsed.title,
      subtitle: meta?.subtitle || localParsed.subtitle,
      author: meta?.author || localParsed.author,
      dedication: meta?.dedication || localParsed.dedication,
      epigraph: meta?.epigraph || localParsed.epigraph,
      epigraph_attribution: meta?.epigraph_attribution || localParsed.epigraph_attribution,
      formatting_changes: meta?.formatting_changes || localParsed.formatting_changes,
    };

    const estimatedPages = Math.ceil(wordCount / 250);

    const docx = await buildKdpDocx(parsed, trim, trimKey, estimatedPages);
    const buffer = await Packer.toBuffer(docx);
    const bytes2 = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes2.length; i += 8192) {
      binary += String.fromCharCode(...bytes2.subarray(i, i + 8192));
    }
    const base64 = btoa(binary);

    const updateRes = await fetch(
      `${supabaseUrl}/rest/v1/submissions?id=eq.${submission_id}`,
      {
        method: "PATCH",
        headers: {
          "apikey": supabaseKey,
          "Authorization": `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
          "Prefer": "return=minimal",
        },
        body: JSON.stringify({
          status: "completed",
          processed_at: new Date().toISOString(),
          word_count: wordCount,
          estimated_pages: estimatedPages,
          result_docx_base64: base64,
          result_summary: buildSummary(parsed, trimKey, wordCount, estimatedPages),
          result_changes: parsed.formatting_changes ?? [],
          result_formatting_notes: (parsed as typeof parsed & { chapter_diagnostic?: string }).chapter_diagnostic ?? "",
        }),
      }
    );

    if (!updateRes.ok) {
      const err = await updateRes.text();
      console.error("Save failed:", err);
      await markFailed(supabaseUrl, supabaseKey, submission_id);
      return new Response(JSON.stringify({ error: "Failed to save results" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    EdgeRuntime.waitUntil(sendCompletionEmail(sub, submission_id));

    return new Response(JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("process-manuscript fatal:", msg);
    return new Response(JSON.stringify({ error: "Internal server error", detail: msg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});

// ─── Text Extraction & Cleanup ───────────────────────────────────────────────

function extractDocxContent(docXml: string): DocPara[] {
  const paraBlocks = docXml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
  const result: DocPara[] = [];

  for (const para of paraBlocks) {
    const runBlocks = para.match(/<w:r[ >][\s\S]*?<\/w:r>/g) ?? [];
    const formattedRuns: Run[] = [];
    let rawText = "";

    for (const run of runBlocks) {
      const rPrMatch = run.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
      const rPr = rPrMatch?.[1] ?? "";
      const bold = /<w:b(?:\s[^>]*)?\/?>/.test(rPr) && !/<w:b\s+w:val="false"/.test(rPr);
      const italic = /<w:i(?:\s[^>]*)?\/?>/.test(rPr) && !/<w:i\s+w:val="false"/.test(rPr);
      const underline = /<w:u\s/.test(rPr) && !/<w:u\s+w:val="none"/.test(rPr);

      if (/<w:br/.test(run)) rawText += " ";

      const textMatches = run.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) ?? [];
      let runText = "";
      for (const t of textMatches) {
        runText += t.replace(/<w:t(?:\s[^>]*)?>/, "").replace(/<\/w:t>/, "");
      }
      if (runText) {
        formattedRuns.push({ text: runText, bold, italic, underline });
        rawText += runText;
      }
    }

    // Paragraphs with no runs (edge case)
    if (!runBlocks.length) {
      const textMatches = para.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) ?? [];
      for (const t of textMatches) {
        const txt = t.replace(/<w:t(?:\s[^>]*)?>/, "").replace(/<\/w:t>/, "");
        if (txt) {
          formattedRuns.push({ text: txt, bold: false, italic: false, underline: false });
          rawText += txt;
        }
      }
    }

    // Decode XML entities in all runs and rawText
    const decodeEntities = (s: string) => s
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&apos;/g, "'").replace(/&quot;/g, '"')
      .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));

    rawText = decodeEntities(rawText).replace(/[ \t]+/g, " ").trim();
    for (const r of formattedRuns) {
      r.text = decodeEntities(r.text).replace(/[ \t]+/g, " ");
    }

    if (rawText) {
      result.push({ runs: formattedRuns, rawText });
    }
  }

  return result;
}

function cleanText(text: string): string {
  return text
    // Fix common joined-word patterns: lowercase letter directly followed by uppercase
    // (e.g. "wordWord" → "word Word") — but skip all-caps acronyms
    .replace(/([a-z])([A-Z][a-z])/g, "$1 $2")
    // Fix missing space after sentence-ending punctuation before a capital letter
    .replace(/([.!?])([A-Z])/g, "$1 $2")
    // Fix missing space after comma before a letter (but not decimals)
    .replace(/,([A-Za-z])/g, ", $1")
    // Fix "I' m", "I 've", etc. — spaces inside contractions
    .replace(/([A-Za-z])\s['']([a-z])/g, "$1'$2")
    // Normalize curly/smart quotes to straight for processing, then re-apply proper ones
    .replace(/['']/g, "'")
    .replace(/[""]/g, '"')
    // Normalize multiple spaces
    .replace(/[ \t]{2,}/g, " ")
    // Normalize line endings
    .replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    // Collapse excess blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function applyTypography(text: string): string {
  return text
    // em dash — collapse any surrounding spaces so "Wait -- what" → "Wait—what"
    .replace(/\s?--\s?/g, "\u2014")
    // ellipsis (spaced and unspaced)
    .replace(/\. \. \./g, "\u2026")
    .replace(/\.\.\./g, "\u2026")
    // double quotes: after space/start/open bracket → opening; otherwise closing
    .replace(/(^|[\s\u2014\u2013(\[{\/\-])"(\S)/g, "$1\u201C$2")
    .replace(/"/g, "\u201D")
    // apostrophes in contractions and possessives (word'word)
    .replace(/(\w)'(\w)/g, "$1\u2019$2")
    // single opening quote: after space/start before a non-space char
    .replace(/(^|[\s\u2014\u2013(\[{\/\-])'(\S)/g, "$1\u2018$2")
    // remaining single quote → closing (covers end-of-word apostrophes)
    .replace(/'/g, "\u2019");
}

// ─── DOCX Builder ────────────────────────────────────────────────────────────

function kdpGutter(estimatedPages: number): number {
  if (estimatedPages <= 150) return 0.375;
  if (estimatedPages <= 300) return 0.5;
  if (estimatedPages <= 500) return 0.625;
  if (estimatedPages <= 700) return 0.75;
  return 0.875;
}

async function buildKdpDocx(
  data: ReturnType<typeof buildFallbackStructure>,
  trim: { width: number; height: number; innerMargin: number; outerMargin: number },
  trimKey: string,
  estimatedPages: number,
): Promise<Document> {
  const twip = convertInchesToTwip;

  const gutter = kdpGutter(estimatedPages);
  const marginInner = twip(gutter);
  const marginOuter = twip(0.5);
  const marginTop    = twip(TOP_MARGIN);
  const marginBottom = twip(BOTTOM_MARGIN);
  const headerDist   = twip(0.3);
  const footerDist   = twip(0.3);

  const bodyFont    = "Garamond";
  const bodySize    = 24;   // half-points: 24 = 12pt
  const headingSize = 48;   // 24pt — twice body size, standard for published chapter headings

  // Exact 14.4pt line spacing, no extra space before/after paragraphs
  const bodySpacing = { line: 288, lineRule: LineRuleType.EXACT, before: 0, after: 0 };

  function bodyPara(runs: Run[], indent = true, afterSceneBreak = false): Paragraph {
    return new Paragraph({
      children: runs.map(r => new TextRun({
        text: r.text, font: bodyFont, size: bodySize,
        bold: r.bold || undefined,
        italics: r.italic || undefined,
        underline: r.underline ? {} : undefined,
      })),
      spacing: bodySpacing,
      indent: (indent && !afterSceneBreak) ? { firstLine: twip(0.3) } : { firstLine: 0 },
      alignment: AlignmentType.JUSTIFIED,
      widowControl: true,
      contextualSpacing: false,
      suppressAutoHyphens: true,
    });
  }

  function blankLine(): Paragraph {
    return new Paragraph({
      children: [new TextRun({ text: "", font: bodyFont, size: bodySize })],
      spacing: bodySpacing,
      contextualSpacing: false,
    });
  }

  function sceneBreakPara(): Paragraph {
    return new Paragraph({
      children: [new TextRun({ text: "* * *", font: bodyFont, size: bodySize })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 288, after: 288, line: 288, lineRule: LineRuleType.EXACT },
      contextualSpacing: false,
    });
  }

  // ── Front matter ──────────────────────────────────────────────────────────
  const frontMatterChildren: Paragraph[] = [];

  // Title page
  frontMatterChildren.push(
    new Paragraph({ children: [], spacing: { before: 0, after: twip(2), line: 288, lineRule: LineRuleType.EXACT }, contextualSpacing: false }),
    new Paragraph({
      children: [new TextRun({ text: data.title, font: bodyFont, size: 56, bold: true })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: twip(0.2) },
      contextualSpacing: false,
    }),
  );
  if (data.subtitle) {
    frontMatterChildren.push(new Paragraph({
      children: [new TextRun({ text: data.subtitle, font: bodyFont, size: 36 })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: twip(0.3) },
      contextualSpacing: false,
    }));
  }
  frontMatterChildren.push(
    new Paragraph({
      children: [new TextRun({ text: data.author, font: bodyFont, size: 28 })],
      alignment: AlignmentType.CENTER,
      spacing: { before: twip(0.5), after: 0 },
      contextualSpacing: false,
    }),
    new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } }),
  );

  // Copyright page
  const year = new Date().getFullYear();
  frontMatterChildren.push(
    new Paragraph({ children: [], spacing: { before: 0, after: twip(4), line: 288, lineRule: LineRuleType.EXACT }, contextualSpacing: false }),
    new Paragraph({
      children: [new TextRun({ text: `Copyright \u00a9 ${year} ${data.author}`, font: bodyFont, size: bodySize })],
      alignment: AlignmentType.CENTER,
      spacing: { ...bodySpacing },
      contextualSpacing: false,
    }),
    new Paragraph({
      children: [new TextRun({ text: "All rights reserved.", font: bodyFont, size: bodySize })],
      alignment: AlignmentType.CENTER,
      spacing: { ...bodySpacing },
      contextualSpacing: false,
    }),
    blankLine(),
    new Paragraph({
      children: [new TextRun({
        text: "No part of this publication may be reproduced, distributed, or transmitted in any form or by any means, including photocopying, recording, or other electronic or mechanical methods, without the prior written permission of the author, except in the case of brief quotations embodied in critical reviews and certain other noncommercial uses permitted by copyright law.",
        font: bodyFont, size: bodySize - 2,
      })],
      alignment: AlignmentType.JUSTIFIED,
      spacing: { ...bodySpacing },
      contextualSpacing: false,
    }),
    blankLine(),
    new Paragraph({
      children: [new TextRun({ text: "Printed in the United States of America", font: bodyFont, size: bodySize - 2 })],
      alignment: AlignmentType.CENTER,
      spacing: { ...bodySpacing },
      contextualSpacing: false,
    }),
    new Paragraph({
      children: [new TextRun({ text: "First Edition", font: bodyFont, size: bodySize - 2 })],
      alignment: AlignmentType.CENTER,
      spacing: { ...bodySpacing },
      contextualSpacing: false,
    }),
    new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } }),
  );

  // Dedication (optional)
  if (data.dedication) {
    frontMatterChildren.push(
      new Paragraph({ children: [], spacing: { before: 0, after: twip(2.5), line: 288, lineRule: LineRuleType.EXACT }, contextualSpacing: false }),
      new Paragraph({
        children: [new TextRun({ text: data.dedication, font: bodyFont, size: bodySize, italics: true })],
        alignment: AlignmentType.CENTER,
        spacing: { ...bodySpacing },
        contextualSpacing: false,
      }),
      new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } }),
    );
  }

  // Epigraph (optional)
  if (data.epigraph) {
    frontMatterChildren.push(
      new Paragraph({ children: [], spacing: { before: 0, after: twip(2.5), line: 288, lineRule: LineRuleType.EXACT }, contextualSpacing: false }),
      new Paragraph({
        children: [new TextRun({ text: `\u201c${data.epigraph}\u201d`, font: bodyFont, size: bodySize, italics: true })],
        alignment: AlignmentType.RIGHT,
        indent: { left: twip(1.5) },
        spacing: { ...bodySpacing },
        contextualSpacing: false,
      }),
    );
    if (data.epigraph_attribution) {
      frontMatterChildren.push(new Paragraph({
        children: [new TextRun({ text: `\u2014 ${data.epigraph_attribution}`, font: bodyFont, size: bodySize - 2 })],
        alignment: AlignmentType.RIGHT,
        indent: { left: twip(1.5) },
        spacing: { ...bodySpacing, before: twip(0.1) },
        contextualSpacing: false,
      }));
    }
    frontMatterChildren.push(
      new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } }),
    );
  }

  // ── Body (chapters) ───────────────────────────────────────────────────────
  // Each chapter is its own section so that:
  //  - differentFirstPage suppresses the running header/footer on the opening page
  //  - page numbering continues uninterrupted (no pageNumberStart reset mid-body)
  // The first body section also resets page numbers to 1.

  const bodySections: Array<{
    properties: object;
    headers: object;
    footers: object;
    children: Paragraph[];
  }> = [];

  const pageSize = { width: twip(trim.width), height: twip(trim.height), orientation: PageOrientation.PORTRAIT };
  const pageMargin = {
    top: marginTop, bottom: marginBottom,
    left: marginInner,
    right: marginOuter,
    gutter: 0,
    header: headerDist,
    footer: footerDist,
  };

  // Running headers: book title on recto (odd), author on verso (even)
  const oddHeader = new Header({
    children: [new Paragraph({
      children: [new TextRun({ text: data.title.toUpperCase(), font: bodyFont, size: 18 })],
      alignment: AlignmentType.CENTER,
    })],
  });
  const evenHeader = new Header({
    children: [new Paragraph({
      children: [new TextRun({ text: data.author.toUpperCase(), font: bodyFont, size: 18 })],
      alignment: AlignmentType.CENTER,
    })],
  });
  // Blank header for chapter-opening pages (differentFirstPage)
  const blankHeader = new Header({ children: [new Paragraph({ children: [] })] });

  // Footer with page number (centered, 9pt)
  const makeFooter = () => new Footer({
    children: [new Paragraph({
      children: [new TextRun({ children: [PageNumber.CURRENT], font: bodyFont, size: 18 })],
      alignment: AlignmentType.CENTER,
    })],
  });
  // Blank footer — used on chapter-opening pages (no page number shown)
  const blankFooter = new Footer({ children: [new Paragraph({ children: [] })] });

  for (let ci = 0; ci < data.chapters.length; ci++) {
    const chapter = data.chapters[ci];
    const chapterChildren: Paragraph[] = [];

    const chapterWord = chapterNumberWord(chapter.number ?? (ci + 1));

    // Drop spacer — places heading ~2.5" from page top (1/4–1/3 down a 9" page).
    // space-after is used because space-before is suppressed at top of a section.
    chapterChildren.push(
      new Paragraph({ children: [], spacing: { before: 0, after: twip(1.5), line: 288, lineRule: LineRuleType.EXACT }, contextualSpacing: false }),
    );

    // "CHAPTER" descriptor — small tracked caps above the number
    chapterChildren.push(new Paragraph({
      children: [new TextRun({ text: "CHAPTER", font: bodyFont, size: 20, characterSpacing: 80 })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: twip(0.06), line: 240, lineRule: LineRuleType.EXACT },
      contextualSpacing: false,
      keepNext: true,
    }));

    // Chapter number in display size
    chapterChildren.push(new Paragraph({
      children: [new TextRun({ text: chapterWord, font: bodyFont, size: headingSize, bold: true })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: chapter.title ? twip(0.12) : twip(0.5) },
      contextualSpacing: false,
      keepNext: !!chapter.title,
    }));

    if (chapter.title) {
      chapterChildren.push(new Paragraph({
        children: [new TextRun({ text: chapter.title, font: bodyFont, size: 28, italics: true })],
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: twip(0.5) },
        contextualSpacing: false,
        keepNext: true,
      }));
    }

    const sceneBreakSet = new Set(chapter.scene_breaks ?? []);

    chapter.paragraphs.forEach((runs, i) => {
      const isAfterSceneBreak = sceneBreakSet.has(i);
      if (isAfterSceneBreak) {
        chapterChildren.push(sceneBreakPara());
      }
      const useIndent = i !== 0 && !isAfterSceneBreak;
      chapterChildren.push(bodyPara(runs, useIndent));
    });

    const sectionProps: Record<string, unknown> = {
      page: {
        size: pageSize,
        margin: pageMargin,
        // Only the first body chapter restarts page numbering at 1
        ...(ci === 0 ? { pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } : {}),
      },
      type: SectionType.ODD_PAGE,
      titlePage: true,
    };

    bodySections.push({
      properties: sectionProps,
      headers: {
        default: oddHeader,
        even: evenHeader,
        first: blankHeader,
      },
      footers: {
        default: makeFooter(),
        even: makeFooter(),
        first: blankFooter,
      },
      children: chapterChildren,
    });
  }

  // Front matter section — no page numbers on any front matter page
  const doc = new Document({
    creator: data.author,
    title: data.title,
    description: `KDP-formatted manuscript — ${trimKey} trim`,
    evenAndOddHeaderAndFooters: true,
    settings: {
      mirrorMargins: true,
    },
    sections: [
      // Front matter — blank headers/footers on all pages, no page numbers
      {
        properties: {
          page: { size: pageSize, margin: pageMargin },
          type: SectionType.NEXT_PAGE,
        },
        headers: { default: blankHeader, even: blankHeader, first: blankHeader },
        footers: { default: blankFooter, even: blankFooter, first: blankFooter },
        children: frontMatterChildren,
      },
      // Body chapters (each chapter is its own section for correct first-page behavior)
      ...bodySections,
    ],
  });

  return doc;
}

// ─── Fallback parser ─────────────────────────────────────────────────────────

function buildFallbackStructure(sub: Record<string, string>, manuscriptText?: string, docParas?: DocPara[] | null) {
  const text = manuscriptText ?? sub.file_content ?? "";

  // Match "Chapter 1", "Chapter One", "Chapter 1: Title", "CHAPTER ONE — Title", etc.
  const chapterRegex = /^(chapter\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|thirty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)\b.*)/i;

  const chapters: Array<{ number: number; title: string; paragraphs: Run[][]; scene_breaks: number[] }> = [];
  let currentParas: Run[][] = [];
  let chapterNum = 0;

  const rawParas = text.split(/\n{2,}/).map((p: string) => p.replace(/\n/g, " ").trim()).filter(Boolean);

  // Build parallel run arrays — DOCX gets formatted runs, TXT gets plain single-run paragraphs
  const paraRuns: Run[][] = rawParas.map((para, i) => {
    if (docParas?.[i]?.runs.length) {
      return docParas[i].runs.map(r => ({ ...r, text: applyTypography(r.text) }));
    }
    return [{ text: applyTypography(para), bold: false, italic: false, underline: false }];
  });

  for (let i = 0; i < rawParas.length; i++) {
    const para = rawParas[i];
    const runs = paraRuns[i];
    const match = chapterRegex.exec(para);
    if (match) {
      const rawNum = match[2].toLowerCase();
      const parsedNum = /^\d+$/.test(rawNum) ? parseInt(rawNum, 10) : (WORD_NUMBERS[rawNum] ?? ++chapterNum);

      // Strip "Chapter [number]" using the exact captured token so that dot-leaders
      // immediately following the number (e.g. "Chapter One......1") are not consumed
      // by a greedy \S+ and left invisible in `rest`.
      const numEscaped = rawNum.replace(/-/g, "[\\s\\-]");
      const afterNum = para.replace(new RegExp(`^chapter\\s+${numEscaped}`, "i"), "");
      const rest = afterNum.replace(/^[\s:—\-–.]+/, "").replace(/[.\s]+$/, "").trim();

      // TOC entry: rest is a 1-3 digit page number (dot-leader or bare).
      // 4+ digit values (years, etc.) and word subtitles are real chapter titles.
      const isTocEntry = /^\d{1,3}$/.test(rest);
      if (!isTocEntry) {
        if (chapters.length > 0) {
          chapters[chapters.length - 1].paragraphs = currentParas;
        }
        chapterNum = parsedNum;
        let chapterTitle = rest;
        // If no inline subtitle, peek at the next paragraph. A short line with no
        // sentence-ending punctuation is a subtitle, not the first body paragraph.
        if (!chapterTitle) {
          const nextPara = rawParas[i + 1] ?? "";
          const nextWords = nextPara.trim().split(/\s+/);
          if (
            nextPara &&
            nextWords.length <= 8 &&
            !/[.!?]$/.test(nextPara.trim()) &&
            !chapterRegex.test(nextPara)
          ) {
            chapterTitle = nextPara.trim();
            i++; // consume the subtitle so it doesn't also appear as body text
          }
        }
        chapters.push({ number: chapterNum, title: chapterTitle, paragraphs: [], scene_breaks: [] });
        currentParas = [];
      }
    } else {
      // Scene break detection: lines that are only symbols/whitespace
      const isSceneBreak = /^[\s*#\-_~=•·]+$/.test(para);
      if (isSceneBreak && currentParas.length > 0) {
        // Record scene break position as the index of the NEXT paragraph
        const nextIdx = currentParas.length;
        if (chapters.length > 0) {
          chapters[chapters.length - 1].scene_breaks.push(nextIdx);
        }
      } else if (!isSceneBreak) {
        currentParas.push(runs);
      }
    }
  }

  if (chapters.length === 0) {
    chapters.push({ number: 1, title: "", paragraphs: paraRuns, scene_breaks: [] });
  } else {
    chapters[chapters.length - 1].paragraphs = currentParas;
  }

  // The body starts at the first chapter with ≥2 paragraphs of real content.
  // Any chapter whose sole occurrence precedes that index is a phantom TOC entry
  // (0p or 1p stubs that were never opened in the body), regardless of paragraph count.
  const bodyStartIdx = chapters.findIndex(c => c.paragraphs.length >= 2);
  const lastOccIdx = new Map<number, number>();
  for (let i = 0; i < chapters.length; i++) lastOccIdx.set(chapters[i].number, i);
  const dedupedChapters = chapters
    .filter((_, i) => lastOccIdx.get(chapters[i].number) === i)
    .filter(c => bodyStartIdx === -1 || lastOccIdx.get(c.number)! >= bodyStartIdx)
    .sort((a, b) => a.number - b.number);

  // Show last 30 rawParas so we can see exactly what the document contains after
  // the final chapter heading — helps diagnose missing chapters 11-23.
  const tail30 = rawParas.slice(-30).map((p, i) => `[${rawParas.length - 30 + i}] ${p.slice(0, 120)}`).join("\n");

  const chapterDiagnostic = [
    `[PARAS TOTAL] ${rawParas.length}`,
    `[CHAPTERS RAW] total=${chapters.length}: ` + chapters.map(c => `ch${c.number}:${c.paragraphs.length}p`).join(", "),
    `[CHAPTERS DEDUP] total=${dedupedChapters.length}: ` + dedupedChapters.map(c => `ch${c.number}:${c.paragraphs.length}p`).join(", "),
    `[TAIL-30]\n${tail30}`,
  ].join("\n");

  return {
    title: sub.book_title ?? "Untitled",
    subtitle: "",
    author: sub.author_name ?? "Author",
    dedication: "",
    epigraph: "",
    epigraph_attribution: "",
    has_toc: false,
    chapters: dedupedChapters.length > 0 ? dedupedChapters : chapters,
    chapter_diagnostic: chapterDiagnostic,
    formatting_changes: [
      "Applied Garamond 12pt font throughout",
      "Set 0.3\" first-line paragraph indent",
      "Applied exact 14.4pt line spacing",
      "Standardized all chapter headings: Chapter [Word] format, centered and bold",
      "Every chapter starts on a new right-hand (odd-numbered) page",
      "Page numbers begin on Chapter 1 — front matter has no page numbers",
      "Alternating running headers: book title on recto (odd), author name on verso (even)",
      "Chapter-opening pages have no header or page number",
      "Set KDP-compliant mirror margins with gutter for selected trim size",
      "Added title page and copyright page",
      "Applied text cleanup pass to fix joined words and punctuation",
    ],
  };
}

// ─── Summary builder ─────────────────────────────────────────────────────────

function buildSummary(
  data: ReturnType<typeof buildFallbackStructure>,
  trimKey: string,
  wordCount: number,
  estimatedPages: number,
): string {
  return `Your manuscript "${data.title}" has been formatted for KDP print publishing.

Trim size: ${trimKey} inches
Word count: ${wordCount.toLocaleString()} words
Estimated pages: ~${estimatedPages} pages
Chapters found: ${data.chapters.length}

Your document includes:
- Title page with your name and title
- Copyright page
${data.dedication ? "- Dedication page\n" : ""}- All ${data.chapters.length} chapter(s), each starting on a new page
- Consistent chapter headings (Chapter [Word] format)
- Page numbers starting on Chapter 1 (front matter suppressed)
- Alternating running headers (book title / author name)`;
}

// ─── Completion email ─────────────────────────────────────────────────────────

async function sendCompletionEmail(sub: Record<string, string>, submissionId: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (!resendKey || !sub.email) return;

  const siteUrl = Deno.env.get("SITE_URL") ?? "https://kdpnow.app";
  const downloadUrl = `${siteUrl}/status/${submissionId}`;

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f5f4f0;font-family:'Georgia',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f4f0;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr><td style="background:#1a1a1a;padding:28px 40px;">
          <p style="margin:0;color:#c9a84c;font-size:13px;letter-spacing:0.12em;text-transform:uppercase;">KDP Now by Grandma Mac</p>
        </td></tr>
        <tr><td style="padding:40px;">
          <h1 style="margin:0 0 8px;font-size:26px;color:#1a1a1a;font-weight:normal;">Your manuscript is ready!</h1>
          <p style="margin:0 0 24px;font-size:15px;color:#666;line-height:1.6;">
            Hi ${sub.author_name}, your KDP-formatted manuscript for <strong style="color:#1a1a1a;">${sub.book_title}</strong> has been processed and is ready to download.
          </p>
          <table cellpadding="0" cellspacing="0" style="margin:0 0 32px;">
            <tr><td style="background:#c9a84c;border-radius:6px;">
              <a href="${downloadUrl}" style="display:inline-block;padding:14px 32px;color:#1a1a1a;font-size:15px;font-weight:bold;text-decoration:none;letter-spacing:0.02em;">Download Your File</a>
            </td></tr>
          </table>
          <p style="margin:0 0 8px;font-size:13px;color:#888;line-height:1.6;">
            Or copy this link into your browser:
          </p>
          <p style="margin:0 0 32px;font-size:13px;color:#555;word-break:break-all;">
            <a href="${downloadUrl}" style="color:#555;">${downloadUrl}</a>
          </p>
          <hr style="border:none;border-top:1px solid #eee;margin:0 0 24px;">
          <p style="margin:0;font-size:13px;color:#aaa;line-height:1.6;">
            Your download link is permanent — bookmark it so you can return any time.<br>
            Questions? Reply to this email.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "KDP Now <onboarding@resend.dev>",
        to: [sub.email],
        subject: `Your formatted manuscript is ready — ${sub.book_title}`,
        html,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("Resend error:", body);
    }
  } catch (err) {
    console.error("sendCompletionEmail failed:", err);
  }
}

// ─── Mark failed ─────────────────────────────────────────────────────────────

async function markFailed(supabaseUrl: string, supabaseKey: string, id: string) {
  await fetch(`${supabaseUrl}/rest/v1/submissions?id=eq.${id}`, {
    method: "PATCH",
    headers: {
      "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}`,
      "Content-Type": "application/json", "Prefer": "return=minimal",
    },
    body: JSON.stringify({ status: "failed" }),
  });
}
