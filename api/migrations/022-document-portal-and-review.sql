ALTER TABLE document_files
  ADD COLUMN IF NOT EXISTS period_label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'validated', 'incomplete')),
  ADD COLUMN IF NOT EXISTS uploaded_by_label text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS document_files_org_period_idx
  ON document_files(organisation_id, period_label);

CREATE INDEX IF NOT EXISTS document_files_org_review_idx
  ON document_files(organisation_id, review_status);

CREATE TABLE IF NOT EXISTS document_deposit_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  folder_id uuid NOT NULL REFERENCES document_folders(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  title text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  pin_hash text NOT NULL DEFAULT '',
  has_pin boolean NOT NULL DEFAULT false,
  default_period text NOT NULL DEFAULT '',
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  upload_count integer NOT NULL DEFAULT 0,
  last_upload_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_deposit_links_org_folder_idx
  ON document_deposit_links(organisation_id, folder_id, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'koradesk_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON document_deposit_links TO koradesk_app;
  END IF;
END $$;
