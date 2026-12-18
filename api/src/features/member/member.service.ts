import { TenantRequest } from '../../core/request.types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { DatabaseService } from '../../core/database.service';
import { Context, passwordHash, staff, text } from '../../core/security';
@Injectable()
export class MemberService {
  constructor(private readonly db: DatabaseService) {}
  async list(req: TenantRequest) {
    const c: Context = req.context;
    staff(c);
    return (
      await this.db.query(
        'SELECT u.id,u.name,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 ORDER BY u.name',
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
}
