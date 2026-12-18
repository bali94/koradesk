import 'reflect-metadata';
import pg from 'pg';
import bootstrap from '../api-dist/src/features/operator/superowner.bootstrap.js';

let client;
try {
  const config = bootstrap.superownerConfiguration(process.env);
  if (!process.env.DATABASE_URL && !process.env.PGHOST) {
    throw new Error('DATABASE_URL ou PGHOST requis.');
  }
  client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const result = await bootstrap.provisionSuperowner(client, config);
  console.log(
    result === 'created'
      ? 'Superowner créé. Connectez-vous dans l’espace de travail.'
      : 'Superowner déjà présent : aucun compte ni mot de passe modifié.',
  );
} catch (error) {
  // PostgreSQL errors may contain private values; do not print details or SQL.
  console.error(
    error.code
      ? 'Création refusée par PostgreSQL. Vérifiez la connexion et les migrations.'
      : error.message,
  );
  process.exitCode = 1;
} finally {
  if (client) await client.end();
}
