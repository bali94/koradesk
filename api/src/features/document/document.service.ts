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
      `SELECT f.*, a.permission AS explicit_permission
       FROM document_folders f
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
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = writableOnly
      ? 100
      : Math.min(50, Math.max(1, parseInt(String(query?.pageSize ?? '20'), 10) || 20));
    const offset = (page - 1) * pageSize;
    const q = String(query?.q ?? '').trim().slice(0, 120);

    const whereParts: string[] = ['f.organisation_id = $1'];
    const params: any[] = [orgId, userId];

    if (!isMgr) {
      if (role === 'requester') {
        if (writableOnly) {
          whereParts.push(`(f.created_by = $2 OR a.permission = 'edit')`);
        } else {
          whereParts.push(`(f.created_by = $2 OR a.user_id IS NOT NULL)`);
        }
      } else {
        // internal member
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
      whereParts.push(
        `(f.name ILIKE $${params.length} OR f.client_name ILIKE $${params.length} OR f.description ILIKE $${params.length})`,
      );
    }

    const whereSql = whereParts.join(' AND ');
    const countRes = await this.db.query(
      `SELECT COUNT(*)::int AS total
       FROM document_folders f
       LEFT JOIN document_folder_access a ON a.folder_id = f.id AND a.user_id = $2
       WHERE ${whereSql}`,
      params,
    );

    const listParams = [...params, pageSize, offset];
    const itemsRes = await this.db.query(
      `SELECT f.id, f.name, f.description, f.client_name, f.access_scope,
              f.created_by, f.created_at, f.updated_at,
              u.name AS created_by_name,
              a.permission AS explicit_permission,
              (SELECT COUNT(*)::int FROM document_files df WHERE df.folder_id = f.id) AS file_count,
              (SELECT COALESCE(SUM(df.size_bytes), 0)::bigint FROM document_files df WHERE df.folder_id = f.id) AS total_size_bytes,
              (SELECT COUNT(*)::int FROM document_folder_access da WHERE da.folder_id = f.id) AS access_count
       FROM document_folders f
       LEFT JOIN users u ON u.id = f.created_by
       LEFT JOIN document_folder_access a ON a.folder_id = f.id AND a.user_id = $2
       WHERE ${whereSql}
       ORDER BY f.updated_at DESC, f.created_at DESC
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
        name: r.name,
        description: r.description,
        client_name: r.client_name,
        access_scope: r.access_scope,
        created_by: r.created_by,
        created_by_name: r.created_by_name || '',
        created_at: r.created_at,
        updated_at: r.updated_at,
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
    const clientName = optText(body?.client_name, 140);
    const accessScope = body?.access_scope === 'restricted' ? 'restricted' : 'all';

    const inserted = (
      await this.db.query(
        `INSERT INTO document_folders (organisation_id, name, description, client_name, access_scope, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [orgId, name, description, clientName, accessScope, userId],
      )
    ).rows[0];

    if (Array.isArray(body?.grants) && body.grants.length) {
      await this.applyFolderGrants(orgId, inserted.id, userId, body.grants);
    }

    await this.audit?.log({
      organisationId: orgId,
      actorId: userId,
      module: 'documents',
      action: 'folder.create',
      entityType: 'document_folder',
      entityId: inserted.id,
      summary: `Création du dossier « ${name} » (${accessScope === 'restricted' ? 'accès restreint' : 'toute l’équipe'})`,
    });

    return { ...inserted, file_count: 0, total_size_bytes: 0, access_count: 0, my_permission: 'manage' };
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
    });
    return res.rows[0];
  }

  async deleteFolder(req: TenantRequest, folderId: string) {
    manager(req.context);
    const res = await this.db.query(
      'DELETE FROM document_folders WHERE id=$1 AND organisation_id=$2 RETURNING id, name',
      [id(folderId), req.context.organisationId],
    );
    if (!res.rowCount) throw new NotFoundException('Dossier introuvable');
    await this.audit?.log({
      organisationId: req.context.organisationId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'folder.delete',
      entityType: 'document_folder',
      entityId: res.rows[0].id,
      summary: `Suppression du dossier « ${res.rows[0].name} »`,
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
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'security',
      action: 'folder.access_update',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Mise à jour des droits d’accès du dossier « ${folder.name} » (${accessScope === 'restricted' ? 'Restreint' : 'Équipe'}, ${grants.length} autorisation(s))`,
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

    const [countRes, filesRes] = await Promise.all([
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
    ]);

    return {
      folder: {
        id: folder.id,
        name: folder.name,
        description: folder.description,
        client_name: folder.client_name,
        access_scope: folder.access_scope,
        my_permission: permission,
      },
      items: filesRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    };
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
    await this.audit?.log({
      organisationId: orgId,
      actorId: userId,
      module: 'documents',
      action: 'file.upload',
      entityType: 'document_folder',
      entityId: folder.id,
      summary: `Ajout de ${inserted.length} document(s) dans « ${folder.name} » (${inserted.map((f) => f.filename).join(', ').slice(0, 180)})`,
    });
    return { uploaded: inserted.length, items: inserted };
  }

  /**
   * Internal helper used by AccountingService to archive generated FNE / Bank exports into a folder.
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
    return { folder_name: folder.name, file: row };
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

    await this.assertCanViewFolder(req, fileRow.folder_id);
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'file.download',
      entityType: 'document_file',
      entityId: fileRow.id,
      summary: `Téléchargement du document « ${fileRow.filename} »`,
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

    await this.assertCanEditFolder(req, fileRow.folder_id);

    await this.db.query('DELETE FROM document_files WHERE id = $1 AND organisation_id = $2', [
      fileRow.id,
      orgId,
    ]);
    await this.db.query('UPDATE document_folders SET updated_at = now() WHERE id = $1', [
      fileRow.folder_id,
    ]);
    await this.audit?.log({
      organisationId: orgId,
      actorId: req.context.userId,
      module: 'documents',
      action: 'file.delete',
      entityType: 'document_file',
      entityId: fileRow.id,
      summary: `Suppression du document « ${fileRow.filename} »`,
    });
    return { ok: true };
  }
}
