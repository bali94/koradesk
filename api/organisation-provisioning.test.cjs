require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthController } = require('../api-dist/src/features/auth/auth.controller');
const { OperatorService } = require('../api-dist/src/features/operator/operator.service');
const { passwordMatches } = require('../api-dist/src/core/security');
const owner = { user: { id: 'owner', is_operator: true } };
const body = {
  organisation: 'Client Test',
  name: 'Admin',
  email: 'ADMIN@example.test',
  password: 'test-password-unique!',
  sector: 'general',
};
function database(failAt) {
  const calls = [];
  const client = {
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (failAt && sql.startsWith(failAt))
        throw Object.assign(new Error('duplicate'), { code: '23505' });
      return { rows: [{ id: sql.startsWith('INSERT INTO users') ? 'admin' : 'organisation' }] };
    },
    release() {
      calls.push({ sql: 'RELEASE' });
    },
  };
  return { calls, connect: async () => client };
}
test('public registration is absent from AuthController', () => {
  assert.equal(AuthController.prototype.register, undefined);
});
test('tenant admins cannot provision organisations', async () => {
  const db = {
    connect() {
      assert.fail('Unauthorized database access');
    },
  };
  await assert.rejects(
    new OperatorService(db).create({ user: { is_operator: false } }, body),
    (e) => e.getStatus() === 403,
  );
});
test('provisioning creates admin, organisation, categories, suspended subscription and audit atomically', async () => {
  const db = database();
  const result = await new OperatorService(db).create(owner, { ...body, is_operator: true });
  assert.deepEqual(result, { userId: 'admin', organisationId: 'organisation' });
  const user = db.calls.find((c) => c.sql.startsWith('INSERT INTO users'));
  assert.equal(user.values[0], 'admin@example.test');
  assert.equal(await passwordMatches(body.password, user.values[1]), true);
  assert.doesNotMatch(user.sql, /is_operator/);
  assert.ok(db.calls.some((c) => c.sql.includes("'admin'") && c.values[0] === 'organisation'));
  assert.deepEqual(db.calls.find((c) => c.sql.startsWith('INSERT INTO subscriptions')).values, [
    'organisation',
    'essential',
    'suspended',
  ]);
  assert.ok(db.calls.some((c) => c.sql.startsWith('INSERT INTO ticket_categories')));
  assert.equal(
    db.calls.find((c) => c.sql.startsWith('INSERT INTO audit_events')).values[1],
    'owner',
  );
  assert.deepEqual(
    db.calls.slice(-2).map((c) => c.sql),
    ['COMMIT', 'RELEASE'],
  );
});
test('duplicate email rolls back without resetting an existing password', async () => {
  const db = database('INSERT INTO users');
  await assert.rejects(new OperatorService(db).create(owner, body), (e) => e.getStatus() === 409);
  assert.deepEqual(
    db.calls.slice(-2).map((c) => c.sql),
    ['ROLLBACK', 'RELEASE'],
  );
  assert.equal(
    db.calls.some((c) => c.sql.startsWith('UPDATE')),
    false,
  );
});
test('onboarding rejects paid activation, invalid plans and weak passwords before database access', async () => {
  const service = new OperatorService({
    connect() {
      assert.fail('Invalid data reached database');
    },
  });
  for (const change of [
    { status: 'active' },
    { plan: 'unknown' },
    { password: 'short' },
    { email: 'invalid' },
  ]) {
    await assert.rejects(
      service.create(owner, { ...body, ...change }),
      (e) => e.getStatus() === 400,
    );
  }
});
test('provisioning can attach a new organisation to an existing admin email without touching password', async () => {
  const calls = [];
  const client = {
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT id FROM users')) {
        return { rowCount: 1, rows: [{ id: 'existing-admin' }] };
      }
      return { rowCount: 0, rows: [{ id: 'org-2' }] };
    },
    release() {
      calls.push({ sql: 'RELEASE' });
    },
  };
  const result = await new OperatorService({ connect: async () => client }).create(owner, {
    organisation: 'Sirius',
    sector: 'education',
    email: 'B@B.COM',
    existingAdmin: true,
    plan: 'essential',
    status: 'suspended',
  });
  assert.deepEqual(result, { userId: 'existing-admin', organisationId: 'org-2' });
  assert.equal(calls.some((c) => c.sql.startsWith('INSERT INTO users')), false);
  assert.equal(calls.some((c) => c.sql.startsWith('UPDATE users')), false);
  assert.ok(
    calls.some(
      (c) =>
        c.sql.startsWith('INSERT INTO memberships') &&
        c.values[0] === 'org-2' &&
        c.values[1] === 'existing-admin',
    ),
  );
});

test('operator can set and update per-organisation enabled_modules safely', async () => {
  const db = database();
  await new OperatorService(db).create(owner, {
    ...body,
    sector: 'accounting',
    enabledModules: ['cabinet', 'dossiers', 'audit', 'INVALID_MODULE'],
  });
  const orgInsert = db.calls.find((c) => c.sql.startsWith('INSERT INTO organisations'));
  assert.equal(orgInsert.values[2], JSON.stringify(['cabinet', 'dossiers', 'audit']));

  const updCalls = [];
  const updClient = {
    query: async (sql, values) => {
      updCalls.push({ sql, values });
      return { rowCount: 1, rows: [{ id: 'sub-1' }] };
    },
    release() {},
  };
  await new OperatorService({ connect: async () => updClient }).update(
    owner,
    '11111111-1111-4111-8111-111111111111',
    { enabledModules: ['cabinet', 'dossiers'] },
  );
  const modUpd = updCalls.find((c) => c.sql.includes('SET enabled_modules'));
  assert.ok(modUpd);
  assert.equal(modUpd.values[0], JSON.stringify(['cabinet', 'dossiers']));
});
