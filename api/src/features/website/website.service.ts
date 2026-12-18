import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { TenantRequest } from '../../core/request.types';
import { id, text } from '../../core/security';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
]);

function optText(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw new BadRequestException('Texte invalide');
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequestException('Texte trop long');
  return trimmed;
}

function normalizeHexColor(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = String(value).trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return (
      '#' +
      raw[1] +
      raw[1] +
      raw[2] +
      raw[2] +
      raw[3] +
      raw[3]
    ).toLowerCase();
  }
  throw new BadRequestException('Format de couleur invalide (ex: #0ea5e9)');
}

function extractMediaId(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/api\/website\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return m ? m[1] : null;
}

@Injectable()
export class WebsiteService {
  constructor(private readonly db: DatabaseService) {}

  generateValidSlug(name: string, fallbackId: string): string {
    const normalized = (name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-{2,}/g, '-');

    if (
      normalized.length >= 2 &&
      normalized.length <= 60 &&
      /^[a-z0-9]+(-[a-z0-9]+)*$/.test(normalized)
    ) {
      return normalized;
    }

    if (normalized.length > 60) {
      const trimmed = normalized.slice(0, 60).replace(/-+$/, '');
      if (trimmed.length >= 2 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(trimmed)) {
        return trimmed;
      }
    }

    const cleanId = (fallbackId || '').replace(/[^a-z0-9]/g, '').toLowerCase().slice(0, 8);
    return `org-${cleanId || 'site'}`;
  }

  async ensureUniqueSlug(baseSlug: string, orgId: string): Promise<string> {
    let candidate = baseSlug;
    let count = 1;
    while (true) {
      const existing = await this.db.query(
        'SELECT 1 FROM organisation_websites WHERE slug = $1 AND organisation_id <> $2',
        [candidate, orgId],
      );
      if (!existing.rowCount) {
        return candidate;
      }
      count++;
      const suffix = `-${count}`;
      const maxBase = 60 - suffix.length;
      const trimmedBase = baseSlug.slice(0, maxBase).replace(/-+$/, '');
      candidate = `${trimmedBase}${suffix}`;
    }
  }

