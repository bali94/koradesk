CREATE TABLE IF NOT EXISTS accounting_cabinet_settings (
  organisation_id uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  cabinet_name text NOT NULL DEFAULT '',
  cabinet_network text NOT NULL DEFAULT '',
  brand_color text NOT NULL DEFAULT '#0369A1',
  signatory_name text NOT NULL DEFAULT '',
  signatory_title text NOT NULL DEFAULT '',
  signatory_ref text NOT NULL DEFAULT '',
  logo_media_id uuid REFERENCES website_media(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
