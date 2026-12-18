import { describe, expect, it } from 'vitest';
import { fieldValueProblem, patternProblem, resolveFieldSettings, settingsInputOf, settingsProblem } from './field-settings';

/** Patterns admins commonly type in by hand (the preset chips were removed in issue #182). */
const SAMPLE_PATTERNS = {
  email: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$',
  phone_in: '^(\\+91[\\s-]?)?[6-9]\\d{9}$',
  pincode: '^[1-9][0-9]{5}$',
  pan: '^[A-Z]{5}[0-9]{4}[A-Z]$',
  letters: "^[A-Za-z][A-Za-z\\s'.-]*$",
} as const;

describe('field settings (issues #167, #173 item 6)', () => {
  it('missing settings mean "as before": text, no checks, everyone may view and edit, key from the identifier', () => {
    const s = resolveFieldSettings('personalEmail', undefined);
    expect(s).toMatchObject({ key: 'personal_email', type: 'text', defaultValue: null, permissions: { employee: { view: true, edit: true }, hr: { view: true, edit: true } } });
    expect(settingsInputOf(s)).toEqual({});
    expect(fieldValueProblem(s, 'anything at all', 'X')).toBeNull();
  });

  it('refuses slow, broken or too long patterns and accepts common hand-typed patterns', () => {
    for (const p of ['(a+)+', '(\\w*)*$', '(a|aa)*', '([a-z]+){2,}', '(x+)+y', '(a)\\1']) expect(patternProblem(p), p).not.toBeNull();
    expect(patternProblem('[a-')).toContain('Invalid regex');
    expect(patternProblem('a'.repeat(201))).toContain('200');
    for (const [key, pattern] of Object.entries(SAMPLE_PATTERNS)) expect(patternProblem(pattern), key).toBeNull();
  });

  it('hand-typed patterns pass and fail the right values', () => {
    const check = (key: keyof typeof SAMPLE_PATTERNS, v: string) => fieldValueProblem(resolveFieldSettings('f', { validation: { pattern: SAMPLE_PATTERNS[key] } }), v, 'F');
    expect(check('pan', 'ABCDE1234F')).toBeNull();
    expect(check('pan', 'abcde1234f')).not.toBeNull();
    expect(check('pincode', '411001')).toBeNull();
    expect(check('pincode', '011001')).not.toBeNull();
    expect(check('phone_in', '+91 9820123456')).toBeNull();
    expect(check('phone_in', '5820123456')).not.toBeNull();
    expect(check('letters', "D'Souza-Rao")).toBeNull();
    expect(check('letters', 'R2D2')).not.toBeNull();
    expect(check('email', 'a@b.co')).toBeNull();
    expect(check('email', 'a@b')).not.toBeNull();
  });

  it('types and options: number limits, decimals, dates, dropdown choices, character limits, custom message', () => {
    const n = resolveFieldSettings('n', { type: 'number', options: { min: 1, max: 10, allowDecimals: false } });
    expect(fieldValueProblem(n, '5', 'N')).toBeNull();
    expect(fieldValueProblem(n, '5.5', 'N')).toContain('whole number');
    expect(fieldValueProblem(n, '11', 'N')).toContain('10 or less');
    const d = resolveFieldSettings('d', { type: 'date', options: { blockFuture: true } });
    expect(fieldValueProblem(d, '2030-01-01', 'D', { today: '2026-12-16' })).toContain('future');
    expect(fieldValueProblem(d, '2000-01-01', 'D', { today: '2026-12-16' })).toBeNull();
    const dd = resolveFieldSettings('dd', { type: 'dropdown', options: { choices: ['A', 'B'] } });
    expect(fieldValueProblem(dd, 'C', 'DD')).toContain('listed values');
    expect(fieldValueProblem(dd, ['A', 'B'], 'DD')).toContain('choose one');
    const t = resolveFieldSettings('t', { validation: { minLength: 3, message: 'Too short, mate.' } });
    expect(fieldValueProblem(t, 'ab', 'T')).toBe('Too short, mate.');
  });

  it('settings that cannot be saved say why', () => {
    expect(settingsProblem('g', { permissions: { employee: { view: true, edit: false }, hr: { view: true, edit: false } } }, 'G')).toContain('at least one');
    expect(settingsProblem('g', { permissions: { employee: { view: false, edit: true } } }, 'G')).toContain('only a field they can view');
    expect(settingsProblem('g', { type: 'dropdown' }, 'G')).toContain('at least one choice');
    expect(settingsProblem('g', { validation: { pattern: '^[0-9]+$' }, defaultValue: 'abc' }, 'G')).toContain('Default value');
    expect(settingsProblem('firstName', { type: 'number' }, 'First name', { locked: true })).toContain('type cannot change');
    expect(settingsProblem('g', { validation: { pattern: '^[0-9]+$' }, defaultValue: '42', rules: { trim: true } }, 'G')).toBeNull();
  });
});
