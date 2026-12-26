import { SessionRequest } from '../../core/request.types';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { AuditLogger } from '../../core/audit-logger.service';
import { DatabaseService } from '../../core/database.service';
import { hash, passwordMatches, text } from '../../core/security';
import {
  buildTotpQrDataUrl,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  sign2faChallenge,
  verify2faChallenge,
  verifyTotpCode,
} from './totp.util';

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly audit?: AuditLogger,
  ) {}

  private async issueSession(userId: string, res: any) {
    const token = randomBytes(32).toString('hex');
    await this.db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')", [
      hash(token),
      userId,
    ]);
    res.cookie('kora_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 28800000,
      path: '/api',
    });
    return { expiresIn: 28800 };
  }

  private async logUserSecurityEvent(userId: string, action: string, summary: string) {
    if (!this.audit) return;
    try {
      const orgs = await this.db.query(
        'SELECT organisation_id FROM memberships WHERE user_id=$1 LIMIT 5',
        [userId],
      );
      for (const row of orgs.rows) {
        await this.audit.log({
          organisationId: row.organisation_id,
          actorId: userId,
          module: 'security',
          action,
          entityType: 'user',
          entityId: userId,
          summary,
        });
      }
    } catch {
      // ignore
    }
  }

  async tenantBranding(rawSlug?: string) {
    const slug = String(rawSlug || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');
    if (!slug || slug.length < 2 || ['www', 'app', 'api', 'admin'].includes(slug)) {
      return { found: false };
    }
    const row = (
      await this.db.query(
        `SELECT o.id, o.name, o.sector, w.slug, w.title, w.logo_url, w.primary_color,
                cs.logo_media_id AS cabinet_logo_media_id
         FROM organisation_websites w
         JOIN organisations o ON o.id = w.organisation_id
         LEFT JOIN accounting_cabinet_settings cs ON cs.organisation_id = o.id
         WHERE w.slug = $1
         LIMIT 1`,
        [slug],
      )
    ).rows[0];
    if (!row) return { found: false };
    const logoUrl =
      row.logo_url ||
      (row.cabinet_logo_media_id ? `/api/website/media/${row.cabinet_logo_media_id}` : '');
    return {
      found: true,
      organisation_id: row.id,
      slug: row.slug,
      name: row.name,
      title: row.title || row.name,
      sector: row.sector || 'general',
      logo_url: logoUrl,
      primary_color: row.primary_color || '#0ea5e9',
    };
  }

  private extractClientSubdomain(req?: any): string {
    const rawHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase()
      .split(':')[0];
    if (!rawHost.endsWith('.koradesk.net')) return '';
    const sub = rawHost.slice(0, -'.koradesk.net'.length);
    if (!sub || sub.includes('.') || ['www', 'app', 'api', 'admin'].includes(sub)) return '';
    return sub;
  }

  private async assertSubdomainAccess(req: any, userId: string): Promise<void> {
    const slug = this.extractClientSubdomain(req);
    if (!slug) return;
    const targetRes = await this.db.query(
      `SELECT o.id, o.name, w.slug
       FROM organisation_websites w
       JOIN organisations o ON o.id = w.organisation_id
       WHERE w.slug = $1
       LIMIT 1`,
      [slug],
    );
    const targetOrg = targetRes.rows[0];
    if (!targetOrg) {
      throw new ForbiddenException(
        `Aucun espace client ne correspond à l’adresse « ${slug}.koradesk.net ».`,
      );
    }
    const memberRes = await this.db.query(
      `SELECT 1 FROM memberships WHERE organisation_id = $1 AND user_id = $2 LIMIT 1`,
      [targetOrg.id, userId],
    );
    if (memberRes.rowCount) return;

    const userOrgRes = await this.db.query(
      `SELECT o.name, w.slug
       FROM memberships m
       JOIN organisations o ON o.id = m.organisation_id
       LEFT JOIN organisation_websites w ON w.organisation_id = o.id
       WHERE m.user_id = $1
       ORDER BY o.created_at ASC
       LIMIT 1`,
      [userId],
    );
    const userSlug = userOrgRes.rows[0]?.slug;
    if (userSlug) {
      throw new ForbiddenException(
        `Ce compte n’appartient pas à l’espace « ${targetOrg.name} ». Veuillez vous connecter sur votre espace dédié : https://${userSlug}.koradesk.net`,
      );
    }
    throw new ForbiddenException(
      `Ce compte n’appartient pas à l’espace « ${targetOrg.name} ». Connectez-vous depuis https://app.koradesk.net`,
    );
  }

  async login(body: any, res: any, req?: any) {
    const email = text(body.email, 254).toLowerCase(),
      password = text(body.password, 128);
    const row = (await this.db.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
    const dummy = '00000000000000000000000000000000:' + '00'.repeat(64);
    const match = await passwordMatches(password, row?.password_hash ?? dummy);
    if (!row || !match) throw new UnauthorizedException('Invalid credentials');

    await this.assertSubdomainAccess(req, row.id);

    if (row.totp_enabled && row.totp_secret) {
      return {
        requires_2fa: true,
        challenge_token: sign2faChallenge(row.id, 300),
      };
    }

    return this.issueSession(row.id, res);
  }

  async verifyLogin2fa(body: any, res: any, req?: any) {
    const challenge = String(body?.challenge_token || '');
    const code = String(body?.code || '').trim();
    const userId = verify2faChallenge(challenge);
    if (!userId) {
      throw new UnauthorizedException('Session de vérification 2FA expirée. Reconnectez-vous.');
    }
    const row = (await this.db.query('SELECT * FROM users WHERE id=$1', [userId])).rows[0];
    if (!row || !row.totp_enabled || !row.totp_secret) {
      throw new UnauthorizedException('Authentification 2FA invalide.');
    }

    await this.assertSubdomainAccess(req, row.id);

    const secret = decryptTotpSecret(row.totp_secret);
    if (!secret) throw new UnauthorizedException('Configuration 2FA corrompue.');

    let valid = verifyTotpCode(secret, code);
    let usedBackupCode = false;

    if (!valid) {
      const backupHashes: string[] = Array.isArray(row.totp_backup_codes)
        ? row.totp_backup_codes
        : [];
      const candidateHash = hashBackupCode(code);
      const matchIdx = backupHashes.findIndex((h) => h === candidateHash);
      if (matchIdx >= 0) {
        valid = true;
        usedBackupCode = true;
        const remaining = backupHashes.filter((_, idx) => idx !== matchIdx);
        await this.db.query('UPDATE users SET totp_backup_codes=$1::jsonb WHERE id=$2', [
          JSON.stringify(remaining),
          row.id,
        ]);
      }
    }

    if (!valid) {
      throw new UnauthorizedException('Code 2FA incorrect. Vérifiez votre application d’authentification.');
    }

    const session = await this.issueSession(row.id, res);
    await this.logUserSecurityEvent(
      row.id,
      'auth.2fa_login',
      usedBackupCode
        ? `Connexion validée par code de secours 2FA (${row.email})`
        : `Connexion validée par 2FA (${row.email})`,
    );
    return { ...session, used_backup_code: usedBackupCode };
  }

  async setup2fa(req: SessionRequest) {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    await this.db.query('UPDATE users SET totp_secret=$1 WHERE id=$2', [encrypted, req.user.id]);
    const { otpauthUrl, qrDataUrl } = await buildTotpQrDataUrl(req.user.email, secret);
    return {
      secret,
      otpauth_url: otpauthUrl,
      qr_data_url: qrDataUrl,
    };
  }

  async enable2fa(req: SessionRequest, body: any) {
    const code = String(body?.code || '').trim();
    const row = (await this.db.query('SELECT * FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (!row || !row.totp_secret) {
      throw new BadRequestException('Lancez d’abord la configuration 2FA (QR Code).');
    }
    const secret = decryptTotpSecret(row.totp_secret);
    if (!secret || !verifyTotpCode(secret, code)) {
      throw new BadRequestException('Code à 6 chiffres invalide. Vérifiez l’heure de votre téléphone.');
    }
    const { plain, hashes } = generateBackupCodes(8);
    await this.db.query(
      `UPDATE users
       SET totp_enabled=true, totp_backup_codes=$1::jsonb, totp_enabled_at=now()
       WHERE id=$2`,
      [JSON.stringify(hashes), req.user.id],
    );
    await this.logUserSecurityEvent(
      req.user.id,
      'security.2fa_enabled',
      `Activation de la double authentification 2FA (${req.user.email})`,
    );
    return { ok: true, backup_codes: plain };
  }

  async disable2fa(req: SessionRequest, body: any) {
    const password = text(body?.password, 128);
    const row = (await this.db.query('SELECT * FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (!row || !(await passwordMatches(password, row.password_hash))) {
      throw new UnauthorizedException('Mot de passe actuel incorrect.');
    }
    await this.db.query(
      `UPDATE users
       SET totp_enabled=false, totp_secret=NULL, totp_backup_codes='[]'::jsonb, totp_enabled_at=NULL
       WHERE id=$1`,
      [req.user.id],
    );
    await this.logUserSecurityEvent(
      req.user.id,
      'security.2fa_disabled',
      `Désactivation de la double authentification 2FA (${req.user.email})`,
    );
    return { ok: true };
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
    const slug = this.extractClientSubdomain(req);
    const rows = (
      await this.db.query(
        `SELECT o.id, o.name, o.sector, o.enabled_modules, m.role, w.slug
         FROM memberships m
         JOIN organisations o ON o.id = m.organisation_id
         LEFT JOIN organisation_websites w ON w.organisation_id = o.id
         WHERE m.user_id = $1`,
        [req.user.id],
      )
    ).rows;
    if (slug) {
      return rows.filter((r: any) => String(r.slug || '').toLowerCase() === slug);
    }
    return rows;
  }
}
