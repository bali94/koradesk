import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditLogger } from '../../core/audit-logger.service';
import { DatabaseService } from '../../core/database.service';
import { TenantRequest } from '../../core/request.types';
import { id, manager, staff, text } from '../../core/security';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const JSZip = require('jszip');

const ALLOWED_REVIEW_STATUSES = new Set(['pending', 'validated', 'incomplete']);
function normalizeReviewStatus(value: unknown): 'pending' | 'validated' | 'incomplete' {
  const s = String(value || 'pending').trim().toLowerCase();
  if (s === 'validated') return 'validated';
  if (s === 'incomplete') return 'incomplete';
  return 'pending';
}

function normalizePeriodLabel(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .replace(/[^\w\s/-]+/g, '')
    .slice(0, 24);
}

function hashDepositPin(token: string, pin: string): string {
  return createHash('sha256').update(`${token}:${pin.trim()}`).digest('hex');
}

function verifyDepositPin(token: string, expectedHash: string, candidate: string): boolean {
  if (!expectedHash) return true;
  const actual = hashDepositPin(token, candidate || '');
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 Mo (supporte les gros ZIP de 3 000+ factures FNE)

const BLOCKED_EXTENSIONS = /\.(html?|xhtml|svg|js|mjs|cjs|ts|php|exe|bat|cmd|sh|ps1|dll|msi)$/i;
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

function optText(value: unknown, max: number): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw new BadRequestException('Texte invalide');
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequestException('Texte trop long');
  return trimmed;
}

const ALLOWED_FOLDER_KINDS = new Set([
  'general',
  'client',
  'fne',
  'bank',
  'mission_letters',
  'analyses',
  'history',
  'custom',
]);

function normalizeFolderKind(value: unknown): string {
  const s = String(value || 'general').trim().toLowerCase();
  return ALLOWED_FOLDER_KINDS.has(s) ? s : 'general';
}

export type FolderPermission = 'none' | 'view' | 'edit' | 'manage';

