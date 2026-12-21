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

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 Mo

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
    const folderKind = normalizeFolderKind(body?.folder_kind);
    let parentId: string | null = null;
    let parentGrants: Array<{ user_id: string; permission: string }> = [];

    if (body?.parent_id) {
      const { folder: parent } = await this.assertCanEditFolder(req, String(body.parent_id));
      if (parent.parent_id) {
        throw new BadRequestException(
          'Les sous-dossiers ne peuvent pas être imbriqués sur plus de deux niveaux.',
        );
      }
      parentId = parent.id;
      if (!clientName) clientName = parent.client_name || parent.name;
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

    const whereParts = ['df.folder_id = $1', 'df.organisation_id = $2'];
    const params: any[] = [folder.id, orgId];
    if (q) {
      params.push(`%${q}%`);
      whereParts.push(`(df.filename ILIKE $${params.length} OR df.notes ILIKE $${params.length})`);
    }
    const whereSql = whereParts.join(' AND ');

    const [countRes, filesRes, subRes] = await Promise.all([
      this.db.query(`SELECT COUNT(*)::int AS total FROM document_files df WHERE ${whereSql}`, params),
      this.db.query(
        `SELECT df.id, df.folder_id, df.filename, df.mime_type, df.size_bytes,
                df.source, df.notes, df.uploaded_by, df.created_at,
                u.name AS uploaded_by_name
         FROM document_files df
         LEFT JOIN users u ON u.id = df.uploaded_by
         WHERE ${whereSql}
         ORDER BY df.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      ),
      !folder.parent_id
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

  async uploadFilesToFolder(req: TenantRequest, folderId: string, files: any[], notes?: string) {
    const { folder } = await this.assertCanEditFolder(req, folderId);
    if (!Array.isArray(files) || !files.length) {
      throw new BadRequestException('Sélectionnez au moins un document à ajouter.');
    }
    const orgId = req.context.organisationId;
    const userId = req.context.userId;
    const cleanNotes = optText(notes, 300);

    const inserted: any[] = [];
    for (const file of files.slice(0, 20)) {
      if (!file?.buffer?.length) continue;
      const rawName = String(file.originalname || 'document').trim().slice(0, 180);
      if (BLOCKED_EXTENSIONS.test(rawName)) {
        throw new BadRequestException(`Type de fichier non autorisé : ${rawName}`);
      }
      if (file.buffer.length > MAX_FILE_BYTES) {
        throw new BadRequestException(`Fichier trop volumineux (max 15 Mo) : ${rawName}`);
      }
      const mime = String(file.mimetype || 'application/octet-stream').toLowerCase();
      const safeMime = ALLOWED_MIMES.has(mime) ? mime : 'application/octet-stream';

      const row = (
        await this.db.query(
          `INSERT INTO document_files (organisation_id, folder_id, filename, mime_type, size_bytes, source, notes, data, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, 'upload', $6, $7, $8)
           RETURNING id, folder_id, filename, mime_type, size_bytes, source, notes, uploaded_by, created_at`,
          [orgId, folder.id, rawName, safeMime, file.buffer.length, cleanNotes, file.buffer, userId],
        )
      ).rows[0];
      inserted.push(row);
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
    return { uploaded: inserted.length, items: inserted };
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
        `INSERT INTO document_files (organisation_id, folder_id, filename, mime_type, size_bytes, source, notes, data, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, folder_id, filename, mime_type, size_bytes, source, notes, uploaded_by, created_at`,
        [
          orgId,
          folder.id,
          payload.filename.slice(0, 180),
          payload.mimeType,
          payload.data.length,
          payload.source,
          (payload.notes || '').slice(0, 300),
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

  async downloadFile(req: TenantRequest, fileId: string, res: any) {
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

    const safeFilename = String(fileRow.filename || 'document').replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', fileRow.mime_type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
    );
    res.send(fileRow.data);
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
