const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { reviewPeriod, validReviewDate } = require('../api-dist/review-period.js');
test('leap day bounded correctly', () =>
  assert.deepEqual(reviewPeriod('day', '2024-02-29'), { start: '2024-02-29', end: '2024-03-01' }));
test('December rolls to following year', () =>
  assert.deepEqual(reviewPeriod('month', '2026-12'), { start: '2026-12-01', end: '2027-01-01' }));
test('annual bounds include entire selected year', () =>
  assert.deepEqual(reviewPeriod('year', '2026'), { start: '2026-01-01', end: '2027-01-01' }));
test('invalid calendar date rejected', () => {
  assert.equal(validReviewDate('2026-02-29'), false);
  assert.throws(() => reviewPeriod('month', '2026-13'));
});
test('invalid or unbounded period rejected', () => {
  assert.throws(() => reviewPeriod('all', '2026'));
  assert.throws(() => reviewPeriod('year', '9999'));
});
