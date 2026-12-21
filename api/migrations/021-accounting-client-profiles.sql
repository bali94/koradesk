CREATE TABLE IF NOT EXISTS accounting_client_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  client_name text NOT NULL,
  client_subtitle text NOT NULL DEFAULT '',
  legal_form text NOT NULL DEFAULT 'SARL',
  client_ncc text NOT NULL DEFAULT '',
  client_rccm text NOT NULL DEFAULT '',
  client_address text NOT NULL DEFAULT '',
  client_phone text NOT NULL DEFAULT '',
  client_email text NOT NULL DEFAULT '',
  director_title text NOT NULL DEFAULT 'Monsieur le Gérant',
  director_name text NOT NULL DEFAULT '',
  activity_sector text NOT NULL DEFAULT '',
  activity_description text NOT NULL DEFAULT '',
  logo_media_id uuid REFERENCES website_media(id) ON DELETE SET NULL,
  image_media_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_client_profiles_org_idx
  ON accounting_client_profiles(organisation_id, LOWER(client_name));