@Injectable()
export class DocumentService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly audit?: AuditLogger,
  ) {}

  private isManagerRole(role: string): boolean {
    return role === 'admin' || role === 'manager';
  }

  /**
   * Resolves the effective permission of the current user on a specific folder.
   */
  async resolveFolderPermission(
    orgId: string,
    userId: string,
    role: string,
    folderId: string,
  ): Promise<{ folder: any; permission: FolderPermission }> {
    const validFolderId = id(folderId);
    const res = await this.db.query(
      `SELECT f.*, a.permission AS explicit_permission,
              pf.name AS parent_name
       FROM document_folders f
       LEFT JOIN document_folders pf ON pf.id = f.parent_id
       LEFT JOIN document_folder_access a
         ON a.folder_id = f.id AND a.user_id = $2
       WHERE f.id = $1 AND f.organisation_id = $3`,
      [validFolderId, userId, orgId],
    );
    const folder = res.rows[0];
    if (!folder) throw new NotFoundException('Dossier introuvable');

    if (this.isManagerRole(role)) {
      return { folder, permission: 'manage' };
    }
    if (folder.created_by === userId) {
      return { folder, permission: 'manage' };
    }
    if (folder.explicit_permission === 'edit') {
      return { folder, permission: 'edit' };
    }
    if (folder.explicit_permission === 'view') {
      return { folder, permission: 'view' };
    }
    if (folder.access_scope === 'all' && role === 'member') {
      return { folder, permission: 'edit' };
    }
    return { folder, permission: 'none' };
  }

  async assertCanViewFolder(req: TenantRequest, folderId: string) {
    const { folder, permission } = await this.resolveFolderPermission(
      req.context.organisationId,
      req.context.userId,
      req.context.role,
      folderId,
    );
    if (permission === 'none') {
      throw new ForbiddenException('Vous n’avez pas accès à ce dossier.');
    }
    return { folder, permission };
  }

  async assertCanEditFolder(req: TenantRequest, folderId: string) {
    const { folder, permission } = await this.resolveFolderPermission(
      req.context.organisationId,
      req.context.userId,
      req.context.role,
      folderId,
    );
    if (permission !== 'edit' && permission !== 'manage') {
      throw new ForbiddenException(
        'Accès en lecture seule : vous ne pouvez pas ajouter ou modifier des fichiers dans ce dossier.',
      );
    }
    return { folder, permission };
  }

  async listFolders(req: TenantRequest, query?: any) {
    const orgId = req.context.organisationId;
    const userId = req.context.userId;
    const role = req.context.role;
    const isMgr = this.isManagerRole(role);
    const writableOnly = query?.writableOnly === '1' || query?.writableOnly === 'true';
    const flat = writableOnly || query?.flat === '1' || query?.flat === 'true';
    const parentIdRaw = query?.parentId ? String(query.parentId).trim() : '';
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = flat
      ? 200
      : Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '20'), 10) || 20));
    const offset = (page - 1) * pageSize;
    const q = String(query?.q ?? '').trim().slice(0, 120);

    const whereParts: string[] = ['f.organisation_id = $1'];
    const params: any[] = [orgId, userId];

    if (parentIdRaw) {
      const validParent = id(parentIdRaw);
      await this.assertCanViewFolder(req, validParent);
      params.push(validParent);
      whereParts.push(`f.parent_id = $${params.length}`);
    } else if (!flat) {
      whereParts.push('f.parent_id IS NULL');
    }

    if (!isMgr) {
      if (role === 'requester') {
        if (writableOnly) {
          whereParts.push(`(f.created_by = $2 OR a.permission = 'edit')`);
        } else {
          whereParts.push(`(f.created_by = $2 OR a.user_id IS NOT NULL)`);
        }
      } else {
        if (writableOnly) {
          whereParts.push(
            `(f.access_scope = 'all' OR f.created_by = $2 OR a.permission = 'edit')`,
          );
        } else {
          whereParts.push(
            `(f.access_scope = 'all' OR f.created_by = $2 OR a.user_id IS NOT NULL)`,
          );
        }
      }
    }

    if (q) {
      params.push(`%${q}%`);
      const pIdx = params.length;
      if (!flat && !parentIdRaw) {
        whereParts.push(
          `(f.name ILIKE $${pIdx} OR f.client_name ILIKE $${pIdx} OR f.description ILIKE $${pIdx} OR EXISTS (SELECT 1 FROM document_folders cf WHERE cf.parent_id = f.id AND cf.name ILIKE $${pIdx}))`,
        );
      } else {
        whereParts.push(
          `(f.name ILIKE $${pIdx} OR f.client_name ILIKE $${pIdx} OR f.description ILIKE $${pIdx} OR pf.name ILIKE $${pIdx})`,
        );
      }
    }

    const whereSql = whereParts.join(' AND ');
    const countRes = await this.db.query(
      `SELECT COUNT(*)::int AS total
       FROM document_folders f
       LEFT JOIN document_folders pf ON pf.id = f.parent_id
       LEFT JOIN document_folder_access a ON a.folder_id = f.id AND a.user_id = $2
       WHERE ${whereSql}`,
      params,
    );

    const listParams = [...params, pageSize, offset];
    const orderSql = flat
      ? `COALESCE(pf.name, f.name) ASC, CASE WHEN f.parent_id IS NULL THEN 0 ELSE 1 END ASC, f.name ASC`
      : parentIdRaw
        ? `CASE f.folder_kind WHEN 'fne' THEN 1 WHEN 'bank' THEN 2 WHEN 'mission_letters' THEN 3 WHEN 'analyses' THEN 4 WHEN 'history' THEN 5 ELSE 6 END ASC, f.name ASC`
        : `f.updated_at DESC, f.created_at DESC`;

    const itemsRes = await this.db.query(
      `SELECT f.id, f.parent_id, f.folder_kind, f.name, f.description, f.client_name, f.access_scope,
              f.created_by, f.created_at, f.updated_at,
              pf.name AS parent_name,
              u.name AS created_by_name,
              a.permission AS explicit_permission,
              cp.id AS client_profile_id,
              cp.client_ncc AS client_ncc,
              cp.director_name AS client_director_name,
              cp.activity_sector AS client_sector,
              cp.logo_media_id AS client_logo_media_id,
              (SELECT COUNT(*)::int FROM document_folders cf WHERE cf.parent_id = f.id) AS subfolder_count,
              (SELECT COUNT(*)::int FROM document_files df
               WHERE df.folder_id = f.id
                  OR df.folder_id IN (SELECT cf.id FROM document_folders cf WHERE cf.parent_id = f.id)) AS file_count,
              (SELECT COALESCE(SUM(df.size_bytes), 0)::bigint FROM document_files df
               WHERE df.folder_id = f.id
                  OR df.folder_id IN (SELECT cf.id FROM document_folders cf WHERE cf.parent_id = f.id)) AS total_size_bytes,
              (SELECT COUNT(*)::int FROM document_folder_access da WHERE da.folder_id = f.id) AS access_count
       FROM document_folders f
       LEFT JOIN document_folders pf ON pf.id = f.parent_id
       LEFT JOIN users u ON u.id = f.created_by
       LEFT JOIN document_folder_access a ON a.folder_id = f.id AND a.user_id = $2
       LEFT JOIN LATERAL (
         SELECT id, client_ncc, director_name, activity_sector, logo_media_id
         FROM accounting_client_profiles
         WHERE organisation_id = f.organisation_id
           AND (
             LOWER(TRIM(client_name)) = LOWER(TRIM(f.name))
             OR (f.client_name <> '' AND LOWER(TRIM(client_name)) = LOWER(TRIM(f.client_name)))
           )
         ORDER BY updated_at DESC
         LIMIT 1
       ) cp ON f.parent_id IS NULL
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    const items = itemsRes.rows.map((r: any) => {
      let myPermission: FolderPermission = 'none';
      if (isMgr || r.created_by === userId) myPermission = 'manage';
      else if (r.explicit_permission === 'edit') myPermission = 'edit';
      else if (r.explicit_permission === 'view') myPermission = 'view';
      else if (r.access_scope === 'all' && role === 'member') myPermission = 'edit';
      return {
        id: r.id,
        parent_id: r.parent_id || null,
        parent_name: r.parent_name || '',
        folder_kind: r.folder_kind || 'general',
        display_path: r.parent_name ? `${r.parent_name} / ${r.name}` : r.name,
        name: r.name,
        description: r.description,
        client_name: r.client_name,
        client_profile_id: r.client_profile_id || null,
        client_ncc: r.client_ncc || '',
        client_director_name: r.client_director_name || '',
        client_sector: r.client_sector || '',
        client_logo_url: r.client_logo_media_id
          ? `/api/website/media/${r.client_logo_media_id}`
          : '',
        access_scope: r.access_scope,
        created_by: r.created_by,
        created_by_name: r.created_by_name || '',
        created_at: r.created_at,
        updated_at: r.updated_at,
        subfolder_count: Number(r.subfolder_count) || 0,
        file_count: Number(r.file_count) || 0,
        total_size_bytes: Number(r.total_size_bytes) || 0,
        access_count: Number(r.access_count) || 0,
        my_permission: myPermission,
      };
    });

    return {
      items,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async createFolder(req: TenantRequest, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const userId = req.context.userId;
    const name = text(body?.name, 140);
    const description = optText(body?.description, 500);
    let clientName = optText(body?.client_name, 140);
    let accessScope: 'all' | 'restricted' = body?.access_scope === 'restricted' ? 'restricted' : 'all';
    let folderKind = normalizeFolderKind(body?.folder_kind);
    let parentId: string | null = null;
    let parentGrants: Array<{ user_id: string; permission: string }> = [];

    if (body?.parent_id) {
      const { folder: parent } = await this.assertCanEditFolder(req, String(body.parent_id));
      // Autoriser jusqu'à 4 niveaux d'imbrication (ex: Client -> FNE -> 2026 -> Octobre 2026)
      let depth = 1;
      let cursorParentId: string | null = parent.parent_id || null;
      while (cursorParentId && depth < 5) {
        depth++;
        const ancRes = await this.db.query(
          'SELECT parent_id FROM document_folders WHERE id = $1 AND organisation_id = $2',
          [cursorParentId, orgId],
        );
        cursorParentId = ancRes.rows[0]?.parent_id || null;
      }
      if (depth >= 4) {
        throw new BadRequestException(
          'Les sous-dossiers ne peuvent pas être imbriqués sur plus de 4 niveaux.',
        );
      }
      parentId = parent.id;
      if (!clientName) clientName = parent.client_name || parent.name;
      if (!body?.folder_kind && parent.folder_kind && parent.folder_kind !== 'client') {
        folderKind = normalizeFolderKind(parent.folder_kind);
      }
      if (!body?.access_scope) {
        accessScope = parent.access_scope === 'restricted' ? 'restricted' : 'all';
      }
      const gRes = await this.db.query(
        'SELECT user_id, permission FROM document_folder_access WHERE folder_id = $1',
        [parent.id],
      );
      parentGrants = gRes.rows;
    }

    if (folderKind === 'client' && !clientName) {
      clientName = name;
    }

    const inserted = (
      await this.db.query(
        `INSERT INTO document_folders (organisation_id, parent_id, folder_kind, name, description, client_name, access_scope, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [orgId, parentId, folderKind, name, description, clientName, accessScope, userId],
      )
    ).rows[0];

    const grantsToApply =
      Array.isArray(body?.grants) && body.grants.length ? body.grants : parentGrants;
    if (grantsToApply.length) {
      await this.applyFolderGrants(orgId, inserted.id, userId, grantsToApply);
    }

    const createdSubfolders: any[] = [];
    if (!parentId && Array.isArray(body?.subfolders) && body.subfolders.length) {
      const seenNames = new Set<string>();
      for (const rawSub of body.subfolders.slice(0, 15)) {
        const subName =
          typeof rawSub === 'string'
            ? rawSub.trim().slice(0, 140)
            : String(rawSub?.name || '').trim().slice(0, 140);
        if (!subName) continue;
        const normKey = subName.toLowerCase();
        if (seenNames.has(normKey)) continue;
        seenNames.add(normKey);

        const subKind =
          typeof rawSub === 'string' ? 'custom' : normalizeFolderKind(rawSub?.folder_kind || 'custom');
        const subDesc =
          typeof rawSub === 'string' ? '' : optText(rawSub?.description, 300);

        const subRow = (
          await this.db.query(
            `INSERT INTO document_folders (organisation_id, parent_id, folder_kind, name, description, client_name, access_scope, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [orgId, inserted.id, subKind, subName, subDesc, clientName || name, accessScope, userId],
          )
        ).rows[0];
        if (grantsToApply.length) {
          await this.applyFolderGrants(orgId, subRow.id, userId, grantsToApply);
        }
        createdSubfolders.push({
          ...subRow,
          file_count: 0,
          total_size_bytes: 0,
          access_count: grantsToApply.length,
          my_permission: 'manage',
        });
      }
    }

    if (parentId) {
      await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
        parentId,
      ]);
    }

    // Synchronisation bidirectionnelle : si on crée un Dossier Client, créer/relier automatiquement son Profil Client dans Cabinet
    let linkedClientProfileId: string | null = null;
    if (!parentId && folderKind === 'client') {
      try {
        const profileName = (clientName || name).trim();
        const existingProfile = await this.db.query(
          `SELECT id FROM accounting_client_profiles
           WHERE organisation_id = $1 AND LOWER(TRIM(client_name)) = LOWER(TRIM($2))
           LIMIT 1`,
          [orgId, profileName],
        );
        if (existingProfile.rowCount) {
          linkedClientProfileId = existingProfile.rows[0].id;
        } else {
          const formMatch = profileName.match(/\b(SARL|SASU|SAS|SUARL|SA|SNC|GIE|EI)\b/i);
          const inferredForm = formMatch ? formMatch[1].toUpperCase() : 'SARL';
          const createdProf = await this.db.query(
            `INSERT INTO accounting_client_profiles
               (organisation_id, client_name, legal_form, activity_description, created_by)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id`,
            [orgId, profileName, inferredForm, description, userId],
          );
          linkedClientProfileId = createdProf.rows[0]?.id || null;
        }
      } catch {
        // Ne bloque jamais la création de dossier si table absente en test unitaire isolé
      }
    }

    const rootFolderId = parentId || inserted.id;
    const subSummary = createdSubfolders.length
      ? ` avec ${createdSubfolders.length} sous-dossier(s) (${createdSubfolders.map((s) => s.name).join(', ')})`
      : '';
    await this.audit?.log({
      organisationId: orgId,
      actorId: userId,
      module: 'documents',
      action: parentId ? 'subfolder.create' : 'folder.create',
      entityType: 'document_folder',
      entityId: inserted.id,
      summary: parentId
        ? `Ajout du sous-dossier « ${name} » dans le dossier client « ${clientName || 'Client'} »`
        : `Création du dossier${folderKind === 'client' ? ' client' : ''} « ${name} »${subSummary}`,
      details: {
        folder_id: inserted.id,
        root_folder_id: rootFolderId,
        folder_kind: folderKind,
        subfolders: createdSubfolders.map((s) => s.name),
      },
    });

    return {
      ...inserted,
      client_profile_id: linkedClientProfileId,
      subfolder_count: createdSubfolders.length,
      subfolders: createdSubfolders,
      file_count: 0,
      total_size_bytes: 0,
      access_count: grantsToApply.length,
      my_permission: 'manage',
    };
  }

  async updateFolder(req: TenantRequest, folderId: string, body: any) {
    staff(req.context);
    const { folder, permission } = await this.resolveFolderPermission(
      req.context.organisationId,
      req.context.userId,
      req.context.role,
      folderId,
    );
    if (permission !== 'manage') {
      throw new ForbiddenException('Seuls les responsables ou le créateur peuvent modifier ce dossier.');
    }

    const name = body?.name !== undefined ? text(body.name, 140) : folder.name;
    const description =
      body?.description !== undefined ? optText(body.description, 500) : folder.description;
    const clientName =
      body?.client_name !== undefined ? optText(body.client_name, 140) : folder.client_name;
    const accessScope =
      body?.access_scope === 'restricted'
        ? 'restricted'
        : body?.access_scope === 'all'
          ? 'all'
          : folder.access_scope;

    const res = await this.db.query(
      `UPDATE document_folders
       SET name = $1, description = $2, client_name = $3, access_scope = $4, updated_at = now()
       WHERE id = $5 AND organisation_id = $6
       RETURNING *`,
      [name, description, clientName, accessScope, folder.id, req.context.organisationId],
    );
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'folder.update',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Modification du dossier « ${name} »`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });
    return res.rows[0];
  }

  async deleteFolder(req: TenantRequest, folderId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM document_folders WHERE id=$1 AND organisation_id=$2 RETURNING id, name, parent_id',
      [id(folderId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Dossier introuvable');
    const deleted = res.rows[0];
    if (deleted.parent_id) {
      await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
        deleted.parent_id,
      ]);
    }
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'documents',
      action: deleted.parent_id ? 'subfolder.delete' : 'folder.delete',
      entityType: 'document_folder',
      entityId: deleted.id,
      summary: `Suppression du ${deleted.parent_id ? 'sous-dossier' : 'dossier'} « ${deleted.name} »`,
      details: { folder_id: deleted.id, root_folder_id: deleted.parent_id || deleted.id },
    });
    return { ok: true };
  }

  async bulkDeleteFolders(req: TenantRequest, rawIds: unknown) {
    manager(req.context);
    if (!Array.isArray(rawIds) || !rawIds.length) {
      throw new BadRequestException('Sélectionnez au moins un dossier à supprimer.');
    }
    const cleanIds = Array.from(
      new Set(
        rawIds
          .slice(0, 200)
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
    if (!cleanIds.length) {
      throw new BadRequestException('Identifiants de dossiers invalides.');
    }
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      `DELETE FROM document_folders
       WHERE organisation_id = $1 AND id = ANY($2::uuid[])
       RETURNING id, name, parent_id`,
      [orgId, cleanIds],
    );
    const parentIds = Array.from(
      new Set(res.rows.map((r: any) => r.parent_id).filter(Boolean)),
    );
    if (parentIds.length) {
      await this.db.query(
        'UPDATE document_folders SET updated_at = now() WHERE organisation_id = $1 AND id = ANY($2::uuid[])',
        [orgId, parentIds],
      );
    }
    if (res.rowCount) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'documents',
        action: 'folder.bulk_delete',
        entityType: 'document_folder',
        entityId: res.rows[0].id,
        summary: `Suppression groupée de ${res.rowCount} dossier(s) (${res.rows.map((r: any) => r.name).slice(0, 5).join(', ')})`,
        details: { count: res.rowCount, root_folder_id: parentIds[0] || res.rows[0].id },
      });
    }
    return { ok: true, deleted: res.rowCount || 0 };
  }

  async bulkDeleteFiles(req: TenantRequest, rawIds: unknown) {
    if (!Array.isArray(rawIds) || !rawIds.length) {
      throw new BadRequestException('Sélectionnez au moins un document à supprimer.');
    }
    const cleanIds = Array.from(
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
    if (!cleanIds.length) {
      throw new BadRequestException('Identifiants de documents invalides.');
    }
    const orgId = req.context.organisationId;
    const rowsRes = await this.db.query(
      `SELECT id, folder_id, filename
       FROM document_files
       WHERE organisation_id = $1 AND id = ANY($2::uuid[])`,
      [orgId, cleanIds],
    );
    const folderCache = new Map<string, { allowed: boolean; folder?: any; reason?: string }>();
    const allowedIds: string[] = [];
    const allowedNames: string[] = [];
    const touchedFolders = new Set<string>();
    const skipped: Array<{ filename: string; reason: string }> = [];

    for (const row of rowsRes.rows) {
      let check = folderCache.get(row.folder_id);
      if (!check) {
        try {
          const { folder } = await this.assertCanEditFolder(req, row.folder_id);
          check = { allowed: true, folder };
        } catch (err: any) {
          check = {
            allowed: false,
            reason: err?.message || 'Accès en lecture seule sur ce dossier.',
          };
        }
        folderCache.set(row.folder_id, check);
      }
      if (check.allowed) {
        allowedIds.push(row.id);
        allowedNames.push(row.filename);
        touchedFolders.add(row.folder_id);
        if (check.folder?.parent_id) touchedFolders.add(check.folder.parent_id);
      } else {
        skipped.push({ filename: row.filename, reason: check.reason || 'Permission insuffisante.' });
      }
    }

    if (!allowedIds.length) {
      throw new ForbiddenException(
        skipped[0]?.reason || 'Vous n’avez pas le droit de supprimer les documents sélectionnés.',
      );
    }

    await this.db.query(
      'DELETE FROM document_files WHERE organisation_id = $1 AND id = ANY($2::uuid[])',
      [orgId, allowedIds],
    );
    const touchedArr = Array.from(touchedFolders);
    if (touchedArr.length) {
      await this.db.query(
        'UPDATE document_folders SET updated_at = now() WHERE organisation_id = $1 AND id = ANY($2::uuid[])',
        [orgId, touchedArr],
      );
    }
    const firstFolder = folderCache.get(rowsRes.rows[0].folder_id)?.folder;
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'file.bulk_delete',
      entityType: 'document_folder',
      entityId: firstFolder?.id || allowedIds[0],
      summary: `Suppression groupée de ${allowedIds.length} document(s) (${allowedNames.slice(0, 5).join(', ')})`,
      details: {
        count: allowedIds.length,
        folder_id: firstFolder?.id,
        root_folder_id: firstFolder?.parent_id || firstFolder?.id,
      },
    });
    return { ok: true, deleted: allowedIds.length, skipped };
  }

  async getFolderAccess(req: TenantRequest, folderId: string) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const { folder, permission } = await this.resolveFolderPermission(
      orgId,
      req.context.userId,
      req.context.role,
      folderId,
    );
    if (permission !== 'manage') {
      throw new ForbiddenException('Seuls les responsables ou le créateur peuvent gérer les accès.');
    }

    const [grantsRes, membersRes] = await Promise.all([
      this.db.query(
        `SELECT a.user_id, a.permission, u.name, u.email, m.role
         FROM document_folder_access a
         JOIN users u ON u.id = a.user_id
         JOIN memberships m ON m.user_id = a.user_id AND m.organisation_id = $2
         WHERE a.folder_id = $1
         ORDER BY u.name ASC`,
        [folder.id, orgId],
      ),
      this.db.query(
        `SELECT u.id, u.name, u.email, m.role
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organisation_id = $1
         ORDER BY u.name ASC`,
        [orgId],
      ),
    ]);

    return {
      folder_id: folder.id,
      folder_name: folder.name,
      access_scope: folder.access_scope,
      grants: grantsRes.rows,
      members: membersRes.rows,
    };
  }

  private async applyFolderGrants(
    orgId: string,
    folderId: string,
    grantedBy: string,
    rawGrants: any[],
  ) {
    const cleaned: Array<{ userId: string; permission: 'view' | 'edit' }> = [];
    const seen = new Set<string>();
    for (const g of rawGrants.slice(0, 200)) {
      if (!g?.user_id) continue;
      try {
        const uid = id(String(g.user_id));
        if (seen.has(uid)) continue;
        seen.add(uid);
        const perm: 'view' | 'edit' = g.permission === 'edit' ? 'edit' : 'view';
        cleaned.push({ userId: uid, permission: perm });
      } catch {
        // ignore malformed uuid
      }
    }

    // Verify all user IDs belong to this organisation
    let validUserIds = new Set<string>();
    if (cleaned.length) {
      const check = await this.db.query(
        `SELECT user_id FROM memberships WHERE organisation_id = $1 AND user_id = ANY($2::uuid[])`,
        [orgId, cleaned.map((c) => c.userId)],
      );
      validUserIds = new Set(check.rows.map((r: any) => r.user_id));
    }

    await this.db.query('DELETE FROM document_folder_access WHERE folder_id = $1', [folderId]);
    for (const entry of cleaned) {
      if (!validUserIds.has(entry.userId)) continue;
      await this.db.query(
        `INSERT INTO document_folder_access (folder_id, user_id, permission, granted_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (folder_id, user_id) DO UPDATE SET permission = EXCLUDED.permission, granted_by = EXCLUDED.granted_by`,
        [folderId, entry.userId, entry.permission, grantedBy],
      );
    }
  }

  async updateFolderAccess(req: TenantRequest, folderId: string, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const { folder, permission } = await this.resolveFolderPermission(
      orgId,
      req.context.userId,
      req.context.role,
      folderId,
    );
    if (permission !== 'manage') {
      throw new ForbiddenException('Seuls les responsables ou le créateur peuvent gérer les accès.');
    }

    const accessScope = body?.access_scope === 'restricted' ? 'restricted' : 'all';
    await this.db.query(
      'UPDATE document_folders SET access_scope=$1, updated_at=now() WHERE id=$2 AND organisation_id=$3',
      [accessScope, folder.id, orgId],
    );
    const grants = Array.isArray(body?.grants) ? body.grants : [];
    await this.applyFolderGrants(orgId, folder.id, req.context.userId, grants);

    // Propagate access settings to child subfolders when editing a parent client folder
    if (!folder.parent_id) {
      const children = await this.db.query(
        'SELECT id FROM document_folders WHERE parent_id = $1 AND organisation_id = $2',
        [folder.id, orgId],
      );
      if (children.rows.length) {
        await this.db.query(
          'UPDATE document_folders SET access_scope=$1, updated_at=now() WHERE parent_id=$2 AND organisation_id=$3',
          [accessScope, folder.id, orgId],
        );
        for (const ch of children.rows) {
          await this.applyFolderGrants(orgId, ch.id, req.context.userId, grants);
        }
      }
    }

    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'security',
      action: 'folder.access_update',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Mise à jour des droits d’accès du dossier « ${folder.name} » (${accessScope === 'restricted' ? 'Restreint' : 'Équipe'}, ${grants.length} autorisation(s))`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });
    return this.getFolderAccess(req, folder.id);
  }

  async listFolderFiles(req: TenantRequest, folderId: string, query?: any) {
    const { folder, permission } = await this.assertCanViewFolder(req, folderId);
    const orgId = req.context.organisationId;
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(query?.pageSize ?? '25'), 10) || 25));
    const offset = (page - 1) * pageSize;
    const q = String(query?.q ?? '').trim().slice(0, 120);
    const period = normalizePeriodLabel(query?.period);
    const reviewStatus = String(query?.reviewStatus ?? '').trim().toLowerCase();

    const whereParts = ['df.folder_id = $1', 'df.organisation_id = $2'];
    const params: any[] = [folder.id, orgId];
    if (q) {
      params.push(`%${q}%`);
      whereParts.push(
        `(df.filename ILIKE $${params.length} OR df.notes ILIKE $${params.length} OR df.uploaded_by_label ILIKE $${params.length})`,
      );
    }
    if (period) {
      params.push(period);
      whereParts.push(`df.period_label = $${params.length}`);
    }
    if (ALLOWED_REVIEW_STATUSES.has(reviewStatus)) {
      params.push(reviewStatus);
      whereParts.push(`df.review_status = $${params.length}`);
    }
    const whereSql = whereParts.join(' AND ');

    const [countRes, filesRes, periodsRes, subRes] = await Promise.all([
      this.db.query(`SELECT COUNT(*)::int AS total FROM document_files df WHERE ${whereSql}`, params),
      this.db.query(
        `SELECT df.id, df.folder_id, df.filename, df.mime_type, df.size_bytes,
                df.source, df.notes, df.period_label, df.review_status, df.uploaded_by_label,
                df.uploaded_by, df.created_at,
                COALESCE(u.name, NULLIF(df.uploaded_by_label, ''), 'Client (Portail)') AS uploaded_by_name
         FROM document_files df
         LEFT JOIN users u ON u.id = df.uploaded_by
         WHERE ${whereSql}
         ORDER BY df.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      ),
      this.db.query(
        `SELECT DISTINCT period_label
         FROM document_files
         WHERE folder_id = $1 AND organisation_id = $2 AND period_label <> ''
         ORDER BY period_label DESC
         LIMIT 60`,
        [folder.id, orgId],
      ),
      folder.folder_kind !== 'history'
        ? this.listFolders(req, { parentId: folder.id, page: 1, pageSize: 50 })
        : Promise.resolve({ items: [] }),
    ]);

    return {
      folder: {
        id: folder.id,
        parent_id: folder.parent_id || null,
        parent_name: folder.parent_name || '',
        folder_kind: folder.folder_kind || 'general',
        name: folder.name,
        description: folder.description,
        client_name: folder.client_name,
        access_scope: folder.access_scope,
        my_permission: permission,
      },
      subfolders: subRes.items || [],
      available_periods: periodsRes.rows.map((r: any) => r.period_label),
      items: filesRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async getFolderHistory(req: TenantRequest, folderId: string, query?: any) {
    const { folder } = await this.assertCanViewFolder(req, folderId);
    const orgId = req.context.organisationId;
    const rootId = folder.parent_id || folder.id;
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(query?.pageSize ?? '30'), 10) || 30));
    const offset = (page - 1) * pageSize;

    const treeRes = await this.db.query(
      `SELECT id FROM document_folders WHERE organisation_id = $1 AND (id = $2 OR parent_id = $2)`,
      [orgId, rootId],
    );
    const treeIds = treeRes.rows.map((r: any) => String(r.id));
    if (!treeIds.includes(String(rootId))) treeIds.push(String(rootId));

    const whereSql = `a.organisation_id = $1 AND (
      a.entity_id = ANY($2::text[])
      OR a.details->>'folder_id' = ANY($2::text[])
      OR a.details->>'root_folder_id' = $3
    )`;

    const [countRes, rowsRes] = await Promise.all([
      this.db.query(`SELECT COUNT(*)::int AS total FROM audit_events a WHERE ${whereSql}`, [
        orgId,
        treeIds,
        String(rootId),
      ]),
      this.db.query(
        `SELECT a.id, a.module, a.action, a.entity_type, a.entity_id, a.reason AS summary, a.details,
                a.created_at, a.actor_id,
                COALESCE(u.name, 'Système') AS actor_name,
                COALESCE(u.email, '') AS actor_email
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}
         ORDER BY a.created_at DESC
         LIMIT $4 OFFSET $5`,
        [orgId, treeIds, String(rootId), pageSize, offset],
      ),
    ]);

    return {
      root_folder_id: rootId,
      client_name: folder.client_name || folder.parent_name || folder.name,
      items: rowsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async exportFolderHistoryCsv(req: TenantRequest, folderId: string, res: any) {
    const data = await this.getFolderHistory(req, folderId, { page: 1, pageSize: 100 });
    const headers = ['Date', 'Utilisateur', 'Email', 'Module', 'Action', 'Détail'];
    const csvRows = [
      headers.join(';'),
      ...data.items.map((r: any) =>
        [
          r.created_at ? new Date(r.created_at).toISOString().replace('T', ' ').slice(0, 19) : '',
          r.actor_name || 'Système',
          r.actor_email || '',
          r.module || 'documents',
          r.action || '',
          r.summary || '',
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(';'),
      ),
    ];
    const safeClient = String(data.client_name || 'client')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);
    const filename = `Historique_${safeClient}_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send('\uFEFF' + csvRows.join('\r\n'));
  }

  async uploadFilesToFolder(
    req: TenantRequest,
    folderId: string,
    files: any[],
    notes?: string,
    periodLabel?: string,
  ) {
    const { folder } = await this.assertCanEditFolder(req, folderId);
    if (!Array.isArray(files) || !files.length) {
      throw new BadRequestException('Sélectionnez au moins un document à ajouter.');
    }
    const orgId = req.context.organisationId;
    const userId = req.context.userId;
    const cleanNotes = optText(notes, 300);
    const cleanPeriod = normalizePeriodLabel(periodLabel) || new Date().toISOString().slice(0, 7);

    const inserted: any[] = [];
    const skipped: Array<{ filename: string; reason: string }> = [];
    for (const file of files.slice(0, 50)) {
      const rawName = String(file?.originalname || 'document').trim().slice(0, 180);
      if (!file?.buffer?.length) {
        skipped.push({ filename: rawName, reason: 'Fichier vide (0 octet).' });
        continue;
      }
      if (BLOCKED_EXTENSIONS.test(rawName)) {
        skipped.push({
          filename: rawName,
          reason: 'Extension bloquée pour des raisons de sécurité (exécutable ou script).',
        });
        continue;
      }
      if (file.buffer.length > MAX_FILE_BYTES) {
        skipped.push({
          filename: rawName,
          reason: `Fichier trop volumineux (${(file.buffer.length / (1024 * 1024)).toFixed(1)} Mo > limite 100 Mo).`,
        });
        continue;
      }
      const mime = String(file.mimetype || 'application/octet-stream').toLowerCase();
      const safeMime = ALLOWED_MIMES.has(mime) ? mime : 'application/octet-stream';

      const row = (
        await this.db.query(
          `INSERT INTO document_files
             (organisation_id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, data, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, 'upload', $6, $7, 'pending', $8, $9)
           RETURNING id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, uploaded_by, created_at`,
          [orgId, folder.id, rawName, safeMime, file.buffer.length, cleanNotes, cleanPeriod, file.buffer, userId],
        )
      ).rows[0];
      inserted.push(row);
    }

    if (!inserted.length && skipped.length) {
      const preview = skipped
        .slice(0, 5)
        .map((s) => `« ${s.filename} » (${s.reason})`)
        .join(' ; ');
      throw new BadRequestException(`Aucun fichier enregistré : ${preview}`);
    }

    await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [folder.id]);
    if (folder.parent_id) {
      await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
        folder.parent_id,
      ]);
    }
    await this.audit?.log({
      organisationId: orgId,
      actorId: userId,
      module: 'documents',
      action: 'file.upload',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Ajout de ${inserted.length} document(s) dans « ${folder.name} » (${inserted.map((f) => f.filename).join(', ').slice(0, 180)})`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });
    return { uploaded: inserted.length, items: inserted, skipped };
  }

  /**
   * Internal helper used by AccountingService to archive generated FNE / Bank / Letter exports into a folder.
   */
  async saveGeneratedFileToFolder(
    req: TenantRequest,
    folderId: string,
    payload: { filename: string; mimeType: string; data: Buffer; source: string; notes?: string },
  ) {
    const { folder } = await this.assertCanEditFolder(req, folderId);
    const orgId = req.context.organisationId;
    const row = (
      await this.db.query(
        `INSERT INTO document_files
           (organisation_id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, data, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'validated', $9, $10)
         RETURNING id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, uploaded_by, created_at`,
        [
          orgId,
          folder.id,
          payload.filename.slice(0, 180),
          payload.mimeType,
          payload.data.length,
          payload.source,
          (payload.notes || '').slice(0, 300),
          new Date().toISOString().slice(0, 7),
          payload.data,
          req.context.userId,
        ],
      )
    ).rows[0];
    await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [folder.id]);
    if (folder.parent_id) {
      await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
        folder.parent_id,
      ]);
    }
    return {
      folder_name: folder.parent_name ? `${folder.parent_name} / ${folder.name}` : folder.name,
      root_folder_id: folder.parent_id || folder.id,
      file: row,
    };
  }

  async downloadFile(req: TenantRequest, fileId: string, res: any, inline = false) {
    const orgId = req.context.organisationId;
    const fileRow = (
      await this.db.query(
        `SELECT id, folder_id, filename, mime_type, data
         FROM document_files
         WHERE id = $1 AND organisation_id = $2`,
        [id(fileId), orgId],
      )
    ).rows[0];
    if (!fileRow) throw new NotFoundException('Document introuvable');

    const { folder } = await this.assertCanViewFolder(req, fileRow.folder_id);
    if (!inline) {
      await this.audit?.log({
        organisationId: orgId,
        actorId: req.context.userId,
        module: 'documents',
        action: 'file.download',
        entityType: 'document_file',
        entityId: fileRow.id,
        summary: `Téléchargement du document « ${fileRow.filename} » (${folder.name})`,
        details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
      });
    }

    const safeFilename = String(fileRow.filename || 'document').replace(/["\r\n]/g, '_');
    const mime = String(fileRow.mime_type || 'application/octet-stream').toLowerCase();
    const canInline =
      inline &&
      (mime === 'application/pdf' ||
        mime === 'image/png' ||
        mime === 'image/jpeg' ||
        mime === 'image/jpg' ||
        mime === 'image/webp' ||
        mime === 'text/plain');
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `${canInline ? 'inline' : 'attachment'}; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
    );
    res.send(fileRow.data);
  }

  /**
   * Internal helper used by AccountingService to process a file directly from Dossiers without re-uploading.
   */
  async readFileForTenant(req: TenantRequest, fileId: string) {
    const orgId = req.context.organisationId;
    const fileRow = (
      await this.db.query(
        `SELECT id, folder_id, filename, mime_type, size_bytes, data, period_label
         FROM document_files
         WHERE id = $1 AND organisation_id = $2`,
        [id(fileId), orgId],
      )
    ).rows[0];
    if (!fileRow) throw new NotFoundException('Document introuvable');
    const { folder } = await this.assertCanViewFolder(req, fileRow.folder_id);
    return {
      id: fileRow.id,
      folder_id: folder.id,
      root_folder_id: folder.parent_id || folder.id,
      folder_name: folder.name,
      parent_name: folder.parent_name || '',
      client_name: folder.client_name || folder.parent_name || folder.name,
      folder_kind: folder.folder_kind || 'general',
      filename: fileRow.filename,
      mime_type: fileRow.mime_type,
      period_label: fileRow.period_label || '',
      data: fileRow.data as Buffer,
    };
  }

  /**
   * Lists lightweight file metadata in a folder so AccountingService can stream-process 3000+ FNE files in small chunks.
   */
  async listFolderFileRefsForImport(
    req: TenantRequest,
    folderId: string,
    opts?: { period_label?: string; only_pending?: boolean },
  ) {
    const { folder } = await this.assertCanViewFolder(req, folderId);
    const orgId = req.context.organisationId;
    const where = [
      'df.organisation_id = $1',
      'df.folder_id = $2',
      "df.source NOT IN ('fne_sage', 'fne_csv', 'fne_report', 'bank_sage', 'bank_csv', 'bank_report', 'letter_pdf', 'letter_docx')",
    ];
    const params: any[] = [orgId, folder.id];
    const period = normalizePeriodLabel(opts?.period_label);
    if (period) {
      params.push(period);
      where.push(`df.period_label = $${params.length}`);
    }
    if (opts?.only_pending) {
      where.push(`df.review_status = 'pending'`);
    }
    const res = await this.db.query(
      `SELECT df.id, df.filename, df.mime_type, df.size_bytes, df.period_label, df.review_status
       FROM document_files df
       WHERE ${where.join(' AND ')}
       ORDER BY df.created_at ASC
       LIMIT 5000`,
      params,
    );
    return {
      folder: {
        id: folder.id,
        root_folder_id: folder.parent_id || folder.id,
        name: folder.name,
        parent_name: folder.parent_name || '',
        client_name: folder.client_name || folder.parent_name || folder.name,
        folder_kind: folder.folder_kind || 'general',
      },
      files: res.rows,
    };
  }

  async readFilesBatchForOrg(orgId: string, fileIds: string[]) {
    if (!fileIds.length) return [];
    const res = await this.db.query(
      `SELECT id, filename, mime_type, size_bytes, data
       FROM document_files
       WHERE organisation_id = $1 AND id = ANY($2::uuid[])`,
      [orgId, fileIds],
    );
    return res.rows;
  }

  async markFilesReviewStatus(
    orgId: string,
    fileIds: string[],
    status: 'pending' | 'validated' | 'incomplete',
  ) {
    if (!fileIds.length) return;
    await this.db.query(
      `UPDATE document_files SET review_status = $3
       WHERE organisation_id = $1 AND id = ANY($2::uuid[])`,
      [orgId, fileIds, status],
    );
  }

  async updateFileMetadata(req: TenantRequest, fileId: string, body: any) {
    const orgId = req.context.organisationId;
    const fileRow = (
      await this.db.query(
        `SELECT id, folder_id, filename, notes, period_label, review_status
         FROM document_files
         WHERE id = $1 AND organisation_id = $2`,
        [id(fileId), orgId],
      )
    ).rows[0];
    if (!fileRow) throw new NotFoundException('Document introuvable');

    const { folder } = await this.assertCanEditFolder(req, fileRow.folder_id);
    const nextStatus =
      body?.review_status !== undefined
        ? normalizeReviewStatus(body.review_status)
        : fileRow.review_status;
    const nextPeriod =
      body?.period_label !== undefined
        ? normalizePeriodLabel(body.period_label)
        : fileRow.period_label;
    const nextNotes = body?.notes !== undefined ? optText(body.notes, 300) : fileRow.notes;

    const updated = (
      await this.db.query(
        `UPDATE document_files
         SET review_status = $1, period_label = $2, notes = $3
         WHERE id = $4 AND organisation_id = $5
         RETURNING id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, uploaded_by, created_at`,
        [nextStatus, nextPeriod, nextNotes, fileRow.id, orgId],
      )
    ).rows[0];

    const statusLabel =
      nextStatus === 'validated' ? 'Validé' : nextStatus === 'incomplete' ? 'Incomplet' : 'À vérifier';
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'file.review_update',
      entityType: 'document_file',
      entityId: fileRow.id,
      summary: `Mise à jour du document « ${fileRow.filename} » (${statusLabel}${nextPeriod ? ' · ' + nextPeriod : ''})`,
      details: {
        folder_id: folder.id,
        root_folder_id: folder.parent_id || folder.id,
        review_status: nextStatus,
        period_label: nextPeriod,
      },
    });
    return updated;
  }

  async searchFiles(req: TenantRequest, query?: any) {
    const orgId = req.context.organisationId;
    const userId = req.context.userId;
    const role = req.context.role;
    const isMgr = this.isManagerRole(role);
    const q = String(query?.q ?? '').trim().slice(0, 120);
    const period = normalizePeriodLabel(query?.period);
    const reviewStatus = String(query?.reviewStatus ?? '').trim().toLowerCase();
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '25'), 10) || 25));
    const offset = (page - 1) * pageSize;

    const whereParts: string[] = ['df.organisation_id = $1'];
    const params: any[] = [orgId, userId];

    if (!isMgr) {
      if (role === 'requester') {
        whereParts.push(`(f.created_by = $2 OR a.user_id IS NOT NULL)`);
      } else {
        whereParts.push(`(f.access_scope = 'all' OR f.created_by = $2 OR a.user_id IS NOT NULL)`);
      }
    }
    if (q) {
      params.push(`%${q}%`);
      const pIdx = params.length;
      whereParts.push(
        `(df.filename ILIKE $${pIdx} OR df.notes ILIKE $${pIdx} OR df.uploaded_by_label ILIKE $${pIdx} OR f.name ILIKE $${pIdx} OR f.client_name ILIKE $${pIdx} OR pf.name ILIKE $${pIdx})`,
      );
    }
    if (period) {
      params.push(period);
      whereParts.push(`df.period_label = $${params.length}`);
    }
    if (ALLOWED_REVIEW_STATUSES.has(reviewStatus)) {
      params.push(reviewStatus);
      whereParts.push(`df.review_status = $${params.length}`);
    }

    const whereSql = whereParts.join(' AND ');
    const baseFrom = `
      FROM document_files df
      JOIN document_folders f ON f.id = df.folder_id
      LEFT JOIN document_folders pf ON pf.id = f.parent_id
      LEFT JOIN users u ON u.id = df.uploaded_by
      LEFT JOIN document_folder_access a ON a.folder_id = f.id AND a.user_id = $2
    `;

    const [countRes, rowsRes, periodsRes] = await Promise.all([
      this.db.query(`SELECT COUNT(*)::int AS total ${baseFrom} WHERE ${whereSql}`, params),
      this.db.query(
        `SELECT df.id, df.folder_id, df.filename, df.mime_type, df.size_bytes,
                df.source, df.notes, df.period_label, df.review_status, df.uploaded_by_label,
                df.created_at,
                COALESCE(u.name, NULLIF(df.uploaded_by_label, ''), 'Client (Portail)') AS uploaded_by_name,
                f.name AS folder_name, f.folder_kind, f.parent_id, f.client_name,
                pf.name AS parent_name,
                CASE
                  WHEN $3::boolean OR f.created_by = $2 THEN 'manage'
                  WHEN a.permission = 'edit' THEN 'edit'
                  WHEN a.permission = 'view' THEN 'view'
                  WHEN f.access_scope = 'all' AND $4::text = 'member' THEN 'edit'
                  ELSE 'view'
                END AS folder_permission
         ${baseFrom}
         WHERE ${whereSql}
         ORDER BY df.created_at DESC
         LIMIT $${params.length + 3} OFFSET $${params.length + 4}`,
        [...params, isMgr, role, pageSize, offset],
      ),
      this.db.query(
        `SELECT DISTINCT df.period_label
         FROM document_files df
         WHERE df.organisation_id = $1 AND df.period_label <> ''
         ORDER BY df.period_label DESC
         LIMIT 60`,
        [orgId],
      ),
    ]);

    return {
      items: rowsRes.rows.map((r: any) => ({
        ...r,
        folder_path: r.parent_name ? `${r.parent_name} › ${r.folder_name}` : r.folder_name,
      })),
      available_periods: periodsRes.rows.map((r: any) => r.period_label),
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  async downloadFolderZip(req: TenantRequest, folderId: string, res: any) {
    const { folder } = await this.assertCanViewFolder(req, folderId);
    const orgId = req.context.organisationId;
    const isParent = !folder.parent_id;

    let filesRows: any[] = [];
    if (isParent) {
      const subRes = await this.db.query(
        `SELECT df.filename, df.period_label, df.data, f.name AS folder_name, f.id AS fid
         FROM document_files df
         JOIN document_folders f ON f.id = df.folder_id
         WHERE df.organisation_id = $1 AND (f.id = $2 OR f.parent_id = $2)
         ORDER BY f.name ASC, df.created_at DESC
         LIMIT 250`,
        [orgId, folder.id],
      );
      filesRows = subRes.rows;
    } else {
      const subRes = await this.db.query(
        `SELECT df.filename, df.period_label, df.data, f.name AS folder_name, f.id AS fid
         FROM document_files df
         JOIN document_folders f ON f.id = df.folder_id
         WHERE df.organisation_id = $1 AND f.id = $2
         ORDER BY df.created_at DESC
         LIMIT 250`,
        [orgId, folder.id],
      );
      filesRows = subRes.rows;
    }

    if (!filesRows.length) {
      throw new BadRequestException('Ce dossier ne contient aucun fichier à exporter en ZIP.');
    }

    const zip = new JSZip();
    const usedPaths = new Map<string, number>();
    const cleanSeg = (s: string) =>
      String(s || 'dossier')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim()
        .slice(0, 80) || 'dossier';

    for (const row of filesRows) {
      const prefix = isParent && row.fid !== folder.id ? `${cleanSeg(row.folder_name)}/` : '';
      const periodPrefix = row.period_label ? `${cleanSeg(row.period_label)}/` : '';
      const baseName = cleanSeg(row.filename);
      let entryPath = `${prefix}${periodPrefix}${baseName}`;
      const count = usedPaths.get(entryPath.toLowerCase()) || 0;
      if (count > 0) {
        const dot = baseName.lastIndexOf('.');
        const dedup =
          dot > 0
            ? `${baseName.slice(0, dot)}_${count + 1}${baseName.slice(dot)}`
            : `${baseName}_${count + 1}`;
        entryPath = `${prefix}${periodPrefix}${dedup}`;
      }
      usedPaths.set(`${prefix}${periodPrefix}${baseName}`.toLowerCase(), count + 1);
      zip.file(entryPath, row.data);
    }

    const zipBuffer: Buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'folder.export_zip',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Export ZIP du dossier « ${folder.name} » (${filesRows.length} fichier(s))`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });

    const safeName = cleanSeg(folder.name).replace(/\s+/g, '_');
    const zipFilename = `Dossier_${safeName}_${new Date().toISOString().slice(0, 10)}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${zipFilename}"; filename*=UTF-8''${encodeURIComponent(zipFilename)}`,
    );
    res.send(zipBuffer);
  }

  /* =====================================================================
   * LIENS DE DÉPÔT CLIENT SÉCURISÉS (PORTAIL PUBLIC)
   * ===================================================================== */
  async listDepositLinks(req: TenantRequest, folderId: string) {
    const { folder } = await this.assertCanEditFolder(req, folderId);
    const orgId = req.context.organisationId;
    const res = await this.db.query(
      `SELECT l.id, l.folder_id, l.token, l.title, l.instructions, l.has_pin,
              l.default_period, l.expires_at, l.is_active, l.upload_count,
              l.last_upload_at, l.created_at, u.name AS created_by_name
       FROM document_deposit_links l
       LEFT JOIN users u ON u.id = l.created_by
       WHERE l.organisation_id = $1 AND l.folder_id = $2
       ORDER BY l.created_at DESC`,
      [orgId, folder.id],
    );
    return {
      folder_id: folder.id,
      folder_name: folder.parent_name ? `${folder.parent_name} › ${folder.name}` : folder.name,
      items: res.rows,
    };
  }

  async createDepositLink(req: TenantRequest, folderId: string, body: any) {
    staff(req.context);
    const { folder } = await this.assertCanEditFolder(req, folderId);
    const orgId = req.context.organisationId;
    const token = randomBytes(24).toString('base64url');
    const title =
      optText(body?.title, 160) ||
      `Dépôt de pièces — ${folder.parent_name ? `${folder.parent_name} (${folder.name})` : folder.name}`;
    const instructions = optText(body?.instructions, 500);
    const pinRaw = String(body?.pin || '').trim().slice(0, 20);
    const hasPin = pinRaw.length > 0;
    const pinHash = hasPin ? hashDepositPin(token, pinRaw) : '';
    const defaultPeriod = normalizePeriodLabel(body?.default_period) || new Date().toISOString().slice(0, 7);
    const expiresDays = Number(body?.expires_in_days);
    const expiresAt =
      Number.isFinite(expiresDays) && expiresDays > 0
        ? new Date(Date.now() + Math.min(365, expiresDays) * 86400 * 1000).toISOString()
        : null;

    const row = (
      await this.db.query(
        `INSERT INTO document_deposit_links
           (organisation_id, folder_id, token, title, instructions, pin_hash, has_pin, default_period, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, folder_id, token, title, instructions, has_pin, default_period, expires_at, is_active, upload_count, last_upload_at, created_at`,
        [orgId, folder.id, token, title, instructions, pinHash, hasPin, defaultPeriod, expiresAt, req.context.userId],
      )
    ).rows[0];

    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'deposit_link.create',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Création d’un lien de dépôt client pour « ${folder.name} »${hasPin ? ' (protégé par PIN)' : ''}`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id, link_id: row.id },
    });
    return row;
  }

  async updateDepositLink(req: TenantRequest, linkId: string, body: any) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const existing = (
      await this.db.query(
        'SELECT * FROM document_deposit_links WHERE id = $1 AND organisation_id = $2',
        [id(linkId), orgId],
      )
    ).rows[0];
    if (!existing) throw new NotFoundException('Lien de dépôt introuvable');
    await this.assertCanEditFolder(req, existing.folder_id);

    const isActive = body?.is_active !== undefined ? Boolean(body.is_active) : existing.is_active;
    const updated = (
      await this.db.query(
        `UPDATE document_deposit_links SET is_active = $1
         WHERE id = $2 AND organisation_id = $3
         RETURNING id, folder_id, token, title, instructions, has_pin, default_period, expires_at, is_active, upload_count, last_upload_at, created_at`,
        [isActive, existing.id, orgId],
      )
    ).rows[0];
    return updated;
  }

  async deleteDepositLink(req: TenantRequest, linkId: string) {
    staff(req.context);
    const orgId = req.context.organisationId;
    const existing = (
      await this.db.query(
        'SELECT * FROM document_deposit_links WHERE id = $1 AND organisation_id = $2',
        [id(linkId), orgId],
      )
    ).rows[0];
    if (!existing) throw new NotFoundException('Lien de dépôt introuvable');
    const { folder } = await this.assertCanEditFolder(req, existing.folder_id);
    await this.db.query('DELETE FROM document_deposit_links WHERE id = $1 AND organisation_id = $2', [
      existing.id,
      orgId,
    ]);
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'deposit_link.delete',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Révocation d’un lien de dépôt client sur « ${folder.name} »`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });
    return { ok: true };
  }

  async getPublicDepositInfo(rawToken: string) {
    const token = String(rawToken || '').trim();
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) {
      throw new NotFoundException('Lien de dépôt introuvable ou invalide.');
    }
    const row = (
      await this.db.query(
        `SELECT l.id, l.title, l.instructions, l.has_pin, l.default_period, l.expires_at, l.is_active,
                f.name AS folder_name, f.folder_kind, f.client_name, pf.name AS parent_name,
                o.name AS organisation_name,
                COALESCE(cs.cabinet_name, o.name) AS cabinet_name,
                cs.logo_media_id,
                w.logo_url AS site_logo_url
         FROM document_deposit_links l
         JOIN document_folders f ON f.id = l.folder_id
         LEFT JOIN document_folders pf ON pf.id = f.parent_id
         JOIN organisations o ON o.id = l.organisation_id
         LEFT JOIN accounting_cabinet_settings cs ON cs.organisation_id = l.organisation_id
         LEFT JOIN organisation_websites w ON w.organisation_id = l.organisation_id
         WHERE l.token = $1
         LIMIT 1`,
        [token],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Lien de dépôt introuvable ou révoqué.');

    const expired = !!row.expires_at && new Date(row.expires_at).getTime() < Date.now();
    const logoUrl = row.logo_media_id
      ? `/api/website/media/${row.logo_media_id}`
      : row.site_logo_url || '';

    return {
      title: row.title,
      instructions: row.instructions || '',
      has_pin: Boolean(row.has_pin),
      default_period: row.default_period || new Date().toISOString().slice(0, 7),
      expires_at: row.expires_at,
      is_active: Boolean(row.is_active) && !expired,
      expired,
      revoked: !row.is_active,
      folder_name: row.folder_name,
      client_name: row.client_name || row.parent_name || '',
      cabinet_name: row.cabinet_name || row.organisation_name || 'KoraDesk',
      logo_url: logoUrl,
    };
  }

  async uploadPublicDepositFiles(rawToken: string, files: any[], body: any) {
    const token = String(rawToken || '').trim();
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) {
      throw new NotFoundException('Lien de dépôt invalide.');
    }
    const link = (
      await this.db.query(
        `SELECT l.*, f.name AS folder_name, f.parent_id, f.client_name AS folder_client_name,
                f.access_scope AS folder_access_scope, f.folder_kind AS folder_kind
         FROM document_deposit_links l
         JOIN document_folders f ON f.id = l.folder_id
         WHERE l.token = $1
         LIMIT 1`,
        [token],
      )
    ).rows[0];
    if (!link) throw new NotFoundException('Lien de dépôt introuvable.');
    if (!link.is_active) {
      throw new ForbiddenException('Ce lien de dépôt a été désactivé par le cabinet.');
    }
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
      throw new ForbiddenException('Ce lien de dépôt a expiré.');
    }
    if (link.has_pin && !verifyDepositPin(link.token, link.pin_hash, String(body?.pin || ''))) {
      throw new ForbiddenException('Code d’accès (PIN) incorrect.');
    }
    if (!Array.isArray(files) || !files.length) {
      throw new BadRequestException('Veuillez sélectionner au moins un fichier à déposer.');
    }

    const depositorName = optText(body?.depositor_name, 120) || 'Client (Portail dépôt)';
    const cleanNotes = optText(body?.notes, 300);
    const cleanPeriod =
      normalizePeriodLabel(body?.period_label) ||
      link.default_period ||
      new Date().toISOString().slice(0, 7);
    const rawSubfolder = optText(body?.subfolder_name, 120)
      .replace(/[\\/]+/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim();

    // Résoudre ou créer automatiquement le sous-dossier mensuel / de lot demandé (ex: "Octobre 2026")
    let targetFolderId = link.folder_id;
    let targetFolderDisplay = link.folder_name;
    if (rawSubfolder) {
      const existingSub = await this.db.query(
        `SELECT id, name FROM document_folders
         WHERE organisation_id = $1 AND parent_id = $2 AND LOWER(TRIM(name)) = LOWER(TRIM($3))
         LIMIT 1`,
        [link.organisation_id, link.folder_id, rawSubfolder],
      );
      if (existingSub.rowCount) {
        targetFolderId = existingSub.rows[0].id;
        targetFolderDisplay = `${link.folder_name} / ${existingSub.rows[0].name}`;
      } else {
        const subKind = link.folder_kind && link.folder_kind !== 'client' ? link.folder_kind : 'general';
        const createdSub = (
          await this.db.query(
            `INSERT INTO document_folders
               (organisation_id, parent_id, name, description, client_name, folder_kind, access_scope, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, name`,
            [
              link.organisation_id,
              link.folder_id,
              rawSubfolder,
              `Dépôt client (${depositorName}) · Période ${cleanPeriod}`,
              link.folder_client_name || '',
              subKind,
              link.folder_access_scope || 'all',
              link.created_by || null,
            ],
          )
        ).rows[0];
        // Hériter les permissions explicites du dossier parent si accès restreint
        await this.db.query(
          `INSERT INTO document_folder_access (folder_id, user_id, permission, granted_by)
           SELECT $1, user_id, permission, granted_by
           FROM document_folder_access
           WHERE folder_id = $2
           ON CONFLICT (folder_id, user_id) DO NOTHING`,
          [createdSub.id, link.folder_id],
        );
        targetFolderId = createdSub.id;
        targetFolderDisplay = `${link.folder_name} / ${createdSub.name}`;
      }
    }

    const validToInsert: Array<{
      rawName: string;
      safeMime: string;
      size: number;
      buffer: Buffer;
    }> = [];
    const skipped: Array<{ filename: string; reason: string }> = [];
    for (const file of files.slice(0, 50)) {
      const rawName = String(file?.originalname || 'document').trim().slice(0, 180);
      if (!file?.buffer?.length) {
        skipped.push({ filename: rawName, reason: 'Fichier vide (0 octet).' });
        continue;
      }
      if (BLOCKED_EXTENSIONS.test(rawName)) {
        skipped.push({
          filename: rawName,
          reason: 'Extension non autorisée (fichier exécutable ou script bloqué).',
        });
        continue;
      }
      if (file.buffer.length > MAX_FILE_BYTES) {
        skipped.push({
          filename: rawName,
          reason: `Fichier trop volumineux (${(file.buffer.length / (1024 * 1024)).toFixed(1)} Mo > limite 100 Mo).`,
        });
        continue;
      }
      const mime = String(file.mimetype || 'application/octet-stream').toLowerCase();
      const safeMime = ALLOWED_MIMES.has(mime) ? mime : 'application/octet-stream';
      validToInsert.push({ rawName, safeMime, size: file.buffer.length, buffer: file.buffer });
    }

    // Insertion SQL groupée (1 seule requête par paquet au lieu de N requêtes séquentielles = 5x plus rapide & faible RAM)
    let inserted: any[] = [];
    if (validToInsert.length) {
      const valuesSql: string[] = [];
      const params: any[] = [];
      for (const f of validToInsert) {
        const base = params.length;
        valuesSql.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, 'client_portal', $${base + 6}, $${base + 7}, 'pending', $${base + 8}, $${base + 9}, NULL)`,
        );
        params.push(
          link.organisation_id,
          targetFolderId,
          f.rawName,
          f.safeMime,
          f.size,
          cleanNotes,
          cleanPeriod,
          depositorName,
          f.buffer,
        );
      }
      const insRes = await this.db.query(
        `INSERT INTO document_files
           (organisation_id, folder_id, filename, mime_type, size_bytes, source, notes, period_label, review_status, uploaded_by_label, data, uploaded_by)
         VALUES ${valuesSql.join(', ')}
         RETURNING id, filename, size_bytes, period_label, created_at`,
        params,
      );
      inserted = insRes.rows;
    }

    if (!inserted.length && skipped.length) {
      const preview = skipped
        .slice(0, 5)
        .map((s) => `« ${s.filename} » (${s.reason})`)
        .join(' ; ');
      throw new BadRequestException(`Aucun fichier transmis : ${preview}`);
    }

    await this.db.query(
      `UPDATE document_deposit_links
       SET upload_count = upload_count + $1, last_upload_at = now()
       WHERE id = $2`,
      [inserted.length, link.id],
    );
    await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = ANY($1::uuid[])', [
      Array.from(new Set([targetFolderId, link.folder_id, link.parent_id].filter(Boolean))),
    ]);

    const skipAudit = body?.batch_summary_only === '1';
    if (link.created_by && !skipAudit) {
      await this.audit?.log({
        organisationId: link.organisation_id,
        actorId: link.created_by,
        module: 'documents',
        action: 'portal.upload',
        entityType: 'document_folder',
        entityId: targetFolderId,
        summary: `Dépôt client (${depositorName}) : ${inserted.length} document(s) dans « ${targetFolderDisplay} » (${inserted.map((f) => f.filename).join(', ').slice(0, 160)})`,
        details: {
          folder_id: targetFolderId,
          root_folder_id: link.parent_id || link.folder_id,
          link_id: link.id,
          depositor_name: depositorName,
          period_label: cleanPeriod,
        },
      });
    }

    return {
      ok: true,
      uploaded: inserted.length,
      target_folder_id: targetFolderId,
      target_folder_name: targetFolderDisplay,
      items: inserted,
      skipped,
    };
  }

  async deleteFile(req: TenantRequest, fileId: string) {
    const orgId = req.context.organisationId;
    const fileRow = (
      await this.db.query(
        `SELECT id, folder_id, filename, uploaded_by FROM document_files WHERE id = $1 AND organisation_id = $2`,
        [id(fileId), orgId],
      )
    ).rows[0];
    if (!fileRow) throw new NotFoundException('Document introuvable');

    const { folder } = await this.assertCanEditFolder(req, fileRow.folder_id);

    await this.db.query('DELETE FROM document_files WHERE id = $1 AND organisation_id = $2', [
      fileRow.id,
      orgId,
    ]);
    await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
      fileRow.folder_id,
    ]);
    if (folder.parent_id) {
      await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
        folder.parent_id,
      ]);
    }
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'file.delete',
      entityType: 'document_file',
      entityId: fileRow.id,
      summary: `Suppression du document « ${fileRow.filename} » (${folder.name})`,
      details: { folder_id: folder.id, root_folder_id: folder.parent_id || folder.id },
    });
    return { ok: true };
  }
}
