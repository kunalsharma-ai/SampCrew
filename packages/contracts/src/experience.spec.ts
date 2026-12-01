import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPEARANCE, DESIGN_LEVELS, designLevelOf, LEVEL_PRESET, THEME_PRESETS, THEME_TOKENS, appearanceAttributes, appearancePatch, appPath, buildTheme, contrast, dashboardLayoutInput,
  normaliseAppearance, PALETTE_SWATCHES, resolveLayout, THEME_TEMPLATES, WASH, mix, themeChoiceOf, themeChoicePatch, themeStylesheet, presetOverlayStylesheet,
} from './experience';

describe('workspace design (one design system per level)', () => {
  it('is the default, and shows each level its own palette', () => {
    expect(DEFAULT_APPEARANCE.preset).toBe('workspace');
    const accents = DESIGN_LEVELS.map((l) => buildTheme(DEFAULT_APPEARANCE, 'light', l).accent);
    expect(new Set(accents).size).toBe(4);
    expect(buildTheme(DEFAULT_APPEARANCE, 'light', 'super')).toEqual(buildTheme({ ...DEFAULT_APPEARANCE, preset: LEVEL_PRESET.super }, 'light'));
    expect(buildTheme(DEFAULT_APPEARANCE, 'dark')).toEqual(buildTheme({ ...DEFAULT_APPEARANCE, preset: 'everyday' }, 'dark'));
  });
  it('writes one rule per level, keyed on data-level, and a single rule for a chosen palette', () => {
    const css = themeStylesheet(DEFAULT_APPEARANCE);
    for (const l of ['console', 'super', 'hr']) expect(css).toContain(`[data-level="${l}"]`);
    expect(themeStylesheet({ ...DEFAULT_APPEARANCE, preset: 'rose' })).not.toContain('data-level');
  });
  it('picks the level from what the person is', () => {
    expect(designLevelOf({ super: true, companyHr: true, hrWorkspaces: [] })).toBe('super');
    expect(designLevelOf({ super: false, companyHr: true, hrWorkspaces: [] })).toBe('hr');
    expect(designLevelOf({ super: false, companyHr: false, hrWorkspaces: [{}] })).toBe('hr');
    expect(designLevelOf({ super: false, companyHr: false, hrWorkspaces: [] })).toBe('employee');
    expect(designLevelOf(null)).toBe('employee');
  });
  it('keeps a palette someone chose', () => {
    expect(normaliseAppearance({ preset: 'midnight' }).preset).toBe('midnight');
    expect(normaliseAppearance({}).preset).toBe('workspace');
  });
});

