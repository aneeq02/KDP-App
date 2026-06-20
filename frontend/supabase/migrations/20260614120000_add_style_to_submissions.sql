/*
  # Add formatting style column to submissions

  Adds a `style` column so users can choose between:
    '1' = Style 1 — Traditional Novel (justified, first-line indent)
    '2' = Style 2 — Modern Indie (left-aligned, blank line between paragraphs)
*/

ALTER TABLE submissions
  ADD COLUMN IF NOT EXISTS style text NOT NULL DEFAULT '1';
