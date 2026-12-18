import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { Context, id, manager, staff, text } from '../../core/security';
@Injectable()
export class TicketService {
  constructor(private readonly db: DatabaseService) {}
  async list(req: TenantRequest, query?: any) {
    const c: Context = req.context;
    if (query && query.page !== undefined) {
      const page = Math.max(1, parseInt(String(query.page), 10) || 1);
      const rawSize = parseInt(String(query.pageSize ?? '15'), 10) || 15;
      const pageSize = Math.min(50, Math.max(1, rawSize));
      const priority =
        query.priority && ['low', 'normal', 'high', 'critical'].includes(query.priority)
          ? query.priority
          : null;
      const unassigned = query.assignee === 'unassigned';
      const assigneeId = query.assignee && !unassigned ? id(query.assignee) : null;
      const search = typeof query.q === 'string' && query.q.trim() ? `%${query.q.trim().slice(0, 120)}%` : null;

      const values = [
        c.organisationId,
        c.role,
        c.userId,
        priority,
        assigneeId,
        unassigned,
        search,
      ];
      const where = `t.organisation_id=$1
        AND ($2::text<>'requester' OR t.created_by=$3)
        AND ($4::text IS NULL OR t.priority=$4)
        AND (CASE WHEN $6::boolean THEN t.assignee_id IS NULL ELSE ($5::uuid IS NULL OR t.assignee_id=$5) END)
        AND ($7::text IS NULL OR t.title ILIKE $7 OR t.category ILIKE $7)`;

      const [countRes, itemsRes] = await Promise.all([
        this.db.query(`SELECT count(*)::int AS total FROM tickets t WHERE ${where}`, values),
        this.db.query(
          `SELECT t.*, p.title AS project_title,
                  COALESCE((SELECT SUM(duration_minutes) FROM ticket_time_entries te WHERE te.organisation_id = t.organisation_id AND te.ticket_id = t.id), 0)::int AS total_time_minutes
           FROM tickets t
           LEFT JOIN projects p ON p.id = t.project_id AND p.organisation_id = t.organisation_id
           WHERE ${where}
           ORDER BY t.created_at DESC
           LIMIT $8 OFFSET $9`,
          [...values, pageSize, (page - 1) * pageSize],
        ),
      ]);
      return {
        items: itemsRes.rows,
        total: countRes.rows[0]?.total ?? 0,
        page,
        pageSize,
      };
    }
    return (
      await this.db.query(
        `SELECT t.*, p.title AS project_title,
                COALESCE((SELECT SUM(duration_minutes) FROM ticket_time_entries te WHERE te.organisation_id = t.organisation_id AND te.ticket_id = t.id), 0)::int AS total_time_minutes
         FROM tickets t
         LEFT JOIN projects p ON p.id = t.project_id AND p.organisation_id = t.organisation_id
         WHERE t.organisation_id=$1 AND ($2::text<>'requester' OR t.created_by=$3)
         ORDER BY t.created_at DESC LIMIT 100`,
        [c.organisationId, c.role, c.userId],
      )
    ).rows;
  }
  async one(req: TenantRequest, ticketId: string) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    return (
      await this.db.query(
        `SELECT t.*, p.title AS project_title,
                COALESCE((SELECT SUM(duration_minutes) FROM ticket_time_entries te WHERE te.organisation_id = t.organisation_id AND te.ticket_id = t.id), 0)::int AS total_time_minutes
         FROM tickets t
         LEFT JOIN projects p ON p.id = t.project_id AND p.organisation_id = t.organisation_id
         WHERE t.organisation_id=$1 AND t.id=$2`,
        [c.organisationId, id(ticketId)],
      )
    ).rows[0];
  }
  async create(req: TenantRequest, body: any) {
    const c: Context = req.context;
    const title = text(body.title, 150);
    const rawDesc = typeof body.description === 'string' ? body.description.trim() : '';
    if (rawDesc.length > 2000) throw new BadRequestException('Description trop longue');
    const description = rawDesc;
    const priority = body.priority ?? 'normal';
    if (!['low', 'normal', 'high', 'critical'].includes(priority))
      throw new BadRequestException('Invalid priority');
    let category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    if (!category) {
      const defCat = await this.db.query(
        `SELECT name FROM ticket_categories WHERE organisation_id=$1 ORDER BY CASE WHEN name='Général' THEN 0 ELSE 1 END, name LIMIT 1`,
        [c.organisationId],
      );
      category = defCat.rows[0]?.name ?? 'Général';
    }
    const allowed = await this.db.query(
      'SELECT 1 FROM ticket_categories WHERE organisation_id=$1 AND name=$2',
      [c.organisationId, category],
    );
    if (!allowed.rowCount) throw new BadRequestException('Invalid category for this organisation');
    const rawAssigneeId = body.assigneeId ?? body.assignee_id ?? null;
    const assigneeId = rawAssigneeId && rawAssigneeId !== '' ? id(rawAssigneeId) : null;
    if (assigneeId) {
      const member = await this.db.query(
        'SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2',
        [c.organisationId, assigneeId],
      );
      if (!member.rowCount) throw new BadRequestException('Assignee not in organisation');
    }
    const rawProjectId = body.projectId ?? body.project_id ?? null;
    const projectId = rawProjectId && rawProjectId !== '' ? id(rawProjectId) : null;
    if (projectId) {
      const proj = await this.db.query(
        'SELECT 1 FROM projects WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, projectId],
      );
      if (!proj.rowCount) throw new BadRequestException('Project not in organisation');
    }
    const ticket = (
      await this.db.query(
        'INSERT INTO tickets(organisation_id,created_by,title,description,priority,category,assignee_id,project_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [c.organisationId, c.userId, title, description, priority, category, assigneeId, projectId],
      )
    ).rows[0];
    if (assigneeId && assigneeId !== c.userId) {
      await this.db.query(
        'INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title) VALUES($1,$2,$3,$4,$5,$6)',
        [c.organisationId, assigneeId, 'ticket', 'ticket', ticket.id, 'Un ticket vous a été attribué'],
      ).catch(() => {});
    }
    return this.one(req, ticket.id);
  }
  async update(req: TenantRequest, ticketId: string, body: any) {
    const c: Context = req.context;
    staff(c);
    id(ticketId);
    if (
      body.status !== undefined &&
      !['new', 'in_progress', 'resolved', 'closed'].includes(body.status)
    )
      throw new BadRequestException('Invalid status');
    if (
      body.priority !== undefined &&
      !['low', 'normal', 'high', 'critical'].includes(body.priority)
    )
      throw new BadRequestException('Invalid priority');
    const updateAssignee = body.assigneeId !== undefined || body.assignee_id !== undefined;
    const rawAssignee = body.assigneeId !== undefined ? body.assigneeId : body.assignee_id;
    const newAssigneeId = rawAssignee && rawAssignee !== '' ? id(rawAssignee) : null;
    if (newAssigneeId) {
      const member = await this.db.query(
        'SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2',
        [c.organisationId, newAssigneeId],
      );
      if (!member.rowCount) throw new BadRequestException('Assignee not in organisation');
    }
    const updateProject = body.projectId !== undefined || body.project_id !== undefined;
    const rawProject = body.projectId !== undefined ? body.projectId : body.project_id;
    const newProjectId = rawProject && rawProject !== '' ? id(rawProject) : null;
    if (newProjectId) {
      const proj = await this.db.query(
        'SELECT 1 FROM projects WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, newProjectId],
      );
      if (!proj.rowCount) throw new BadRequestException('Project not in organisation');
    }
    const row = await this.db.query(
      `UPDATE tickets SET
         status=COALESCE($1,status),
         priority=COALESCE($4,priority),
         assignee_id=CASE WHEN $5 THEN $6::uuid ELSE assignee_id END,
         project_id=CASE WHEN $7 THEN $8::uuid ELSE project_id END
       WHERE id=$2 AND organisation_id=$3 RETURNING id`,
      [
        body.status ?? null,
        ticketId,
        c.organisationId,
        body.priority ?? null,
        updateAssignee,
        newAssigneeId,
        updateProject,
        newProjectId,
      ],
    );
    if (!row.rowCount) throw new NotFoundException();
    return this.one(req, ticketId);
  }
  async remove(req: TenantRequest, ticketId: string) {
    const c: Context = req.context;
    manager(c);
    const tid = id(ticketId);
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT title FROM tickets WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, tid],
      );
      if (!existing.rowCount) throw new NotFoundException('Ticket introuvable');
      await client.query('DELETE FROM comments WHERE organisation_id=$1 AND ticket_id=$2', [
        c.organisationId,
        tid,
      ]);
      await client.query(
        "DELETE FROM notifications WHERE organisation_id=$1 AND target_type='ticket' AND target_id=$2",
        [c.organisationId, tid],
      );
      await client.query('DELETE FROM tickets WHERE organisation_id=$1 AND id=$2', [
        c.organisationId,
        tid,
      ]);
      await client.query(
        'INSERT INTO audit_events(organisation_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',
        [
          c.organisationId,
          c.userId,
          'ticket.deleted',
          `Suppression du ticket : ${String(existing.rows[0].title || '').slice(0, 120)}`,
        ],
      );
      await client.query('COMMIT');
      return { ok: true, id: tid };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  async visible(c: Context, ticketId: string) {
    const result = await this.db.query(
      "SELECT id FROM tickets WHERE id=$1 AND organisation_id=$2 AND ($3::text<>'requester' OR created_by=$4)",
      [id(ticketId), c.organisationId, c.role, c.userId],
    );
    if (!result.rowCount) throw new NotFoundException();
  }
  async comments(req: TenantRequest, ticketId: string) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    return (
      await this.db.query(
        'SELECT c.id,c.user_id,c.body,c.file_id,cf.name as file_name,c.created_at FROM comments c LEFT JOIN chat_files cf ON cf.id=c.file_id AND cf.organisation_id=c.organisation_id WHERE c.organisation_id=$1 AND c.ticket_id=$2 ORDER BY c.created_at LIMIT 200',
        [c.organisationId, ticketId],
      )
    ).rows;
  }
  private async processMentions(c: Context, ticketId: string, commentBody: string) {
    try {
      const matches = commentBody.match(/@([a-zA-Z0-9._-]+)/g);
      if (!matches || !matches.length) return;
      const usernames = [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];

      const author = (await this.db.query('SELECT name FROM users WHERE id=$1', [c.userId])).rows[0];
      const authorName = author?.name || 'Un collaborateur';

      const ticket = (
        await this.db.query('SELECT title FROM tickets WHERE organisation_id=$1 AND id=$2', [
          c.organisationId,
          ticketId,
        ])
      ).rows[0];
      const ticketTitle = ticket?.title || 'Ticket';

      for (const tag of usernames) {
        const matchingUsers = (
          await this.db.query(
            `SELECT u.id, u.name FROM users u
             JOIN memberships m ON m.user_id=u.id AND m.organisation_id=$1
             WHERE (LOWER(u.name) LIKE $2 OR LOWER(u.email) LIKE $2) AND u.id<>$3`,
            [c.organisationId, `%${tag}%`, c.userId],
          )
        ).rows;

        for (const user of matchingUsers) {
          await this.db.query(
            `INSERT INTO notifications(organisation_id, user_id, kind, target_type, target_id, title)
             VALUES($1, $2, 'ticket', 'ticket', $3, $4)`,
            [
              c.organisationId,
              user.id,
              ticketId,
              `@${authorName} vous a mentionné sur : "${ticketTitle.slice(0, 35)}"`,
            ],
          );
        }
      }
    } catch (err) {
      console.error('Error processing mentions:', err);
    }
  }
  async comment(req: TenantRequest, ticketId: string, body: any, file?: any) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    const commentBody = text(body.body, 2000);
    let fileId: string | null = null;
    let fileName: string | null = null;
    let createdComment: any = null;

    if (file?.buffer?.length) {
      fileName =
        String(file.originalname)
          .replace(/[\\/\x00-\x1f\x7f]/g, '_')
          .slice(0, 180) || 'fichier';
      const client = await this.db.connect();
      try {
        await client.query('BEGIN');
        const f = (
          await client.query(
            'INSERT INTO chat_files(organisation_id,name,data) VALUES($1,$2,$3) RETURNING id',
            [c.organisationId, fileName, file.buffer],
          )
        ).rows[0];
        fileId = f.id;
        createdComment = (
          await client.query(
            'INSERT INTO comments(organisation_id,ticket_id,user_id,body,file_id) VALUES($1,$2,$3,$4,$5) RETURNING *',
            [c.organisationId, ticketId, c.userId, commentBody, fileId],
          )
        ).rows[0];
        await client.query('COMMIT');
        createdComment.file_name = fileName;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    } else {
      createdComment = (
        await this.db.query(
          'INSERT INTO comments(organisation_id,ticket_id,user_id,body) VALUES($1,$2,$3,$4) RETURNING *',
          [c.organisationId, ticketId, c.userId, commentBody],
        )
      ).rows[0];
    }

    await this.processMentions(c, ticketId, commentBody);
    return createdComment;
  }
  async downloadCommentFile(req: TenantRequest, ticketId: string, commentId: string, res: any) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    id(commentId);
    const row = (
      await this.db.query(
        'SELECT cf.name, cf.data FROM comments c JOIN chat_files cf ON cf.id=c.file_id AND cf.organisation_id=c.organisation_id WHERE c.organisation_id=$1 AND c.ticket_id=$2 AND c.id=$3',
        [c.organisationId, ticketId, commentId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException('Fichier introuvable');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="download"; filename*=UTF-8\'\'' + encodeURIComponent(row.name),
    );
    res.send(row.data);
  }
  async timeEntries(req: TenantRequest, ticketId: string) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    return (
      await this.db.query(
        `SELECT te.id, te.ticket_id, te.user_id, te.duration_minutes, te.description, te.billable, te.created_at, u.name as user_name
         FROM ticket_time_entries te
         JOIN users u ON u.id = te.user_id
         WHERE te.organisation_id=$1 AND te.ticket_id=$2
         ORDER BY te.created_at DESC`,
        [c.organisationId, id(ticketId)],
      )
    ).rows;
  }
  async addTimeEntry(req: TenantRequest, ticketId: string, body: any) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    const durationMinutes = Math.max(
      1,
      parseInt(body.durationMinutes ?? body.duration_minutes, 10) || 0,
    );
    if (!durationMinutes || isNaN(durationMinutes)) {
      throw new BadRequestException('Durée invalide');
    }
    const description = body.description ? text(body.description, 500) : null;
    const billable = body.billable !== false;
    const row = (
      await this.db.query(
        `INSERT INTO ticket_time_entries(organisation_id, ticket_id, user_id, duration_minutes, description, billable)
         VALUES($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [c.organisationId, id(ticketId), c.userId, durationMinutes, description, billable],
      )
    ).rows[0];
    const user = (await this.db.query('SELECT name FROM users WHERE id=$1', [c.userId])).rows[0];
    return {
      ...row,
      user_name: user?.name ?? 'Collaborateur',
    };
  }
  async deleteTimeEntry(req: TenantRequest, ticketId: string, entryId: string) {
    const c: Context = req.context;
    await this.visible(c, ticketId);
    id(entryId);
    const entry = (
      await this.db.query(
        'SELECT user_id FROM ticket_time_entries WHERE organisation_id=$1 AND ticket_id=$2 AND id=$3',
        [c.organisationId, id(ticketId), entryId],
      )
    ).rows[0];
    if (!entry) throw new NotFoundException('Entrée introuvable');
    if (entry.user_id !== c.userId && !['admin', 'manager'].includes(c.role)) {
      throw new BadRequestException('Action non autorisée');
    }
    await this.db.query(
      'DELETE FROM ticket_time_entries WHERE organisation_id=$1 AND ticket_id=$2 AND id=$3',
      [c.organisationId, id(ticketId), entryId],
    );
    return { ok: true };
  }
}

