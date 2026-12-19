CREATE TABLE IF NOT EXISTS document_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  client_name text NOT NULL DEFAULT '',
  access_scope text NOT NULL DEFAULT 'all' CHECK (access_scope IN ('all', 'restricted')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_folders_org_idx
  ON document_folders(organisation_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS document_folder_access (
  folder_id uuid NOT NULL REFERENCES document_folders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission text NOT NULL DEFAULT 'view' CHECK (permission IN ('view', 'edit')),
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (folder_id, user_id)
);

CREATE INDEX IF NOT EXISTS document_folder_access_user_idx
  ON document_folder_access(user_id, folder_id);

CREATE TABLE IF NOT EXISTS document_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  folder_id uuid NOT NULL REFERENCES document_folders(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  source text NOT NULL DEFAULT 'upload',
  notes text NOT NULL DEFAULT '',
  data bytea NOT NULL,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_files_folder_idx
  ON document_files(folder_id, created_at DESC);

CREATE INDEX IF NOT EXISTS document_files_org_idx
  ON document_files(organisation_id, created_at DESC);
