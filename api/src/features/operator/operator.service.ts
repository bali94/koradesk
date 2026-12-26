import { CreateOrganisationDto } from './create-organisation.dto';
import { sectorTemplate } from '../../../sectors';
import { SessionRequest } from '../../core/request.types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { id, passwordHash, text } from '../../core/security';

const VALID_ORG_MODULES = new Set([
  'dashboard',
  'cabinet',
  'dossiers',
  'tickets',
  'projects',
  'reviews',
  'chat',
  'audit',
]);

function sanitizeEnabledModules(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new BadRequestException('Liste des modules invalide');
  }
  const clean = Array.from(
    new Set(
      raw
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => VALID_ORG_MODULES.has(v)),
    ),
  );
  return clean;
}

@Injectable()
export class OperatorService {
  constructor(private readonly db: DatabaseService) {}
  async create(req: SessionRequest, body: CreateOrganisationDto) {
    if (!req.user.is_operator) throw new ForbiddenException();
    if (!body || typeof body !== 'object') throw new BadRequestException('Données requises');
    const plan = body.plan ?? 'essential';
    const status = body.status ?? 'suspended';
    if (
      !['essential', 'team', 'organisation'].includes(plan) ||
      !['trial', 'suspended'].includes(status)
    )
      throw new BadRequestException('Forfait ou état invalide');
    const email = text(body.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Invalid email');
    const existingAdmin = body.existingAdmin === true;
    let name = '';
    let digest = '';
    if (!existingAdmin) {
      const password = text(body.password, 128);
      if (password.length < 12)
        throw new BadRequestException('Password must have at least 12 characters');
      name = text(body.name, 100);
      digest = await passwordHash(password);
    }
    const organisation = text(body.organisation, 150);
    const template = sectorTemplate(body.sector ?? 'general');
    if (!template) throw new BadRequestException('Invalid sector');
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      let user: { id: string };
      if (existingAdmin) {
        const found = await client.query('SELECT id FROM users WHERE email = $1', [email]);
        if (!found.rowCount) {
          throw new NotFoundException(
            'Aucun compte administrateur trouvé avec cet email. Décochez l’option pour créer un nouveau compte.',
          );
        }
        user = found.rows[0];
      } else {
        user = (
          await client.query(
            'INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id',
            [email, digest, name],
          )
        ).rows[0];
      }
      const enabledModules = sanitizeEnabledModules(body.enabledModules);
      const org = (
        await client.query(
          'INSERT INTO organisations(name,sector,enabled_modules) VALUES($1,$2,$3::jsonb) RETURNING id',
          [organisation, template.id, enabledModules ? JSON.stringify(enabledModules) : null],
        )
      ).rows[0];
      await client.query("INSERT INTO memberships VALUES($1,$2,'admin')", [org.id, user.id]);
      await client.query(
        "INSERT INTO subscriptions(organisation_id,plan,status,trial_ends_at) VALUES($1,$2,$3,CASE WHEN $3='trial' THEN now()+interval '14 days' ELSE NULL END)",
        [org.id, plan, status],
      );
      for (const category of template.categories)
        await client.query('INSERT INTO ticket_categories(organisation_id,name) VALUES($1,$2)', [
          org.id,
          category,
        ]);

      const rawSlug = organisation
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50);
      const baseSlug =
        rawSlug.length >= 2 ? rawSlug : `org-${org.id.replace(/[^a-z0-9]/g, '').slice(0, 8)}`;

      let finalSlug = baseSlug;
      let counter = 1;
      while (true) {
        const check = await client.query('SELECT 1 FROM organisation_websites WHERE slug = $1', [
          finalSlug,
        ]);
        if (!check.rowCount) break;
        counter++;
        finalSlug = `${baseSlug.slice(0, 50)}-${counter}`;
      }

      await client.query(
        `INSERT INTO organisation_websites (organisation_id, slug, title, tagline, about_text, phone, whatsapp, email, address, services, is_published)
         VALUES ($1, $2, $3, $4, $5, '', '', $6, $7, $8, true)
         ON CONFLICT (organisation_id) DO NOTHING`,
        [
          org.id,
          finalSlug,
          organisation,
          'Excellence opérationnelle & satisfaction client',
          'Notre équipe s’engage au quotidien pour délivrer des prestations de qualité avec réactivité et professionnalisme.',
          email,
          'Abidjan, Côte d’Ivoire',
          JSON.stringify([
            {
              title: 'Intervention & Maintenance',
              description: 'Prise en charge rapide et suivi rigoureux de toutes vos demandes d’intervention.',
            },
            {
              title: 'Gestion Opérationnelle',
              description: 'Coordination d’équipe et respect des jalons opérationnels avec traçabilité complète.',
            },
          ]),
        ],
      );

      await client.query(
        'INSERT INTO audit_events(organisation_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',
        [
          org.id,
          req.user.id,
          'organisation.created',
          existingAdmin
            ? 'Création de l’organisation rattachée à un administrateur existant'
            : 'Création de l’organisation et de son administrateur',
        ],
      );
      await client.query('COMMIT');
      return {
        userId: user.id,
        organisationId: org.id,
      };
    } catch (e: any) {
      await client.query('ROLLBACK');
      if (e.code === '23505')
        throw new ConflictException(
          'Cet email existe déjà. Cochez « Dirigeant déjà existant » pour lui rattacher cette nouvelle entreprise.',
        );
      throw e;
    } finally {
      client.release();
    }
  }
  async list(req: SessionRequest) {
    if (!req.user.is_operator) throw new ForbiddenException();
    return (
      await this.db.query(
        `SELECT o.id, o.name, o.sector, o.enabled_modules, o.created_at, s.status, s.plan, s.paid_through, s.trial_ends_at,
                w.slug as website_slug,
                (SELECT count(*)::int FROM memberships m WHERE m.organisation_id = o.id) as members_count,
                (SELECT count(*)::int FROM tickets t WHERE t.organisation_id = o.id) as tickets_count
         FROM organisations o
         JOIN subscriptions s ON s.organisation_id = o.id
         LEFT JOIN organisation_websites w ON w.organisation_id = o.id
         ORDER BY o.created_at DESC LIMIT 100`,
      )
    ).rows;
  }
  async update(req: SessionRequest, org: string, body: any) {
    if (!req.user.is_operator) throw new ForbiddenException();
    id(org);
    const reason = text(body.reason || 'Mise à jour administration', 500);
    const validStatus = ['suspended', 'active', 'trial'].includes(body.status) ? body.status : null;
    const hasModulesUpdate = body.enabledModules !== undefined;
    const sanitizedModules = hasModulesUpdate ? sanitizeEnabledModules(body.enabledModules) : null;
    if (!validStatus && !body.plan && !body.name && !hasModulesUpdate) {
      throw new BadRequestException('Au moins une modification est requise');
    }
    const validPlan = ['essential', 'team', 'organisation'].includes(body.plan) ? body.plan : null;
    const through = body.paidThrough ? new Date(body.paidThrough) : null;
    if (
      body.status === 'active' &&
      through &&
      (isNaN(through.getTime()) || through.getTime() <= Date.now())
    ) {
      throw new BadRequestException('Future date required for active status');
    }

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      if (typeof body.name === 'string' && body.name.trim()) {
        await client.query('UPDATE organisations SET name = $1 WHERE id = $2', [
          body.name.trim(),
          org,
        ]);
      }
      if (hasModulesUpdate) {
        await client.query('UPDATE organisations SET enabled_modules = $1::jsonb WHERE id = $2', [
          sanitizedModules ? JSON.stringify(sanitizedModules) : null,
          org,
        ]);
      }
      const result = await client.query(
        `UPDATE subscriptions
         SET status = COALESCE($1, status),
             paid_through = CASE
               WHEN $1 = 'active' THEN
                 CASE
                   WHEN $2::timestamptz IS NOT NULL THEN $2::timestamptz
                   WHEN paid_through IS NOT NULL AND paid_through > now() THEN paid_through
                   ELSE now() + interval '30 days'
                 END
               ELSE COALESCE($2::timestamptz, paid_through)
             END,
             plan = COALESCE($3, plan)
         WHERE organisation_id = $4 RETURNING *`,
        [validStatus, through, validPlan, org],
      );
      if (!result.rowCount) throw new NotFoundException();
      await client.query(
        'INSERT INTO audit_events(organisation_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',
        [org, req.user.id, 'subscription.' + (validStatus || 'update'), reason],
      );
      await client.query('COMMIT');
      return result.rows[0];
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}
