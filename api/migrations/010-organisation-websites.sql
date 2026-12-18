CREATE TABLE IF NOT EXISTS organisation_websites (
  organisation_id uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  slug text UNIQUE NOT NULL CHECK(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 2 AND 60),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 150),
  tagline text NOT NULL DEFAULT '' CHECK(length(tagline) <= 250),
  about_text text NOT NULL DEFAULT '',
  logo_url text NOT NULL DEFAULT '',
  primary_color text NOT NULL DEFAULT '#0f172a' CHECK(primary_color ~ '^#[0-9a-fA-F]{6}$'),
  secondary_color text NOT NULL DEFAULT '#2563eb' CHECK(secondary_color ~ '^#[0-9a-fA-F]{6}$'),
  phone text NOT NULL DEFAULT '',
  whatsapp text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  services jsonb NOT NULL DEFAULT '[]'::jsonb,
  custom_domain text UNIQUE CHECK(custom_domain IS NULL OR length(custom_domain) <= 150),
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS website_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
  content text NOT NULL,
  media_url text NOT NULL DEFAULT '',
  media_type text NOT NULL DEFAULT 'image' CHECK(media_type IN ('image', 'video', 'none')),
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS website_posts_org_idx ON website_posts(organisation_id, published_at DESC);
CREATE INDEX IF NOT EXISTS organisation_websites_slug_idx ON organisation_websites(slug);

-- Remplissage par défaut pour toutes les organisations existantes
INSERT INTO organisation_websites (organisation_id, slug, title, tagline, about_text, phone, whatsapp, email, address, services)
SELECT
  o.id,
  lower(regexp_replace(regexp_replace(o.name, '[^a-zA-Z0-9]+', '-', 'g'), '^-|-$', '', 'g')),
  o.name,
  'Excellence opérationnelle & satisfaction client',
  'Notre équipe s''engage au quotidien pour délivrer des prestations de qualité avec réactivité et professionnalisme.',
  '+225 07 09 60 62 86',
  '+2250709606286',
  'contact@' || lower(regexp_replace(o.name, '[^a-zA-Z0-9]+', '', 'g')) || '.ci',
  'Abidjan, Côte d''Ivoire',
  '[{"title": "Intervention & Maintenance", "description": "Prise en charge rapide et suivi rigoureux de toutes vos demandes d''intervention."}, {"title": "Gestion de Projets", "description": "Coordination d''équipe et respect des jalons opérationnels avec traçabilité complète."}, {"title": "Conseil & Accompagnement", "description": "Solutions sur mesure pour optimiser votre performance au quotidien."}]'::jsonb
FROM organisations o
ON CONFLICT (organisation_id) DO NOTHING;
