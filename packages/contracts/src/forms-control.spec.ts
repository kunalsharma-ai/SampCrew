import { describe, expect, it } from 'vitest';
import { resolveEmployeeForm } from './feedback-89';
import {
  extraFieldInput, extraKeyFor, extraValueLabel, extraValuesProblems, FORM_KEYS, FORMS, FORMS_SWITCH, formDefinition, formRulesError, formSettingsInput,
  liveExtras, resolveForm,
} from './forms';
import { workspacePermissionItems, workspacePermissionOn } from './workspace-permissions';

const rule = (over: Record<string, unknown> = {}) => ({ visible: true, required: false, label: null, hint: null, placeholder: null, deleted: false, info: null, ...over });
const extra = (over: Record<string, unknown>) => extraFieldInput.parse({ key: 'x_badge', label: 'Badge number', type: 'short_text', ...over });

describe('Form management with full control (1 December 2026)', () => {
  it('lists every form of the app once, each for the levels that fill it in', () => {
    expect(FORMS.map((f) => f.key).sort()).toEqual([...FORM_KEYS].sort());
    for (const f of FORMS) {
      expect(f.levels.length, f.key).toBeGreaterThan(0);
      expect(new Set(f.builtIn.map((x) => x.key)).size, f.key).toBe(f.builtIn.length);
    }
    for (const k of ['request_wfh', 'request_leave_cl', 'expense_claim', 'helpdesk_case', 'goal', 'asset'] as const) expect(formDefinition(k), k).toBeDefined();
  });

  it('deletes, brings back, renames and reorders a field, with its i text', () => {
    const def = formDefinition('goal')!;
    const r = resolveForm(def, { description: rule({ deleted: true, visible: false }), weight: rule({ order: -1, label: 'Share', info: 'How much it counts' }) });
    expect(r[0]!.key).toBe('weight');
    expect(r[0]).toMatchObject({ label: 'Share', info: 'How much it counts' });
    expect(r.find((f) => f.key === 'description')).toMatchObject({ deleted: true, visible: false, required: false });
    // Bringing it back is a rule without deleted.
    expect(resolveForm(def, { description: rule() }).find((f) => f.key === 'description')).toMatchObject({ deleted: false, visible: true });
  });

  it('forces nothing but the few fields SampCrew cannot work without, and says why for those', () => {
    const def = formDefinition('helpdesk_case')!;
    // Description is required out of the box, but the tick can come off.
    expect(resolveForm(def, {}).find((f) => f.key === 'description')?.required).toBe(true);
    expect(resolveForm(def, { description: rule() }).find((f) => f.key === 'description')?.required).toBe(false);
    expect(formRulesError(def, { description: rule({ deleted: true, visible: false }) })).toBeNull();
    expect(formRulesError(def, { subject: rule({ deleted: true, visible: false }) })).toMatch(/^Subject stays on the form: /);
    expect(formRulesError(def, { priority: rule({ visible: false, required: true }) })).toMatch(/cannot be hidden or deleted and required/);
    expect(formRulesError(def, { nonsense: rule() })).toMatch(/no field nonsense/);
    // A custom field's i text rides along as cf_<key>.
    expect(formRulesError(def, { cf_shoe_size: rule({ info: 'EU sizes' }) })).toBeNull();
  });

  it('lets the Super Workspace delete or untick every Add Employee field except the first name', () => {
    const r = resolveEmployeeForm({ fields: { grade: rule({ deleted: true, visible: false }), lastName: rule({ required: true, order: 0 }) } } as never);
    expect(r.find((f) => f.key === 'grade')).toMatchObject({ deleted: true, visible: false });
    expect(r.find((f) => f.key === 'lastName')?.required).toBe(true);
    expect(r.find((f) => f.key === 'firstName')?.required).toBe(true);
  });

  it('adds fields of any kind and checks what people type into them', () => {
    const extras = [
      extra({ required: true }),
      extra({ key: 'x_shift', label: 'Shift', type: 'dropdown', options: ['Day', 'Night'] }),
      extra({ key: 'x_count', label: 'Head count', type: 'number' }),
      extra({ key: 'x_site', label: 'Site', type: 'url' }),
      extra({ key: 'x_old', label: 'Old', deleted: true, required: true }),
      extra({ key: 'x_hid', label: 'Hidden', visible: false, required: true }),
    ];
    expect(liveExtras(extras).map((f) => f.key)).toEqual(['x_badge', 'x_shift', 'x_count', 'x_site']);
    expect(extraValuesProblems(extras, {}).map((p) => p.path)).toEqual(['formExtras.x_badge']);
    expect(extraValuesProblems(extras, { x_badge: 'B-7', x_shift: 'Evening', x_count: 'ten', x_site: 'example.com' }).map((p) => p.path))
      .toEqual(['formExtras.x_shift', 'formExtras.x_count', 'formExtras.x_site']);
    expect(extraValuesProblems(extras, { x_badge: 'B-7', x_shift: 'Night', x_count: '10', x_site: 'https://example.com' })).toEqual([]);
    expect(extraValueLabel({ type: 'yes_no' }, 'yes')).toBe('Yes');
  });

  it('refuses an added field without a name, a dropdown without choices, and two fields with one key', () => {
    expect(extraFieldInput.safeParse({ key: 'x_a', label: '', type: 'short_text' }).success).toBe(false);
    expect(extraFieldInput.safeParse({ key: 'x_a', label: 'A', type: 'dropdown' }).success).toBe(false);
    expect(extraFieldInput.safeParse({ key: 'badge', label: 'A', type: 'short_text' }).success).toBe(false);
    expect(formSettingsInput.safeParse({ extras: [extra({}), extra({})] }).success).toBe(false);
    expect(extraKeyFor('Badge number', ['x_badge_number'])).toBe('x_badge_number_2');
  });

  it('hands Form management to an HR Workspace through a Workspace Permissions switch that starts off', () => {
    const item = workspacePermissionItems('hr').find((i) => i.key === FORMS_SWITCH);
    expect(item).toBeDefined();
    expect(workspacePermissionOn(item!, {})).toBe(false);
    expect(workspacePermissionOn(item!, { [FORMS_SWITCH]: true })).toBe(true);
  });
});
