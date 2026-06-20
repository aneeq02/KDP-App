/*
  # Add Stripe session tracking to cover_projects

  1. Changes
    - Adds `stripe_session_id` column to `cover_projects` for tracking Stripe checkout sessions
    - Adds `paid_at` timestamp column for when payment was confirmed

  2. Notes
    - Uses IF NOT EXISTS pattern to be safe on re-run
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'cover_projects' AND column_name = 'stripe_session_id'
  ) THEN
    ALTER TABLE cover_projects ADD COLUMN stripe_session_id text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'cover_projects' AND column_name = 'paid_at'
  ) THEN
    ALTER TABLE cover_projects ADD COLUMN paid_at timestamptz;
  END IF;
END $$;
