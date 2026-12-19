import { TenantRequest } from '../../core/request.types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditLogger } from '../../core/audit-logger.service';
import { DatabaseService } from '../../core/database.service';
import { Context, id, passwordHash, staff, text } from '../../core/security';
@Injectable()
export class MemberService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly audit?: AuditLogger,
  ) {}
  async list(req: TenantRequest) {
    const c: Context = req.context;
    staff(c);
    return (
      await this.db.query(
        'SELECT u.id,u.name,u.email,u.totp_enabled,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 ORDER BY u.name',
        [c.organisationId],
      )
    ).rows;
  }
  async create(req: TenantRequest, body: any) {
    const c: Context = req.context;
    if (c.role !== 'admin') throw new ForbiddenException();
    const name = text(body.name, 100),
      email = text(body.email, 254).toLowerCase(),
      password = text(body.password, 128),
      role = body.role ?? 'member';
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 12 ||
      !['member', 'manager', 'requester'].includes(role)
    )
      throw new BadRequestException(
        'Nom, email, mot de passe (12 caractères) et rôle valides requis',
      );
    const digest = await passwordHash(password),
      client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const user = (
        await client.query(
          'INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name',
          [name, email, digest],
        )
      ).rows[0];
      await client.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)', [
        c.organisationId,
        user.id,
        role,
      ]);
      await client.query('COMMIT');
      await this.audit?.log({
        organisationId: c.organisationId,
        actorId: c.userId,
        module: 'members',
        action: 'member.create',
        entityType: 'user',
        entityId: user.id,
        summary: `Ajout du membre « ${name} » (${role})`,
      });
      return {
        ...user,
        role,
      };
    } catch (e: any) {
      await client.query('ROLLBACK');
      if (e.code === '23505')
        throw new ConflictException('Compte déjà existant. Aucun mot de passe n’a été modifié.');
      throw e;
    } finally {
      client.release();
    }
  }

  async reset2fa(req: TenantRequest, userId: string) {
    const c: Context = req.context;
    if (c.role !== 'admin') throw new ForbiddenException('Seul un administrateur peut réinitialiser le 2FA.');
    const targetId = id(userId);
    const check = await this.db.query(
      'SELECT u.id, u.name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 AND m.user_id=$2',
      [c.organisationId, targetId],
    );
    if (!check.rowCount) throw new NotFoundException('Membre introuvable');
    await this.db.query(
      `UPDATE users SET totp_enabled=false, totp_secret=NULL, totp_backup_codes='[]'::jsonb, totp_enabled_at=NULL WHERE id=$1`,
      [targetId],
    );
    await this.audit?.log({
      organisationId: c.organisationId,
      actorId: c.userId,
      module: 'security',
      action: 'security.2fa_admin_reset',
      entityType: 'user',
      entityId: targetId,
      summary: `Réinitialisation 2FA de « ${check.rows[0].name} » par un administrateur`,
    });
    return { ok: true };
  }
}
