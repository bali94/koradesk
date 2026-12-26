CREATE TABLE IF NOT EXISTS accounting_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dossier_name text NOT NULL DEFAULT '',
  period_start text NOT NULL DEFAULT '',
  period_end text NOT NULL DEFAULT '',
  period_label text NOT NULL DEFAULT '',
  source_software text NOT NULL DEFAULT '',
  columns_mode integer NOT NULL DEFAULT 6,
  filename text NOT NULL DEFAULT '',
  pages_count integer NOT NULL DEFAULT 1,
  is_scanned boolean NOT NULL DEFAULT false,
  accounts_count integer NOT NULL DEFAULT 0,
  total_open_debit bigint NOT NULL DEFAULT 0,
  total_open_credit bigint NOT NULL DEFAULT 0,
  total_mov_debit bigint NOT NULL DEFAULT 0,
  total_mov_credit bigint NOT NULL DEFAULT 0,
  total_close_debit bigint NOT NULL DEFAULT 0,
  total_close_credit bigint NOT NULL DEFAULT 0,
  net_result bigint NOT NULL DEFAULT 0,
  is_balanced boolean NOT NULL DEFAULT true,
  stated_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  accounts jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_file_data bytea,
  source_mime_type text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accounting_balances_org_idx
  ON accounting_balances(organisation_id, created_at DESC);