  async ensureWebsiteForOrg(orgId: string) {
    let site = (
      await this.db.query(
        'SELECT * FROM organisation_websites WHERE organisation_id = $1',
        [orgId],
      )
    ).rows[0];

    if (!site) {
      const org = (
        await this.db.query('SELECT id, name FROM organisations WHERE id = $1', [orgId])
      ).rows[0];
      if (!org) return null;

      const orgName = org.name ?? 'Mon Organisation';
      const baseSlug = this.generateValidSlug(orgName, org.id);
      const uniqueSlug = await this.ensureUniqueSlug(baseSlug, org.id);
      const cleanEmailDomain = uniqueSlug.replace(/-/g, '') || 'entreprise';

      const insertRes = await this.db.query(
        `INSERT INTO organisation_websites (organisation_id, slug, title, tagline, about_text, phone, whatsapp, email, address, services, is_published)
         VALUES ($1, $2, $3, $4, $5, '', '', $6, $7, $8, true)
         ON CONFLICT (organisation_id) DO UPDATE SET is_published = true, updated_at = now()
         RETURNING *`,
        [
          orgId,
          uniqueSlug,
          orgName,
          'Excellence opérationnelle & satisfaction client',
          'Notre équipe s’engage au quotidien pour délivrer des prestations de qualité avec réactivité et professionnalisme.',
          `contact@${cleanEmailDomain}.ci`,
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
      site = insertRes.rows[0];
    } else if (!site.is_published) {
      const updateRes = await this.db.query(
        'UPDATE organisation_websites SET is_published = true, updated_at = now() WHERE organisation_id = $1 RETURNING *',
        [orgId],
      );
      site = updateRes.rows[0];
    }

    return site;
  }

  async get(req: TenantRequest, query?: any) {
    const orgId = req.context.organisationId;
    const site = await this.ensureWebsiteForOrg(orgId);

    const page = Math.max(1, parseInt(query?.page ?? '1', 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(query?.pageSize ?? '10', 10) || 10));
    const offset = (page - 1) * pageSize;

    const [countRes, postsRes] = await Promise.all([
      this.db.query(
        'SELECT count(*)::int AS total FROM website_posts WHERE organisation_id = $1',
        [orgId],
      ),
      this.db.query(
        'SELECT * FROM website_posts WHERE organisation_id = $1 ORDER BY published_at DESC LIMIT $2 OFFSET $3',
        [orgId, pageSize, offset],
      ),
    ]);

    return {
      website: site,
      posts: postsRes.rows,
      postsTotal: countRes.rows[0]?.total ?? 0,
      postsPage: page,
      postsPageSize: pageSize,
    };
  }

  async update(req: TenantRequest, body: any) {
    if (!['admin', 'manager'].includes(req.context.role)) {
      throw new ForbiddenException('Seuls les administrateurs et responsables peuvent modifier le site');
    }
    const orgId = req.context.organisationId;
    const current = await this.ensureWebsiteForOrg(orgId);

    let slug = body.slug !== undefined && String(body.slug).trim() !== ''
      ? String(body.slug).toLowerCase().trim()
      : undefined;
    if (slug) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 60) {
        throw new BadRequestException('Le slug doit contenir entre 2 et 60 caractères alphanumériques minuscules avec tirets.');
      }
      const existing = await this.db.query(
        'SELECT 1 FROM organisation_websites WHERE slug = $1 AND organisation_id <> $2',
        [slug, orgId],
      );
      if (existing.rowCount) {
        throw new BadRequestException('Cette adresse web (slug) est déjà réservée par une autre organisation.');
      }
    }

    const title = body.title !== undefined && String(body.title).trim() !== '' ? text(body.title, 150) : undefined;
    const tagline = body.tagline !== undefined ? optText(body.tagline, 250) : undefined;
    const aboutText = body.about_text !== undefined ? optText(body.about_text, 5000) : undefined;
    const logoUrl = body.logo_url !== undefined ? optText(body.logo_url, 500) : undefined;
    const primaryColor = normalizeHexColor(body.primary_color);
    const secondaryColor = normalizeHexColor(body.secondary_color);
    const phone = body.phone !== undefined ? optText(body.phone, 50) : undefined;
    const whatsapp = body.whatsapp !== undefined ? optText(body.whatsapp, 50) : undefined;
    const email = body.email !== undefined ? optText(body.email, 120) : undefined;
    const address = body.address !== undefined ? optText(body.address, 250) : undefined;
    const isPublished = typeof body.is_published === 'boolean' ? body.is_published : undefined;

    let servicesJson: string | undefined = undefined;
    if (Array.isArray(body.services)) {
      servicesJson = JSON.stringify(
        body.services.slice(0, 20).map((s: any) => ({
          title: String(s.title || '').slice(0, 100),
          description: String(s.description || '').slice(0, 300),
          icon: String(s.icon || '').slice(0, 50),
        })),
      );
    }

    const updated = await this.db.query(
      `UPDATE organisation_websites
       SET slug = COALESCE($2, slug),
           title = COALESCE($3, title),
           tagline = COALESCE($4, tagline),
           about_text = COALESCE($5, about_text),
           logo_url = COALESCE($6, logo_url),
           primary_color = COALESCE($7, primary_color),
           secondary_color = COALESCE($8, secondary_color),
           phone = COALESCE($9, phone),
           whatsapp = COALESCE($10, whatsapp),
           email = COALESCE($11, email),
           address = COALESCE($12, address),
           services = COALESCE($13::jsonb, services),
           is_published = COALESCE($14, is_published),
           updated_at = now()
       WHERE organisation_id = $1
       RETURNING *`,
      [
        orgId,
        slug ?? null,
        title ?? null,
        tagline ?? null,
        aboutText ?? null,
        logoUrl ?? null,
        primaryColor ?? null,
        secondaryColor ?? null,
        phone ?? null,
        whatsapp ?? null,
        email ?? null,
        address ?? null,
        servicesJson ?? null,
        isPublished ?? null,
      ],
    );

    if (logoUrl !== undefined && current?.logo_url && current.logo_url !== logoUrl) {
      const oldMediaId = extractMediaId(current.logo_url);
      if (oldMediaId) {
        await this.db
          .query('DELETE FROM website_media WHERE id = $1 AND organisation_id = $2', [
            oldMediaId,
            orgId,
          ])
          .catch(() => {});
      }
    }

    return updated.rows[0];
  }

  async uploadMedia(req: TenantRequest, file: any) {
    if (!['admin', 'manager'].includes(req.context.role)) {
      throw new ForbiddenException('Seuls les administrateurs et responsables peuvent importer des médias');
    }
    if (!file?.buffer?.length) {
      throw new BadRequestException('Aucun fichier reçu');
    }
    const mime = String(file.mimetype || '').toLowerCase();
    const isImage = ALLOWED_IMAGE_MIMES.has(mime);
    const isVideo = ALLOWED_VIDEO_MIMES.has(mime);
    if (!isImage && !isVideo) {
      throw new BadRequestException(
        'Format non supporté. Formats acceptés : PNG, JPG, WebP, GIF, SVG, MP4, WebM, MOV.',
      );
    }
    const cleanName =
      String(file.originalname || 'media')
        .replace(/[\\/\x00-\x1f\x7f]/g, '_')
        .slice(0, 180) || 'media';

    const row = (
      await this.db.query(
        `INSERT INTO website_media (organisation_id, filename, mime_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, filename, mime_type, size_bytes`,
        [req.context.organisationId, cleanName, mime, file.buffer.length, file.buffer],
      )
    ).rows[0];

    return {
      id: row.id,
      url: `/api/website/media/${row.id}`,
      media_type: isVideo ? 'video' : 'image',
      filename: row.filename,
      mime_type: row.mime_type,
      size_bytes: row.size_bytes,
    };
  }

