import { Injectable } from '@nestjs/common';
import { DatabaseService } from './database.service';

export type AuditModuleName =
  | 'documents'
  | 'cabinet'
  | 'tickets'
  | 'projects'
  | 'members'
  | 'security'
  | 'system';

export type AuditEntryInput = {
  organisationId: string;
  actorId: string;
  module: AuditModuleName;
  action: string;
  summary: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, unknown>;
};

@Injectable()
export class AuditLogger {
  constructor(private readonly db: DatabaseService) {}

  async log(entry: AuditEntryInput): Promise<void> {
    if (!entry.organisationId || !entry.actorId) return;
    try {
      await this.db.query(
        `INSERT INTO audit_events (organisation_id, actor_id, action, reason, module, entity_type, entity_id, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          entry.organisationId,
          entry.actorId,
          String(entry.action || 'update').slice(0, 80),
          String(entry.summary || '').slice(0, 500),
          entry.module || 'system',
          String(entry.entityType || '').slice(0, 60),
          String(entry.entityId || '').slice(0, 80),
          JSON.stringify(entry.details || {}),
        ],
      );
    } catch {
      // Never block primary business operations if audit logging fails
    }
  }
}
