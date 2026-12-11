import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { loadWorld } = createRequire(import.meta.url)('../index.cjs');

test('world.json has every country, India complete', () => {
  const w = loadWorld();
  assert.ok(w.countries.length >= 245);
  const codes = new Set(w.countries.map((c) => c[0]));
  for (const cc of ['IN', 'US', 'GB', 'AE', 'SA', 'QA', 'SG', 'AU']) assert.ok(codes.has(cc), cc);
  assert.equal(w.states.IN.length, 36); // 28 states and 8 union territories
  const india = Object.values(w.cities.IN).reduce((n, l) => n + l.length, 0);
  assert.ok(india > 4000, `India has ${india} cities`);
  for (const [code] of w.states.IN) assert.ok(w.cities.IN[code]?.length, `cities for IN-${code}`);
  assert.ok(w.cities.IN.MH.includes('Mumbai') && w.cities.IN.HR.includes('Gurugram') && w.cities.IN.KA.includes('Bengaluru'));
});
