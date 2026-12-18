import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { Context, id, staff, text } from '../../core/security';
@Injectable()
export class MessageService {
  constructor(private readonly db: DatabaseService) {}
  async peer(c: Context, peer: unknown) {
    staff(c);
    const peerId = id(peer);
    if (peerId === c.userId) throw new BadRequestException('Choisissez un collègue');
    const r = await this.db.query(
      "SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2 AND role<>'requester'",
      [c.organisationId, peerId],
    );
    if (!r.rowCount) throw new NotFoundException('Collègue introuvable');
    return peerId;
  }
  async list(req: TenantRequest, peer: unknown) {
    const c: Context = req.context,
      peerId = await this.peer(c, peer);
    return (
      await this.db.query(
        'SELECT id,sender_id,recipient_id,kind,body,created_at FROM direct_messages WHERE organisation_id=$1 AND ((sender_id=$2 AND recipient_id=$3) OR (sender_id=$3 AND recipient_id=$2)) ORDER BY created_at DESC,id DESC LIMIT 100',
        [c.organisationId, c.userId, peerId],
      )
    ).rows.reverse();
  }
  async send(req: TenantRequest, body: any) {
    const c: Context = req.context,
      peerId = await this.peer(c, body.peer),
      kind = body.kind ?? 'text',
      message = text(body.body, 4000);
    if (!['text', 'call_link'].includes(kind))
      throw new BadRequestException('Type de message invalide');
    if (kind === 'call_link') {
      try {
        const url = new URL(message);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      } catch {
        throw new BadRequestException('Un lien HTTPS de visioconférence est requis');
      }
    }
    return (
      await this.db.query(
        'INSERT INTO direct_messages(organisation_id,sender_id,recipient_id,kind,body) VALUES($1,$2,$3,$4,$5) RETURNING id,sender_id,recipient_id,kind,body,created_at',
        [c.organisationId, c.userId, peerId, kind, message],
      )
    ).rows[0];
  }
}
