import { describe, expect, it } from 'vitest';
import { resolveForm, formDefinition } from '@crew/contracts';
import { dashboardLevelOf, phoneRules, widgetDesign } from './company-rules';

describe('phone follows Form management', () => {
  const def = formDefinition('request_wfh')!;

  it('shows the built-in fields until the company rules arrive', () => {
    const r = phoneRules(null);
    expect(r.loaded).toBe(false);
    expect(r.show('workLocation')).toBe(true);
    expect(r.required('reason', true)).toBe(true);
    expect(r.label('reason', 'Reason')).toBe('Reason');
  });

  it('hides, renames, requires and explains fields as the Super Workspace set them', () => {
    const resolved = resolveForm(def, {
      workLocation: { visible: false, required: false },
      reason: { visible: true, required: false, label: 'Why from home?', info: 'Say what you will work on.', placeholder: 'Client calls' },
      remarks: { visible: true, required: true },
    });
    const r = phoneRules(resolved, [
      { key: 'x_laptop', label: 'Laptop number', type: 'short_text', options: [], required: true, visible: true, deleted: false, hint: null, info: null, placeholder: null },
      { key: 'x_old', label: 'Old', type: 'short_text', options: [], required: false, visible: true, deleted: true, hint: null, info: null, placeholder: null },
    ]);
    expect(r.loaded).toBe(true);
    expect(r.show('workLocation')).toBe(false);
    expect(r.required('workLocation', true)).toBe(false);
    expect(r.label('reason', 'Reason for WFH')).toBe('Why from home?');
    expect(r.required('reason', true)).toBe(false);
    expect(r.info('reason')).toBe('Say what you will work on.');
    expect(r.placeholder('reason', 'x')).toBe('Client calls');
    expect(r.required('remarks')).toBe(true);
    expect(r.extras.map((e) => e.key)).toEqual(['x_laptop']);
  });
});

describe('phone follows the dashboard design', () => {
  const employee = { super: false, companyHr: false, hrWorkspaces: [] };
  const hr = { super: false, companyHr: true, hrWorkspaces: [] };

  it('picks the dashboard by level', () => {
    expect(dashboardLevelOf(employee)).toBe('employee');
    expect(dashboardLevelOf(hr)).toBe('hr');
    expect(dashboardLevelOf({ ...employee, super: true })).toBe('hr');
  });

  it('hides, renames and colours the widget of a designed card', () => {
    const design = { hr: { monitoring: { label: 'Who is in' } }, employee: { hero: { hidden: true }, leave: { color: '#ff0000', label: 'Time off' } } };
    expect(widgetDesign(design, 'employee', 'attendance.today').hidden).toBe(true);
    expect(widgetDesign(design, 'employee', 'leave.balance')).toEqual({ hidden: false, label: 'Time off', color: '#ff0000' });
    expect(widgetDesign(design, 'hr', 'attendance.team')).toEqual({ hidden: false, label: 'Who is in', color: null });
    expect(widgetDesign(null, 'hr', 'attendance.team')).toEqual({ hidden: false, label: null, color: null });
    expect(widgetDesign(design, 'employee', 'chat.recent').hidden).toBe(false);
  });
});
