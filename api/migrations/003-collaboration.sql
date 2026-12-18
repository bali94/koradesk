CREATE TABLE daily_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL,
 user_id uuid NOT NULL,
 project_id uuid NOT NULL,
 review_date date NOT NULL,
 content text NOT NULL CHECK(length(content) BETWEEN 1 AND 5000),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(organisation_id,project_id) REFERENCES projects(organisation_id,id),
 UNIQUE(organisation_id,user_id,project_id,review_date)
);
CREATE INDEX daily_reviews_period ON daily_reviews(organisation_id,review_date DESC);
CREATE TABLE direct_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL,
 sender_id uuid NOT NULL,
 recipient_id uuid NOT NULL,
 kind text NOT NULL DEFAULT 'text' CHECK(kind IN ('text','call_link')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4000),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organisation_id,sender_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(organisation_id,recipient_id) REFERENCES memberships(organisation_id,user_id),
 CHECK(sender_id<>recipient_id)
);
CREATE INDEX direct_messages_pair ON direct_messages(organisation_id,sender_id,recipient_id,created_at DESC);
