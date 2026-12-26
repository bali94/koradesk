import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const db = new pg.Client();
await db.connect();
try {
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(748921)');
  await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
  );
  for (const [version, path] of [
    ['001', '../api/schema.sql'],
    ['002', '../api/migrations/002-sectors.sql'],
    ['003', '../api/migrations/003-collaboration.sql'],
    ['004', '../api/migrations/004-chat.sql'],
    ['005', '../api/migrations/005-notifications.sql'],
    ['006', '../api/migrations/006-ticket-attachments.sql'],
    ['007', '../api/migrations/007-time-tracking.sql'],
    ['008', '../api/migrations/008-work-sessions.sql'],
    ['009', '../api/migrations/009-optional-project.sql'],
    ['010', '../api/migrations/010-organisation-websites.sql'],
    ['011', '../api/migrations/011-organisations-websites-guarantee.sql'],
    ['012', '../api/migrations/012-website-media.sql'],
    ['013', '../api/migrations/013-accounting-cabinet.sql'],
    ['014', '../api/migrations/014-accounting-sector.sql'],
    ['015', '../api/migrations/015-mission-letter-branding.sql'],
    ['016', '../api/migrations/016-accounting-cabinet-settings.sql'],
    ['017', '../api/migrations/017-mission-letter-media-style.sql'],
    ['018', '../api/migrations/018-document-folders.sql'],
    ['019', '../api/migrations/019-audit-2fa-subdomain.sql'],
    ['020', '../api/migrations/020-client-subfolders.sql'],
    ['021', '../api/migrations/021-accounting-client-profiles.sql'],
    ['022', '../api/migrations/022-document-portal-and-review.sql'],
    ['023', '../api/migrations/023-organisation-enabled-modules.sql'],
    ['024', '../api/migrations/024-accounting-source-files.sql'],
    ['025', '../api/migrations/025-accounting-balances.sql'],
  ]) {
    const sql = await readFile(new URL(path, import.meta.url), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const result = await db.query('SELECT checksum FROM schema_migrations WHERE version=$1', [
      version,
    ]);
    if (!result.rowCount) {
      await db.query(sql);
      await db.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)', [
        version,
        checksum,
      ]);
    } else if (result.rows[0].checksum !== checksum)
      throw new Error(
        'An applied migration changed. Add a new migration; preserve existing history.',
      );
  }
  await db.query('GRANT USAGE ON SCHEMA public TO koradesk_app');
  await db.query(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON users, organisations, memberships, subscriptions, sessions, projects, milestones, tickets, comments, audit_events, ticket_categories, daily_reviews, direct_messages, chat_groups, chat_group_members, chat_files, group_messages, presence_preferences, presence_sessions, notifications, ticket_time_entries, organisation_websites, website_posts, website_media, mission_letters, accounting_fne_batches, accounting_fne_invoices, accounting_bank_statements, accounting_balances, accounting_cabinet_settings, accounting_client_profiles, document_folders, document_folder_access, document_files, document_deposit_links TO koradesk_app',
  );
  await db.query('COMMIT');
  console.log('Migrations OK');
} catch (e) {
  await db.query('ROLLBACK');
  throw e;
} finally {
  await db.end();
}
