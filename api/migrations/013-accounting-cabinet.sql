CREATE TABLE IF NOT EXISTS mission_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  reference text NOT NULL,
  cabinet_name text NOT NULL DEFAULT '',
  cabinet_network text NOT NULL DEFAULT '',
  signatory_name text NOT NULL DEFAULT '',
  signatory_title text NOT NULL DEFAULT '',
  client_name text NOT NULL,
  legal_form text NOT NULL DEFAULT 'SARL',
  client_ncc text NOT NULL DEFAULT '',
  client_rccm text NOT NULL DEFAULT '',
  client_address text NOT NULL DEFAULT '',
  director_title text NOT NULL DEFAULT 'Directeur Général',
  director_name text NOT NULL DEFAULT '',
  activity_sector text NOT NULL DEFAULT '',
  activity_description text NOT NULL DEFAULT '',
  missions jsonb NOT NULL DEFAULT '[]'::jsonb,
  specificities text NOT NULL DEFAULT '',
  internal_controls text NOT NULL DEFAULT '',
  total_annual integer NOT NULL DEFAULT 0,
  effective_date date,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mission_letters_org_idx
  ON mission_letters(organisation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS accounting_fne_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dossier_name text NOT NULL,
  dossier_ncc text NOT NULL DEFAULT '',
  invoice_count integer NOT NULL DEFAULT 0,
  total_ht bigint NOT NULL DEFAULT 0,
  total_tva bigint NOT NULL DEFAULT 0,
  total_ttc bigint NOT NULL DEFAULT 0,
  duplicates_count integer NOT NULL DEFAULT 0,
  alerts_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_fne_batches_org_idx
  ON accounting_fne_batches(organisation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS accounting_fne_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES accounting_fne_batches(id) ON DELETE CASCADE,
  filename text NOT NULL DEFAULT '',
  invoice_number text NOT NULL DEFAULT '',
  invoice_date text NOT NULL DEFAULT '',
  direction text NOT NULL DEFAULT 'purchase',
  supplier_name text NOT NULL DEFAULT '',
  supplier_ncc text NOT NULL DEFAULT '',
  client_name text NOT NULL DEFAULT '',
  client_ncc text NOT NULL DEFAULT '',
  payment_mode text NOT NULL DEFAULT '',
  total_ht bigint NOT NULL DEFAULT 0,
  total_tva bigint NOT NULL DEFAULT 0,
  other_taxes bigint NOT NULL DEFAULT 0,
  total_ttc bigint NOT NULL DEFAULT 0,
  tva_category text NOT NULL DEFAULT '',
  tva_rate numeric(5,2) NOT NULL DEFAULT 18,
  journal_code text NOT NULL DEFAULT 'AC',
  account_code text NOT NULL DEFAULT '601100',
  third_party_account text NOT NULL DEFAULT '401000',
  is_asset_alert boolean NOT NULL DEFAULT false,
  arithmetic_ok boolean NOT NULL DEFAULT true,
  is_duplicate boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_fne_invoices_org_batch_idx
  ON accounting_fne_invoices(organisation_id, batch_id);

CREATE INDEX IF NOT EXISTS accounting_fne_invoices_org_number_idx
  ON accounting_fne_invoices(organisation_id, invoice_number);

CREATE TABLE IF NOT EXISTS accounting_bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dossier_name text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  account_number text NOT NULL DEFAULT '',
  period_label text NOT NULL DEFAULT '',
  filename text NOT NULL DEFAULT '',
  pages_found integer NOT NULL DEFAULT 0,
  pages_expected integer NOT NULL DEFAULT 0,
  missing_pages jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_scanned boolean NOT NULL DEFAULT false,
  total_debit bigint NOT NULL DEFAULT 0,
  total_credit bigint NOT NULL DEFAULT 0,
  stated_debit bigint,
  stated_credit bigint,
  closing_balance bigint,
  operations jsonb NOT NULL DEFAULT '[]'::jsonb,
  reconciliation jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_bank_statements_org_idx
  ON accounting_bank_statements(organisation_id, created_at DESC);
