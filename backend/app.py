# -*- coding: utf-8 -*-
"""
KDP Now — Python formatting backend (Flask).

Endpoints:
  GET  /              → redirect to /test
  GET  /test          → browser-based test form for print formatting
  GET  /epub-test     → browser-based test form for EPUB conversion
  GET  /health        → {"status": "ok"}
  POST /api/v1/format            → DOCX upload → formatted KDP print DOCX
  POST /api/v1/format-submission → {submission_id} → Supabase read/write
  POST /api/v1/convert-epub      → DOCX upload → Kindle-ready EPUB
"""

import base64
import io
import os
import re
from datetime import datetime, timezone

import requests as http
from dotenv import load_dotenv
from flask import Flask, jsonify, redirect, request, send_file
from flask_cors import CORS

from formatter import format_manuscript, format_manuscript_full
from epub_converter import convert_to_epub_full

load_dotenv()   # reads backend/.env if present

app = Flask(__name__)
CORS(app)       # allow all origins for local dev; tighten in production

MAX_UPLOAD_BYTES = 20 * 1024 * 1024   # 20 MB


# ─── Test form ────────────────────────────────────────────────────────────────

_TEST_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>KDP Formatter — Local Test</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { font-family: Georgia, serif; max-width: 600px; margin: 60px auto; padding: 0 24px; color: #1a1a1a; }
    h1 { font-size: 22px; margin-bottom: 4px; }
    p.sub { color: #666; font-size: 14px; margin-top: 0; }
    label { display: block; margin: 18px 0 4px; font-size: 13px; font-weight: bold; letter-spacing: .03em; }
    input[type=text], select {
      width: 100%; padding: 9px 10px; font-size: 14px;
      border: 1px solid #ccc; border-radius: 5px; font-family: inherit;
    }
    input[type=file] { font-size: 14px; }
    button {
      margin-top: 28px; padding: 12px 32px; background: #c9a84c; color: #1a1a1a;
      border: none; border-radius: 6px; font-size: 15px; font-weight: bold;
      cursor: pointer; font-family: inherit;
    }
    button:disabled { opacity: .5; cursor: default; }
    #status { margin-top: 18px; font-size: 14px; color: #555; min-height: 20px; }
    .err { color: #c00; }
    .ok  { color: #080; }
  </style>
</head>
<body>
  <h1>KDP Formatter — Local Test</h1>
  <p class="sub">
    Upload any DOCX manuscript and receive a KDP-spec formatted copy.
    No Stripe or Supabase required.
  </p>

  <form id="form">
    <label>DOCX File <span style="color:#c00">*</span></label>
    <input type="file" name="file" accept=".docx" required>

    <label>Author Name <span style="color:#c00">*</span></label>
    <input type="text" name="author_name" placeholder="As it appears on the cover" required>

    <label>Book Title <span style="color:#c00">*</span></label>
    <input type="text" name="book_title" placeholder="Full title" required>

    <label>Trim Size</label>
    <select name="trim_size">
      <option value="6x9">6 &times; 9 in (most popular)</option>
      <option value="5x8">5 &times; 8 in</option>
      <option value="5.5x8.5">5.5 &times; 8.5 in</option>
      <option value="6.14x9.21">6.14 &times; 9.21 in</option>
    </select>

    <label>Formatting Style</label>
    <select name="style">
      <option value="1">Style 1 — Traditional Novel (justified, first-line indent)</option>
      <option value="2">Style 2 — Modern Indie (left-aligned, blank line between paragraphs)</option>
    </select>

    <label>Dedication <span style="color:#999">(optional)</span></label>
    <input type="text" name="dedication" placeholder="For everyone who believed…">

    <button type="submit" id="btn">Format Manuscript</button>
  </form>

  <div id="status"></div>

  <script>
    const form   = document.getElementById('form');
    const btn    = document.getElementById('btn');
    const status = document.getElementById('status');

    form.addEventListener('submit', async e => {
      e.preventDefault();
      btn.disabled  = true;
      btn.textContent = 'Formatting…';
      status.innerHTML = 'Processing — this takes a few seconds…';

      const fd = new FormData(form);
      try {
        const res = await fetch('/api/v1/format', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          status.innerHTML = '<span class="err">Error: ' + (err.error || 'HTTP ' + res.status) + '</span>';
          return;
        }
        const blob = await res.blob();
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        const cd   = res.headers.get('Content-Disposition') || '';
        const m    = cd.match(/filename="([^"]+)"/);
        a.download = m ? m[1] : 'formatted.docx';
        a.click();
        URL.revokeObjectURL(url);
        status.innerHTML = '<span class="ok">&#10003; Download started!</span>';
      } catch (err) {
        status.innerHTML = '<span class="err">Error: ' + err.message + '</span>';
      } finally {
        btn.disabled    = false;
        btn.textContent = 'Format Manuscript';
      }
    });
  </script>
</body>
</html>"""


@app.get("/")
def root():
    return redirect("/test")


@app.get("/test")
def test_page():
    return _TEST_HTML, 200, {"Content-Type": "text/html; charset=utf-8"}


_EPUB_TEST_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>KDP EPUB Converter — Local Test</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { font-family: Georgia, serif; max-width: 620px; margin: 60px auto; padding: 0 24px; color: #1a1a1a; }
    h1 { font-size: 22px; margin-bottom: 4px; }
    p.sub { color: #666; font-size: 14px; margin-top: 0; }
    label { display: block; margin: 16px 0 4px; font-size: 13px; font-weight: bold; letter-spacing: .03em; }
    input[type=text], input[type=email], select, textarea {
      width: 100%; padding: 9px 10px; font-size: 14px;
      border: 1px solid #ccc; border-radius: 5px; font-family: inherit;
    }
    textarea { resize: vertical; }
    input[type=file] { font-size: 14px; }
    button {
      margin-top: 28px; padding: 12px 32px; background: #c9a84c; color: #1a1a1a;
      border: none; border-radius: 6px; font-size: 15px; font-weight: bold;
      cursor: pointer; font-family: inherit;
    }
    button:disabled { opacity: .5; cursor: default; }
    #status { margin-top: 18px; font-size: 14px; color: #555; min-height: 20px; }
    .err { color: #c00; } .ok { color: #080; }
    .section-title { font-size: 12px; text-transform: uppercase; letter-spacing: .08em;
      color: #888; margin: 28px 0 0; border-top: 1px solid #eee; padding-top: 16px; }
    .optional { color: #999; font-weight: normal; }
  </style>
</head>
<body>
  <h1>KDP EPUB Converter — Local Test</h1>
  <p class="sub">Upload a DOCX manuscript and download a Kindle-ready .epub file.
    No Stripe or Supabase required.</p>

  <form id="form" enctype="multipart/form-data">
    <p class="section-title">Manuscript File</p>
    <label>DOCX File <span style="color:#c00">*</span></label>
    <input type="file" name="file" accept=".docx" required>

    <p class="section-title">Book Details</p>
    <label>Author Name <span style="color:#c00">*</span></label>
    <input type="text" name="author_name" placeholder="As it appears on the cover" required>

    <label>Book Title <span style="color:#c00">*</span></label>
    <input type="text" name="book_title" placeholder="Full title" required>

    <label>Publisher <span class="optional">(optional)</span></label>
    <input type="text" name="publisher" placeholder="Independent">

    <label>Language <span class="optional">(optional)</span></label>
    <input type="text" name="language" placeholder="en" value="en">

    <label>ISBN <span class="optional">(optional)</span></label>
    <input type="text" name="isbn" placeholder="978-0-000-00000-0">

    <label>Description <span class="optional">(optional)</span></label>
    <textarea name="description" rows="3" placeholder="A short blurb for the ebook metadata…"></textarea>

    <label>Dedication <span class="optional">(optional)</span></label>
    <input type="text" name="dedication" placeholder="For everyone who believed…">

    <p class="section-title">Formatting Style</p>
    <label>Paragraph Style</label>
    <select name="style">
      <option value="1">Style 1 — Traditional Novel (justified, first-line indent)</option>
      <option value="2">Style 2 — Modern Indie (left-aligned, blank line between paragraphs)</option>
    </select>

    <p class="section-title">Cover Image <span class="optional">(optional)</span></p>
    <label>Cover Image (JPG or PNG)</label>
    <input type="file" name="cover" accept=".jpg,.jpeg,.png">

    <button type="submit" id="btn">Convert to EPUB</button>
  </form>

  <div id="status"></div>

  <script>
    const form   = document.getElementById('form');
    const btn    = document.getElementById('btn');
    const status = document.getElementById('status');

    form.addEventListener('submit', async e => {
      e.preventDefault();
      btn.disabled    = true;
      btn.textContent = 'Converting…';
      status.innerHTML = 'Processing — this may take a few seconds…';

      const fd = new FormData(form);
      try {
        const res = await fetch('/api/v1/convert-epub', { method: 'POST', body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          status.innerHTML = '<span class="err">Error: ' + (err.error || 'HTTP ' + res.status) + '</span>';
          return;
        }
        const blob = await res.blob();
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        const cd   = res.headers.get('Content-Disposition') || '';
        const m    = cd.match(/filename="([^"]+)"/);
        a.download = m ? m[1] : 'manuscript.epub';
        a.click();
        URL.revokeObjectURL(url);
        status.innerHTML = '<span class="ok">&#10003; Download started!</span>';
      } catch (err) {
        status.innerHTML = '<span class="err">Error: ' + err.message + '</span>';
      } finally {
        btn.disabled    = false;
        btn.textContent = 'Convert to EPUB';
      }
    });
  </script>
</body>
</html>"""


@app.get("/epub-test")
def epub_test_page():
    return _EPUB_TEST_HTML, 200, {"Content-Type": "text/html; charset=utf-8"}


# ─── Health ───────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return jsonify({"status": "ok"})


# ─── Direct file upload → formatted DOCX download ─────────────────────────────

@app.post("/api/v1/format")
def format_endpoint():
    if "file" not in request.files:
        return jsonify({"error": "Missing 'file' field"}), 400

    upload   = request.files["file"]
    filename = upload.filename or ""
    if not filename.lower().endswith(".docx"):
        return jsonify({"error": "Only .docx files are accepted"}), 400

    file_bytes = upload.read()
    if not file_bytes:
        return jsonify({"error": "Uploaded file is empty"}), 400
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        return jsonify({"error": f"File exceeds {MAX_UPLOAD_BYTES // 1_048_576} MB limit"}), 413

    author_name = (request.form.get("author_name") or "").strip()
    book_title  = (request.form.get("book_title")  or "").strip()
    if not author_name:
        return jsonify({"error": "Missing 'author_name'"}), 400
    if not book_title:
        return jsonify({"error": "Missing 'book_title'"}), 400

    trim_size  = (request.form.get("trim_size")  or "6x9").strip()
    dedication = (request.form.get("dedication") or "").strip()
    style      = (request.form.get("style")      or "1").strip()

    valid_trims = {"5x8", "5.5x8.5", "6x9", "6.14x9.21"}
    if trim_size not in valid_trims:
        return jsonify({"error": f"trim_size must be one of {sorted(valid_trims)}"}), 400
    if style not in {"1", "2"}:
        style = "1"

    try:
        docx_bytes = format_manuscript(
            file_bytes=file_bytes,
            author_name=author_name,
            book_title=book_title,
            trim_size=trim_size,
            dedication=dedication,
            style=style,
        )
    except Exception as exc:
        app.logger.exception("format_manuscript failed")
        return jsonify({"error": "Formatting failed", "detail": str(exc)}), 500

    safe = re.sub(r"[^\w\s\-]", "", book_title).strip().replace(" ", "_")[:60]
    out_name = f"{safe}_KDP.docx" if safe else "manuscript_KDP.docx"

    return send_file(
        io.BytesIO(docx_bytes),
        mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        as_attachment=True,
        download_name=out_name,
    )


# ─── Supabase-integrated endpoint: format by submission_id ────────────────────

@app.post("/api/v1/format-submission")
def format_submission():
    """
    Called by PaymentSuccessPage (dev mode) with {"submission_id": "uuid"}.
    Reads the submission from Supabase, formats it, writes the result back,
    and sets status=completed.  Requires SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
    in backend/.env.
    """
    supabase_url = os.environ.get("SUPABASE_URL")
    service_key  = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

    if not supabase_url or not service_key:
        return jsonify({
            "error": "Backend not configured for Supabase integration. "
                     "Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to backend/.env"
        }), 503

    data = request.get_json(silent=True) or {}
    submission_id = (data.get("submission_id") or "").strip()
    if not submission_id:
        return jsonify({"error": "Missing submission_id"}), 400

    auth_headers = {
        "apikey":        service_key,
        "Authorization": f"Bearer {service_key}",
    }

    # 1. Fetch submission row
    try:
        resp = http.get(
            f"{supabase_url}/rest/v1/submissions?id=eq.{submission_id}&select=*",
            headers=auth_headers,
            timeout=15,
        )
        resp.raise_for_status()
        rows = resp.json()
    except Exception as exc:
        app.logger.exception("Supabase fetch failed")
        return jsonify({"error": "Could not fetch submission", "detail": str(exc)}), 502

    if not rows:
        return jsonify({"error": "Submission not found"}), 404

    sub = rows[0]
    file_name    = (sub.get("file_name") or "").lower()
    file_content = sub.get("file_content") or ""
    author_name  = sub.get("author_name") or "Author"
    book_title   = sub.get("book_title")  or "Untitled"
    trim_size    = sub.get("trim_size")   or "6x9"
    style        = sub.get("style")       or "1"
    if style not in {"1", "2"}:
        style = "1"

    # 2. Decode file content
    try:
        if file_name.endswith(".docx"):
            file_bytes = base64.b64decode(file_content)
            result = format_manuscript_full(
                file_bytes=file_bytes,
                author_name=author_name,
                book_title=book_title,
                trim_size=trim_size,
                style=style,
            )
        else:
            # Plain text: try base64 decode, fall back to raw string
            try:
                text = base64.b64decode(file_content).decode("utf-8", errors="replace")
            except Exception:
                text = file_content
            from formatter import _build_from_text
            result = _build_from_text(
                text=text,
                author_name=author_name,
                book_title=book_title,
                trim_size=trim_size,
                dedication="",
                style=style,
            )
    except Exception as exc:
        app.logger.exception("Formatting failed")
        _mark_failed(supabase_url, auth_headers, submission_id)
        return jsonify({"error": "Formatting failed", "detail": str(exc)}), 500

    # 3. Encode result as base64
    result_b64 = base64.b64encode(result["docx_bytes"]).decode()

    # 4. Write result back to Supabase
    patch_body = {
        "status":            "completed",
        "processed_at":      datetime.now(timezone.utc).isoformat(),
        "word_count":        result["word_count"],
        "estimated_pages":   result["estimated_pages"],
        "result_docx_base64": result_b64,
        "result_summary":    result["summary"],
        "result_changes":    result["changes"],
    }
    try:
        patch = http.patch(
            f"{supabase_url}/rest/v1/submissions?id=eq.{submission_id}",
            headers={**auth_headers, "Content-Type": "application/json", "Prefer": "return=minimal"},
            json=patch_body,
            timeout=20,
        )
        patch.raise_for_status()
    except Exception as exc:
        app.logger.exception("Supabase write failed")
        return jsonify({"error": "Could not save result", "detail": str(exc)}), 502

    return jsonify({
        "success":        True,
        "word_count":     result["word_count"],
        "estimated_pages": result["estimated_pages"],
        "chapter_count":  result["chapter_count"],
    })


# ─── EPUB conversion: direct file upload ─────────────────────────────────────

@app.post("/api/v1/convert-epub")
def convert_epub_endpoint():
    if "file" not in request.files:
        return jsonify({"error": "Missing 'file' field"}), 400

    upload   = request.files["file"]
    filename = upload.filename or ""
    if not filename.lower().endswith(".docx"):
        return jsonify({"error": "Only .docx files are accepted"}), 400

    file_bytes = upload.read()
    if not file_bytes:
        return jsonify({"error": "Uploaded file is empty"}), 400
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        return jsonify({"error": f"File exceeds {MAX_UPLOAD_BYTES // 1_048_576} MB limit"}), 413

    author_name = (request.form.get("author_name") or "").strip()
    book_title  = (request.form.get("book_title")  or "").strip()
    if not author_name:
        return jsonify({"error": "Missing 'author_name'"}), 400
    if not book_title:
        return jsonify({"error": "Missing 'book_title'"}), 400

    publisher   = (request.form.get("publisher")   or "Independent").strip()
    language    = (request.form.get("language")    or "en").strip()
    description = (request.form.get("description") or "").strip()
    isbn        = (request.form.get("isbn")        or "").strip()
    dedication  = (request.form.get("dedication")  or "").strip()
    style       = (request.form.get("style")       or "1").strip()
    if style not in {"1", "2"}:
        style = "1"

    # Optional cover image
    cover_bytes      = None
    cover_media_type = "image/jpeg"
    if "cover" in request.files:
        cover_file = request.files["cover"]
        if cover_file and cover_file.filename:
            cover_ext = (cover_file.filename or "").rsplit(".", 1)[-1].lower()
            if cover_ext in ("jpg", "jpeg", "png"):
                cover_bytes      = cover_file.read() or None
                cover_media_type = "image/png" if cover_ext == "png" else "image/jpeg"

    try:
        result = convert_to_epub_full(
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
        )
    except Exception as exc:
        app.logger.exception("convert_to_epub_full failed")
        return jsonify({"error": "EPUB conversion failed", "detail": str(exc)}), 500

    safe     = re.sub(r"[^\w\s\-]", "", book_title).strip().replace(" ", "_")[:60]
    out_name = f"{safe}_Kindle.epub" if safe else "manuscript_Kindle.epub"

    return send_file(
        io.BytesIO(result["epub_bytes"]),
        mimetype="application/epub+zip",
        as_attachment=True,
        download_name=out_name,
    )


def _mark_failed(supabase_url: str, headers: dict, submission_id: str) -> None:
    try:
        http.patch(
            f"{supabase_url}/rest/v1/submissions?id=eq.{submission_id}",
            headers={**headers, "Content-Type": "application/json", "Prefer": "return=minimal"},
            json={"status": "failed"},
            timeout=10,
        )
    except Exception:
        pass


# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    port  = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
