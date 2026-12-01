import { describe, expect, it } from 'vitest';
import {
  blankBreakup, compensationTotals, createEmployeeInput, DEFAULT_COMPENSATION_COMPONENTS, fromMinor, hireScheduleInput, inviteRecipients,
  compensationRulesError, componentRuleLabel, matchPersonByName, moneyLabel, payWindowLabel, salaryBreakupInput, scheduleEntriesFor, suggestBreakup, timingLabel, toMinor, weekdaysLabel,
  welcomeEmailHtml, welcomeEmailSubject, welcomeEmailText, type WelcomeEmailData,
} from './index';

describe('Add Employee redesign: compensation', () => {
  it('keeps money in minor units without float drift', () => {
    expect(toMinor('25000.5')).toBe(2500050);
    expect(toMinor('1,20,000')).toBe(12000000);
    expect(toMinor('')).toBe(0);
    expect(fromMinor(2500050)).toBe('25000.50');
    expect(moneyLabel(12000000)).toBe('₹1,20,000');
  });

  it('adds up gross, CTC and take-home from the breakup', () => {
    const t = compensationTotals([
      { kind: 'earning', monthly: '25000' }, { kind: 'earning', monthly: '10000' }, { kind: 'earning', monthly: '14000' },
      { kind: 'earning', monthly: '1000' }, { kind: 'variable', monthly: '5000' }, { kind: 'benefit', monthly: '1800' }, { kind: 'deduction', monthly: '200' },
    ]);
    expect(t.grossMonthly).toBe(5000000);
    expect(t.ctcMonthly).toBe(5680000);
    expect(t.ctcAnnual).toBe(68160000);
    expect(t.takeHomeMonthly).toBe(4980000);
  });

  it('starts with the switched-on components and suggests Basic 50%, HRA 40% of Basic, Special the rest', () => {
    const blank = blankBreakup(DEFAULT_COMPENSATION_COMPONENTS);
    expect(blank.map((l) => l.key)).toEqual(['basic', 'hra', 'transport', 'special', 'internet', 'kra', 'employee_pf', 'esi']);
    const withNet = blank.map((l) => (l.key === 'transport' ? { ...l, monthly: '1000' } : l));
    const s = suggestBreakup(withNet, '50000');
    const by = Object.fromEntries(s.map((l) => [l.key, l.monthly]));
    expect(by).toMatchObject({ basic: '25000', hra: '10000', special: '14000', transport: '1000' });
    expect(compensationTotals(s).grossMonthly).toBe(5000000);
  });

  it("matches the company's Annexure A example: fixed pay 3,60,000 a year, PF 43,200, in hand 26,400 a month", () => {
    const blank = blankBreakup(DEFAULT_COMPENSATION_COMPONENTS);
    const s = suggestBreakup(blank, '30000').map((l) => (l.key === 'employee_pf' ? { ...l, monthly: '3600' } : l));
    const by = Object.fromEntries(s.map((l) => [l.key, l.monthly]));
    expect(by).toMatchObject({ basic: '15000', hra: '6000', special: '9000' });
    const t = compensationTotals(s);
    expect([t.grossAnnual, t.ctcAnnual, t.takeHomeAnnual, t.takeHomeMonthly]).toEqual([36000000, 36000000, 31680000, 2640000]);
  });

  it("works out a breakup from the company's own rules, which it can change", () => {
    const mine = DEFAULT_COMPENSATION_COMPONENTS.map((c) => (
      c.key === 'basic' ? { ...c, percent: 40 } : c.key === 'hra' ? { ...c, percent: 50 } : c.key === 'employee_pf' ? { ...c, calc: 'percent' as const, percent: 12, percentOf: 'basic' } : c));
    const s = suggestBreakup(blankBreakup(mine).map((l) => (l.key === 'transport' ? { ...l, monthly: '1600' } : l)), '50000', mine);
    const by = Object.fromEntries(s.map((l) => [l.key, l.monthly]));
    expect(by).toMatchObject({ basic: '20000', hra: '10000', transport: '1600', special: '18400', employee_pf: '2400' });
    expect(componentRuleLabel(mine.find((c) => c.key === 'hra')!, mine)).toBe('50% of Basic Pay');
    expect(componentRuleLabel(mine.find((c) => c.key === 'basic')!, mine)).toBe('40% of Fixed Pay');
    const loop = mine.map((c) => (c.key === 'basic' ? { ...c, percentOf: 'hra' } : c));
    expect(compensationRulesError(loop)).toMatch(/loop/);
    expect(compensationRulesError(mine.map((c) => (c.key === 'transport' ? { ...c, calc: 'balance' as const } : c)))).toMatch(/Only one/);
    expect(compensationRulesError(mine.filter((c) => c.key !== 'basic'))).toMatch(/removed/);
  });

  it('checks a breakup: one fixed earning, a pay window in order', () => {
    const ok = { currency: 'inr', lines: [{ key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '25,000' }], effectiveFrom: '2026-12-01', payDayFrom: 1, payDayTo: 7 };
    const p = salaryBreakupInput.parse(ok);
    expect(p.currency).toBe('INR');
    expect(p.lines[0]!.monthly).toBe('25000');
    expect(salaryBreakupInput.safeParse({ ...ok, payDayFrom: 10, payDayTo: 5 }).success).toBe(false);
    expect(salaryBreakupInput.safeParse({ ...ok, lines: [{ key: 'kra', label: 'KRA', kind: 'variable', monthly: '5000' }] }).success).toBe(false);
    expect(payWindowLabel(1, 7)).toBe('Between the 1st and 7th of each month');
    expect(payWindowLabel(3, 3)).toBe('On the 3rd of each month');
  });
});

