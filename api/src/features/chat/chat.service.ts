import { TenantRequest } from '../../core/request.types';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { Context, hash, id, staff, text } from '../../core/security';
import { MessageService } from '../message/message.service';
@Injectable()
export class ChatService {
  constructor(
    private readonly db: DatabaseService,
    private readonly directMessages: MessageService,
  ) {}
  async target(c: Context, b: any) {
    staff(c);
    if (b.group) {
      const group = id(b.group);
      if (
        !(
          await this.db.query(
            'SELECT 1 FROM chat_group_members WHERE organisation_id=$1 AND group_id=$2 AND user_id=$3',
            [c.organisationId, group, c.userId],
          )
        ).rowCount
      )
        throw new NotFoundException();
      return {
        group,
      };
    }
    return {
      peer: await this.directMessages.peer(c, b.peer),
    };
  }
  async groups(req: TenantRequest) {
    const c: Context = req.context;
    staff(c);
    return (
      await this.db.query(
        'SELECT g.id,g.name,array_agg(m.user_id) members FROM chat_groups g JOIN chat_group_members m ON m.organisation_id=g.organisation_id AND m.group_id=g.id WHERE g.organisation_id=$1 AND EXISTS(SELECT 1 FROM chat_group_members me WHERE me.organisation_id=g.organisation_id AND me.group_id=g.id AND me.user_id=$2) GROUP BY g.id ORDER BY g.name',
        [c.organisationId, c.userId],
      )
    ).rows;
  }
  async create(req: TenantRequest, b: any) {
    const c: Context = req.context;
    staff(c);
    const name = text(b.name, 100);
    if (!Array.isArray(b.members) || b.members.length > 50)
      throw new BadRequestException('1 à 50 participants requis');
    const members = [...new Set<string>([c.userId, ...b.members.map(id)])];
    if (members.length < 2) throw new BadRequestException('Ajoutez un collègue');
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const valid = await client.query(
        "SELECT user_id FROM memberships WHERE organisation_id=$1 AND user_id=ANY($2::uuid[]) AND role<>'requester' FOR SHARE",
        [c.organisationId, members],
      );
      if (valid.rowCount !== members.length)
        throw new BadRequestException('Participants invalides');
      const g = (
        await client.query(
          'INSERT INTO chat_groups(organisation_id,name,owner_id) VALUES($1,$2,$3) RETURNING id,name',
          [c.organisationId, name, c.userId],
        )
      ).rows[0];
      for (const member of members)
        await client.query('INSERT INTO chat_group_members VALUES($1,$2,$3)', [
          c.organisationId,
          g.id,
          member,
        ]);
      await client.query('COMMIT');
      return {
        ...g,
        members,
      };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  async messages(req: TenantRequest, q: any) {
    const c: Context = req.context,
      t = await this.target(c, q);
    if (t.group)
      return (
        await this.db.query(
          'SELECT id,sender_id,kind,body,file_id,created_at FROM group_messages WHERE organisation_id=$1 AND group_id=$2 ORDER BY created_at DESC,id DESC LIMIT 100',
          [c.organisationId, t.group],
        )
      ).rows.reverse();
    return (
      await this.db.query(
        'SELECT id,sender_id,kind,body,file_id,created_at FROM direct_messages WHERE organisation_id=$1 AND ((sender_id=$2 AND recipient_id=$3) OR (sender_id=$3 AND recipient_id=$2)) ORDER BY created_at DESC,id DESC LIMIT 100',
        [c.organisationId, c.userId, t.peer],
      )
    ).rows.reverse();
  }
  async insert(
    client: any,
    c: Context,
    t: any,
    kind: string,
    body: string,
    file: string | null = null,
  ) {
    return (
      await client.query(
        t.group
          ? 'INSERT INTO group_messages(organisation_id,sender_id,group_id,kind,body,file_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id'
          : 'INSERT INTO direct_messages(organisation_id,sender_id,recipient_id,kind,body,file_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
        [c.organisationId, c.userId, t.group ?? t.peer, kind, body, file],
      )
    ).rows[0];
  }
  async send(req: TenantRequest, b: any) {
    const c: Context = req.context,
      t = await this.target(c, b),
      body = text(b.body, 4000),
      kind = b.kind ?? 'text';
    if (!['text', 'call_link'].includes(kind)) throw new BadRequestException();
    if (kind === 'call_link') {
      try {
        const u = new URL(body);
        if (u.protocol !== 'https:' || u.username || u.password) throw Error();
      } catch {
        throw new BadRequestException('Lien HTTPS requis');
      }
    }
    return this.insert(this.db, c, t, kind, body);
  }
  async upload(req: TenantRequest, b: any, file: any) {
    const c: Context = req.context,
      t = await this.target(c, b);
    if (!file?.buffer?.length) throw new BadRequestException('Fichier vide');
    const name =
      String(file.originalname)
        .replace(/[\\/\x00-\x1f\x7f]/g, '_')
        .slice(0, 180) || 'fichier';
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const f = (
        await client.query(
          'INSERT INTO chat_files(organisation_id,name,data) VALUES($1,$2,$3) RETURNING id',
          [c.organisationId, name, file.buffer],
        )
      ).rows[0];
      await this.insert(client, c, t, 'file', name, f.id);
      await client.query('COMMIT');
      return {
        id: f.id,
      };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  async download(req: TenantRequest, fileId: string, res: any) {
    const c: Context = req.context;
    staff(c);
    const row = (
      await this.db.query(
        'SELECT f.name,f.data FROM chat_files f WHERE f.organisation_id=$1 AND f.id=$2 AND (EXISTS(SELECT 1 FROM direct_messages d WHERE d.organisation_id=f.organisation_id AND d.file_id=f.id AND (d.sender_id=$3 OR d.recipient_id=$3)) OR EXISTS(SELECT 1 FROM group_messages g JOIN chat_group_members m ON m.organisation_id=g.organisation_id AND m.group_id=g.group_id WHERE g.organisation_id=f.organisation_id AND g.file_id=f.id AND m.user_id=$3))',
        [c.organisationId, id(fileId), c.userId],
      )
    ).rows[0];
    if (!row) throw new NotFoundException();
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="download"; filename*=UTF-8\'\'' + encodeURIComponent(row.name),
    );
    res.send(row.data);
  }
  async heartbeat(req: TenantRequest, b: any) {
    const c: Context = req.context;
    staff(c);
    if (b.status !== undefined) {
      if (!['online', 'busy', 'offline'].includes(b.status)) throw new BadRequestException();
      await this.db.query(
        'INSERT INTO presence_preferences VALUES($1,$2,$3) ON CONFLICT(organisation_id,user_id) DO UPDATE SET status=EXCLUDED.status',
        [c.organisationId, c.userId, b.status],
      );
    }
    await this.db.query(
      'INSERT INTO presence_sessions VALUES($1,$2,$3,now()) ON CONFLICT(organisation_id,user_id,token_hash) DO UPDATE SET last_seen=now()',
      [c.organisationId, c.userId, hash(req.sessionToken)],
    );
    return {
      ok: true,
    };
  }
  async presence(req: TenantRequest) {
    const c: Context = req.context;
    staff(c);
    return (
      await this.db.query(
        "SELECT m.user_id id,CASE WHEN EXISTS(SELECT 1 FROM presence_sessions p JOIN sessions s ON s.token_hash=p.token_hash WHERE p.organisation_id=m.organisation_id AND p.user_id=m.user_id AND p.last_seen>now()-interval '90 seconds' AND s.expires_at>now()) THEN COALESCE(pref.status,'online') ELSE 'offline' END status FROM memberships m LEFT JOIN presence_preferences pref ON pref.organisation_id=m.organisation_id AND pref.user_id=m.user_id WHERE m.organisation_id=$1 AND m.role<>'requester'",
        [c.organisationId],
      )
    ).rows;
  }
}
