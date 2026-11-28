import { describe, expect, it } from 'vitest';
import { requestCenterCards } from './request-center';
import { defaultRequestCategories } from './requests';

const types = [
  { id: 't-cl', name: 'Casual Leave', code: 'CL', color: '#2563eb', available: '7.00', allowHalfDay: true, kind: 'standard', paid: true },
  { id: 't-pl', name: 'Permanent Leave', code: 'PL', color: '#0d9488', available: '18.00', allowHalfDay: false, kind: 'standard', paid: true },
  { id: 't-sl', name: 'Sick Leave', code: 'SL', color: '#dc2626', available: '8.00', allowHalfDay: true, kind: 'standard', paid: true },
  { id: 't-em', name: 'Emergency Leave', code: 'EML', color: '#ea580c', available: '3.00', allowHalfDay: true, kind: 'standard', paid: true },
  { id: 't-lwp', name: 'Leave without pay', code: 'LWP', color: '#6b7280', available: null, allowHalfDay: true, kind: 'standard', paid: false },
  { id: 't-ml', name: 'Maternity Leave', code: 'ML', color: '#db2777', available: '182.00', allowHalfDay: false, kind: 'standard', paid: true },
  { id: 't-ptl', name: 'Paternity Leave', code: 'PTL', color: '#0891b2', available: '5.00', allowHalfDay: false, kind: 'standard', paid: true },
  { id: 't-wfh', name: 'Work From Home', code: 'WFH', color: '#0891b2', available: null, allowHalfDay: true, kind: 'wfh', paid: true },
];

describe('the Request Center', () => {
  it('puts each category in its section, in the spec order, with its own colour', () => {
    const c = requestCenterCards(defaultRequestCategories().filter((x) => x.enabled), types);
    expect(c.attendance.map((x) => x.key)).toEqual(['wfh', 'early_leave', 'late_coming', 'comp_off', 'attendance_regularization']);
    expect(c.leave.map((x) => x.key)).toEqual(['leave-cl', 'leave-pl', 'leave-sl', 'leave-eml', 'leave-half-day', 'leave-lwp', 'leave-ml', 'leave-ptl', 'leave-other']);
    expect(c.general.map((x) => x.key)).toEqual(['other']);
    const all = [...c.attendance, ...c.leave, ...c.general];
    expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
    expect(new Set(c.attendance.map((x) => x.color)).size).toBe(c.attendance.length);
    expect(c.leave.find((x) => x.key === 'leave-cl')).toMatchObject({ chip: '7 days left', target: { kind: 'leave', leaveTypeId: 't-cl' } });
    expect(c.leave.find((x) => x.key === 'leave-lwp')).toMatchObject({ chip: 'Unpaid', tag: 'Unpaid leave' });
    expect(c.leave.find((x) => x.key === 'leave-half-day')?.target).toEqual({ kind: 'leave', duration: 'half' });
  });

  it('follows Settings: a switched-off category has no card, a new one shows under General requests', () => {
    const cats = defaultRequestCategories().map((x) => (x.kind === 'late_coming' || x.kind === 'leave' ? { ...x, enabled: false } : x)).filter((x) => x.enabled);
    cats.push({ ...cats.find((x) => x.kind === 'other')!, key: 'laptop_upgrade', label: 'Laptop upgrade', description: 'A faster laptop', custom: true, color: '#0f766e' });
    const c = requestCenterCards(cats, types);
    expect(c.attendance.some((x) => x.key === 'late_coming')).toBe(false);
    expect(c.leave).toEqual([]);
    expect(c.general.map((x) => x.key)).toEqual(['other', 'laptop_upgrade']);
    expect(c.general[1]).toMatchObject({ title: 'Laptop upgrade', color: '#0f766e', target: { kind: 'request', categoryKey: 'laptop_upgrade' } });
  });
});
