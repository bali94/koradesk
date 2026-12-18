import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { reviewPeriod, validReviewDate } from '../../../review-period';
import { DatabaseService } from '../../core/database.service';
import { Context, id, staff, text } from '../../core/security';
@Injectable()
export class ReviewService {
  constructor(private readonly db: DatabaseService) {}
  async list(req: TenantRequest, query: any) {
    const c: Context = req.context;
    staff(c);
    let bounds;
    try {
      bounds = reviewPeriod(
        query.period ?? 'day',
        query.date ?? new Date().toISOString().slice(0, 10),
      );
    } catch {
      throw new BadRequestException('Période ou date invalide');
    }
    const page = Number(query.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
      throw new BadRequestException('Page invalide');
    const rawPageSize = Number(query.pageSize ?? 15);
    const pageSize =
      Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize <= 50 ? rawPageSize : 15;
    const withoutProject = query.projectId === 'none';
    const project = query.projectId && !withoutProject ? id(query.projectId) : null,
      employee = query.userId ? id(query.userId) : null;
    const values = [
      c.organisationId,
      bounds.start,
      bounds.end,
      ['admin', 'manager'].includes(c.role),
      c.userId,
      project,
      employee,
      withoutProject,
    ];
    const where =
      'r.organisation_id=$1 AND r.review_date >= $2::date AND r.review_date < $3::date AND ($4::boolean OR r.user_id=$5) AND (CASE WHEN $8::boolean THEN r.project_id IS NULL ELSE ($6::uuid IS NULL OR r.project_id=$6) END) AND ($7::uuid IS NULL OR r.user_id=$7)';
    const [summaryRes, itemsRes] = await Promise.all([
      this.db.query(
        'SELECT count(*)::int total,count(DISTINCT user_id)::int contributors,count(DISTINCT project_id)::int projects,count(DISTINCT review_date)::int days,COALESCE(SUM(duration_minutes),0)::int total_duration_minutes FROM daily_reviews r WHERE ' +
          where,
        values,
      ),
      this.db.query(
        "SELECT r.id,r.user_id,r.project_id,to_char(r.review_date,'YYYY-MM-DD') review_date,r.content,r.started_at,r.ended_at,r.duration_minutes,r.updated_at,u.name author,COALESCE(p.title, 'Général / Sans projet') project FROM daily_reviews r JOIN users u ON u.id=r.user_id LEFT JOIN projects p ON p.id=r.project_id AND p.organisation_id=r.organisation_id WHERE " +
          where +
          ' ORDER BY r.review_date DESC,r.updated_at DESC,r.id LIMIT $9 OFFSET $10',
        [...values, pageSize, (page - 1) * pageSize],
      ),
    ]);
    return {
      items: itemsRes.rows,
      summary: summaryRes.rows[0],
      page,
      pageSize,
    };
  }
  async save(req: TenantRequest, body: any) {
    const c: Context = req.context;
    staff(c);
    const rawProjectId = body.projectId ?? body.project_id ?? null;
    const project = rawProjectId && rawProjectId !== '' ? id(rawProjectId) : null;
    const content = text(body.content, 5000);
    if (!validReviewDate(body.date)) throw new BadRequestException('Date invalide');
    const startedAt = body.startedAt ? new Date(body.startedAt).toISOString() : null;
    const endedAt = body.endedAt ? new Date(body.endedAt).toISOString() : null;
    let durationMinutes = parseInt(body.durationMinutes ?? body.duration_minutes, 10);
    if (isNaN(durationMinutes) || durationMinutes < 0) {
      if (startedAt && endedAt) {
        durationMinutes = Math.max(
          1,
          Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 60000),
        );
      } else {
        durationMinutes = 0;
      }
    }
    if (project) {
      const proj = await this.db.query(
        'SELECT 1 FROM projects WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, project],
      );
      if (!proj.rowCount) throw new NotFoundException('Projet introuvable');
    }
    const result = await this.db.query(
      `INSERT INTO daily_reviews(organisation_id,user_id,project_id,review_date,content,started_at,ended_at,duration_minutes)
       VALUES($1,$2,$3,$4::date,$5,$6::timestamptz,$7::timestamptz,$8::int)
       ON CONFLICT(organisation_id,user_id,project_id,review_date)
       DO UPDATE SET
         content=EXCLUDED.content,
         started_at=COALESCE(EXCLUDED.started_at, daily_reviews.started_at),
         ended_at=COALESCE(EXCLUDED.ended_at, daily_reviews.ended_at),
         duration_minutes=CASE WHEN EXCLUDED.duration_minutes > 0 THEN EXCLUDED.duration_minutes ELSE daily_reviews.duration_minutes END,
         updated_at=now()
       RETURNING id`,
      [c.organisationId, c.userId, project, body.date, content, startedAt, endedAt, durationMinutes],
    );
    return result.rows[0];
  }
  async clockIn(req: TenantRequest, body: any) {
    const c: Context = req.context;
    staff(c);
    const rawProjectId = body.projectId ?? body.project_id ?? null;
    const project = rawProjectId && rawProjectId !== '' ? id(rawProjectId) : null;
    const date = body.date || new Date().toISOString().slice(0, 10);
    if (!validReviewDate(date)) throw new BadRequestException('Date invalide');
    const content = body.content ? text(body.content, 5000) : 'Pointage démarré';
    if (project) {
      const proj = await this.db.query(
        'SELECT 1 FROM projects WHERE organisation_id=$1 AND id=$2',
        [c.organisationId, project],
      );
      if (!proj.rowCount) throw new NotFoundException('Projet introuvable');
    }
    const result = await this.db.query(
      `INSERT INTO daily_reviews(organisation_id,user_id,project_id,review_date,content,started_at)
       VALUES($1,$2,$3,$4::date,$5,now())
       ON CONFLICT(organisation_id,user_id,project_id,review_date)
       DO UPDATE SET
         started_at=COALESCE(daily_reviews.started_at, now()),
         content=CASE WHEN daily_reviews.content IS NULL OR daily_reviews.content='' THEN EXCLUDED.content ELSE daily_reviews.content END,
         updated_at=now()
       RETURNING *`,
      [c.organisationId, c.userId, project, date, content],
    );
    return result.rows[0];
  }
  async clockOut(req: TenantRequest, body: any) {
    const c: Context = req.context;
    staff(c);
    const rawProjectId = body.projectId ?? body.project_id ?? null;
    const project = rawProjectId && rawProjectId !== '' ? id(rawProjectId) : null;
    const date = body.date || new Date().toISOString().slice(0, 10);
    if (!validReviewDate(date)) throw new BadRequestException('Date invalide');
    const content = text(body.content || 'Travail de la journée terminé', 5000);
    const result = await this.db.query(
      `UPDATE daily_reviews
       SET ended_at=now(),
           content=COALESCE($4, content),
           duration_minutes=GREATEST(1, ROUND(EXTRACT(EPOCH FROM (now() - COALESCE(started_at, now()))) / 60))::int,
           updated_at=now()
       WHERE organisation_id=$1 AND user_id=$2 AND (($3::uuid IS NULL AND project_id IS NULL) OR project_id=$3) AND review_date=$5::date
       RETURNING *`,
      [c.organisationId, c.userId, project, content, date],
    );
    if (!result.rowCount) {
      // If no clockIn occurred, insert one with started_at = 1 hour ago and ended_at = now
      return this.save(req, {
        projectId: project,
        date,
        content,
        startedAt: new Date(Date.now() - 3600000).toISOString(),
        endedAt: new Date().toISOString(),
        durationMinutes: 60,
      });
    }
    return result.rows[0];
  }
  async delete(req: TenantRequest, reviewId: string) {
    const c: Context = req.context;
    staff(c);
    const rid = id(reviewId);
    const result = await this.db.query(
      `DELETE FROM daily_reviews WHERE id=$1 AND organisation_id=$2 AND ($3::boolean OR user_id=$4) RETURNING id`,
      [rid, c.organisationId, ['admin', 'manager'].includes(c.role), c.userId],
    );
    if (!result.rowCount) throw new NotFoundException('Pointage introuvable ou non autorisé');
    return { success: true };
  }
}
