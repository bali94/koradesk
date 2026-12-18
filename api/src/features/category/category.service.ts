import { TenantRequest } from '../../core/request.types';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { Context, manager, text } from '../../core/security';
@Injectable()
export class CategoryService {
  constructor(private readonly db: DatabaseService) {}
  async list(req: TenantRequest) {
    return (
      await this.db.query(
        'SELECT name FROM ticket_categories WHERE organisation_id=$1 ORDER BY name',
        [req.context.organisationId],
      )
    ).rows;
  }
  async add(req: TenantRequest, body: any) {
    const c: Context = req.context;
    manager(c);
    const name = text(body.name, 80);
    return (
      await this.db.query(
        'INSERT INTO ticket_categories(organisation_id,name) VALUES($1,$2) ON CONFLICT(organisation_id,name) DO UPDATE SET name=EXCLUDED.name RETURNING name',
        [c.organisationId, name],
      )
    ).rows[0];
  }
}
