import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PageLoader } from './components/page-loader';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('PageLoader', () => {
  it('tells screen readers it is loading, once, and hides the artwork from them', () => {
    const html = renderToStaticMarkup(<PageLoader label="Loading" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-testid="page-loading"');
    expect(html).toContain('data-variant="page"');
    // The mark, the word and the bar are decoration; only the label is read.
    expect(html.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(html).toMatch(/<p class="pl-label">Loading<span class="pl-dots" aria-hidden="true">/);
  });

  it('draws the SampCrew mark (three people and the core) and spells the word', () => {
    const html = renderToStaticMarkup(<PageLoader />);
    expect(html.match(/class="pl-p pl-p\d"/g)).toHaveLength(3);
    expect(html).toContain('class="pl-core"');
    expect(html).toContain('class="pl-arc"');
    const letters = [...html.matchAll(/class="pl-ch[^"]*"[^>]*>(\w)</g)].map((m) => m[1]).join('');
    expect(letters).toBe('SampCrew');
    expect(html.match(/pl-ch pl-ch-crew/g)).toHaveLength(4);
  });

  it('covers the whole window in the screen variant and can carry a hint', () => {
    const html = renderToStaticMarkup(<PageLoader variant="screen" hint="Opening your workspace" testId="boot" />);
    expect(html).toContain('pl-screen');
    expect(html).toContain('data-testid="boot"');
    expect(html).toContain('<p class="pl-hint">Opening your workspace</p>');
  });
});

describe('page loader styles', () => {
  it('waits before showing, so quick loads never flash it', () => {
    expect(css).toMatch(/\.pl \{[^}]*animation: pl-in [^;]*350ms both/);
    expect(css).toMatch(/@keyframes pl-in \{ from \{ opacity: 0;/);
  });

  it('moves only when the person allows motion', () => {
    const allowed = css.slice(css.indexOf('.pl-spin { animation'));
    const block = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: no-preference)', css.indexOf('.pl-spin { animation')), css.indexOf('.pl-spin { animation'));
    expect(block).toContain('prefers-reduced-motion: no-preference');
    expect(allowed).toBeTruthy();
    // Outside that block no loader part has a looping animation of its own.
    const outside = css.split('@media (prefers-reduced-motion: no-preference)').map((s, i) => (i === 0 ? s : s.slice(s.indexOf('\n}') + 2))).join('');
    expect(outside).not.toMatch(/\.pl-[\w-]+[^{]*\{[^}]*infinite/);
  });
});
