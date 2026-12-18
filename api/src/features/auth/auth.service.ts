import { SessionRequest } from '../../core/request.types';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DatabaseService } from '../../core/database.service';
import { hash, passwordMatches, text } from '../../core/security';
@Injectable()
export class AuthService {
  constructor(private readonly db: DatabaseService) {}
  async login(body: any, res: any) {
    const email = text(body.email, 254).toLowerCase(),
      password = text(body.password, 128);
    const row = (await this.db.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
    const dummy = '00000000000000000000000000000000:' + '00'.repeat(64);
    const match = await passwordMatches(password, row?.password_hash ?? dummy);
    if (!row || !match) throw new UnauthorizedException('Invalid credentials');
    const token = randomBytes(32).toString('hex');
    await this.db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [
      hash(token),
      row.id,
    ]);
    res.cookie('kora_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 28800000,
      path: '/api',
    });
    return {
      expiresIn: 28800,
    };
  }
  async logout(req: SessionRequest, res: any) {
    await this.db.query('DELETE FROM sessions WHERE token_hash=$1', [hash(req.sessionToken)]);
    res.clearCookie('kora_session', {
      path: '/api',
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
    });
    return {
      ok: true,
    };
  }
  me(req: SessionRequest) {
    return req.user;
  }
  async organisations(req: SessionRequest) {
    return (
      await this.db.query(
        'SELECT o.id,o.name,o.sector,m.role FROM memberships m JOIN organisations o ON o.id=m.organisation_id WHERE m.user_id=$1',
        [req.user.id],
      )
    ).rows;
  }
}
