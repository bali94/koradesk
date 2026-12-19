import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AuditLogger } from '../../core/audit-logger.service';
import { DatabaseService } from '../../core/database.service';
import { Context, id, manager, staff, text } from '../../core/security';
@Injectable()
export class ProjectService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly audit?: AuditLogger,
  ) {}
  async list(req: TenantRequest) {
    const c: Context = req.context;
    staff(c);
    const [projectsRes, milestonesRes] = await Promise.all([
      this.db.query(
        'SELECT * FROM projects WHERE organisation_id=$1 ORDER BY created_at DESC LIMIT 100',
        [c.organisationId],
      ),
      this.db.query(
        'SELECT * FROM milestones WHERE organisation_id=$1 ORDER BY due_at NULLS LAST, id',
        [c.organisationId],
      ),
    ]);
    const byProject = new Map<string, any[]>();
    for (const m of milestonesRes.rows) {
      const list = byProject.get(m.project_id) ?? [];
      list.push(m);
      byProject.set(m.project_id, list);
    }
    return projectsRes.rows.map((p: any) => ({
      ...p,
      milestones: byProject.get(p.id) ?? [],
    }));
  }
  async create(req: TenantRequest, body: any) {
    const c: Context = req.context;
    manager(c);
    const created = (
      await this.db.query('INSERT INTO projects(organisation_id,title) VALUES($1,$2) RETURNING *', [
        c.organisationId,
        text(body.title, 150),
      ])
    ).rows[0];
    await this.audit?.log({
      organisationId: c.organisationId,
      actorId: c.userId,
      module: 'projects',
      action: 'project.create',
      entityType: 'project',
      entityId: created.id,
      summary: `Création du projet « ${created.title} »`,
    });
    return created;
  }
  async milestones(req: TenantRequest, projectId: string) {
    const c: Context = req.context;
    staff(c);
    return (
      await this.db.query(
        'SELECT * FROM milestones WHERE organisation_id=$1 AND project_id=$2 ORDER BY due_at',
        [c.organisationId, id(projectId)],
      )
    ).rows;
  }
  async milestone(req: TenantRequest, projectId: string, body: any) {
    const c: Context = req.context;
    manager(c);
    id(projectId);
    const due = body.dueAt ? new Date(body.dueAt) : null;
    if (due && isNaN(due.getTime())) throw new BadRequestException('Invalid date');
    const row = await this.db.query(
      'INSERT INTO milestones(organisation_id,project_id,title,due_at) SELECT $1,id,$3,$4 FROM projects WHERE organisation_id=$1 AND id=$2 RETURNING *',
      [c.organisationId, projectId, text(body.title, 150), due],
    );
    if (!row.rowCount) throw new NotFoundException();
    return row.rows[0];
  }
  async complete(req: TenantRequest, projectId: string, milestoneId: string, body: any) {
    const c: Context = req.context;
    manager(c);
    if (typeof body.completed !== 'boolean') throw new BadRequestException('Boolean required');
    const r = await this.db.query(
      'UPDATE milestones SET completed=$1 WHERE organisation_id=$2 AND project_id=$3 AND id=$4 RETURNING *',
      [body.completed, c.organisationId, id(projectId), id(milestoneId)],
    );
    if (!r.rowCount) throw new NotFoundException();
    return r.rows[0];
  }
  async remove(req: TenantRequest, projectId: string) {
    const c: Context = req.context;
    manager(c);
    const pid = id(projectId);
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT title FROM projects WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, pid],
      );
      if (!existing.rowCount) throw new NotFoundException('Projet introuvable');
      await client.query(
        'UPDATE tickets SET project_id=NULL WHERE organisation_id=$1 AND project_id=$2',
        [c.organisationId, pid],
      );
      await client.query(
        `DELETE FROM daily_reviews d
         WHERE d.organisation_id=$1 AND d.project_id=$2
           AND EXISTS (
             SELECT 1 FROM daily_reviews d2
             WHERE d2.organisation_id=d.organisation_id
               AND d2.user_id=d.user_id
               AND d2.project_id IS NULL
               AND d2.review_date=d.review_date
           )`,
        [c.organisationId, pid],
      );
      await client.query(
        'UPDATE daily_reviews SET project_id=NULL WHERE organisation_id=$1 AND project_id=$2',
        [c.organisationId, pid],
      );
      await client.query('DELETE FROM milestones WHERE organisation_id=$1 AND project_id=$2', [
        c.organisationId,
        pid,
      ]);
      await client.query('DELETE FROM projects WHERE organisation_id=$1 AND id=$2', [
        c.organisationId,
        pid,
      ]);
      await client.query(
        'INSERT INTO audit_events(organisation_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',
        [
          c.organisationId,
          c.userId,
          'project.deleted',
          `Suppression du projet : ${String(existing.rows[0].title || '').slice(0, 120)}`,
        ],
      );
      await client.query('COMMIT');
      return { ok: true, id: pid };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}