describe('Add Employee redesign: managers typed by name', () => {
  const people = [
    { id: 'a', name: 'Priya Nair', code: 'EMP-001', email: 'priya@acme.test' },
    { id: 'b', name: 'Rahul Verma', code: 'EMP-002', email: 'rahul@acme.test' },
    { id: 'c', name: 'Rahul Verma', code: 'EMP-003', email: 'rahul.v@acme.test' },
  ];
  it('finds a person by name, code, "Name (CODE)" or email; keeps unknown names as typed', () => {
    expect(matchPersonByName('  priya   NAIR ', people).person?.id).toBe('a');
    expect(matchPersonByName('Ms. Priya Nair', people).person?.id).toBe('a');
    expect(matchPersonByName('emp-002', people).person?.id).toBe('b');
    expect(matchPersonByName('Rahul Verma (EMP-003)', people).person?.id).toBe('c');
    expect(matchPersonByName('rahul.v@acme.test', people).person?.id).toBe('c');
    const two = matchPersonByName('Rahul Verma', people);
    expect(two.person).toBeNull();
    expect(two.ambiguous).toHaveLength(2);
    expect(matchPersonByName('Anil Kapoor', people)).toEqual({ person: null, ambiguous: [] });
  });
});

describe('Add Employee redesign: working days and timing', () => {
  it('turns working days and a hybrid week into schedule entries', () => {
    const s = hireScheduleInput.parse({ arrangement: 'hybrid', workingDays: [1, 2, 3, 4, 5, 6], homeDays: [3, 5] });
    expect(scheduleEntriesFor(s)).toEqual([{ dayType: 'weekly_off', weekdays: [0] }, { dayType: 'wfh', weekdays: [3, 5] }]);
    expect(scheduleEntriesFor(hireScheduleInput.parse({ arrangement: 'remote' }))).toEqual([{ dayType: 'wfh', weekdays: [1, 2, 3, 4, 5] }]);
    expect(scheduleEntriesFor(hireScheduleInput.parse({}))).toEqual([]);
    expect(hireScheduleInput.safeParse({ arrangement: 'hybrid', workingDays: [1, 2], homeDays: [1, 2] }).success).toBe(false);
    expect(hireScheduleInput.safeParse({ arrangement: 'hybrid', workingDays: [1, 2], homeDays: [4] }).success).toBe(false);
    expect(weekdaysLabel([1, 2, 3, 4, 5])).toBe('Mon to Fri');
    expect(weekdaysLabel([1, 3, 5])).toBe('Mon, Wed, Fri');
  });

  it('describes a flexible timing', () => {
    expect(timingLabel({ startTime: '09:30', endTime: '18:30' })).toBe('09:30 to 18:30');
    expect(timingLabel({ startTime: '08:00', endTime: '17:00', flexMinutes: 150 })).toBe("Flexible: start 08:00 to 10:30, full day's hours from then");
  });
});

describe('Add Employee redesign: invitation', () => {
  it('sends to the work email, the personal email or both, separately', () => {
    expect(inviteRecipients('work', 'a@acme.test', null)).toEqual({ to: [{ kind: 'work', email: 'a@acme.test' }], problem: null });
    expect(inviteRecipients('both', 'a@acme.test', 'a@gmail.test').to.map((t) => t.kind)).toEqual(['work', 'personal']);
    expect(inviteRecipients('personal', 'a@acme.test', null).problem).toMatch(/personal email/);
    expect(inviteRecipients('work', null, 'a@gmail.test').problem).toMatch(/work email/);
  });

  it('the hire input asks for a work email to invite, and a personal email to deliver there', () => {
    const base = { firstName: 'Asha', legalEntityId: '0b9d2f62-1d7e-4b8e-9e43-9a7e2c1f2d12', dateOfJoining: '2026-12-07', invitation: { deliverTo: 'personal' } };
    expect(createEmployeeInput.safeParse(base).success).toBe(false);
    expect(createEmployeeInput.safeParse({ ...base, workEmail: 'asha@acme.test' }).success).toBe(false);
    expect(createEmployeeInput.safeParse({ ...base, workEmail: 'asha@acme.test', personalEmail: 'asha@gmail.test' }).success).toBe(true);
    expect(createEmployeeInput.safeParse({ ...base, invitation: undefined, departmentId: '0b9d2f62-1d7e-4b8e-9e43-9a7e2c1f2d11', departmentName: 'Sales' }).success).toBe(false);
  });

  it('the welcome email gives the sign-in name, the temporary password, the documents and who to ask', () => {
    const d: WelcomeEmailData = {
      company: 'Acme <Labs>', firstName: 'Asha', fullName: 'Asha Rao', username: 'asha@acme.test', temporaryPassword: 'Tmp-9xQ2', loginUrl: 'https://crew.test/login',
      joiningDate: '2026-12-07', designation: 'Analyst', department: 'Research', reportingManager: 'Priya Nair', hrManager: { name: 'Meera', email: 'meera@acme.test' },
      documents: [{ name: 'PAN card', description: null, mandatory: true }, { name: 'Experience letter', description: 'From your last employer', mandatory: false }],
      supportEmail: 'hr@acme.test', accent: '#0f766e', toPersonal: true,
    };
    expect(welcomeEmailSubject(d)).toContain('Acme <Labs>');
    const html = welcomeEmailHtml(d);
    expect(html).toContain('Acme &lt;Labs&gt;');
    expect(html).toContain('asha@acme.test');
    expect(html).toContain('Tmp-9xQ2');
    expect(html).toContain('PAN card');
    expect(html).toContain('meera@acme.test');
    const text = welcomeEmailText(d);
    expect(text).toContain('Tmp-9xQ2');
    expect(text).toContain('Experience letter');
    expect(text).toMatch(/new password/i);
  });
});
