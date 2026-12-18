import { SessionRequest } from '../../core/request.types';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { subscriptionAllowed } from '../../../policy';
import { DatabaseService } from '../../core/database.service';
import { id } from '../../core/security';
@Injectable()
export class BillingService {
  constructor(private readonly db: DatabaseService) {}
  async get(req: SessionRequest) {
    const org = id(req.headers['x-organisation-id']);
    const row = await this.db.query(
      "SELECT s.* FROM subscriptions s JOIN memberships m ON m.organisation_id=s.organisation_id WHERE s.organisation_id=$1 AND m.user_id=$2 AND m.role IN ('admin','manager','member','requester')",
      [org, req.user.id],
    );
    if (!row.rowCount) throw new ForbiddenException();
    const s = row.rows[0];
    return {
      ...s,
      accessAllowed: subscriptionAllowed(s.status, s.trial_ends_at, s.paid_through, s.grace_days),
    };
  }
}
