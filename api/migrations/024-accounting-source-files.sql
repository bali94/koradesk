-- Store original uploaded PDF/CSV source files on FNE invoices and bank statements for instant in-app preview
ALTER TABLE accounting_fne_invoices
  ADD COLUMN IF NOT EXISTS source_file_data bytea,
  ADD COLUMN IF NOT EXISTS source_mime_type text NOT NULL DEFAULT '';

ALTER TABLE accounting_bank_statements
  ADD COLUMN IF NOT EXISTS source_file_data bytea,
  ADD COLUMN IF NOT EXISTS source_mime_type text NOT NULL DEFAULT '';
