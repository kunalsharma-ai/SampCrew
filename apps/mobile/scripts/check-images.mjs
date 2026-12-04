// Checks every PNG the app config uses before EAS runs "expo prebuild".
// A damaged PNG (for example one changed by a line-ending conversion, a partial download or an editor that
// saved it badly) otherwise stops the build with a hard-to-read "Unrecognised filter type" error from jimp.
// Run: node scripts/check-images.mjs   (EAS runs it by itself through the eas-build-post-install script)
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Returns null for a good PNG, or a short reason why it cannot be read. */
export function pngProblem(data) {
  if (data.length < 8 || !data.subarray(0, 8).equals(SIGNATURE)) return 'not a PNG file (wrong start bytes)';
  let pos = 8;
  let header = null;
  const idat = [];
  while (pos + 8 <= data.length) {
    const length = data.readUInt32BE(pos);
    const type = data.toString('latin1', pos + 4, pos + 8);
    if (pos + 12 + length > data.length) return `cut short inside the ${type} chunk`;
    const body = data.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], interlace: body[12] };
    if (type === 'IDAT') idat.push(body);
    pos += 12 + length;
    if (type === 'IEND') break;
  }
  if (!header) return 'no image header';
  if (!idat.length) return 'no image data';
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (error) {
    return `image data is damaged (${error.message})`;
  }
  if (header.interlace) return null; // rows are split into passes; the inflate check above is enough
  const channels = CHANNELS[header.colour];
  if (!channels) return `unknown colour type ${header.colour}`;
  const stride = Math.ceil((header.width * channels * header.depth) / 8);
  if (raw.length !== header.height * (stride + 1)) return 'image data has the wrong size';
  for (let row = 0; row < header.height; row += 1) {
    const filter = raw[row * (stride + 1)];
    if (filter > 4) return `row ${row} has filter type ${filter} (only 0-4 exist), so the file is damaged`;
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bad = readdirSync(assetsDir)
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .map((name) => [name, pngProblem(readFileSync(join(assetsDir, name)))])
    .filter(([, problem]) => problem);
  for (const [name, problem] of bad) console.error(`apps/mobile/assets/${name}: ${problem}`);
  if (bad.length) {
    console.error('Replace these files with the copies from GitHub (git checkout -- apps/mobile/assets) and build again.');
    process.exit(1);
  }
  console.log('App images are fine.');
}
