import { PoolClient } from 'pg';
import { passwordHash } from '../../core/security';
export function superownerConfiguration(env: NodeJS.ProcessEnv) {
  const email = env.SUPEROWNER_EMAIL?.trim().toLowerCase();
  const password = env.SUPEROWNER_PASSWORD;
  const name = env.SUPEROWNER_NAME?.trim() || 'Superowner KoraDesk';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SUPEROWNER_EMAIL valide requis.');
  }
  // Login trims input; rejecting outer whitespace prevents unusable credentials.
  if (!password || password.length < 16 || password.length > 128 || password !== password.trim()) {
    throw new Error(
      'SUPEROWNER_PASSWORD requis : 16 à 128 caractères, sans espaces aux extrémités.',
    );
  }
  if (name.length > 100) throw new Error('SUPEROWNER_NAME : 100 caractères maximum.');
  return {
    email,
    password,
    name,
  };
}
/** Explicit maintenance action; never run during an HTTP request or normal startup. */
export async function provisionSuperowner(
  client: Pick<PoolClient, 'query'>,
  config: ReturnType<typeof superownerConfiguration>,
): Promise<'created' | 'unchanged'> {
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(748922)');
    const existing = await client.query(
      'SELECT is_operator FROM users WHERE lower(email)=$1 FOR UPDATE',
      [config.email],
    );
    if (existing.rowCount) {
      if (!existing.rows[0].is_operator) {
        throw new Error(
          'Cet email appartient déjà à un compte client. Promotion automatique refusée.',
        );
      }
      await client.query('COMMIT');
      return 'unchanged';
    }
    const digest = await passwordHash(config.password);
    await client.query(
      'INSERT INTO users(email,password_hash,name,is_operator) VALUES($1,$2,$3,true)',
      [config.email, digest, config.name],
    );
    await client.query('COMMIT');
    return 'created';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
