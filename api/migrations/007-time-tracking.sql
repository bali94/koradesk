CREATE TABLE ticket_time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  user_id uuid NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  description text,
  billable boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id, ticket_id) REFERENCES tickets(organisation_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organisation_id, user_id) REFERENCES memberships(organisation_id, user_id)
);

CREATE INDEX idx_time_entries_ticket ON ticket_time_entries(organisation_id, ticket_id);
CREATE INDEX idx_time_entries_user ON ticket_time_entries(organisation_id, user_id);
