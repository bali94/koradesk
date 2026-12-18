-- Migration 011: Garantie de création de sites vitrines pour toutes les organisations & Nettoyage des contacts

-- 1. Nettoyer les anciens numéros par défaut liés aux anciens tests
UPDATE organisation_websites
SET phone = '',
    whatsapp = ''
WHERE phone LIKE '%07%09%60%62%86%' OR whatsapp LIKE '%0709606286%';

-- 2. Insérer un site vitrine pour toutes les organisations qui n'en ont pas encore
DO $$
DECLARE
  rec RECORD;
  base_slug text;
  final_slug text;
  cnt int;
BEGIN
  FOR rec IN
    SELECT o.id, o.name
    FROM organisations o
    WHERE NOT EXISTS (SELECT 1 FROM organisation_websites w WHERE w.organisation_id = o.id)
  LOOP
    base_slug := regexp_replace(
      regexp_replace(
        lower(translate(rec.name, 'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝýÿÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOOooooooUUUUuuuuYyyNnCc')),
        '[^a-z0-9]+', '-', 'g'
      ),
      '^-|-$', '', 'g'
    );
    IF length(base_slug) < 2 THEN
      base_slug := 'org-' || substring(replace(rec.id::text, '-', '') from 1 for 8);
    ELSIF length(base_slug) > 50 THEN
      base_slug := substring(base_slug from 1 for 50);
      base_slug := regexp_replace(base_slug, '-+$', '');
    END IF;

    final_slug := base_slug;
    cnt := 1;
    WHILE EXISTS (SELECT 1 FROM organisation_websites WHERE slug = final_slug) LOOP
      cnt := cnt + 1;
      final_slug := substring(base_slug from 1 for 50) || '-' || cnt;
    END LOOP;

    INSERT INTO organisation_websites (organisation_id, slug, title, tagline, about_text, phone, whatsapp, email, address, services, is_published)
    VALUES (
      rec.id,
      final_slug,
      rec.name,
      'Excellence opérationnelle & satisfaction client',
      'Notre équipe s’engage au quotidien pour délivrer des prestations de qualité avec réactivité et professionnalisme.',
      '',
      '',
      'contact@' || lower(regexp_replace(rec.name, '[^a-zA-Z0-9]+', '', 'g')) || '.ci',
      'Abidjan, Côte d''Ivoire',
      '[{"title": "Intervention & Maintenance", "description": "Prise en charge rapide et suivi rigoureux de toutes vos demandes d''intervention."}, {"title": "Gestion Opérationnelle", "description": "Coordination d''équipe et respect des jalons opérationnels avec traçabilité complète."}]'::jsonb,
      true
    ) ON CONFLICT (organisation_id) DO UPDATE SET is_published = true, updated_at = now();
  END LOOP;
END $$;

-- 3. S'assurer que tous les sites vitrines existants sont publiés
UPDATE organisation_websites
SET is_published = true
WHERE is_published = false;
