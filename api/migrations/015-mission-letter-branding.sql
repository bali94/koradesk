ALTER TABLE mission_letters
  ADD COLUMN IF NOT EXISTS brand_color text NOT NULL DEFAULT '#0369A1',
  ADD COLUMN IF NOT EXISTS client_subtitle text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS signatory_ref text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS general_conditions text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS logo_media_id uuid REFERENCES website_media(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
