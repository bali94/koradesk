-- 1. Enrich audit_events for full modification & download history
ALTER TABLE audit_events
  ADD COLUMN IF NOT EXISTS module text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS entity_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS entity_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS audit_events_org_created_idx
  ON audit_events(organisation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_events_org_module_idx
  ON audit_events(organisation_id, module, created_at DESC);

-- 2. Two-Factor Authentication (TOTP + hashed single-use backup codes) on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS totp_secret text NULL,
  ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS totp_backup_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz NULL;

-- 3. Optional organisation-wide 2FA policy
ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS require_2fa boolean NOT NULL DEFAULT false;
