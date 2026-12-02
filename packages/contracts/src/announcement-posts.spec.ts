import { describe, expect, it } from 'vitest';
import { ANNOUNCEMENT_TEMPLATES, ANNOUNCEMENT_THEME_SPECS, cleanPostStyle, postImageIds } from './announcement-posts';
import { ANNOUNCEMENT_THEMES, announcementInput } from './schemas/helpdesk';
import { contrast } from './experience';

describe('rich announcements', () => {
  it('has a banner for every theme, and white text reads on every colour of it', () => {
    for (const t of ANNOUNCEMENT_THEMES) {
      const spec = ANNOUNCEMENT_THEME_SPECS[t];
      expect(spec, t).toBeTruthy();
      for (const c of spec.colors) expect(contrast('#ffffff', c), `${t} ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps colours that read in both themes and drops the rest', () => {
    expect(cleanPostStyle('color:#000000')).toBe('');
    expect(cleanPostStyle('color:#ffffff')).toBe('');
    expect(cleanPostStyle('color:rgb(194, 65, 12); text-align: center; font-family: Calibri')).toBe('color:#c2410c;text-align:center');
    expect(cleanPostStyle('background:yellow')).toBe('background-color:#ffff00');
    expect(cleanPostStyle('background-color:#111111')).toBe('');
    expect(cleanPostStyle('color:red; background:url(http://x)')).toBe('color:#ff0000');
  });

  it('finds the uploaded pictures in a message', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    expect(postImageIds(`<img src="/announcement-files/${id}?view=1"><img src="/announcement-files/${id}">`)).toEqual([id]);
  });

  it('has ready templates that are valid announcements', () => {
    const keys = ANNOUNCEMENT_TEMPLATES.map((t) => t.id);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of ANNOUNCEMENT_TEMPLATES) {
      expect(announcementInput.safeParse({ title: t.title, summary: t.summary, html: t.html, category: t.category, priority: t.priority, theme: t.theme }).success, t.name).toBe(true);
      expect(t.summary.length, t.name).toBeLessThanOrEqual(300);
    }
  });
});