  async getMedia(mediaId: string, req: any, res: any) {
    const mid = id(mediaId);
    const row = (
      await this.db.query(
        'SELECT filename, mime_type, size_bytes, data FROM website_media WHERE id = $1',
        [mid],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Média introuvable');

    const buffer: Buffer = row.data;
    const total = buffer.length;
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (row.mime_type === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }

    const range = req?.headers?.range;
    if (range && typeof range === 'string' && range.startsWith('bytes=')) {
      const [startStr, endStr] = range.replace(/^bytes=/, '').split('-');
      const start = parseInt(startStr, 10);
      const end = endStr ? parseInt(endStr, 10) : total - 1;
      if (!isNaN(start) && start >= 0 && start < total && end >= start && end < total) {
        const chunk = buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', chunk.length);
        res.send(chunk);
        return;
      }
    }

    res.setHeader('Content-Length', total);
    res.send(buffer);
  }

  async createPost(req: TenantRequest, body: any) {
    if (!['admin', 'manager'].includes(req.context.role)) {
      throw new ForbiddenException('Seuls les administrateurs et responsables peuvent publier des articles');
    }
    const orgId = req.context.organisationId;
    const postTitle = text(body.title, 200);
    const postContent = text(body.content, 10000);
    const mediaUrl = optText(body.media_url, 500);
    const mediaType = !mediaUrl
      ? 'none'
      : ['image', 'video', 'none'].includes(body.media_type)
        ? body.media_type
        : 'image';

    const post = (
      await this.db.query(
        `INSERT INTO website_posts (organisation_id, title, content, media_url, media_type)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [orgId, postTitle, postContent, mediaUrl, mediaType],
      )
    ).rows[0];

    return post;
  }

  async deletePost(req: TenantRequest, postId: string) {
    if (!['admin', 'manager'].includes(req.context.role)) {
      throw new ForbiddenException();
    }
    const orgId = req.context.organisationId;
    const deleted = await this.db.query(
      'DELETE FROM website_posts WHERE id = $1 AND organisation_id = $2 RETURNING media_url',
      [id(postId), orgId],
    );
    const mediaId = extractMediaId(deleted.rows[0]?.media_url);
    if (mediaId) {
      await this.db
        .query('DELETE FROM website_media WHERE id = $1 AND organisation_id = $2', [
          mediaId,
          orgId,
        ])
        .catch(() => {});
    }
    return { success: true };
  }

  async getPublic(slug: string) {
    const cleanSlug = String(slug).toLowerCase().trim();
    if (!cleanSlug) {
      throw new NotFoundException('Site vitrine introuvable');
    }

    // 1. Direct match on slug or custom domain
    let siteRes = await this.db.query(
      `SELECT w.*, o.name AS organisation_name
       FROM organisation_websites w
       JOIN organisations o ON o.id = w.organisation_id
       WHERE (w.slug = $1 OR w.custom_domain = $1) AND w.is_published = true`,
      [cleanSlug],
    );

    // 2. Fallback: match by organisation ID or organisation name
    if (!siteRes.rowCount) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);
      let orgRes;
      if (isUuid) {
        orgRes = await this.db.query('SELECT id FROM organisations WHERE id = $1', [cleanSlug]);
      } else {
        orgRes = await this.db.query(
          `SELECT id FROM organisations
           WHERE lower(name) = $1
              OR lower(regexp_replace(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g'), '^-|-$', '', 'g')) = $1
              OR lower(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g')) = $1
           LIMIT 1`,
          [cleanSlug],
        );
      }

      if (orgRes.rowCount) {
        const orgId = orgRes.rows[0].id;
        await this.ensureWebsiteForOrg(orgId);
        siteRes = await this.db.query(
          `SELECT w.*, o.name AS organisation_name
           FROM organisation_websites w
           JOIN organisations o ON o.id = w.organisation_id
           WHERE w.organisation_id = $1`,
          [orgId],
        );
      }
    }

    if (!siteRes.rowCount) {
      throw new NotFoundException('Site vitrine introuvable ou actuellement indisponible');
    }

    const website = siteRes.rows[0];
    const posts = (
      await this.db.query(
        'SELECT * FROM website_posts WHERE organisation_id = $1 ORDER BY published_at DESC LIMIT 30',
        [website.organisation_id],
      )
    ).rows;

    return { website, posts };
  }

  async submitContact(slug: string, body: any) {
    const cleanSlug = String(slug).toLowerCase().trim();
    if (!cleanSlug) {
      throw new NotFoundException('Site vitrine introuvable');
    }

    let siteRes = await this.db.query(
      `SELECT w.organisation_id, w.title, o.name AS organisation_name
       FROM organisation_websites w
       JOIN organisations o ON o.id = w.organisation_id
       WHERE (w.slug = $1 OR w.custom_domain = $1) AND w.is_published = true`,
      [cleanSlug],
    );

    if (!siteRes.rowCount) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanSlug);
      let orgRes;
      if (isUuid) {
        orgRes = await this.db.query('SELECT id FROM organisations WHERE id = $1', [cleanSlug]);
      } else {
        orgRes = await this.db.query(
          `SELECT id FROM organisations
           WHERE lower(name) = $1
              OR lower(regexp_replace(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g'), '^-|-$', '', 'g')) = $1
           LIMIT 1`,
          [cleanSlug],
        );
      }
      if (orgRes.rowCount) {
        await this.ensureWebsiteForOrg(orgRes.rows[0].id);
        siteRes = await this.db.query(
          `SELECT w.organisation_id, w.title, o.name AS organisation_name
           FROM organisation_websites w
           JOIN organisations o ON o.id = w.organisation_id
           WHERE w.organisation_id = $1`,
          [orgRes.rows[0].id],
        );
      }
    }

    if (!siteRes.rowCount) {
      throw new NotFoundException('Site vitrine introuvable');
    }

    const { organisation_id: orgId, title: siteTitle } = siteRes.rows[0];

    const contactName = text(body.name, 100);
    const email = text(body.email, 120);
    const phone = body.phone ? text(body.phone, 50) : '';
    const subject = text(body.subject ?? 'Demande de devis / contact', 150);
    const message = text(body.message, 3000);

    if (!contactName || !message) {
      throw new BadRequestException('Veuillez renseigner votre nom et votre message.');
    }
    if (!email || !email.includes('@')) {
      throw new BadRequestException('Veuillez renseigner une adresse email valide.');
    }

    const adminRes = await this.db.query(
      `SELECT user_id FROM memberships WHERE organisation_id = $1 AND role = 'admin' ORDER BY user_id LIMIT 1`,
      [orgId],
    );
    const creatorId =
      adminRes.rows[0]?.user_id ??
      (
        await this.db.query(
          `SELECT user_id FROM memberships WHERE organisation_id = $1 ORDER BY user_id LIMIT 1`,
          [orgId],
        )
      ).rows[0]?.user_id;

    if (!creatorId) {
      throw new BadRequestException('Organisation temporairement indisponible pour recevoir des demandes.');
    }

    const catRes = await this.db.query(
      `SELECT name FROM ticket_categories
       WHERE organisation_id = $1 AND name IN ('Commercial', 'Général')
       ORDER BY CASE WHEN name = 'Commercial' THEN 1 ELSE 2 END
       LIMIT 1`,
      [orgId],
    );
    const category = catRes.rows[0]?.name ?? 'Général';

    const ticketTitle = `[Site Web] ${subject} - ${contactName}`.slice(0, 150);
    const ticketDesc = [
      `Demande reçue depuis le site vitrine (${siteTitle}) :`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `• Contact : ${contactName}`,
      `• Email : ${email}`,
      phone ? `• Téléphone : ${phone}` : null,
      `• Objet : ${subject}`,
      ``,
      `Message :`,
      message,
    ]
      .filter(Boolean)
      .join('\n');

    const ticketRes = await this.db.query(
      `INSERT INTO tickets (organisation_id, created_by, title, description, priority, category, status)
       VALUES ($1, $2, $3, $4, 'normal', $5, 'new')
       RETURNING id, created_at`,
      [orgId, creatorId, ticketTitle, ticketDesc, category],
    );

    const ticket = ticketRes.rows[0];

    await this.db.query(
      `INSERT INTO notifications (organisation_id, user_id, kind, target_type, target_id, title)
       VALUES ($1, $2, 'ticket', 'ticket', $3, $4)`,
      [
        orgId,
        creatorId,
        ticket.id,
        `Nouveau contact site web : ${contactName} (${subject})`,
      ],
    );

    return {
      success: true,
      ticketId: ticket.id,
      message: 'Votre message a été transmis avec succès. Notre équipe prendra contact avec vous dans les plus brefs délais.',
    };
  }
}
