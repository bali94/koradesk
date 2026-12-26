-- Per-organisation activatable modules (NULL = default modules for the organisation's sector)
ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS enabled_modules JSONB DEFAULT NULL;
