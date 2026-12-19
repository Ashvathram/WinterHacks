import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFilters, isStale, localAsk, welcomes } from '../src/logic.js';
import seed from '../src/data/centers.json' with { type: 'json' };

const now = new Date('2026-12-19T06:00:00Z'); // 10pm Seattle
const centers = seed.map(({ minutesAgo, ...c }) => ({
  ...c, updatedAt: new Date(now - minutesAgo * 60000).toISOString(),
}));
const origin = { lat: 47.6062, lng: -122.3321 };
const byId = (id) => centers.find((c) => c.id === id);

test('who-can-stay rules', () => {
  assert.equal(welcomes(byId('c02'), 'women'), false); // men only
  assert.equal(welcomes(byId('c07'), 'women'), true);
  assert.equal(welcomes(byId('c08'), 'men'), true); // all adults
  assert.equal(welcomes(byId('c09'), 'men'), false); // youth only
});

test('filters combine needs and eligibility', () => {
  const ids = applyFilters(centers, new Set(['women', 'no_id', 'overnight']), now).map((c) => c.id);
  assert.ok(ids.includes('c07') && ids.includes('c08'));
  assert.ok(!ids.includes('c02'));
});

test('stale counts are flagged and dropped from "has space"', () => {
  assert.equal(isStale(byId('c02'), now), true); // 310 min old
  assert.equal(isStale(byId('c08'), now), false);
  const ids = applyFilters(centers, new Set(['hasSpace']), now).map((c) => c.id);
  assert.ok(!ids.includes('c02'));
});

test('fallback Ask never suggests a site the person cannot use', () => {
  const r = localAsk('I am a woman with no ID and a dog', centers, origin, now);
  assert.ok(r.picks.length > 0);
  for (const id of r.picks) {
    const c = byId(id);
    assert.ok(welcomes(c, 'women'), id);
    assert.ok(c.access.includes('no_id'), id);
  }
});