describe('theme presets', () => {
  it('ships the four level designs, the thirteen named presets and Multicolor', () => {
    expect(THEME_PRESETS.map((p) => p.name)).toEqual([
      'Command Center', 'Executive', 'People Studio', 'Everyday',
      'Midnight Intelligence', 'Aurora Glass', 'Executive Pearl', 'Graphite Elite', 'Oceanic Intelligence', 'Emerald Command',
      'Royal Amethyst', 'Sunset Fusion', 'Arctic Frost', 'Copper Executive', 'Rose Quartz', 'Monochrome Precision', 'Cyber Neon', 'Multicolor',
    ]);
  });

  for (const p of THEME_PRESETS) {
    for (const mode of ['light', 'dark'] as const) {
      for (const level of ['standard', 'high'] as const) {
        it(`${p.name} ${mode} (${level} contrast) meets WCAG AA for text and buttons`, () => {
          const t = buildTheme({ ...DEFAULT_APPEARANCE, preset: p.key, contrast: level }, mode);
          for (const k of THEME_TOKENS) expect(t[k], k).toMatch(/^#[0-9a-f]{6}$/);
          const body = level === 'high' ? 7 : 4.5;
          expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(body);
          expect(contrast(t.fg, t.surface)).toBeGreaterThanOrEqual(body);
          expect(contrast(t['fg-muted'], t.surface)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['fg-muted'], t['bg-subtle'])).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['fg-subtle'], t['bg-subtle'])).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['fg-subtle'], t.surface)).toBeGreaterThanOrEqual(4.5);
          // Page descriptions and hints sit on the neon backdrop, tinted by each theme colour.
          for (const g of ['glow-1', 'glow-2', 'glow-3'] as const) {
            expect(contrast(t['fg-muted'], mix(t.bg, t[g], WASH)), `fg-muted on ${g} wash`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(t['fg-subtle'], mix(t.bg, t[g], WASH)), `fg-subtle on ${g} wash`).toBeGreaterThanOrEqual(4.5);
            if (level === 'standard') expect(contrast(t.accent, mix(t.bg, t[g], WASH)), `accent on ${g} wash`).toBeGreaterThanOrEqual(4.5);
          }
          expect(contrast(t.accent, t['accent-subtle'])).toBeGreaterThanOrEqual(4.5);
          for (const k of ['success', 'warning', 'danger', 'info', 'ember'] as const) expect(contrast(t[k], t[`${k}-subtle`]), k).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.accent, t.surface)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t['accent-fg'], t.accent)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.ember, t.surface)).toBeGreaterThanOrEqual(4.5);
          for (const k of ['success', 'warning', 'danger', 'info'] as const) expect(contrast(t[`on-${k}`], t[k]), `on-${k}`).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it('keeps a custom primary colour legible by adjusting it, not by refusing it', () => {
    for (const primary of ['#ffff00', '#00ff00', '#000080', '#777777']) {
      for (const mode of ['light', 'dark'] as const) {
        const t = buildTheme({ ...DEFAULT_APPEARANCE, primary }, mode);
        expect(contrast(t.accent, t.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t['accent-fg'], t.accent)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('offers a colour-blind safe chart palette', () => {
    const t = buildTheme({ ...DEFAULT_APPEARANCE, chartPalette: 'colorblind' }, 'light');
    expect(t['chart-1']).toBe('#0072b2');
    expect(t['chart-2']).toBe('#e69f00');
  });
});

describe('Light / Dark / Multicolor switch (Employee Workspace header)', () => {
  it('reads the choice from the saved appearance, following the computer in system mode', () => {
    expect(themeChoiceOf({ preset: 'workspace', mode: 'light' }, true)).toBe('light');
    expect(themeChoiceOf({ preset: 'workspace', mode: 'dark' }, false)).toBe('dark');
    expect(themeChoiceOf({ preset: 'workspace', mode: 'system' }, true)).toBe('dark');
    expect(themeChoiceOf({ preset: 'everyday', mode: 'system' }, false)).toBe('light');
    expect(themeChoiceOf({ preset: 'multicolor', mode: 'light' }, true)).toBe('multicolor');
  });

  it('saves each choice as a valid appearance update that round-trips', () => {
    for (const from of ['workspace', 'multicolor', 'emerald'] as const) {
      for (const choice of ['light', 'dark', 'multicolor'] as const) {
        const patch = themeChoicePatch(choice, { preset: from });
        expect(appearancePatch.safeParse(patch).success).toBe(true);
        const next = normaliseAppearance({ ...DEFAULT_APPEARANCE, preset: from, ...patch });
        expect(themeChoiceOf(next, choice === 'dark')).toBe(choice);
      }
    }
    // A palette someone picked stays when they only switch between Light and Dark.
    expect(themeChoicePatch('dark', { preset: 'emerald' })).toEqual({ mode: 'dark' });
    expect(themeChoicePatch('light', { preset: 'multicolor' })).toEqual({ mode: 'light', preset: 'workspace', backdrop: 'aurora' });
  });

  it('gives Multicolor five different chart colours and readable text', () => {
    for (const mode of ['light', 'dark'] as const) {
      const t = buildTheme({ ...DEFAULT_APPEARANCE, preset: 'multicolor' }, mode);
      expect(new Set([t['chart-1'], t['chart-2'], t['chart-3'], t['chart-4'], t['chart-5']]).size).toBe(5);
      expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('appearance preferences', () => {
  it('defaults to the workspace design, comfortable density and balanced motion', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ preset: 'workspace', mode: 'system', density: 'comfortable', motion: 'balanced', focusMode: false });
  });

  it('defaults to the neon style with the aurora backdrop, and keeps older saved preferences working', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ style: 'neon', backdrop: 'aurora' });
    // A preference saved before the neon design has no style or backdrop: it gets the defaults.
    expect(normaliseAppearance({ preset: 'rose', mode: 'dark' })).toMatchObject({ preset: 'rose', style: 'neon', backdrop: 'aurora' });
    expect(appearancePatch.safeParse({ style: 'classic', backdrop: 'cosmos' }).success).toBe(true);
    expect(appearancePatch.safeParse({ style: 'glossy' }).success).toBe(false);
    expect(appearanceAttributes({ ...DEFAULT_APPEARANCE, style: 'classic', backdrop: 'plain' })).toMatchObject({ 'data-style': 'classic', 'data-backdrop': 'plain' });
  });

  it('ships templates that are valid appearance updates', () => {
    expect(THEME_TEMPLATES.map((t) => t.name)).toEqual(['Corporate Modern', 'Creative Gradient', 'Dark Elegant', 'Minimal Clean', 'Nature Fresh', 'Tech Futuristic']);
    for (const t of THEME_TEMPLATES) expect(appearancePatch.safeParse(t.patch).success, t.key).toBe(true);
    for (const c of PALETTE_SWATCHES) expect(appearancePatch.safeParse({ primary: c }).success, c).toBe(true);
  });

  it('normalises stored values field by field', () => {
    const a = normaliseAppearance({ preset: 'emerald', density: 'huge', primary: 'red', motion: 'focus', extra: 1 });
    expect(a.preset).toBe('emerald');
    expect(a.density).toBe('comfortable');
    expect(a.primary).toBeNull();
    expect(a.motion).toBe('focus');
    expect(a).not.toHaveProperty('extra');
    expect(normaliseAppearance('garbage')).toEqual(DEFAULT_APPEARANCE);
  });

  it('refuses unknown fields and bad colours in an update', () => {
    expect(appearancePatch.safeParse({ preset: 'nope' }).success).toBe(false);
    expect(appearancePatch.safeParse({ primary: 'blue' }).success).toBe(false);
    expect(appearancePatch.safeParse({ admin: true }).success).toBe(false);
    expect(appearancePatch.safeParse({ primary: '#12ab34', mode: 'dark' }).success).toBe(true);
  });

  it('writes system mode as a media query and pins explicit modes', () => {
    expect(themeStylesheet(DEFAULT_APPEARANCE)).toContain('@media (prefers-color-scheme: dark)');
    expect(themeStylesheet({ ...DEFAULT_APPEARANCE, mode: 'dark' })).not.toContain('@media');
    expect(appearanceAttributes({ ...DEFAULT_APPEARANCE, mode: 'dark', focusMode: true })).toMatchObject({ 'data-theme': 'dark', 'data-motion': 'focus', 'data-focus': 'on' });
    expect(appearanceAttributes(DEFAULT_APPEARANCE)).not.toHaveProperty('data-theme');
  });
});

describe('shortcuts and dashboard layout', () => {
  it('only accepts paths inside SampCrew', () => {
    expect(appPath.safeParse('/employees?status=active').success).toBe(true);
    for (const bad of ['https://evil.test', '//evil.test', 'javascript:alert(1)', '/a b', '/<script>']) expect(appPath.safeParse(bad).success, bad).toBe(false);
  });

  it('keeps saved widget order and appends widgets added later', () => {
    const l = resolveLayout({ order: ['notes', 'attention'], hidden: ['notes', 'bogus' as never] });
    expect(l.order.slice(0, 2)).toEqual(['notes', 'attention']);
    expect(l.order).toContain('headcount');
    expect(l.hidden).toEqual(['notes']);
    expect(dashboardLayoutInput.safeParse({ order: ['notes', 'notes'] }).success).toBe(false);
  });
});

describe('presetOverlayStylesheet (Console Multicolor, 1 December 2026)', () => {
  it('scopes the Multicolor colours to the level and the preset attribute, in the bright base', () => {
    const css = presetOverlayStylesheet('console', 'multicolor');
    expect(css.startsWith('html:root[data-level="console"][data-preset="multicolor"]{color-scheme:light;')).toBe(true);
    expect(css).toContain('--chart-5:#16a34a');
    expect(css).not.toContain('prefers-color-scheme');
  });
});
