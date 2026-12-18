ALTER TABLE daily_reviews
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS daily_reviews_user_period ON daily_reviews(organisation_id, user_id, review_date DESC);
