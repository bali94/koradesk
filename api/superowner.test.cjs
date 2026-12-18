require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  superownerConfiguration,
  provisionSuperowner,
} = require('../api-dist/src/features/operator/superowner.bootstrap');
const { passwordMatches } = require('../api-dist/src/core/security');

const configuration = () =>
  superownerConfiguration({
    SUPEROWNER_EMAIL: ' Owner@Example.test ',
    SUPEROWNER_PASSWORD: 'a-unique-test-password-42!',
  });

function database(existing = null, failInsert = false) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT is_operator'))
        return { rowCount: existing ? 1 : 0, rows: existing ? [existing] : [] };
      if (sql.startsWith('INSERT') && failInsert) throw new Error('insert failed');
      return { rowCount: 0, rows: [] };
    },
  };
}

test('configuration normalizes email; no default credentials', () => {
  assert.equal(configuration().email, 'owner@example.test');
  assert.throws(() => superownerConfiguration({}), /EMAIL/);
  assert.throws(
    () => superownerConfiguration({ SUPEROWNER_EMAIL: 'owner@example.test' }),
    /PASSWORD/,
  );
  for (const password of ['short', ' leading-space-password', 'x'.repeat(129)]) {
    assert.throws(
      () =>
        superownerConfiguration({
          SUPEROWNER_EMAIL: 'owner@example.test',
          SUPEROWNER_PASSWORD: password,
        }),
      /PASSWORD/,
    );
  }
});

test('creates a platform account with salted password hash, not a tenant', async () => {
  const db = database();
  assert.equal(await provisionSuperowner(db, configuration()), 'created');
  const insert = db.calls.find((c) => c.sql.startsWith('INSERT'));
  assert.match(insert.sql, /is_operator/);
  assert.equal(insert.values[0], 'owner@example.test');
  assert.notEqual(insert.values[1], configuration().password);
  assert.equal(await passwordMatches(configuration().password, insert.values[1]), true);
  assert.equal(await passwordMatches('incorrect', insert.values[1]), false);
  assert.equal(db.calls.filter((c) => c.sql.startsWith('INSERT')).length, 1);
  assert.equal(db.calls.at(-1).sql, 'COMMIT');
});

test('re-running bootstrap does not reset an existing operator password', async () => {
  const db = database({ is_operator: true });
  assert.equal(await provisionSuperowner(db, configuration()), 'unchanged');
  assert.equal(
    db.calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)),
    false,
  );
});

test('refuses promoting an existing customer account', async () => {
  const db = database({ is_operator: false });
  await assert.rejects(provisionSuperowner(db, configuration()), /Promotion automatique refusée/);
  assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
  assert.equal(
    db.calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)),
    false,
  );
});

test('failed insertion rolls back', async () => {
  const db = database(null, true);
  await assert.rejects(provisionSuperowner(db, configuration()), /insert failed/);
  assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
});
