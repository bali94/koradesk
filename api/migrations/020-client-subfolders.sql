ALTER TABLE document_folders
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES document_folders(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS folder_kind text NOT NULL DEFAULT 'general';

CREATE INDEX IF NOT EXISTS document_folders_parent_idx
  ON document_folders(organisation_id, parent_id, name);
