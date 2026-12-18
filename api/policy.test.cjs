const { test } = require('node:test');
const assert = require('node:assert/strict');
const { subscriptionAllowed, validId } = require('../api-dist/policy.js');
const now = Date.UTC(2026, 8, 16);
const day = 86400000;
test('active paid subscription allowed', () =>
  assert.equal(subscriptionAllowed('active', null, new Date(now + day), 7, now), true));
test('manual suspension blocks even with future payment', () =>
  assert.equal(subscriptionAllowed('suspended', null, new Date(now + day), 7, now), false));
test('expired grace denied', () =>
  assert.equal(subscriptionAllowed('past_due', null, new Date(now - 8 * day), 7, now), false));
test('grace period allowed', () =>
  assert.equal(subscriptionAllowed('past_due', null, new Date(now - 3 * day), 7, now), true));
test('expired trial denied', () =>
  assert.equal(subscriptionAllowed('trial', new Date(now - day), null, 7, now), false));
test('active without payment date denied', () =>
  assert.equal(subscriptionAllowed('active', null, null, 7, now), false));
test('unknown state denied', () =>
  assert.equal(subscriptionAllowed('unknown', null, new Date(now + day), 7, now), false));
test('exact end of grace denied', () =>
  assert.equal(subscriptionAllowed('active', null, new Date(now - 7 * day), 7, now), false));
test('invalid identifier rejected', () => {
  assert.equal(validId("' OR 1=1"), false);
  assert.equal(validId('bbdb989a-58c0-4df8-8839-2256e7f39f57'), true);
});
