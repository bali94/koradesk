import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { TenantRequest } from '../../core/request.types';
import { id, manager } from '../../core/security';

const VALID_MODULES = new Set([
  'documents',
  'cabinet',
  'tickets',
  'projects',
  'members',
  'security',
  'system',
]);

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  private buildWhere(orgId: string, query?: any) {
    const whereParts = ['a.organisation_id = $1'];
    const params: any[] = [orgId];

    const mod = String(query?.module || '').trim().toLowerCase();
    if (mod && VALID_MODULES.has(mod)) {
      params.push(mod);
      whereParts.push(`a.module = $${params.length}`);
    }

    if (query?.actorId) {
      try {
        const uid = id(String(query.actorId));
        params.push(uid);
        whereParts.push(`a.actor_id = $${params.length}`);
      } catch {
        // ignore invalid actor filter
      }
    }

    const q = String(query?.q || '').trim().slice(0, 120);
    if (q) {
      params.push(`%${q}%`);
      whereParts.push(
        `(a.reason ILIKE $${params.length} OR a.action ILIKE $${params.length} OR u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`,
      );
    }

    return { whereSql: whereParts.join(' AND '), params };
  }

  async list(req: TenantRequest, query?: any) {
    manager(req.context);
    const orgId = req.context.organisationId;
    const page = Math.max(1, parseInt(String(query?.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(query?.pageSize ?? '25'), 10) || 25));
    const offset = (page - 1) * pageSize;

    const { whereSql, params } = this.buildWhere(orgId, query);

    const [countRes, itemsRes, actorsRes] = await Promise.all([
      this.db.query(
        `SELECT COUNT(*)::int AS total
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}`,
        params,
      ),
      this.db.query(
        `SELECT a.id, a.action, a.reason AS summary, a.module, a.entity_type, a.entity_id,
                a.details, a.created_at, a.actor_id,
                u.name AS actor_name, u.email AS actor_email
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}
         ORDER BY a.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      ),
      this.db.query(
        `SELECT DISTINCT u.id, u.name, u.email
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.organisation_id = $1
         ORDER BY u.name ASC`,
        [orgId],
      ),
    ]);

    return {
      items: itemsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
      actors: actorsRes.rows,
    };
  }

  async exportCsv(req: TenantRequest, query: any, res: any) {
    manager(req.context);
    const orgId = req.context.organisationId;
    const { whereSql, params } = this.buildWhere(orgId, query);
    const rows = (
      await this.db.query(
        `SELECT a.created_at, u.name AS actor_name, u.email AS actor_email,
                a.module, a.action, a.reason AS summary, a.entity_type, a.entity_id
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ${whereSql}
         ORDER BY a.created_at DESC
         LIMIT 5000`,
        params,
      )
    ).rows;

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Date', 'Utilisateur', 'Email', 'Module', 'Action', 'Description', 'Type', 'ID'];
    const lines = [
      header.join(';'),
      ...rows.map((r: any) =>
        [
          new Date(r.created_at).toLocaleString('fr-FR'),
          r.actor_name || '',
          r.actor_email || '',
          r.module || 'system',
          r.action || '',
          r.summary || '',
          r.entity_type || '',
          r.entity_id || '',
        ]
          .map(esc)
          .join(';'),
      ),
    ];
    const csv = '\uFEFF' + lines.join('\r\n');
    const filename = `Historique_Audit_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }
}
