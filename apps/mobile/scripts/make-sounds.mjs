/**
 * Builds the app's own sound effects (assets/sounds/*.wav) from plain sine tones, so no third-party audio is shipped.
 * Run `node scripts/make-sounds.mjs` after changing a sound; the WAV files are committed.
 *
 *   check_in     a rising, bright four-note arpeggio (the day starts)
 *   check_out    a warm, falling three-note phrase (the day is done)
 *   break_start  a soft two-note "cup down" chime
 *   break_end    a quick upward swoop and a ding (back to work)
 *   notify       a crystal double ping (a new notification)
 *   error        a low two-note "not recorded"
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
const hz = (note) => 440 * 2 ** ((note - 69) / 12); // MIDI note to frequency

/** A bell-like note: a sine with two soft overtones, a fast attack and an exponential fade. */
function bell(buf, start, note, len, { gain = 0.5, decay = 5, overtone = 0.35, glide = 0 } = {}) {
  const f0 = hz(note);
  const s0 = Math.round(start * RATE);
  const n = Math.round(len * RATE);
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    const t = i / RATE;
    const f = f0 * (1 + glide * Math.min(1, t / 0.08));
    const env = Math.min(1, t / 0.006) * Math.exp(-decay * t);
    const ph = 2 * Math.PI * f * t;
    const v = Math.sin(ph) + overtone * Math.sin(2 * ph) * Math.exp(-3 * t) + overtone * 0.4 * Math.sin(3.01 * ph) * Math.exp(-6 * t);
    buf[s0 + i] += gain * env * v;
  }
}

function render(name, seconds, draw) {
  const buf = new Float32Array(Math.round(seconds * RATE));
  draw(buf);
  // Normalise to -3 dB and fade the last 20 ms so nothing clicks.
  const peak = buf.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const fade = Math.round(0.02 * RATE);
  const pcm = Buffer.alloc(44 + buf.length * 2);
  for (let i = 0; i < buf.length; i++) {
    const tail = i > buf.length - fade ? (buf.length - i) / fade : 1;
    pcm.writeInt16LE(Math.round((buf[i] / peak) * 0.707 * tail * 32767), 44 + i * 2);
  }
  pcm.write('RIFF', 0);
  pcm.writeUInt32LE(36 + buf.length * 2, 4);
  pcm.write('WAVE', 8);
  pcm.write('fmt ', 12);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20); // PCM
  pcm.writeUInt16LE(1, 22); // mono
  pcm.writeUInt32LE(RATE, 24);
  pcm.writeUInt32LE(RATE * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36);
  pcm.writeUInt32LE(buf.length * 2, 40);
  writeFileSync(join(out, `${name}.wav`), pcm);
  console.log(`${name}.wav ${(pcm.length / 1024).toFixed(1)} KB`);
}

render('check_in', 0.95, (b) => [72, 76, 79, 84].forEach((n, i) => bell(b, i * 0.075, n, 0.8 - i * 0.05, { gain: 0.45 + i * 0.08, decay: 4.5 })));
render('check_out', 1.0, (b) => [79, 76, 72].forEach((n, i) => bell(b, i * 0.12, n, 0.85, { gain: 0.55, decay: 3.6, overtone: 0.2 })));
render('break_start', 0.8, (b) => { bell(b, 0, 69, 0.7, { gain: 0.5, decay: 4, overtone: 0.15 }); bell(b, 0.13, 76, 0.65, { gain: 0.45, decay: 4.5, overtone: 0.15 }); });
render('break_end', 0.7, (b) => { bell(b, 0, 76, 0.25, { gain: 0.35, decay: 9, glide: 0.5 }); bell(b, 0.11, 83, 0.55, { gain: 0.6, decay: 5 }); });
render('notify', 0.75, (b) => { bell(b, 0, 84, 0.5, { gain: 0.5, decay: 7, overtone: 0.5 }); bell(b, 0.14, 91, 0.6, { gain: 0.45, decay: 6, overtone: 0.5 }); });
render('error', 0.6, (b) => { bell(b, 0, 57, 0.3, { gain: 0.5, decay: 6, overtone: 0.6 }); bell(b, 0.16, 53, 0.4, { gain: 0.5, decay: 5, overtone: 0.6 }); });
