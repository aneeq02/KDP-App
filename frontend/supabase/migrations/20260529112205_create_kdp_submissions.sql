/*
  # KDP Prep - Submissions and Payments Schema

  1. New Tables
    - `submissions`
      - `id` (uuid, primary key)
      - `email` (text) - customer email for delivery
      - `author_name` (text) - author's name
      - `book_title` (text) - book title
      - `genre` (text) - book genre/category
      - `description` (text) - brief book description
      - `target_audience` (text) - who the book is for
      - `file_name` (text) - uploaded manuscript filename
      - `file_content` (text) - manuscript text content (stored as text)
      - `status` (text) - pending_payment, processing, completed, failed
      - `stripe_session_id` (text) - Stripe checkout session ID
      - `stripe_payment_intent` (text) - Stripe payment intent ID
      - `paid_at` (timestamptz) - when payment was confirmed
      - `processed_at` (timestamptz) - when AI processing completed
      - `result_kdp_title` (text) - KDP-formatted title
      - `result_subtitle` (text) - KDP subtitle
      - `result_description` (text) - KDP book description
      - `result_keywords` (text[]) - 7 KDP keywords
      - `result_categories` (text[]) - 2 KDP categories
      - `result_bisac_codes` (text[]) - BISAC category codes
      - `result_author_bio` (text) - author bio for KDP
      - `result_back_matter` (text) - suggested back matter
      - `result_formatting_notes` (text) - formatting recommendations
      - `result_full_report` (text) - complete KDP-ready package as text
      - `created_at` (timestamptz)
      - `updated_at` (timestamptz)

  2. Security
    - Enable RLS on `submissions` table
    - Policy: anyone can insert (to create a submission)
    - Policy: anyone can read by id (for status checking via submission ID)
    - Policy: service role can update (for webhook processing)
*/

CREATE TABLE IF NOT EXISTS submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  author_name text NOT NULL DEFAULT '',
  book_title text NOT NULL DEFAULT '',
  genre text NOT NULL DEFAULT '',
  description text DEFAULT '',
  target_audience text DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  file_content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending_payment',
  stripe_session_id text DEFAULT '',
  stripe_payment_intent text DEFAULT '',
  paid_at timestamptz,
  processed_at timestamptz,
  result_kdp_title text DEFAULT '',
  result_subtitle text DEFAULT '',
  result_description text DEFAULT '',
  result_keywords text[] DEFAULT '{}',
  result_categories text[] DEFAULT '{}',
  result_bisac_codes text[] DEFAULT '{}',
  result_author_bio text DEFAULT '',
  result_back_matter text DEFAULT '',
  result_formatting_notes text DEFAULT '',
  result_full_report text DEFAULT '',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can create a submission"
  ON submissions
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Anyone can view submission by checking their own"
  ON submissions
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Service role can update submissions"
  ON submissions
  FOR UPDATE
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER submissions_updated_at
  BEFORE UPDATE ON submissions
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
