ALTER TABLE organisations ADD COLUMN sector text NOT NULL DEFAULT 'general'
 CHECK (sector IN ('general','business','it','industry','nonprofit','property','education'));
CREATE TABLE ticket_categories (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 PRIMARY KEY(organisation_id,name)
);
-- Existing organisations keep their records and receive neutral defaults.
INSERT INTO ticket_categories(organisation_id,name)
 SELECT o.id,c.name FROM organisations o CROSS JOIN
 (VALUES ('Général'),('Direction'),('Administration'),('Informatique'),('Maintenance'),('Commercial'),('Logistique')) c(name);
ALTER TABLE tickets ADD COLUMN category text NOT NULL DEFAULT 'Général';
ALTER TABLE tickets ADD CONSTRAINT tickets_category_tenant_fk
 FOREIGN KEY(organisation_id,category) REFERENCES ticket_categories(organisation_id,name);
