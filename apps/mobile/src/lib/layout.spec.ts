import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deepen } from './theme';

/** Every .tsx file of the app. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });
}
const root = join(__dirname, '..', '..');
const all = [...files(join(root, 'app')), ...files(join(root, 'src'))];

describe('layout rules that keep text from overlapping on any phone', () => {
  it("draws text only through the app's capped Text (never react-native's Text or TextInput directly)", () => {
    const offenders = all.filter((f) => !f.endsWith('scaled.tsx')).filter((f) => {
      const m = readFileSync(f, 'utf8').match(/import\s*\{([^}]*)\}\s*from\s*'react-native'/g) ?? [];
      return m.some((imp) => /\bText\b(?!Style|InputProps|Props)|\bTextInput\b(?!Props)/.test(imp.replace(/type \w+/g, '')));
    });
    expect(offenders).toEqual([]);
  });

  it('registers every stack screen with a title (no raw route names such as "requests/index" in the header)', () => {
    const layout = readFileSync(join(root, 'app', '_layout.tsx'), 'utf8');
    const routes = files(join(root, 'app'))
      .map((f) => f.slice(join(root, 'app').length + 1).replace(/\.tsx$/, ''))
      .filter((r) => !r.startsWith('(tabs)') && !r.endsWith('_layout'));
    const missing = routes.filter((r) => !layout.includes(`name="${r}"`));
    expect(missing).toEqual([]);
  });

  it('makes company colours dark enough for white text', () => {
    for (const c of ['#fde047', '#22d3ee', '#ffffff', '#16a34a', '#2563eb']) {
      const d = deepen(c);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(d.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      const lum = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      expect(1.05 / (lum + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
