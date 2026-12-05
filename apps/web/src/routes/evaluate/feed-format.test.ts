import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactViews, timeAgo } from './feed-format';

test('view counts are shortened like on YouTube', () => {
  assert.equal(compactViews(999), '999 views');
  assert.equal(compactViews(1000), '1K views');
  assert.equal(compactViews(1250), '1.3K views');
  assert.equal(compactViews(54_321), '54K views');
  assert.equal(compactViews(2_400_000), '2.4M views');
  assert.equal(compactViews(31_000_000), '31M views');
});

test('ages are rounded down to the largest unit', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(timeAgo('2026-12-05T08:00:00Z', now), 'today');
  assert.equal(timeAgo('2026-12-04T08:00:00Z', now), '1 day ago');
  assert.equal(timeAgo('2026-11-20T08:00:00Z', now), '2 weeks ago');
  assert.equal(timeAgo('2026-08-01T08:00:00Z', now), '4 months ago');
  assert.equal(timeAgo('2023-12-01T08:00:00Z', now), '3 years ago');
});
