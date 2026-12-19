import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { subscriptionAllowed } from '../../policy';
import { DatabaseService } from './database.service';
import { hash, id } from './security';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}
  async canActivate(ctx: ExecutionContext) {
    if (Reflect.getMetadata(IS_PUBLIC_KEY, ctx.getHandler())) return true;
    const req = ctx.switchToHttp().getRequest();
    const header = req.headers.authorization;
    const cookie = (req.headers.cookie ?? '')
      .split(';')
      .map((s: string) => s.trim())
      .find((s: string) => s.startsWith('kora_session='))
      ?.slice(13);
    const token =
      typeof header === 'string' && /^Bearer [0-9a-f]{64}$/.test(header) ? header.slice(7) : cookie;
    if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token))
      throw new UnauthorizedException();
    const result = await this.db.query(
      'SELECT u.id,u.name,u.email,u.is_operator,u.totp_enabled FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()',
      [hash(token)],
    );
    if (!result.rowCount) throw new UnauthorizedException();
    req.user = result.rows[0];
    req.sessionToken = token;
    return true;
  }
}
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}
  async canActivate(ctx: ExecutionContext) {
    if (Reflect.getMetadata(IS_PUBLIC_KEY, ctx.getHandler())) return true;
    const req = ctx.switchToHttp().getRequest();
    const org = id(req.headers['x-organisation-id']);
    const result = await this.db.query(
      'SELECT m.role,s.* FROM memberships m JOIN subscriptions s ON s.organisation_id=m.organisation_id WHERE m.user_id=$1 AND m.organisation_id=$2',
      [req.user.id, org],
    );
    if (!result.rowCount) throw new ForbiddenException('Organisation unavailable');
    const row = result.rows[0];
    if (!subscriptionAllowed(row.status, row.trial_ends_at, row.paid_through, row.grace_days))
      throw new ForbiddenException('Subscription inactive; billing remains available');
    req.context = {
      userId: req.user.id,
      organisationId: org,
      role: row.role,
    };
    return true;
  }
}
