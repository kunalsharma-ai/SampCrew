import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { goTo } from './go-to';

describe('going on to a page of SampCrew', () => {
  it('names the page only, never an address', () => {
    const r = goTo('/login?expired=1', 307);
    expect([r.status, r.headers.get('location')]).toEqual([307, '/login?expired=1']);
    expect(goTo('/').status).toBe(303);
    for (const bad of ['https://elsewhere.test', '//elsewhere.test', '/\\elsewhere.test', 'login']) expect(() => goTo(bad)).toThrow();
  });

  it('is used by every route handler: none builds the address from the request', () => {
    const root = path.resolve(__dirname, '..');
    const files = ['app', 'lib'].flatMap((d) => (fs.readdirSync(path.join(root, d), { recursive: true }) as string[]).map((f) => path.join(d, f))).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.spec.ts'));
    const wrong = files.filter((f) => /NextResponse\.redirect\(\s*new URL\(/.test(fs.readFileSync(path.join(root, f), 'utf8')));
    expect(files.length).toBeGreaterThan(100);
    expect(wrong).toEqual([]);
  });
});
