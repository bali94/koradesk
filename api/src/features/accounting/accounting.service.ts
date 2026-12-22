import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditLogger } from '../../core/audit-logger.service';
import { DatabaseService } from '../../core/database.service';
import { TenantRequest } from '../../core/request.types';
import { id, manager, staff, text } from '../../core/security';
import { DocumentService } from '../document/document.service';
import {
  buildBankAnalysisPdf,
  buildFneAnalysisPdf,
  buildMissionLetterDocx,
  buildMissionLetterPdf,
  buildSageFormatFile,
  computeBankStatementAnalysis,
  computeFneBatchAnalysis,
  DEFAULT_GENERAL_CONDITIONS_TEXT,
  LogoAsset,
  MissionLetterMedia,
  normalizeBrandHex,
  normalizeNcc,
  padSageAccount,
  parseBankStatementCsv,
  parseBankStatementText,
  parseFneInvoiceText,
  parseFneUploadedFile,
  reconcileBankWithLedger,
  SageMecgEntry,
  suggestBankLedgerAccount,
} from './accounting.parsers';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse = require('pdf-parse');

function optText(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw new BadRequestException('Texte invalide');
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequestException('Texte trop long');
  return trimmed;
}

function toSageText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\t\r\n;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function toSageDate(isoDate: string | undefined | null): string {
  if (!isoDate) return '';
  const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}${m[2]}${m[1].slice(2)}`; // JJMMAA (standard Sage Ligne 100 v7)
}

function toSagePiece(invoiceNumber: string | undefined | null): string {
  const clean = toSageText(invoiceNumber, 30).replace(/\s+/g, '');
  if (clean.length <= 17) return clean;
  // Keep trailing digits so numFacture stays <= 17 chars (Sage 100 i7 v8.01 limit)
  return clean.slice(-17);
}

type SageExportOptions = {
  journalPurchase: string;
  journalSale: string;
  journalBank: string;
  accountLength: number;
  supplierAccount: string;
  clientAccount: string;
  tvaDeductibleAccount: string;
  tvaCollectedAccount: string;
  includeTiers: boolean;
};

function parseSageExportOptions(raw?: any): SageExportOptions {
  const accountLength = Math.max(5, Math.min(10, Number(raw?.accountLength) || 7));
  const cleanCode = (val: any, fallback: string, maxLen = 6) => {
    const s = toSageText(val, maxLen).replace(/\s+/g, '').toUpperCase();
    return s || fallback;
  };
  const cleanAcct = (val: any, fallback: string) => {
    const s = toSageText(val, 13).replace(/\s+/g, '');
    return padSageAccount(s || fallback, accountLength);
  };
  const includeTiers =
    raw?.includeTiers === false || raw?.includeTiers === '0' || raw?.includeTiers === 'false'
      ? false
      : true;
  return {
    journalPurchase: cleanCode(raw?.journalPurchase, 'ACH', 6),
    journalSale: cleanCode(raw?.journalSale, 'VTE', 6),
    journalBank: cleanCode(raw?.journalBank, 'BQE', 6),
    accountLength,
    supplierAccount: cleanAcct(raw?.supplierAccount, '4011000'),
    clientAccount: cleanAcct(raw?.clientAccount, '4111000'),
    tvaDeductibleAccount: cleanAcct(raw?.tvaDeductibleAccount, '4452000'),
    tvaCollectedAccount: cleanAcct(raw?.tvaCollectedAccount, '4431000'),
    includeTiers,
  };
}

@Injectable()
export class AccountingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly documents: DocumentService,
    @Optional() private readonly audit?: AuditLogger,
  ) {}

  /* =====================================================================
   * 1. LETTRES DE MISSION
   * ===================================================================== */
  private extractMediaUuidFromUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const m = String(url).match(/\/api\/website\/media\/([0-9a-f-]{36})/i);
    return m ? m[1] : null;
  }

  private async resolveMediaById(orgId: string, mediaId?: string | null): Promise<LogoAsset> {
    if (!mediaId) return null;
    try {
      const res = await this.db.query(
        'SELECT data, mime_type FROM website_media WHERE id=$1 AND organisation_id=$2',
        [id(mediaId), orgId],
      );
      const row = res.rows[0];
      if (!row || !row.data) return null;
      return { data: row.data, mime_type: row.mime_type || 'image/png' };
    } catch {
      return null;
    }
  }

  private async resolveLetterLogo(orgId: string, logoMediaId?: string | null): Promise<LogoAsset> {
    let mediaId: string | null = null;
    // Always prioritize permanent cabinet settings logo first
    const settingsRes = await this.db.query(
      'SELECT logo_media_id FROM accounting_cabinet_settings WHERE organisation_id=$1 LIMIT 1',
      [orgId],
    );
    mediaId = settingsRes.rows[0]?.logo_media_id || logoMediaId || null;
    if (!mediaId) {
      const siteRes = await this.db.query(
        'SELECT logo_url FROM organisation_websites WHERE organisation_id=$1 LIMIT 1',
        [orgId],
      );
      mediaId = this.extractMediaUuidFromUrl(siteRes.rows[0]?.logo_url);
    }
    return this.resolveMediaById(orgId, mediaId);
  }

  private async resolveLetterMediaBundle(orgId: string, row: any): Promise<MissionLetterMedia> {
    const rawIds: string[] = Array.isArray(row.client_image_media_ids)
      ? row.client_image_media_ids.slice(0, 3)
      : [];
    const [cabinetLogo, clientLogo, clientImages] = await Promise.all([
      this.resolveLetterLogo(orgId, row.logo_media_id),
      this.resolveMediaById(orgId, row.client_logo_media_id),
      Promise.all(rawIds.map((mid) => this.resolveMediaById(orgId, mid))),
    ]);
    return {
      cabinetLogo,
      clientLogo,
      clientImages: clientImages.filter((x): x is NonNullable<LogoAsset> => !!x),
    };
  }

  async getMissionLetterDefaults(req: TenantRequest) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const [orgRes, settingsRes, siteRes, lastLetterRes] = await Promise.all([
      this.db.query('SELECT name FROM organisations WHERE id=$1', [orgId]),
      this.db.query(
        'SELECT * FROM accounting_cabinet_settings WHERE organisation_id=$1 LIMIT 1',
        [orgId],
      ),
      this.db.query(
        'SELECT logo_url, primary_color FROM organisation_websites WHERE organisation_id=$1 LIMIT 1',
        [orgId],
      ),
      this.db.query(
        `SELECT cabinet_name, cabinet_network, signatory_name, signatory_title, signatory_ref,
                brand_color, logo_media_id, general_conditions
         FROM mission_letters
         WHERE organisation_id=$1
         ORDER BY created_at DESC
         LIMIT 1`,
        [orgId],
      ),
    ]);
    const cfg = settingsRes.rows[0];
    const last = lastLetterRes.rows[0];
    const site = siteRes.rows[0];
    const fallbackMediaId = this.extractMediaUuidFromUrl(site?.logo_url);
    const resolvedMediaId = cfg?.logo_media_id || last?.logo_media_id || fallbackMediaId || null;
    return {
      default_general_conditions: DEFAULT_GENERAL_CONDITIONS_TEXT,
      latest_branding: {
        cabinet_name: cfg?.cabinet_name || last?.cabinet_name || orgRes.rows[0]?.name || '',
        cabinet_network:
          cfg?.cabinet_network ?? last?.cabinet_network ?? 'Membre du réseau/Network Member Empacta',
        signatory_name: cfg?.signatory_name || last?.signatory_name || '',
        signatory_title: cfg?.signatory_title || last?.signatory_title || 'Associé, Manager technique',
        signatory_ref: cfg?.signatory_ref || last?.signatory_ref || '',
        brand_color: `#${normalizeBrandHex(cfg?.brand_color || last?.brand_color || site?.primary_color || '#0369A1')}`,
        logo_media_id: resolvedMediaId,
        logo_url: resolvedMediaId ? `/api/website/media/${resolvedMediaId}` : '',
        general_conditions: last?.general_conditions || DEFAULT_GENERAL_CONDITIONS_TEXT,
      },
    };
  }

  async saveCabinetSettings(req: TenantRequest, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const cabinetName = optText(body.cabinet_name, 150);
    const cabinetNetwork = optText(body.cabinet_network, 150);
    const brandColor = `#${normalizeBrandHex(body.brand_color)}`;
    const signatoryName = optText(body.signatory_name, 120);
    const signatoryTitle = optText(body.signatory_title, 120);
    const signatoryRef = optText(body.signatory_ref, 80);

    const row = (
      await this.db.query(
        `INSERT INTO accounting_cabinet_settings (
           organisation_id, cabinet_name, cabinet_network, brand_color,
           signatory_name, signatory_title, signatory_ref, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (organisation_id) DO UPDATE SET
           cabinet_name = EXCLUDED.cabinet_name,
           cabinet_network = EXCLUDED.cabinet_network,
           brand_color = EXCLUDED.brand_color,
           signatory_name = EXCLUDED.signatory_name,
           signatory_title = EXCLUDED.signatory_title,
           signatory_ref = EXCLUDED.signatory_ref,
           updated_at = now()
         RETURNING *`,
        [orgId, cabinetName, cabinetNetwork, brandColor, signatoryName, signatoryTitle, signatoryRef],
      )
    ).rows[0];

    return {
      ...row,
      logo_url: row.logo_media_id ? `/api/website/media/${row.logo_media_id}` : '',
    };
  }

  async uploadCabinetLogo(req: TenantRequest, file: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    if (!file || !file.buffer) {
      throw new BadRequestException('Aucun fichier logo reçu.');
    }
    const mime = String(file.mimetype || '').toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(mime)) {
      throw new BadRequestException('Format logo non supporté : utilisez PNG ou JPEG.');
    }
    if (file.buffer.length > 5242880) {
      throw new BadRequestException('Logo trop volumineux (max 5 Mo).');
    }
    const safeName = String(file.originalname || 'cabinet-logo.png').slice(0, 120);
    const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
    const inserted = (
      await this.db.query(
        `INSERT INTO website_media (organisation_id, filename, mime_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, filename, mime_type, size_bytes`,
        [orgId, safeName, normalizedMime, file.buffer.length, file.buffer],
      )
    ).rows[0];

    // Persist permanently for the cabinet once and for all
    await this.db.query(
      `INSERT INTO accounting_cabinet_settings (organisation_id, logo_media_id, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (organisation_id) DO UPDATE SET
         logo_media_id = EXCLUDED.logo_media_id,
         updated_at = now()`,
      [orgId, inserted.id],
    );

    return {
      id: inserted.id,
      url: `/api/website/media/${inserted.id}`,
      filename: inserted.filename,
      mime_type: inserted.mime_type,
      size_bytes: inserted.size_bytes,
    };
  }

  async removeCabinetLogo(req: TenantRequest) {
    staff(req.context);
    await this.db.query(
      `INSERT INTO accounting_cabinet_settings (organisation_id, logo_media_id, updated_at)
       VALUES ($1, NULL, now())
       ON CONFLICT (organisation_id) DO UPDATE SET
         logo_media_id = NULL,
         updated_at = now()`,
      [req.context.organisationId],
    );
    return { ok: true };
  }

  async uploadLetterMedia(req: TenantRequest, file: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    if (!file || !file.buffer) {
      throw new BadRequestException('Aucun fichier image reçu.');
    }
    const mime = String(file.mimetype || '').toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(mime)) {
      throw new BadRequestException('Format image non supporté : utilisez PNG ou JPEG.');
    }
    if (file.buffer.length > 5242880) {
      throw new BadRequestException('Image trop volumineuse (max 5 Mo).');
    }
    const safeName = String(file.originalname || 'image-client.png').slice(0, 120);
    const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
    const inserted = (
      await this.db.query(
        `INSERT INTO website_media (organisation_id, filename, mime_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, filename, mime_type, size_bytes`,
        [orgId, safeName, normalizedMime, file.buffer.length, file.buffer],
      )
    ).rows[0];
    return {
      id: inserted.id,
      url: `/api/website/media/${inserted.id}`,
      filename: inserted.filename,
      mime_type: inserted.mime_type,
      size_bytes: inserted.size_bytes,
    };
  }

  /* =====================================================================
   * 1 bis. PROFILS CLIENTS (LOGO, PHOTOS, COORDONNÉES RÉUTILISABLES)
   * ===================================================================== */
  private formatClientProfile(row: any) {
    const rawIds: string[] = Array.isArray(row.image_media_ids) ? row.image_media_ids : [];
    const images = rawIds
      .filter((x) => typeof x === 'string' && x.length > 10)
      .slice(0, 3)
      .map((mid) => ({ id: mid, url: `/api/website/media/${mid}` }));
    return {
      ...row,
      logo_url: row.logo_media_id ? `/api/website/media/${row.logo_media_id}` : '',
      images,
    };
  }

  private sanitizeClientProfileBody(body: any) {
    const clientName = text(body?.client_name, 160);
    const clientSubtitle = optText(body?.client_subtitle, 220);
    const legalForm = optText(body?.legal_form, 60) || 'SARL';
    const clientNcc = normalizeNcc(body?.client_ncc);
    const clientRccm = optText(body?.client_rccm, 100);
    const clientAddress = optText(body?.client_address, 260);
    const clientPhone = optText(body?.client_phone, 60);
    const clientEmail = optText(body?.client_email, 160);
    const directorTitle = optText(body?.director_title, 100) || 'Monsieur le Gérant';
    const directorName = optText(body?.director_name, 140);
    const activitySector = optText(body?.activity_sector, 140);
    const activityDescription = optText(body?.activity_description, 4000);
    let logoMediaId: string | null = null;
    if (body?.logo_media_id) {
      logoMediaId = id(String(body.logo_media_id));
    }
    const imageMediaIds: string[] = [];
    if (Array.isArray(body?.image_media_ids)) {
      for (const rawId of body.image_media_ids.slice(0, 3)) {
        if (rawId) {
          try {
            imageMediaIds.push(id(String(rawId)));
          } catch {
            // ignore invalid uuid
          }
        }
      }
    }
    return {
      clientName,
      clientSubtitle,
      legalForm,
      clientNcc,
      clientRccm,
      clientAddress,
      clientPhone,
      clientEmail,
      directorTitle,
      directorName,
      activitySector,
      activityDescription,
      logoMediaId,
      imageMediaIds,
    };
  }

  async listClientProfiles(req: TenantRequest, query?: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const q = String(query?.q ?? '').trim().slice(0, 120);
    const params: any[] = [orgId];
    let where = 'organisation_id = $1';
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (client_name ILIKE $2 OR client_ncc ILIKE $2 OR director_name ILIKE $2 OR activity_sector ILIKE $2)`;
    }
    const res = await this.db.query(
      `SELECT * FROM accounting_client_profiles
       WHERE ${where}
       ORDER BY updated_at DESC, client_name ASC
       LIMIT 200`,
      params,
    );
    return { items: res.rows.map((r: any) => this.formatClientProfile(r)) };
  }

  async createClientProfile(req: TenantRequest, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const p = this.sanitizeClientProfileBody(body);
    const inserted = (
      await this.db.query(
        `INSERT INTO accounting_client_profiles (
           organisation_id, client_name, client_subtitle, legal_form, client_ncc, client_rccm,
           client_address, client_phone, client_email, director_title, director_name,
           activity_sector, activity_description, logo_media_id, image_media_ids, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16)
         RETURNING *`,
        [
          orgId,
          p.clientName,
          p.clientSubtitle,
          p.legalForm,
          p.clientNcc,
          p.clientRccm,
          p.clientAddress,
          p.clientPhone,
          p.clientEmail,
          p.directorTitle,
          p.directorName,
          p.activitySector,
          p.activityDescription,
          p.logoMediaId,
          JSON.stringify(p.imageMediaIds),
          req.context.userId,
        ],
      )
    ).rows[0];
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'client_profile.create',
      entityType: 'client_profile',
      entityId: inserted.id,
      summary: `Création du profil client « ${p.clientName} »`,
    });
    return this.formatClientProfile(inserted);
  }

  async updateClientProfile(req: TenantRequest, profileId: string, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const validId = id(profileId);
    const p = this.sanitizeClientProfileBody(body);
    const res = await this.db.query(
      `UPDATE accounting_client_profiles
       SET client_name=$1, client_subtitle=$2, legal_form=$3, client_ncc=$4, client_rccm=$5,
           client_address=$6, client_phone=$7, client_email=$8, director_title=$9,
           director_name=$10, activity_sector=$11, activity_description=$12,
           logo_media_id=$13, image_media_ids=$14::jsonb, updated_at=now()
       WHERE id=$15 AND organisation_id=$16
       RETURNING *`,
      [
        p.clientName,
        p.clientSubtitle,
        p.legalForm,
        p.clientNcc,
        p.clientRccm,
        p.clientAddress,
        p.clientPhone,
        p.clientEmail,
        p.directorTitle,
        p.directorName,
        p.activitySector,
        p.activityDescription,
        p.logoMediaId,
        JSON.stringify(p.imageMediaIds),
        validId,
        orgId,
      ],
    );
    if (!res.rowCount) throw new NotFoundException('Profil client introuvable');
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'client_profile.update',
      entityType: 'client_profile',
      entityId: validId,
      summary: `Mise à jour du profil client « ${p.clientName} »`,
    });
    return this.formatClientProfile(res.rows[0]);
  }

  async deleteClientProfile(req: TenantRequest, profileId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM accounting_client_profiles WHERE id=$1 AND organisation_id=$2 RETURNING id, client_name',
      [id(profileId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Profil client introuvable');
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'client_profile.delete',
      entityType: 'client_profile',
      entityId: res.rows[0].id,
      summary: `Suppression du profil client « ${res.rows[0].client_name} »`,
    });
    return { ok: true };
  }

  async listMissionLetters(req: TenantRequest, query?: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '10'), 10) || 10));
    const offset = (page - 1) * pageSize;
    const q = String(query?.q ?? '').trim().slice(0, 120);
    const statusFilter = ['draft', 'sent', 'signed'].includes(String(query?.status ?? ''))
      ? String(query.status)
      : '';

    const whereParts: string[] = ['organisation_id=$1'];
    const params: any[] = [orgId];
    if (statusFilter) {
      params.push(statusFilter);
      whereParts.push(`status=$${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      whereParts.push(
        `(reference ILIKE ${p} OR client_name ILIKE ${p} OR director_name ILIKE ${p} OR activity_sector ILIKE ${p})`,
      );
    }
    const whereSql = whereParts.join(' AND ');

    const [statsRes, countRes, itemsRes] = await Promise.all([
      this.db.query(
        `SELECT count(*)::int AS all_count,
                count(*) FILTER (WHERE status='draft')::int AS draft_count,
                count(*) FILTER (WHERE status='sent')::int AS sent_count,
                count(*) FILTER (WHERE status='signed')::int AS signed_count
         FROM mission_letters
         WHERE organisation_id=$1`,
        [orgId],
      ),
      this.db.query(`SELECT count(*)::int AS total FROM mission_letters WHERE ${whereSql}`, params),
      this.db.query(
        `SELECT id, reference, client_name, legal_form, director_name, activity_sector,
                total_annual, effective_date, status, created_at
         FROM mission_letters
         WHERE ${whereSql}
         ORDER BY created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      ),
    ]);
    const st = statsRes.rows[0] || {};
    return {
      items: itemsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      counts: {
        all: st.all_count ?? 0,
        draft: st.draft_count ?? 0,
        sent: st.sent_count ?? 0,
        signed: st.signed_count ?? 0,
      },
      page,
      pageSize,
    };
  }

  async getMissionLetter(req: TenantRequest, letterId: string) {
    staff(req.context);
    const row = (
      await this.db.query(
        'SELECT * FROM mission_letters WHERE id=$1 AND organisation_id=$2',
        [id(letterId), req.context.organisationId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Lettre de mission introuvable');
    return row;
  }

  private async parseMissionLetterPayload(orgId: string, body: any) {
    const clientName = text(body.client_name, 160);
    const clientSubtitle = optText(body.client_subtitle, 200);
    const legalForm = optText(body.legal_form, 40) || 'SARL';
    const clientNcc = normalizeNcc(body.client_ncc);
    const clientRccm = optText(body.client_rccm, 100);
    const clientAddress = optText(body.client_address, 220);
    const directorTitle = optText(body.director_title, 100) || 'Directeur Général';
    const directorName = optText(body.director_name, 120);
    const activitySector = optText(body.activity_sector, 120);
    const activityDescription = optText(body.activity_description, 12000);
    const specificities = optText(body.specificities, 15000);
    const internalControls = optText(body.internal_controls, 15000);
    const generalConditions = optText(body.general_conditions, 40000);
    const cabinetNetwork = optText(body.cabinet_network, 120);
    const signatoryName = optText(body.signatory_name, 120);
    const signatoryTitle = optText(body.signatory_title, 120);
    const signatoryRef = optText(body.signatory_ref, 80);
    const brandColor = `#${normalizeBrandHex(body.brand_color)}`;
    let logoMediaId: string | null = null;
    if (body.logo_media_id) {
      const validId = id(String(body.logo_media_id));
      const check = await this.db.query(
        'SELECT id FROM website_media WHERE id=$1 AND organisation_id=$2',
        [validId, orgId],
      );
      if (check.rowCount) logoMediaId = validId;
    }

    let clientLogoMediaId: string | null = null;
    if (body.client_logo_media_id) {
      const validId = id(String(body.client_logo_media_id));
      const check = await this.db.query(
        'SELECT id FROM website_media WHERE id=$1 AND organisation_id=$2',
        [validId, orgId],
      );
      if (check.rowCount) clientLogoMediaId = validId;
    }

    const rawClientImageIds = Array.isArray(body.client_image_media_ids)
      ? body.client_image_media_ids.slice(0, 3)
      : [];
    const clientImageMediaIds: string[] = [];
    for (const rawMid of rawClientImageIds) {
      if (!rawMid) continue;
      try {
        const validMid = id(String(rawMid));
        const check = await this.db.query(
          'SELECT id FROM website_media WHERE id=$1 AND organisation_id=$2',
          [validMid, orgId],
        );
        if (check.rowCount && !clientImageMediaIds.includes(validMid)) {
          clientImageMediaIds.push(validMid);
        }
      } catch {
        // ignore invalid uuid
      }
    }

    const ALLOWED_FONTS = [
      'Times New Roman',
      'Arial',
      'Calibri',
      'Georgia',
      'Cambria',
      'Courier New',
    ];
    const requestedFont = optText(body.font_family, 40);
    const fontFamily = ALLOWED_FONTS.includes(requestedFont) ? requestedFont : 'Times New Roman';
    const rawSize = parseInt(String(body.font_size ?? '11'), 10);
    const fontSize = Number.isFinite(rawSize) ? Math.min(14, Math.max(9, rawSize)) : 11;
    const requestedStyle = optText(body.letter_style, 20);
    const letterStyle = ['classic', 'modern', 'sober'].includes(requestedStyle)
      ? requestedStyle
      : 'classic';
    const rawAccent = optText(body.accent_color, 16);
    const accentColor =
      rawAccent && /^#?[0-9a-fA-F]{6}$/.test(rawAccent)
        ? `#${rawAccent.replace('#', '').toUpperCase()}`
        : '#2E74B5';

    let cabinetName = optText(body.cabinet_name, 150);
    if (!cabinetName) {
      const org = (
        await this.db.query('SELECT name FROM organisations WHERE id=$1', [orgId])
      ).rows[0];
      cabinetName = org?.name || 'Cabinet Comptable';
    }

    const rawMissions = Array.isArray(body.missions) ? body.missions : [];
    const missions = rawMissions
      .slice(0, 20)
      .map((m: any) => {
        const monthly = Math.max(0, Math.round(Number(m.monthly) || 0));
        const annual = Math.max(
          0,
          Math.round(Number(m.annual) || (monthly > 0 ? monthly * 12 : 0)),
        );
        return {
          label: String(m.label || '').trim().slice(0, 200),
          monthly,
          annual,
        };
      })
      .filter((m: any) => m.label);

    if (!missions.length) {
      throw new BadRequestException('Ajoutez au moins une rubrique de mission.');
    }

    const totalAnnual = missions.reduce((sum: number, m: any) => sum + m.annual, 0);
    const effectiveDate =
      body.effective_date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.effective_date))
        ? String(body.effective_date)
        : new Date().toISOString().slice(0, 10);

    return {
      cabinetName,
      cabinetNetwork,
      brandColor,
      signatoryName,
      signatoryTitle,
      signatoryRef,
      logoMediaId,
      clientLogoMediaId,
      clientImageMediaIds,
      fontFamily,
      fontSize,
      letterStyle,
      accentColor,
      clientName,
      clientSubtitle,
      legalForm,
      clientNcc,
      clientRccm,
      clientAddress,
      directorTitle,
      directorName,
      activitySector,
      activityDescription,
      missions,
      specificities,
      internalControls,
      generalConditions,
      totalAnnual,
      effectiveDate,
    };
  }

  async createMissionLetter(req: TenantRequest, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const p = await this.parseMissionLetterPayload(orgId, body);

    const year = new Date().getFullYear();
    const seqRes = await this.db.query(
      'SELECT count(*)::int AS cnt FROM mission_letters WHERE organisation_id=$1 AND EXTRACT(YEAR FROM created_at)=$2',
      [orgId, year],
    );
    const nextNum = String((seqRes.rows[0]?.cnt ?? 0) + 1).padStart(3, '0');
    const reference = optText(body.reference, 40) || `${nextNum}/${year}`;

    const row = (
      await this.db.query(
        `INSERT INTO mission_letters (
           organisation_id, reference, cabinet_name, cabinet_network, brand_color,
           signatory_name, signatory_title, signatory_ref, logo_media_id,
           client_logo_media_id, client_image_media_ids,
           font_family, font_size, letter_style, accent_color,
           client_name, client_subtitle, legal_form, client_ncc, client_rccm, client_address,
           director_title, director_name, activity_sector, activity_description,
           missions, specificities, internal_controls, general_conditions,
           total_annual, effective_date, status, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb,$27,$28,$29,$30,$31::date,'draft',$32)
         RETURNING *`,
        [
          orgId,
          reference,
          p.cabinetName,
          p.cabinetNetwork,
          p.brandColor,
          p.signatoryName,
          p.signatoryTitle,
          p.signatoryRef,
          p.logoMediaId,
          p.clientLogoMediaId,
          JSON.stringify(p.clientImageMediaIds),
          p.fontFamily,
          p.fontSize,
          p.letterStyle,
          p.accentColor,
          p.clientName,
          p.clientSubtitle,
          p.legalForm,
          p.clientNcc,
          p.clientRccm,
          p.clientAddress,
          p.directorTitle,
          p.directorName,
          p.activitySector,
          p.activityDescription,
          JSON.stringify(p.missions),
          p.specificities,
          p.internalControls,
          p.generalConditions,
          p.totalAnnual,
          p.effectiveDate,
          req.context.userId,
        ],
      )
    ).rows[0];
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'letter.create',
      entityType: 'mission_letter',
      entityId: row.id,
      summary: `Création lettre de mission N° ${row.reference} (${row.client_name})`,
    });
    return row;
  }

  async updateMissionLetter(req: TenantRequest, letterId: string, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const validId = id(letterId);

    // Quick status-only update
    const keys = Object.keys(body || {});
    if (keys.length === 1 && keys[0] === 'status') {
      const status = String(body.status || '');
      if (!['draft', 'sent', 'signed'].includes(status)) {
        throw new BadRequestException('Statut invalide');
      }
      const row = await this.db.query(
        `UPDATE mission_letters SET status=$1, updated_at=now() WHERE id=$2 AND organisation_id=$3 RETURNING *`,
        [status, validId, orgId],
      );
      if (!row.rowCount) throw new NotFoundException('Lettre de mission introuvable');
      return row.rows[0];
    }

    // Full letter edit
    const p = await this.parseMissionLetterPayload(orgId, body);
    const reference = optText(body.reference, 40);
    const status =
      body.status && ['draft', 'sent', 'signed'].includes(String(body.status))
        ? String(body.status)
        : null;

    const row = await this.db.query(
      `UPDATE mission_letters
       SET reference = COALESCE(NULLIF($1, ''), reference),
           cabinet_name = $2,
           cabinet_network = $3,
           brand_color = $4,
           signatory_name = $5,
           signatory_title = $6,
           signatory_ref = $7,
           logo_media_id = $8,
           client_logo_media_id = $9,
           client_image_media_ids = $10::jsonb,
           font_family = $11,
           font_size = $12,
           letter_style = $13,
           accent_color = $14,
           client_name = $15,
           client_subtitle = $16,
           legal_form = $17,
           client_ncc = $18,
           client_rccm = $19,
           client_address = $20,
           director_title = $21,
           director_name = $22,
           activity_sector = $23,
           activity_description = $24,
           missions = $25::jsonb,
           specificities = $26,
           internal_controls = $27,
           general_conditions = $28,
           total_annual = $29,
           effective_date = $30::date,
           status = COALESCE($31, status),
           updated_at = now()
       WHERE id = $32 AND organisation_id = $33
       RETURNING *`,
      [
        reference,
        p.cabinetName,
        p.cabinetNetwork,
        p.brandColor,
        p.signatoryName,
        p.signatoryTitle,
        p.signatoryRef,
        p.logoMediaId,
        p.clientLogoMediaId,
        JSON.stringify(p.clientImageMediaIds),
        p.fontFamily,
        p.fontSize,
        p.letterStyle,
        p.accentColor,
        p.clientName,
        p.clientSubtitle,
        p.legalForm,
        p.clientNcc,
        p.clientRccm,
        p.clientAddress,
        p.directorTitle,
        p.directorName,
        p.activitySector,
        p.activityDescription,
        JSON.stringify(p.missions),
        p.specificities,
        p.internalControls,
        p.generalConditions,
        p.totalAnnual,
        p.effectiveDate,
        status,
        validId,
        orgId,
      ],
    );
    if (!row.rowCount) throw new NotFoundException('Lettre de mission introuvable');
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'letter.update',
      entityType: 'mission_letter',
      entityId: validId,
      summary: `Modification lettre de mission N° ${row.rows[0].reference} (${row.rows[0].client_name})`,
    });
    return row.rows[0];
  }

  async deleteMissionLetter(req: TenantRequest, letterId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM mission_letters WHERE id=$1 AND organisation_id=$2 RETURNING id, reference, client_name',
      [id(letterId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Lettre de mission introuvable');
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'letter.delete',
      entityType: 'mission_letter',
      entityId: res.rows[0].id,
      summary: `Suppression lettre de mission N° ${res.rows[0].reference} (${res.rows[0].client_name})`,
    });
    return { ok: true };
  }

  async downloadMissionLetterDocx(req: TenantRequest, letterId: string, res: any) {
    staff(req.context);
    const row = (
      await this.db.query(
        'SELECT * FROM mission_letters WHERE id=$1 AND organisation_id=$2',
        [id(letterId), req.context.organisationId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Lettre de mission introuvable');

    const media = await this.resolveLetterMediaBundle(req.context.organisationId, row);
    const buffer = await buildMissionLetterDocx(row, media);
    const safeClient = String(row.client_name || 'client')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const filename = `Lettre_Mission_${String(row.reference).replace(/\//g, '-')}_${safeClient}.docx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }

  async downloadMissionLetterPdf(req: TenantRequest, letterId: string, res: any) {
    staff(req.context);
    const row = (
      await this.db.query(
        'SELECT * FROM mission_letters WHERE id=$1 AND organisation_id=$2',
        [id(letterId), req.context.organisationId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Lettre de mission introuvable');

    const media = await this.resolveLetterMediaBundle(req.context.organisationId, row);
    const buffer = await buildMissionLetterPdf(row, media);
    const safeClient = String(row.client_name || 'client')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const filename = `Lettre_Mission_${String(row.reference).replace(/\//g, '-')}_${safeClient}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }

  async saveMissionLetterToFolder(req: TenantRequest, letterId: string, body: any) {
    staff(req.context);
    const folderId = id(body?.folder_id);
    const row = (
      await this.db.query(
        'SELECT * FROM mission_letters WHERE id=$1 AND organisation_id=$2',
        [id(letterId), req.context.organisationId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Lettre de mission introuvable');

    const fmt = String(body?.format || 'both');
    const modes: Array<'pdf' | 'docx'> =
      fmt === 'pdf' ? ['pdf'] : fmt === 'docx' ? ['docx'] : ['pdf', 'docx'];
    const media = await this.resolveLetterMediaBundle(req.context.organisationId, row);
    const safeClient = String(row.client_name || 'client')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const safeRef = String(row.reference || 'LM').replace(/\//g, '-');

    const saved: any[] = [];
    let folderName = '';
    let rootFolderId = folderId;
    for (const mode of modes) {
      const buffer =
        mode === 'pdf'
          ? await buildMissionLetterPdf(row, media)
          : await buildMissionLetterDocx(row, media);
      const filename = `Lettre_Mission_${safeRef}_${safeClient}.${mode}`;
      const mimeType =
        mode === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const res = await this.documents.saveGeneratedFileToFolder(req, folderId, {
        filename,
        mimeType,
        data: buffer,
        source: mode === 'pdf' ? 'letter_pdf' : 'letter_docx',
        notes: `Lettre de mission N° ${row.reference} — ${row.client_name}`,
      });
      folderName = res.folder_name;
      rootFolderId = res.root_folder_id || folderId;
      saved.push(res.file);
    }

    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'letter.save_to_folder',
      entityType: 'document_folder',
      entityId: folderId,
      summary: `Archivage Lettre de mission N° ${row.reference} (${saved.map((f) => f.filename).join(', ')}) dans « ${folderName} »`,
      details: { folder_id: folderId, root_folder_id: rootFolderId },
    });
    return { ok: true, folder_name: folderName, files: saved };
  }

  /* =====================================================================
   * 2. IMPORT MASSIF FACTURES FNE (DGI CÔTE D'IVOIRE)
   * ===================================================================== */
  async listFneBatches(req: TenantRequest, query?: any) {
    staff(req.context);
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '10'), 10) || 10));
    const offset = (page - 1) * pageSize;

    const [countRes, itemsRes] = await Promise.all([
      this.db.query(
        'SELECT count(*)::int AS total FROM accounting_fne_batches WHERE organisation_id=$1',
        [req.context.organisationId],
      ),
      this.db.query(
        `SELECT * FROM accounting_fne_batches
         WHERE organisation_id=$1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [req.context.organisationId, pageSize, offset],
      ),
    ]);
    return {
      items: itemsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async getFneBatch(req: TenantRequest, batchId: string, query?: any) {
    staff(req.context);
    const bid = id(batchId);
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(query?.pageSize ?? '25'), 10) || 25));
    const offset = (page - 1) * pageSize;

    const batchRes = await this.db.query(
      'SELECT * FROM accounting_fne_batches WHERE id=$1 AND organisation_id=$2',
      [bid, req.context.organisationId],
    );
    if (!batchRes.rowCount) throw new NotFoundException('Lot FNE introuvable');

    const [countRes, invRes] = await Promise.all([
      this.db.query(
        'SELECT count(*)::int AS total FROM accounting_fne_invoices WHERE organisation_id=$1 AND batch_id=$2',
        [req.context.organisationId, bid],
      ),
      this.db.query(
        `SELECT id, batch_id, filename, invoice_number, invoice_date, direction,
                supplier_name, supplier_ncc, client_name, client_ncc, payment_mode,
                total_ht, total_tva, other_taxes, total_ttc, tva_category, tva_rate,
                journal_code, account_code, third_party_account,
                is_asset_alert, arithmetic_ok, is_duplicate, notes
         FROM accounting_fne_invoices
         WHERE organisation_id=$1 AND batch_id=$2
         ORDER BY invoice_date ASC, id ASC
         LIMIT $3 OFFSET $4`,
        [req.context.organisationId, bid, pageSize, offset],
      ),
    ]);
    return {
      batch: batchRes.rows[0],
      invoices: invRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async importFneInvoices(req: TenantRequest, body: any, files: any[]) {
    staff(req.context);
    if (!Array.isArray(files) || !files.length) {
      throw new BadRequestException(
        'Sélectionnez au moins un fichier FNE (PDF, ZIP, Excel, CSV, JSON ou XML).',
      );
    }
    const orgId = req.context.organisationId;
    const dossierName = optText(body?.dossier_name, 140) || 'Dossier Client FNE';
    const dossierNcc = normalizeNcc(body?.dossier_ncc);
    const existingBatchId = body?.batch_id ? id(String(body.batch_id)) : null;

    // Parse all supported DGI FNE formats (PDF, ZIP archives, Excel .xlsx/.xls, CSV, JSON, XML)
    const validFiles = files.filter((f) => f?.buffer?.length);
    const rawParsed: any[] = [];
    const skippedFiles: Array<{ filename: string; reason: string }> = [];
    for (const f of files) {
      if (!f?.buffer?.length) {
        skippedFiles.push({
          filename: String(f?.originalname || 'fichier'),
          reason: 'Fichier vide (0 octet).',
        });
      }
    }
    const CONCURRENCY = 8;
    for (let i = 0; i < validFiles.length; i += CONCURRENCY) {
      const slice = validFiles.slice(i, i + CONCURRENCY);
      const chunkResults = await Promise.all(
        slice.map(async (file) => {
          const fname = String(file?.originalname || 'fichier');
          try {
            const list = await parseFneUploadedFile(file, dossierNcc, pdfParse);
            if (!Array.isArray(list) || !list.length) {
              skippedFiles.push({
                filename: fname,
                reason:
                  /\.zip$/i.test(fname)
                    ? 'Archive ZIP vide ou ne contenant aucune facture FNE exploitable.'
                    : /\.pdf$/i.test(fname)
                      ? 'PDF sans texte exploitable (scan image ou document non reconnu comme facture FNE DGI).'
                      : 'Aucune ligne de facture FNE valide détectée (vérifiez les colonnes ou le format).',
              });
              return [];
            }
            return list;
          } catch (err: any) {
            const msg = String(err?.message || 'Erreur de lecture');
            let reason = msg;
            if (/corrupted|end of central directory|encrypted/i.test(msg)) {
              reason = 'Archive ZIP corrompue ou protégée par mot de passe.';
            } else if (/invalid pdf|password|xref/i.test(msg)) {
              reason = 'PDF corrompu ou protégé par mot de passe.';
            }
            skippedFiles.push({ filename: fname, reason: reason.slice(0, 180) });
            return [];
          }
        }),
      );
      for (const list of chunkResults) {
        if (Array.isArray(list) && list.length) {
          rawParsed.push(...list);
        }
      }
    }

    if (!rawParsed.length) {
      const details = skippedFiles
        .slice(0, 5)
        .map((s) => `« ${s.filename} » : ${s.reason}`)
        .join(' | ');
      throw new BadRequestException(
        details
          ? `Aucune facture FNE exploitable extraite. Détails : ${details}`
          : 'Aucune facture FNE exploitable détectée dans les fichiers importés (formats supportés : PDF, ZIP, Excel .xlsx/.xls, CSV, JSON, XML).',
      );
    }

    // Indexed duplicate lookup ONLY for the invoice numbers in this chunk (O(1) even with 500k rows)
    const candidateNumbers = Array.from(
      new Set(rawParsed.map((p) => p.invoice_number).filter(Boolean)),
    );
    const seenNumbers = new Set<string>();
    if (candidateNumbers.length) {
      const existingRes = await this.db.query(
        'SELECT invoice_number FROM accounting_fne_invoices WHERE organisation_id=$1 AND invoice_number = ANY($2::text[])',
        [orgId, candidateNumbers],
      );
      for (const r of existingRes.rows) {
        if (r.invoice_number) seenNumbers.add(String(r.invoice_number));
      }
    }

    const parsedList = rawParsed.map((parsed) => {
      const isDuplicate = Boolean(parsed.invoice_number && seenNumbers.has(parsed.invoice_number));
      if (parsed.invoice_number) seenNumbers.add(parsed.invoice_number);
      return { ...parsed, is_duplicate: isDuplicate };
    });

    const totalHt = parsedList.reduce((s, x) => s + (x.is_duplicate ? 0 : x.total_ht), 0);
    const totalTva = parsedList.reduce((s, x) => s + (x.is_duplicate ? 0 : x.total_tva), 0);
    const totalTtc = parsedList.reduce((s, x) => s + (x.is_duplicate ? 0 : x.total_ttc), 0);
    const duplicatesCount = parsedList.filter((x) => x.is_duplicate).length;
    const alertsCount = parsedList.filter((x) => x.is_asset_alert || !x.arithmetic_ok).length;

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      let batch: any;
      if (existingBatchId) {
        const upd = await client.query(
          `UPDATE accounting_fne_batches
           SET invoice_count = invoice_count + $3,
               total_ht = total_ht + $4,
               total_tva = total_tva + $5,
               total_ttc = total_ttc + $6,
               duplicates_count = duplicates_count + $7,
               alerts_count = alerts_count + $8
           WHERE id = $1 AND organisation_id = $2
           RETURNING *`,
          [
            existingBatchId,
            orgId,
            parsedList.length,
            totalHt,
            totalTva,
            totalTtc,
            duplicatesCount,
            alertsCount,
          ],
        );
        if (!upd.rowCount) throw new NotFoundException('Lot FNE introuvable');
        batch = upd.rows[0];
      } else {
        batch = (
          await client.query(
            `INSERT INTO accounting_fne_batches (
               organisation_id, dossier_name, dossier_ncc, invoice_count,
               total_ht, total_tva, total_ttc, duplicates_count, alerts_count, created_by
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             RETURNING *`,
            [
              orgId,
              dossierName,
              dossierNcc,
              parsedList.length,
              totalHt,
              totalTva,
              totalTtc,
              duplicatesCount,
              alertsCount,
              req.context.userId,
            ],
          )
        ).rows[0];
      }

      for (const inv of parsedList) {
        await client.query(
          `INSERT INTO accounting_fne_invoices (
             organisation_id, batch_id, filename, invoice_number, invoice_date, direction,
             supplier_name, supplier_ncc, client_name, client_ncc, payment_mode,
             total_ht, total_tva, other_taxes, total_ttc, tva_category, tva_rate,
             journal_code, account_code, third_party_account,
             is_asset_alert, arithmetic_ok, is_duplicate, notes, items
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25::jsonb)`,
          [
            orgId,
            batch.id,
            inv.filename,
            inv.invoice_number,
            inv.invoice_date,
            inv.direction,
            inv.supplier_name,
            inv.supplier_ncc,
            inv.client_name,
            inv.client_ncc,
            inv.payment_mode,
            inv.total_ht,
            inv.total_tva,
            inv.other_taxes,
            inv.total_ttc,
            inv.tva_category,
            inv.tva_rate,
            inv.journal_code,
            inv.account_code,
            inv.third_party_account,
            inv.is_asset_alert,
            inv.arithmetic_ok,
            inv.is_duplicate,
            inv.notes,
            JSON.stringify(inv.items),
          ],
        );
      }

      await client.query('COMMIT');
      return {
        batch,
        chunk_count: parsedList.length,
        imported: parsedList.length,
        duplicates: duplicatesCount,
        alerts: alertsCount,
        skipped_files: skippedFiles,
      };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async updateFneInvoice(req: TenantRequest, invoiceId: string, body: any) {
    staff(req.context);
    const accountCode = body.account_code !== undefined ? optText(body.account_code, 20) : null;
    const thirdParty = body.third_party_account !== undefined ? optText(body.third_party_account, 24) : null;
    const journalCode = body.journal_code !== undefined ? optText(body.journal_code, 10) : null;
    const direction =
      body.direction && ['purchase', 'sale'].includes(body.direction) ? body.direction : null;
    const res = await this.db.query(
      `UPDATE accounting_fne_invoices
       SET account_code = COALESCE($1, account_code),
           third_party_account = COALESCE($2, third_party_account),
           journal_code = COALESCE($3, journal_code),
           direction = COALESCE($4, direction)
       WHERE id=$5 AND organisation_id=$6
       RETURNING *`,
      [accountCode, thirdParty, journalCode, direction, id(invoiceId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Facture FNE introuvable');
    return res.rows[0];
  }

  async importFneFromDocument(req: TenantRequest, docId: string, body?: any) {
    staff(req.context);
    const file = await this.documents.readFileForTenant(req, docId);
    const dossierName = optText(body?.dossier_name, 140) || file.client_name || file.folder_name || 'Dossier Client';
    let dossierNcc = optText(body?.dossier_ncc, 32);
    if (!dossierNcc && dossierName) {
      const prof = await this.db.query(
        `SELECT client_ncc FROM accounting_client_profiles
         WHERE organisation_id = $1 AND LOWER(client_name) = LOWER($2)
         LIMIT 1`,
        [req.context.organisationId, dossierName],
      );
      dossierNcc = prof.rows[0]?.client_ncc || '';
    }
    const syntheticFile = {
      originalname: file.filename,
      mimetype: file.mime_type,
      buffer: file.data,
      size: file.data.length,
    };
    const result = await this.importFneInvoices(
      req,
      { dossier_name: dossierName, dossier_ncc: dossierNcc },
      [syntheticFile],
    );
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'fne.import_from_document',
      entityType: 'document_file',
      entityId: file.id,
      summary: `Traitement FNE lancé depuis le dossier « ${file.folder_name} » (${file.filename})`,
      details: { folder_id: file.folder_id, root_folder_id: file.root_folder_id, batch_id: result?.batch?.id },
    });
    return result;
  }

  async importBankFromDocument(req: TenantRequest, docId: string, body?: any) {
    staff(req.context);
    const file = await this.documents.readFileForTenant(req, docId);
    const dossierName = optText(body?.dossier_name, 140) || file.client_name || file.folder_name || 'Dossier Client Banque';
    const syntheticFile = {
      originalname: file.filename,
      mimetype: file.mime_type,
      buffer: file.data,
      size: file.data.length,
    };
    const result = await this.importBankStatement(
      req,
      { dossier_name: dossierName },
      syntheticFile,
    );
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'bank.import_from_document',
      entityType: 'document_file',
      entityId: file.id,
      summary: `Traitement bancaire lancé depuis le dossier « ${file.folder_name} » (${file.filename})`,
      details: { folder_id: file.folder_id, root_folder_id: file.root_folder_id, statement_id: result?.id },
    });
    return result;
  }

  async importFneFromFolder(req: TenantRequest, folderId: string, body?: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const periodLabel = body?.period_label ? String(body.period_label).trim() : '';
    const onlyPending = body?.only_pending === true || body?.only_pending === '1';

    const refData = await this.documents.listFolderFileRefsForImport(req, folderId, {
      period_label: periodLabel || undefined,
      only_pending: onlyPending,
    });
    const folder = refData.folder;
    const fneFileRegex = /\.(pdf|zip|xlsx|xls|csv|json|xml|txt)$/i;
    const compatible = refData.files.filter((f: any) => fneFileRegex.test(String(f.filename || '')));
    const incompatible = refData.files.filter((f: any) => !fneFileRegex.test(String(f.filename || '')));

    if (!compatible.length) {
      const scopeTxt = periodLabel ? ` pour la période ${periodLabel}` : '';
      const pendingTxt = onlyPending ? ' avec le statut « À vérifier »' : '';
      throw new BadRequestException(
        `Aucun fichier FNE compatible (PDF, ZIP, Excel, CSV, JSON, XML) trouvé dans « ${folder.name} »${scopeTxt}${pendingTxt}.`,
      );
    }

    const baseName = optText(body?.dossier_name, 120) || folder.client_name || folder.name || 'Dossier Client';
    const dossierName = periodLabel ? `${baseName} (${periodLabel})` : baseName;
    let dossierNcc = optText(body?.dossier_ncc, 32);
    if (!dossierNcc && baseName) {
      const prof = await this.db.query(
        `SELECT client_ncc FROM accounting_client_profiles
         WHERE organisation_id = $1 AND LOWER(client_name) = LOWER($2)
         LIMIT 1`,
        [orgId, baseName],
      );
      dossierNcc = prof.rows[0]?.client_ncc || '';
    }

    const skippedFiles: Array<{ filename: string; reason: string }> = incompatible.map((f: any) => ({
      filename: String(f.filename || 'fichier'),
      reason: 'Format non pris en charge pour FNE (formats acceptés : PDF, ZIP, Excel, CSV, JSON, XML).',
    }));

    let consolidatedBatch: any = null;
    let totalImported = 0;
    let totalDuplicates = 0;
    let totalAlerts = 0;
    const okFileIds: string[] = [];

    // Stream in small chunks of 10 files from Postgres to keep RAM usage low even for 3,000+ PDFs
    const CHUNK = 10;
    for (let i = 0; i < compatible.length; i += CHUNK) {
      const sliceRefs = compatible.slice(i, i + CHUNK);
      const rows = await this.documents.readFilesBatchForOrg(
        orgId,
        sliceRefs.map((r: any) => r.id),
      );
      if (!rows.length) continue;

      const syntheticFiles = rows.map((r: any) => ({
        originalname: r.filename,
        mimetype: r.mime_type,
        buffer: r.data,
        size: r.size_bytes,
      }));
      try {
        const res = await this.importFneInvoices(
          req,
          {
            dossier_name: dossierName,
            dossier_ncc: dossierNcc,
            batch_id: consolidatedBatch?.id || undefined,
          },
          syntheticFiles,
        );
        consolidatedBatch = res.batch;
        totalImported += res.imported || 0;
        totalDuplicates += res.duplicates || 0;
        totalAlerts += res.alerts || 0;
        const skippedSet = new Set((res.skipped_files || []).map((s: any) => s.filename));
        for (const s of res.skipped_files || []) {
          skippedFiles.push(s);
        }
        for (const r of rows) {
          if (!skippedSet.has(r.filename)) okFileIds.push(r.id);
        }
      } catch (err: any) {
        const msg = String(err?.message || 'Erreur lors de l’extraction du paquet.');
        for (const r of rows) {
          skippedFiles.push({ filename: r.filename, reason: msg.slice(0, 180) });
        }
      }
    }

    if (!consolidatedBatch) {
      const preview = skippedFiles
        .slice(0, 5)
        .map((s) => `« ${s.filename} » : ${s.reason}`)
        .join(' | ');
      throw new BadRequestException(
        `Aucune facture FNE valide n’a pu être extraite des ${compatible.length} fichier(s) du dossier. Détails : ${preview}`,
      );
    }

    if (okFileIds.length) {
      await this.documents.markFilesReviewStatus(orgId, okFileIds, 'validated');
    }

    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'fne.import_from_folder',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Traitement massif FNE du dossier « ${folder.name} »${periodLabel ? ' (' + periodLabel + ')' : ''} : ${totalImported} facture(s) extraites depuis ${okFileIds.length}/${compatible.length} fichier(s)`,
      details: {
        folder_id: folder.id,
        root_folder_id: folder.root_folder_id,
        batch_id: consolidatedBatch.id,
        skipped_count: skippedFiles.length,
      },
    });

    return {
      batch: consolidatedBatch,
      files_scanned: compatible.length,
      files_processed: okFileIds.length,
      invoices_imported: totalImported,
      duplicates_count: totalDuplicates,
      alerts_count: totalAlerts,
      skipped_files: skippedFiles.slice(0, 100),
      skipped_total: skippedFiles.length,
    };
  }

  async deleteFneBatch(req: TenantRequest, batchId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM accounting_fne_batches WHERE id=$1 AND organisation_id=$2 RETURNING id',
      [id(batchId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Lot FNE introuvable');
    return { ok: true };
  }

  async deleteFneInvoice(req: TenantRequest, invoiceId: string) {
    manager(req.context);
    const orgId = req.context.organisationId;
    const del = await this.db.query(
      'DELETE FROM accounting_fne_invoices WHERE id=$1 AND organisation_id=$2 RETURNING id, batch_id',
      [id(invoiceId), orgId],
    );
    if (!del.rowCount) throw new NotFoundException('Facture FNE introuvable');
    const batchId = del.rows[0].batch_id;
    const updatedBatch = await this.db.query(
      `UPDATE accounting_fne_batches b
       SET invoice_count = stats.cnt,
           total_ht = stats.sum_ht,
           total_tva = stats.sum_tva,
           total_ttc = stats.sum_ttc,
           duplicates_count = stats.dup_cnt,
           alerts_count = stats.alert_cnt
       FROM (
         SELECT COUNT(*)::int AS cnt,
                COALESCE(SUM(total_ht), 0) AS sum_ht,
                COALESCE(SUM(total_tva), 0) AS sum_tva,
                COALESCE(SUM(total_ttc), 0) AS sum_ttc,
                COUNT(*) FILTER (WHERE is_duplicate)::int AS dup_cnt,
                COUNT(*) FILTER (WHERE is_asset_alert OR NOT arithmetic_ok)::int AS alert_cnt
         FROM accounting_fne_invoices
         WHERE batch_id=$1 AND organisation_id=$2
       ) stats
       WHERE b.id=$1 AND b.organisation_id=$2
       RETURNING b.*`,
      [batchId, orgId],
    );
    return { ok: true, batch: updatedBatch.rows[0] || null };
  }

  private parseUuidIds(rawIds: unknown, label: string): string[] {
    if (!Array.isArray(rawIds) || !rawIds.length) {
      throw new BadRequestException(`Sélectionnez au moins un élément (${label}) à supprimer.`);
    }
    const clean = Array.from(
      new Set(
        rawIds
          .slice(0, 500)
          .map((v) => {
            try {
              return id(String(v));
            } catch {
              return null;
            }
          })
          .filter((v): v is string => !!v),
      ),
    );
    if (!clean.length) {
      throw new BadRequestException('Identifiants invalides.');
    }
    return clean;
  }

  async bulkDeleteMissionLetters(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    const ids = this.parseUuidIds(rawIds, 'lettre de mission');
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      'DELETE FROM mission_letters WHERE organisation_id=$1 AND id = ANY($2::uuid[]) RETURNING id, reference',
      [orgId, ids],
    );
    if (res.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'cabinet',
        action: 'mission_letter.bulk_delete',
        entityType: 'mission_letter',
        entityId: res.rows[0].id,
        summary: `Suppression groupée de ${res.rowCount} lettre(s) de mission`,
        details: { count: res.rowCount },
      });
    }
    return { ok: true, deleted: res.rowCount || 0 };
  }

  async bulkDeleteClientProfiles(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    const ids = this.parseUuidIds(rawIds, 'profil client');
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      'DELETE FROM accounting_client_profiles WHERE organisation_id=$1 AND id = ANY($2::uuid[]) RETURNING id, client_name',
      [orgId, ids],
    );
    if (res.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'cabinet',
        action: 'client_profile.bulk_delete',
        entityType: 'accounting_client_profile',
        entityId: res.rows[0].id,
        summary: `Suppression groupée de ${res.rowCount} profil(s) client(s)`,
        details: { count: res.rowCount },
      });
    }
    return { ok: true, deleted: res.rowCount || 0 };
  }

  async bulkDeleteFneBatches(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    const ids = this.parseUuidIds(rawIds, 'lot FNE');
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      'DELETE FROM accounting_fne_batches WHERE organisation_id=$1 AND id = ANY($2::uuid[]) RETURNING id, dossier_name',
      [orgId, ids],
    );
    if (res.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'cabinet',
        action: 'fne_batch.bulk_delete',
        entityType: 'accounting_fne_batch',
        entityId: res.rows[0].id,
        summary: `Suppression groupée de ${res.rowCount} lot(s) FNE`,
        details: { count: res.rowCount },
      });
    }
    return { ok: true, deleted: res.rowCount || 0 };
  }

  async bulkDeleteFneInvoices(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    const ids = this.parseUuidIds(rawIds, 'facture FNE');
    const orgId = req.context.organisationId;
    const del = await this.db.query(
      'DELETE FROM accounting_fne_invoices WHERE organisation_id=$1 AND id = ANY($2::uuid[]) RETURNING id, batch_id',
      [orgId, ids],
    );
    const batchIds = Array.from(new Set(del.rows.map((r: any) => r.batch_id).filter(Boolean)));
    let lastBatch: any = null;
    for (const batchId of batchIds) {
      const upd = await this.db.query(
        `UPDATE accounting_fne_batches b
         SET invoice_count = stats.cnt,
             total_ht = stats.sum_ht,
             total_tva = stats.sum_tva,
             total_ttc = stats.sum_ttc,
             duplicates_count = stats.dup_cnt,
             alerts_count = stats.alert_cnt
         FROM (
           SELECT COUNT(*)::int AS cnt,
                  COALESCE(SUM(CASE WHEN is_duplicate THEN 0 ELSE total_ht END), 0) AS sum_ht,
                  COALESCE(SUM(CASE WHEN is_duplicate THEN 0 ELSE total_tva END), 0) AS sum_tva,
                  COALESCE(SUM(CASE WHEN is_duplicate THEN 0 ELSE total_ttc END), 0) AS sum_ttc,
                  COUNT(*) FILTER (WHERE is_duplicate)::int AS dup_cnt,
                  COUNT(*) FILTER (WHERE is_asset_alert OR NOT arithmetic_ok)::int AS alert_cnt
           FROM accounting_fne_invoices
           WHERE batch_id=$1 AND organisation_id=$2
         ) stats
         WHERE b.id=$1 AND b.organisation_id=$2
         RETURNING b.*`,
        [batchId, orgId],
      );
      if (upd.rows[0]) lastBatch = upd.rows[0];
    }
    if (del.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'cabinet',
        action: 'fne_invoice.bulk_delete',
        entityType: 'accounting_fne_invoice',
        entityId: del.rows[0].id,
        summary: `Suppression groupée de ${del.rowCount} facture(s) FNE`,
        details: { count: del.rowCount },
      });
    }
    return { ok: true, deleted: del.rowCount || 0, batch: lastBatch };
  }

  async bulkDeleteBankStatements(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    const ids = this.parseUuidIds(rawIds, 'relevé bancaire');
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      'DELETE FROM accounting_bank_statements WHERE organisation_id=$1 AND id = ANY($2::uuid[]) RETURNING id, dossier_name',
      [orgId, ids],
    );
    if (res.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'cabinet',
        action: 'bank_statement.bulk_delete',
        entityType: 'accounting_bank_statement',
        entityId: res.rows[0].id,
        summary: `Suppression groupée de ${res.rowCount} relevé(s) bancaire(s)`,
        details: { count: res.rowCount },
      });
    }
    return { ok: true, deleted: res.rowCount || 0 };
  }

  private async generateFneExportArtifact(
    req: TenantRequest,
    batchId: string,
    format: 'sage' | 'csv',
    rawOpts?: any,
  ): Promise<{ buffer: Buffer; filename: string; mimeType: string; dossierName: string; count: number }> {
    staff(req.context);
    const bid = id(batchId);
    const batch = (
      await this.db.query(
        'SELECT * FROM accounting_fne_batches WHERE id=$1 AND organisation_id=$2',
        [bid, req.context.organisationId],
      )
    ).rows[0];
    if (!batch) throw new NotFoundException('Lot FNE introuvable');

    const invoices = (
      await this.db.query(
        `SELECT * FROM accounting_fne_invoices
         WHERE organisation_id=$1 AND batch_id=$2 AND is_duplicate = false
         ORDER BY invoice_date ASC, id ASC`,
        [req.context.organisationId, bid],
      )
    ).rows;

    const isSage = format === 'sage';
    const opts = parseSageExportOptions(rawOpts);
    const todayIso = new Date().toISOString().slice(0, 10);
    const todaySage = toSageDate(todayIso);
    const sep = ';';
    const headers = [
      'Journal',
      'Date',
      'CompteGeneral',
      'CompteTiers',
      'PieceFNE',
      'Libelle',
      'Debit',
      'Credit',
      'CodeTVA',
    ];
    const rows: string[][] = [];
    const sageEntries: SageMecgEntry[] = [];

    const pushLine = (
      journal: string,
      isoDate: string,
      pieceSeq: string,
      pieceFne: string,
      compteGen: string,
      compteGenContrepartie: string,
      compteTiers: string,
      rawLabel: string,
      debit: number,
      credit: number,
      tvaCode: string,
    ) => {
      if (isSage) {
        const isDebit = debit > 0;
        const amount = isDebit ? debit : credit;
        if (amount <= 0) return;
        const sageDate = toSageDate(isoDate) || todaySage;
        sageEntries.push({
          journal: toSageText(journal, 6).toUpperCase(),
          datePiece: sageDate,
          dateSaisie: sageDate,
          numPiece: pieceSeq,
          numFacture: toSagePiece(pieceFne),
          reference: '',
          compteGeneral: padSageAccount(compteGen, opts.accountLength),
          compteGeneralContrepartie: compteGenContrepartie
            ? padSageAccount(compteGenContrepartie, opts.accountLength)
            : '',
          compteTiers: opts.includeTiers ? toSageText(compteTiers, 17) : '',
          compteTiersContrepartie: '',
          libelle: toSageText(rawLabel, 35),
          sens: isDebit ? 0 : 1,
          montant: amount,
          codeTaxe: '',
        });
      } else {
        const dateFr = isoDate ? isoDate.split('-').reverse().join('/') : '';
        rows.push([
          journal,
          dateFr,
          padSageAccount(compteGen, opts.accountLength),
          compteTiers,
          pieceFne,
          rawLabel,
          String(debit),
          String(credit),
          tvaCode,
        ]);
      }
    };

    let pieceCounter = 1;
    for (const inv of invoices) {
      const pieceSeq = String(pieceCounter++);
      const partyName = inv.direction === 'sale' ? inv.client_name : inv.supplier_name;
      const label = `${partyName || (inv.direction === 'sale' ? 'VTE' : 'ACH')}${inv.invoice_number ? '/' + toSagePiece(inv.invoice_number) : ''}`.trim();
      const ht = Math.round(Number(inv.total_ht) || 0);
      const tva = Math.round(Number(inv.total_tva) || 0);
      const ttc = Math.round(Number(inv.total_ttc) || 0) || ht + tva;
      const tvaCode = Number(inv.tva_rate) > 0 ? 'TVA18' : 'EXO';
      const rawJrn = String(inv.journal_code || '').toUpperCase();
      const journalCode =
        inv.direction === 'sale'
          ? rawJrn && rawJrn !== 'VTES' && rawJrn !== 'VE'
            ? rawJrn
            : opts.journalSale
          : rawJrn && rawJrn !== 'ACHT' && rawJrn !== 'AC'
            ? rawJrn
            : opts.journalPurchase;

      if (inv.direction === 'purchase') {
        // Ordre strict Sage 100 i7 v8.01 : 1) Charge (D, contrepartie vide) -> 2) TVA (D, contrepartie charge) -> 3) Fournisseur (C, contrepartie charge, tiers)
        const chargeAccount = padSageAccount(inv.account_code || '601100', opts.accountLength);
        pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, chargeAccount, '', '', label, ht, 0, tvaCode);
        if (tva > 0) {
          pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, opts.tvaDeductibleAccount, chargeAccount, '', label, tva, 0, tvaCode);
        }
        pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, opts.supplierAccount, chargeAccount, inv.third_party_account || '', label, 0, ttc, tvaCode);
      } else {
        // Ordre strict Sage 100 i7 v8.01 : 1) Produit (C, contrepartie vide) -> 2) TVA (C, contrepartie produit) -> 3) Client (D, contrepartie produit, tiers)
        const baseSaleAccount =
          inv.account_code === '701100' && Number(inv.tva_rate) === 0 ? '701101' : inv.account_code || '701100';
        const prodAccount = padSageAccount(baseSaleAccount, opts.accountLength);
        pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, prodAccount, '', '', label, 0, ht, tvaCode);
        if (tva > 0) {
          pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, opts.tvaCollectedAccount, prodAccount, '', label, 0, tva, tvaCode);
        }
        pushLine(journalCode, inv.invoice_date, pieceSeq, inv.invoice_number, opts.clientAccount, prodAccount, inv.third_party_account || '', label, ttc, 0, tvaCode);
      }
    }

    const safeName = String(batch.dossier_name || 'fne').replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (isSage) {
      return {
        buffer: buildSageFormatFile(sageEntries),
        filename: `SAGE100i7_FNE_${safeName}.txt`,
        mimeType: 'text/plain',
        dossierName: batch.dossier_name || 'Lot FNE',
        count: invoices.length,
      };
    }
    const content =
      '\uFEFF' +
      [
        headers.join(sep),
        ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(sep)),
      ].join('\r\n');
    return {
      buffer: Buffer.from(content, 'utf8'),
      filename: `ecritures_FNE_${safeName}.csv`,
      mimeType: 'text/csv',
      dossierName: batch.dossier_name || 'Lot FNE',
      count: invoices.length,
    };
  }

  async exportFneBatch(req: TenantRequest, batchId: string, format: string, res: any, query?: any) {
    const mode: 'sage' | 'csv' = format === 'sage' ? 'sage' : 'csv';
    const art = await this.generateFneExportArtifact(req, batchId, mode, query);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Type',
      mode === 'sage' ? 'text/plain; charset=windows-1252' : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${art.filename}"`);
    res.send(art.buffer);
  }

  async getFneBatchAnalysis(req: TenantRequest, batchId: string, query?: any) {
    staff(req.context);
    const bid = id(batchId);
    const orgId = req.context.organisationId;
    const batchRes = await this.db.query(
      'SELECT * FROM accounting_fne_batches WHERE id=$1 AND organisation_id=$2',
      [bid, orgId],
    );
    if (!batchRes.rowCount) throw new NotFoundException('Lot FNE introuvable');
    const batch = batchRes.rows[0];

    const scope = String(query?.scope || 'batch') === 'dossier' ? 'dossier' : 'batch';
    let invRes: any;
    if (scope === 'dossier') {
      const ncc = String(batch.dossier_ncc || '').trim();
      if (ncc) {
        invRes = await this.db.query(
          `SELECT i.id, i.filename, i.invoice_number, i.invoice_date, i.direction,
                  i.supplier_name, i.supplier_ncc, i.client_name, i.client_ncc, i.payment_mode,
                  i.total_ht, i.total_tva, i.other_taxes, i.total_ttc, i.tva_category, i.tva_rate,
                  i.journal_code, i.account_code, i.third_party_account,
                  i.is_asset_alert, i.arithmetic_ok, i.is_duplicate, i.notes
           FROM accounting_fne_invoices i
           JOIN accounting_fne_batches b ON b.id = i.batch_id
           WHERE i.organisation_id=$1 AND b.organisation_id=$1 AND UPPER(b.dossier_ncc)=UPPER($2)
           ORDER BY i.invoice_date ASC, i.id ASC`,
          [orgId, ncc],
        );
      } else {
        invRes = await this.db.query(
          `SELECT i.id, i.filename, i.invoice_number, i.invoice_date, i.direction,
                  i.supplier_name, i.supplier_ncc, i.client_name, i.client_ncc, i.payment_mode,
                  i.total_ht, i.total_tva, i.other_taxes, i.total_ttc, i.tva_category, i.tva_rate,
                  i.journal_code, i.account_code, i.third_party_account,
                  i.is_asset_alert, i.arithmetic_ok, i.is_duplicate, i.notes
           FROM accounting_fne_invoices i
           JOIN accounting_fne_batches b ON b.id = i.batch_id
           WHERE i.organisation_id=$1 AND b.organisation_id=$1 AND LOWER(TRIM(b.dossier_name))=LOWER(TRIM($2))
           ORDER BY i.invoice_date ASC, i.id ASC`,
          [orgId, batch.dossier_name || ''],
        );
      }
    } else {
      invRes = await this.db.query(
        `SELECT id, filename, invoice_number, invoice_date, direction,
                supplier_name, supplier_ncc, client_name, client_ncc, payment_mode,
                total_ht, total_tva, other_taxes, total_ttc, tva_category, tva_rate,
                journal_code, account_code, third_party_account,
                is_asset_alert, arithmetic_ok, is_duplicate, notes
         FROM accounting_fne_invoices
         WHERE organisation_id=$1 AND batch_id=$2
         ORDER BY invoice_date ASC, id ASC`,
        [orgId, bid],
      );
    }

    // Also load bank statements for the same client dossier to compute FNE <-> Bank cross-check
    const bankStmtsRes = await this.db.query(
      `SELECT operations
       FROM accounting_bank_statements
       WHERE organisation_id=$1
         AND (LOWER(TRIM(dossier_name)) = LOWER(TRIM($2))
              OR LOWER(dossier_name) LIKE LOWER($3))
       ORDER BY created_at DESC
       LIMIT 12`,
      [orgId, batch.dossier_name || '', `%${String(batch.dossier_name || '').trim().slice(0, 40)}%`],
    );
    const bankOps: Array<{ date?: string; debit?: number; credit?: number; description?: string }> = [];
    for (const row of bankStmtsRes.rows) {
      if (Array.isArray(row.operations)) bankOps.push(...row.operations);
    }

    return computeFneBatchAnalysis(
      batch,
      invRes.rows,
      {
        period: query?.period,
        year: query?.year,
        quarter: query?.quarter,
        month: query?.month,
        dateFrom: query?.dateFrom,
        dateTo: query?.dateTo,
        scope,
      },
      { statementsCount: bankStmtsRes.rows.length, operations: bankOps },
    );
  }

  private async resolveCabinetDisplayName(orgId: string): Promise<string> {
    const res = await this.db.query(
      `SELECT COALESCE(NULLIF(cs.cabinet_name, ''), o.name) AS cabinet_name
       FROM organisations o
       LEFT JOIN accounting_cabinet_settings cs ON cs.organisation_id = o.id
       WHERE o.id = $1`,
      [orgId],
    );
    return res.rows[0]?.cabinet_name || 'Cabinet Comptable';
  }

  async downloadFneBatchAnalysisPdf(req: TenantRequest, batchId: string, query: any, res: any) {
    const analysis = await this.getFneBatchAnalysis(req, batchId, query);
    const cabinetName = await this.resolveCabinetDisplayName(req.context.organisationId);
    const buffer = await buildFneAnalysisPdf(analysis, cabinetName);
    const safeName = String(analysis.dossier_name || 'fne').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safePeriod = String(analysis.period_label || 'complet')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 32);
    const filename = `Rapport_Analyse_FNE_${safeName}_${safePeriod}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }

  async saveFneBatchToFolder(req: TenantRequest, batchId: string, body: any) {
    staff(req.context);
    const folderId = id(body?.folder_id);
    const fmt = String(body?.format || 'all');
    const modes: Array<'sage' | 'csv'> =
      fmt === 'sage' || fmt === 'sage_and_report'
        ? ['sage']
        : fmt === 'csv'
          ? ['csv']
          : fmt === 'report_pdf'
            ? []
            : ['sage', 'csv'];
    const includeReportPdf = fmt === 'all' || fmt === 'sage_and_report' || fmt === 'report_pdf';

    const saved: any[] = [];
    let folderName = '';
    for (const mode of modes) {
      const art = await this.generateFneExportArtifact(req, batchId, mode);
      const res = await this.documents.saveGeneratedFileToFolder(req, folderId, {
        filename: art.filename,
        mimeType: art.mimeType,
        data: art.buffer,
        source: mode === 'sage' ? 'fne_sage' : 'fne_csv',
        notes: `Export FNE (${art.count} facture(s)) — ${art.dossierName}`,
      });
      folderName = res.folder_name;
      saved.push({ ...res.file, _root: res.root_folder_id });
    }
    if (includeReportPdf) {
      const analysis = await this.getFneBatchAnalysis(req, batchId, body);
      const cabinetName = await this.resolveCabinetDisplayName(req.context.organisationId);
      const pdfBuf = await buildFneAnalysisPdf(analysis, cabinetName);
      const safeName = String(analysis.dossier_name || 'fne').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const res = await this.documents.saveGeneratedFileToFolder(req, folderId, {
        filename: `Rapport_Analyse_FNE_${safeName}.pdf`,
        mimeType: 'application/pdf',
        data: pdfBuf,
        source: 'fne_report',
        notes: `Rapport d’Analyse Comptable & Fiscale FNE (${analysis.period_label} · ${analysis.kpis.valid_count} factures) — ${analysis.dossier_name}`,
      });
      folderName = res.folder_name;
      saved.push({ ...res.file, _root: res.root_folder_id });
    }
    const rootFolderId = saved[0]?._root || folderId;
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'fne.save_to_folder',
      entityType: 'document_folder',
      entityId: folderId,
      summary: `Archivage FNE (${saved.map((f) => f.filename).join(', ')}) dans le dossier « ${folderName} »`,
      details: { folder_id: folderId, root_folder_id: rootFolderId },
    });
    return { ok: true, folder_name: folderName, files: saved };
  }

  /* =====================================================================
   * 3. RELEVÉS BANCAIRES & RAPPROCHEMENT BANCAIRE
   * ===================================================================== */
  async listBankStatements(req: TenantRequest, query?: any) {
    staff(req.context);
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '10'), 10) || 10));
    const offset = (page - 1) * pageSize;

    const [countRes, itemsRes] = await Promise.all([
      this.db.query(
        'SELECT count(*)::int AS total FROM accounting_bank_statements WHERE organisation_id=$1',
        [req.context.organisationId],
      ),
      this.db.query(
        `SELECT id, organisation_id, dossier_name, bank_name, account_number, period_label, filename,
                pages_found, pages_expected, missing_pages, is_scanned,
                total_debit, total_credit, stated_debit, stated_credit, closing_balance,
                jsonb_array_length(operations) AS operations_count,
                (reconciliation IS NOT NULL) AS has_reconciliation,
                created_at
         FROM accounting_bank_statements
         WHERE organisation_id=$1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [req.context.organisationId, pageSize, offset],
      ),
    ]);
    return {
      items: itemsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async getBankStatement(req: TenantRequest, statementId: string, query?: any) {
    staff(req.context);
    const sid = id(statementId);
    const opsPage = Math.max(1, parseInt(String(query?.opsPage ?? '1'), 10) || 1);
    const opsPageSize = Math.min(100, Math.max(1, parseInt(String(query?.opsPageSize ?? '15'), 10) || 15));
    const opsOffset = (opsPage - 1) * opsPageSize;

    const row = (
      await this.db.query(
        `SELECT id, organisation_id, dossier_name, bank_name, account_number, period_label, filename,
                pages_found, pages_expected, missing_pages, is_scanned,
                total_debit, total_credit, stated_debit, stated_credit, closing_balance,
                reconciliation, created_at,
                jsonb_array_length(operations) AS operations_total,
                COALESCE(
                  (SELECT jsonb_agg(elem ORDER BY ord)
                   FROM (
                     SELECT elem, ord
                     FROM jsonb_array_elements(operations) WITH ORDINALITY AS t(elem, ord)
                     ORDER BY ord
                     LIMIT $3 OFFSET $4
                   ) sub),
                  '[]'::jsonb
                ) AS operations
         FROM accounting_bank_statements
         WHERE id=$1 AND organisation_id=$2`,
        [sid, req.context.organisationId, opsPageSize, opsOffset],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Relevé bancaire introuvable');
    return {
      ...row,
      operations_page: opsPage,
      operations_page_size: opsPageSize,
    };
  }

  async importBankStatement(req: TenantRequest, body: any, file: any) {
    staff(req.context);
    if (!file?.buffer?.length) {
      throw new BadRequestException('Sélectionnez un fichier PDF ou CSV de relevé bancaire.');
    }
    const filename = String(file.originalname || 'releve.pdf').slice(0, 180);
    const dossierName = optText(body?.dossier_name, 140) || 'Dossier Client Banque';
    const isCsv =
      /\.csv$/i.test(filename) ||
      String(file.mimetype || '').includes('csv') ||
      String(file.mimetype || '').includes('text/plain');

    let parsed;
    if (isCsv) {
      parsed = parseBankStatementCsv(file.buffer.toString('utf8'), filename);
    } else {
      let rawText = '';
      let numPages = 1;
      try {
        const pdfData = await pdfParse(file.buffer);
        rawText = pdfData?.text || '';
        numPages = pdfData?.numpages || 1;
      } catch {
        throw new BadRequestException('Impossible de lire ce fichier PDF.');
      }
      parsed = parseBankStatementText(rawText, numPages, filename);
    }

    const row = (
      await this.db.query(
        `INSERT INTO accounting_bank_statements (
           organisation_id, dossier_name, bank_name, account_number, period_label, filename,
           pages_found, pages_expected, missing_pages, is_scanned,
           total_debit, total_credit, stated_debit, stated_credit, closing_balance,
           operations, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16::jsonb,$17)
         RETURNING *`,
        [
          req.context.organisationId,
          dossierName,
          parsed.bank_name,
          parsed.account_number,
          parsed.period_label,
          parsed.filename,
          parsed.pages_found,
          parsed.pages_expected,
          JSON.stringify(parsed.missing_pages),
          parsed.is_scanned,
          parsed.total_debit,
          parsed.total_credit,
          parsed.stated_debit,
          parsed.stated_credit,
          parsed.closing_balance,
          JSON.stringify(parsed.operations),
          req.context.userId,
        ],
      )
    ).rows[0];
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'bank.import',
      entityType: 'bank_statement',
      entityId: row.id,
      summary: `Import relevé bancaire « ${row.dossier_name} » (${row.bank_name || 'Banque'})`,
    });
    return row;
  }

  async reconcileBankStatement(req: TenantRequest, statementId: string, file: any) {
    staff(req.context);
    if (!file?.buffer?.length) {
      throw new BadRequestException('Importez un fichier CSV du Grand-Livre Banque (521).');
    }
    const stmt = await this.getBankStatement(req, statementId);
    const ops = Array.isArray(stmt.operations) ? stmt.operations : [];
    const result = reconcileBankWithLedger(ops, file.buffer.toString('utf8'));
    const updated = (
      await this.db.query(
        `UPDATE accounting_bank_statements
         SET reconciliation = $1::jsonb
         WHERE id=$2 AND organisation_id=$3
         RETURNING *`,
        [JSON.stringify(result), stmt.id, req.context.organisationId],
      )
    ).rows[0];
    return updated;
  }

  async deleteBankStatement(req: TenantRequest, statementId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM accounting_bank_statements WHERE id=$1 AND organisation_id=$2 RETURNING id',
      [id(statementId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Relevé bancaire introuvable');
    return { ok: true };
  }

  private async generateBankExportArtifact(
    req: TenantRequest,
    statementId: string,
    format: 'sage' | 'csv',
    rawOpts?: any,
  ): Promise<{ buffer: Buffer; filename: string; mimeType: string; dossierName: string; count: number }> {
    staff(req.context);
    const stmt = await this.getBankStatement(req, statementId);
    const ops = Array.isArray(stmt.operations) ? stmt.operations : [];
    const isSage = format === 'sage';
    const opts = parseSageExportOptions(rawOpts);
    const todaySage = toSageDate(new Date().toISOString().slice(0, 10));
    const sep = ';';
    const headers = [
      'Journal',
      'Date',
      'CompteGeneral',
      'Reference',
      'Cheque',
      'Libelle',
      'Debit',
      'Credit',
    ];
    const rows: string[][] = [];
    const sageEntries: SageMecgEntry[] = [];
    const bankLedgerAccount = padSageAccount(suggestBankLedgerAccount(stmt.bank_name), opts.accountLength);
    const pushBankLine = (
      pieceSeq: string,
      isoDate: string,
      compte: string,
      contrepartie: string,
      ref: string,
      chq: string,
      rawLabel: string,
      debit: number,
      credit: number,
    ) => {
      if (isSage) {
        const isDebit = debit > 0;
        const amount = isDebit ? debit : credit;
        if (amount <= 0) return;
        const sageDate = toSageDate(isoDate) || todaySage;
        sageEntries.push({
          journal: opts.journalBank,
          datePiece: sageDate,
          dateSaisie: sageDate,
          numPiece: pieceSeq,
          numFacture: toSagePiece(chq || ref),
          reference: '',
          compteGeneral: padSageAccount(compte, opts.accountLength),
          compteGeneralContrepartie: contrepartie
            ? padSageAccount(contrepartie, opts.accountLength)
            : '',
          compteTiers: '',
          compteTiersContrepartie: '',
          libelle: toSageText(rawLabel, 35),
          sens: isDebit ? 0 : 1,
          montant: amount,
          codeTaxe: '',
        });
      } else {
        const dateFr = isoDate ? String(isoDate).split('-').reverse().join('/') : '';
        rows.push([
          opts.journalBank,
          dateFr,
          padSageAccount(compte, opts.accountLength),
          ref,
          chq,
          rawLabel.slice(0, 60),
          String(debit),
          String(credit),
        ]);
      }
    };

    let pieceCounter = 1;
    for (const op of ops) {
      const pieceSeq = String(pieceCounter++);
      const debit = Math.round(Number(op.debit) || 0);
      const credit = Math.round(Number(op.credit) || 0);
      const label = String(op.description || '');
      const ref = String(op.reference || '');
      const chq = String(op.cheque_number || '');
      const rawAccount = String(op.suggested_account || '');
      const mappedAccount =
        rawAccount === '631000'
          ? '631800'
          : rawAccount === '401000'
            ? opts.supplierAccount
            : rawAccount === '411000'
              ? opts.clientAccount
              : rawAccount;
      if (debit > 0) {
        const target = padSageAccount(mappedAccount || opts.supplierAccount, opts.accountLength);
        pushBankLine(pieceSeq, op.date, target, '', ref, chq, label, debit, 0);
        pushBankLine(pieceSeq, op.date, bankLedgerAccount, target, ref, chq, label, 0, debit);
      } else if (credit > 0) {
        const target = padSageAccount(mappedAccount || opts.clientAccount, opts.accountLength);
        pushBankLine(pieceSeq, op.date, bankLedgerAccount, '', ref, chq, label, credit, 0);
        pushBankLine(pieceSeq, op.date, target, bankLedgerAccount, ref, chq, label, 0, credit);
      }
    }

    const safeName = String(stmt.dossier_name || 'banque').replace(/[^a-zA-Z0-9_-]+/g, '_');
    if (isSage) {
      return {
        buffer: buildSageFormatFile(sageEntries),
        filename: `SAGE100i7_BANQUE_${safeName}.txt`,
        mimeType: 'text/plain',
        dossierName: stmt.dossier_name || 'Relevé Bancaire',
        count: ops.length,
      };
    }
    const content =
      '\uFEFF' +
      [
        headers.join(sep),
        ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(sep)),
      ].join('\r\n');
    return {
      buffer: Buffer.from(content, 'utf8'),
      filename: `ecritures_BANQUE_${safeName}.csv`,
      mimeType: 'text/csv',
      dossierName: stmt.dossier_name || 'Relevé Bancaire',
      count: ops.length,
    };
  }

  async exportBankStatement(req: TenantRequest, statementId: string, format: string, res: any, query?: any) {
    const mode: 'sage' | 'csv' = format === 'sage' ? 'sage' : 'csv';
    const art = await this.generateBankExportArtifact(req, statementId, mode, query);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Type',
      mode === 'sage' ? 'text/plain; charset=windows-1252' : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${art.filename}"`);
    res.send(art.buffer);
  }

  async getBankStatementAnalysis(req: TenantRequest, statementId: string, query?: any) {
    staff(req.context);
    const sid = id(statementId);
    const orgId = req.context.organisationId;
    const stmtRes = await this.db.query(
      'SELECT * FROM accounting_bank_statements WHERE id=$1 AND organisation_id=$2',
      [sid, orgId],
    );
    if (!stmtRes.rowCount) throw new NotFoundException('Relevé bancaire introuvable');
    const stmt = stmtRes.rows[0];

    const scope = String(query?.scope || 'statement') === 'dossier' ? 'dossier' : 'statement';
    let allStatements = [stmt];
    if (scope === 'dossier' && stmt.dossier_name) {
      const allRes = await this.db.query(
        `SELECT * FROM accounting_bank_statements
         WHERE organisation_id=$1 AND LOWER(TRIM(dossier_name))=LOWER(TRIM($2))
         ORDER BY created_at ASC`,
        [orgId, stmt.dossier_name],
      );
      if (allRes.rows.length) allStatements = allRes.rows;
    }

    return computeBankStatementAnalysis(stmt, allStatements, {
      period: query?.period,
      year: query?.year,
      quarter: query?.quarter,
      month: query?.month,
      dateFrom: query?.dateFrom,
      dateTo: query?.dateTo,
      scope,
    });
  }

  async downloadBankStatementAnalysisPdf(
    req: TenantRequest,
    statementId: string,
    query: any,
    res: any,
  ) {
    const analysis = await this.getBankStatementAnalysis(req, statementId, query);
    const cabinetName = await this.resolveCabinetDisplayName(req.context.organisationId);
    const buffer = await buildBankAnalysisPdf(analysis, cabinetName);
    const safeName = String(analysis.dossier_name || 'banque').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safePeriod = String(analysis.period_label || 'complet')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 32);
    const filename = `Rapport_Audit_Banque_${safeName}_${safePeriod}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.send(buffer);
  }

  async saveBankStatementToFolder(req: TenantRequest, statementId: string, body: any) {
    staff(req.context);
    const folderId = id(body?.folder_id);
    const fmt = String(body?.format || 'all');
    const modes: Array<'sage' | 'csv'> =
      fmt === 'sage' || fmt === 'sage_and_report'
        ? ['sage']
        : fmt === 'csv'
          ? ['csv']
          : fmt === 'report_pdf'
            ? []
            : ['sage', 'csv'];
    const includeReportPdf = fmt === 'all' || fmt === 'sage_and_report' || fmt === 'report_pdf';

    const saved: any[] = [];
    let folderName = '';
    for (const mode of modes) {
      const art = await this.generateBankExportArtifact(req, statementId, mode);
      const res = await this.documents.saveGeneratedFileToFolder(req, folderId, {
        filename: art.filename,
        mimeType: art.mimeType,
        data: art.buffer,
        source: mode === 'sage' ? 'bank_sage' : 'bank_csv',
        notes: `Export Relevé Bancaire (${art.count} opération(s)) — ${art.dossierName}`,
      });
      folderName = res.folder_name;
      saved.push({ ...res.file, _root: res.root_folder_id });
    }
    if (includeReportPdf) {
      const analysis = await this.getBankStatementAnalysis(req, statementId, body);
      const cabinetName = await this.resolveCabinetDisplayName(req.context.organisationId);
      const pdfBuf = await buildBankAnalysisPdf(analysis, cabinetName);
      const safeName = String(analysis.dossier_name || 'banque').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const res = await this.documents.saveGeneratedFileToFolder(req, folderId, {
        filename: `Rapport_Audit_Banque_${safeName}.pdf`,
        mimeType: 'application/pdf',
        data: pdfBuf,
        source: 'bank_report',
        notes: `Rapport d’Audit Bancaire (${analysis.period_label} · ${analysis.kpis.operations_count} ops) — ${analysis.dossier_name}`,
      });
      folderName = res.folder_name;
      saved.push({ ...res.file, _root: res.root_folder_id });
    }
    const rootFolderId = saved[0]?._root || folderId;
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'cabinet',
      action: 'bank.save_to_folder',
      entityType: 'document_folder',
      entityId: folderId,
      summary: `Archivage Relevé Bancaire (${saved.map((f) => f.filename).join(', ')}) dans le dossier « ${folderName} »`,
      details: { folder_id: folderId, root_folder_id: rootFolderId },
    });
    return { ok: true, folder_name: folderName, files: saved };
  }
}
