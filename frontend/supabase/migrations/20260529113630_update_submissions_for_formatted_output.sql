/*
  # Update submissions for KDP-formatted document output

  Changes:
  - Remove metadata-only result columns (keywords, categories, bisac, etc.)
  - Add columns for the formatted document output
  - Add word count and page estimate fields
  - Add trim size selection
  - result_docx_url: URL to the generated DOCX file stored in Supabase Storage
  - result_docx_base64: Base64 encoded DOCX for direct download fallback
  - result_summary: Human-readable summary of changes made
  - result_changes: JSON array of formatting changes applied
*/

-- Add new output columns
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='trim_size') THEN
    ALTER TABLE submissions ADD COLUMN trim_size text NOT NULL DEFAULT '6x9';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='word_count') THEN
    ALTER TABLE submissions ADD COLUMN word_count integer DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='estimated_pages') THEN
    ALTER TABLE submissions ADD COLUMN estimated_pages integer DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='result_docx_base64') THEN
    ALTER TABLE submissions ADD COLUMN result_docx_base64 text DEFAULT '';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='result_summary') THEN
    ALTER TABLE submissions ADD COLUMN result_summary text DEFAULT '';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='submissions' AND column_name='result_changes') THEN
    ALTER TABLE submissions ADD COLUMN result_changes jsonb DEFAULT '[]';
  END IF;
END $$;
