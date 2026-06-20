# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Start dev server (Vite)
npm run build     # TypeScript check + production build
npm run lint      # ESLint
npm run preview   # Preview production build
```

No test suite is configured.

## What This App Is

**KDP Now** — a two-product SaaS for independent authors publishing to Amazon KDP:

1. **Manuscript Formatting** ($59) — upload a DOCX/TXT, pay, Claude edits and reformats it to KDP spec, user downloads the result.
2. **Book Cover Designer** ($49) — 4-step wizard configures a book cover, live canvas preview, pay, download KDP-ready PNG + spine spec sheet.

## Architecture

### Two separate React apps, one Vite bundle

`src/main.tsx` mounts a single React Router tree that serves both products:

- `/` and `/submit`, `/status/:id`, `/payment-success` → manuscript formatting flow (`App.tsx` landing, `SubmitPage`, `StatusPage`, `PaymentSuccessPage`)
- `/cover`, `/cover-wizard`, `/cover-designer/:id`, `/cover-success` → cover designer flow (`CoverApp.tsx` landing, `CoverWizard`, `CoverDesigner`, `CoverSuccessPage`)

Each landing page (`App.tsx`, `CoverApp.tsx`) has its own CSS file; each page component in `src/pages/` also has a paired `.css` file.

### Data flow — Manuscripts

1. `SubmitPage` collects form data + file → inserts row into `submissions` (status: `pending_payment`), creates Stripe checkout via `create-checkout` edge function.
2. After payment, Stripe redirects to `/payment-success?session_id=…`.
3. `PaymentSuccessPage` calls `confirm-payment` edge function → verifies Stripe session, updates status to `processing`, immediately calls `process-manuscript`.
4. `process-manuscript` sends manuscript to Claude (`claude-opus-4-7`), generates a KDP-formatted DOCX using the `docx` npm package, stores base64 result in `submissions.result_docx_base64` (status: `completed`).
5. `StatusPage` polls the `submissions` table every 5 s and renders a download link once complete.

### Data flow — Covers

1. `CoverWizard` (4 steps: book details → trim size → design/colors → back text) → inserts row into `cover_projects` (status: `draft`).
2. `CoverDesigner` renders a live canvas preview using the browser Canvas API. Sidebar panels: Design, Text, Specs.
3. Purchase button → `create-cover-checkout` edge function → Stripe checkout.
4. After payment, `confirm-cover-payment` marks project `paid`.
5. `CoverSuccessPage` redirects back to `/cover-designer/:id` where the locked view shows download controls.

### Supabase

- Client singleton: `src/lib/supabase.ts` — exports `supabase` client and the `Submission` TypeScript type.
- Two main tables: `submissions` (manuscripts) and `cover_projects` (covers). Both have RLS enabled; policies allow anonymous insert and select by matching `stripe_session_id` or row `id`.
- All schema changes go through `supabase/migrations/` using `mcp__supabase__apply_migration`.

### Edge Functions

All located in `supabase/functions/`. Each is a standalone Deno module — no shared code between functions.

| Function | Purpose |
|---|---|
| `create-checkout` | Creates $59 Stripe session for manuscript |
| `create-cover-checkout` | Creates $49 Stripe session for cover |
| `confirm-payment` | Verifies payment, triggers `process-manuscript` |
| `confirm-cover-payment` | Verifies payment, marks cover project paid |
| `process-manuscript` | Claude API call → DOCX generation → stores result |

Deploy with `mcp__supabase__deploy_edge_function`. Never use the Supabase CLI.

### Environment variables

Defined in `.env` (Vite prefix `VITE_` for frontend access):
- `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` — Supabase client
- `VITE_ANTHROPIC_API_KEY` — used client-side only in dev; production calls go through edge functions
- `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` — Stripe (edge functions use server-side key)

Edge functions read `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, and `ANTHROPIC_API_KEY` from Supabase secrets (auto-populated, never set manually).

## Current State / Pending Work

Stripe identity verification is in progress. Once approved, the Stripe integration needs to be fully wired up and tested end-to-end for both payment flows. The cover designer canvas preview and download logic in `CoverDesigner.tsx` is the most complex frontend component — it uses the browser Canvas API directly for real-time rendering.
