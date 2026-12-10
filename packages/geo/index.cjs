'use strict';
/**
 * Loads the bundled world list once (about 2 MB of JSON) and keeps it in memory. See LICENSE-DATA.md for where
 * the data comes from and scripts/build-world.mjs for how world.json is made.
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

let cached = null;
function loadWorld() {
  if (!cached) cached = JSON.parse(readFileSync(join(__dirname, 'world.json'), 'utf8'));
  return cached;
}
module.exports = { loadWorld };
