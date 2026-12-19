ALTER TABLE mission_letters
  ADD COLUMN IF NOT EXISTS client_logo_media_id uuid REFERENCES website_media(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS client_image_media_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS font_family text NOT NULL DEFAULT 'Times New Roman',
  ADD COLUMN IF NOT EXISTS font_size integer NOT NULL DEFAULT 11,
  ADD COLUMN IF NOT EXISTS letter_style text NOT NULL DEFAULT 'classic',
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#2E74B5';
