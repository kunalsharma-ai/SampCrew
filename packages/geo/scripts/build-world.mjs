#!/usr/bin/env node
/**
 * Rebuilds world.json from the @countrystatecity/countries package (ODbL 1.0, see ../LICENSE-DATA.md).
 *
 *   npm pack @countrystatecity/countries@3.0.1 && tar xzf countrystatecity-countries-3.0.1.tgz
 *   node packages/geo/scripts/build-world.mjs package/dist/data
 *
 * Keeps only codes and names: [code, name, phone code] per country, [code, name] per state, sorted city names per
 * state. States without an ISO code and cities without a state are dropped.
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src || !existsSync(join(src, 'countries.json'))) {
  console.error('Usage: node build-world.mjs <path to @countrystatecity/countries dist/data>');
  process.exit(1);
}
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const dirs = readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const countries = [];
const states = {};
const cities = {};
for (const dir of dirs) {
  const metaPath = join(src, dir, 'meta.json');
  if (!existsSync(metaPath)) continue;
  const meta = read(metaPath);
  const cc = meta.iso2;
  countries.push([cc, clean(meta.name), String(meta.phonecode ?? '').replace(/[^0-9-]/g, '')]);
  const list = existsSync(join(src, dir, 'states.json')) ? read(join(src, dir, 'states.json')) : [];
  const subdirs = readdirSync(join(src, dir), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const seen = new Set();
  states[cc] = [];
  for (const s of list) {
    const code = clean(s.iso2);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    states[cc].push([code, clean(s.name)]);
    const sub = subdirs.find((d) => d.endsWith(`-${code}`) && existsSync(join(src, dir, d, 'cities.json')));
    if (!sub) continue;
    const names = [...new Set(read(join(src, dir, sub, 'cities.json')).map((c) => clean(c.name)).filter(Boolean))].sort(byName);
    if (names.length) (cities[cc] ??= {})[code] = names;
  }
  states[cc].sort((a, b) => byName(a[1], b[1]));
}
countries.sort((a, b) => byName(a[1], b[1]));
const version = existsSync(join(src, 'version.json')) ? read(join(src, 'version.json')) : {};
const world = { source: `@countrystatecity/countries ${version.dataVersion ?? version.version ?? ''} (ODbL 1.0), built ${new Date().toISOString().slice(0, 10)}`.replace('  ', ' '), countries, states, cities };
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'world.json');
writeFileSync(out, JSON.stringify(world));
const nStates = Object.values(states).reduce((n, l) => n + l.length, 0);
const nCities = Object.values(cities).reduce((n, m) => n + Object.values(m).reduce((k, l) => k + l.length, 0), 0);
console.log(`world.json: ${countries.length} countries, ${nStates} states, ${nCities} cities`);
