# KDP Now — Python Backend Integration Guide

## What this service does

POST a DOCX manuscript + metadata → receive a KDP-spec formatted DOCX back.

Formatting applied (Phase 1):
- 6 × 9 trim (or chosen size), mirrored margins, dynamic gutter by page count
- Garamond 12 pt, justified, exact 14.4 pt line spacing
- First-line indent 0.5" (except first ¶ of each chapter and first ¶ after scene break)
- Front matter: half-title → blank → title page → copyright → optional dedication
- Chapters each start on an odd (right-facing) page via ODD_PAGE section breaks
- Running headers: Book Title (recto/odd), Author Name (verso/even); blank on chapter openers
- Arabic page numbers start at Chapter 1; front matter has no page numbers
- Scene breaks (`* * *`) preserved, centered, with breathing room

---

## API reference

### `POST /api/v1/format`

**Content-Type:** `multipart/form-data`

| Field | Required | Description |
|---|---|---|
| `file` | ✓ | DOCX file (≤ 20 MB) |
| `author_name` | ✓ | As it should appear on the title page |
| `book_title` | ✓ | Full book title |
| `trim_size` | – | `5x8`, `5.5x8.5`, `6x9` (default), `6.14x9.21` |
| `dedication` | – | Dedication text (optional) |

**Success:** `200 OK` — binary DOCX file download

**Error:** `4xx/5xx` — JSON `{"error": "...", "detail": "..."}`

### `GET /health`

Returns `{"status": "ok"}` — use for uptime monitoring.

---

## Deployment (Render — recommended)

1. Push the `backend/` folder to its own GitHub repo (or a subfolder of your main repo).
2. Create a **Web Service** on [render.com](https://render.com):
   - **Environment:** Python 3
   - **Build command:** `pip install -r requirements.txt`
   - **Start command:** `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 120`
3. Note the URL Render assigns, e.g. `https://kdp-formatter.onrender.com`.

Railway is identical — point to the `backend/` directory and it auto-detects the `Procfile`.

---

## Connecting to the existing Supabase edge function

The cleanest integration point is `supabase/functions/process-manuscript/index.ts`.
Replace (or augment) the `buildKdpDocx` call with an HTTP call to this service.

Add this helper inside the edge function (before the `Deno.serve` block):

```typescript
async function callPythonFormatter(
  fileBase64: string,
  authorName: string,
  bookTitle: string,
  trimSize: string,
): Promise<string> {
  const FORMATTER_URL = Deno.env.get("FORMATTER_URL"); // set this in Supabase secrets
  if (!FORMATTER_URL) throw new Error("FORMATTER_URL secret not set");

  // Decode base64 → binary → Blob
  const binary = atob(fileBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), "manuscript.docx");
  form.append("author_name", authorName);
  form.append("book_title", bookTitle);
  form.append("trim_size", trimSize);

  const res = await fetch(`${FORMATTER_URL}/api/v1/format`, { method: "POST", body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "unknown" }));
    throw new Error(`Formatter error ${res.status}: ${err.error}`);
  }

  // Convert response DOCX bytes → base64
  const buf = await res.arrayBuffer();
  const arr = new Uint8Array(buf);
  let b64 = "";
  for (let i = 0; i < arr.length; i += 8192) {
    b64 += String.fromCharCode(...arr.subarray(i, i + 8192));
  }
  return btoa(b64);
}
```

Then in the main handler, replace the `buildKdpDocx(...)` + `Packer.toBuffer(...)` block with:

```typescript
const base64 = await callPythonFormatter(
  sub.file_content,
  sub.author_name,
  sub.book_title,
  trimKey,
);
```

Set the `FORMATTER_URL` secret in your Supabase project:

```
supabase secrets set FORMATTER_URL=https://kdp-formatter.onrender.com
```

---

## Local development

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Mac/Linux:
source .venv/bin/activate

pip install -r requirements.txt
python app.py          # runs on http://localhost:5000
```

Test with curl:
```bash
curl -X POST http://localhost:5000/api/v1/format \
  -F "file=@/path/to/manuscript.docx" \
  -F "author_name=Jane Smith" \
  -F "book_title=My Novel" \
  -F "trim_size=6x9" \
  --output formatted.docx
```

---

## Font embedding note

Garamond is applied as the font name in all runs. To fully embed the font
(required for KDP upload), open the output file in Microsoft Word, go to:
**File → Options → Save → check "Embed fonts in the file"**, then save.
This is a one-time Word setting and will persist for subsequent saves of that file.
