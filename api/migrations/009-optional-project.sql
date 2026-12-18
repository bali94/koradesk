-- Allow daily_reviews to have optional project_id
ALTER TABLE daily_reviews ALTER COLUMN project_id DROP NOT NULL;

-- In Postgres 17, UNIQUE NULLS NOT DISTINCT ensures that (organisation_id, user_id, NULL, review_date) is uniquely constrained per day
ALTER TABLE daily_reviews DROP CONSTRAINT IF EXISTS daily_reviews_organisation_id_user_id_project_id_review_date_key;
ALTER TABLE daily_reviews DROP CONSTRAINT IF EXISTS daily_reviews_uniq_entry;
ALTER TABLE daily_reviews ADD CONSTRAINT daily_reviews_uniq_entry UNIQUE NULLS NOT DISTINCT(organisation_id, user_id, project_id, review_date);
