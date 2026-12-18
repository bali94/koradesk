import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable } from '@nestjs/common';
import { subscriptionAllowed } from '../../../policy';
import { DatabaseService } from '../../core/database.service';
import { NotificationBus } from '../../core/notification-bus.service';
import { Context, hash, id } from '../../core/security';
const notificationVisible = `n.organisation_id=$1 AND n.user_id=$2 AND (
 (n.target_type='peer' AND $3::text<>'requester' AND EXISTS(SELECT 1 FROM memberships m WHERE m.organisation_id=n.organisation_id AND m.user_id=n.target_id AND m.role<>'requester'))
 OR (n.target_type='group' AND $3::text<>'requester' AND EXISTS(SELECT 1 FROM chat_group_members m WHERE m.organisation_id=n.organisation_id AND m.group_id=n.target_id AND m.user_id=$2))
 OR (n.target_type='ticket' AND EXISTS(SELECT 1 FROM tickets t WHERE t.organisation_id=n.organisation_id AND t.id=n.target_id AND ($3::text<>'requester' OR t.created_by=$2))))`;
@Injectable()
export class NotificationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: NotificationBus,
  ) {}
  async snapshot(c: Context) {
    const args = [c.organisationId, c.userId, c.role];
    const items = (
      await this.db.query(
        'SELECT n.* FROM notifications n WHERE ' +
          notificationVisible +
          ' ORDER BY created_at DESC,id DESC LIMIT 100',
        args,
      )
    ).rows;
    const unread = (
      await this.db.query(
        'SELECT count(*)::int count FROM notifications n WHERE ' +
          notificationVisible +
          ' AND read_at IS NULL',
        args,
      )
    ).rows[0].count;
    const conversations = (
      await this.db.query(
        'SELECT target_type,target_id,count(*)::int count FROM notifications n WHERE ' +
          notificationVisible +
          " AND read_at IS NULL AND kind='message' GROUP BY target_type,target_id",
        args,
      )
    ).rows;
    return {
      items,
      unread,
      conversations,
    };
  }
  list(req: TenantRequest) {
    return this.snapshot(req.context);
  }
  async read(req: TenantRequest, b: any) {
    const c: Context = req.context;
    const values: any[] = [c.organisationId, c.userId, c.role];
    let where = '';
    if (b.id) {
      values.push(id(b.id));
      where = ' AND n.id=$4';
    } else if (b.targetId) {
      if (!['peer', 'group'].includes(b.targetType)) throw new BadRequestException();
      values.push(id(b.targetId), b.targetType);
      where = ' AND n.target_id=$4 AND n.target_type=$5';
    } else if (b.kind === 'message') {
      where = " AND n.kind='message'";
    } else if (b.all !== true) throw new BadRequestException();
    await this.db.query(
      'UPDATE notifications n SET read_at=now() WHERE ' +
        notificationVisible +
        ' AND read_at IS NULL' +
        where,
      values,
    );
    this.events.emit(c.organisationId + ':' + c.userId);
    return {
      ok: true,
    };
  }
  async stream(req: TenantRequest, res: any) {
    const c: Context = req.context,
      key = c.organisationId + ':' + c.userId;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    let closed = false,
      running = false,
      again = false;
    const send = async () => {
      if (closed) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const access = (
          await this.db.query(
            'SELECT m.role,s.status,s.trial_ends_at,s.paid_through,s.grace_days FROM memberships m JOIN subscriptions s ON s.organisation_id=m.organisation_id JOIN sessions se ON se.user_id=m.user_id WHERE m.organisation_id=$1 AND m.user_id=$2 AND se.token_hash=$3 AND se.expires_at>now()',
            [c.organisationId, c.userId, hash(req.sessionToken)],
          )
        ).rows[0];
        if (
          !access ||
          !subscriptionAllowed(
            access.status,
            access.trial_ends_at,
            access.paid_through,
            access.grace_days,
          )
        ) {
          res.end();
          return;
        }
        const data = await this.snapshot({
          ...c,
          role: access.role,
        });
        if (!closed) res.write('data: ' + JSON.stringify(data) + '\n\n');
      } catch {
        res.end();
      } finally {
        running = false;
        if (again && !closed) {
          again = false;
          void send();
        }
      }
    };
    const timer = setInterval(() => void send(), 15000);
    const shutdown = () => {
      stop();
      res.end();
    };
    const stop = () => {
      closed = true;
      clearInterval(timer);
      this.events.off(key, send);
      this.events.off('shutdown', shutdown);
    };
    res.on('close', stop);
    this.events.on(key, send);
    this.events.on('shutdown', shutdown);
    await send();
  }
}
