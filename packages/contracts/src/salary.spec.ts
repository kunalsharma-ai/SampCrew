import { describe, expect, it } from 'vitest';
import {
  amountInWords, type BreakupLine, computeSalaryMonth, DEFAULT_PAYSLIP_EMAIL, DEFAULT_SALARY_POLICY, DEFAULT_SALARY_PROFILE, maskEmail, payCategoryOf,
  renderPayslipEmail, type SalaryDaysInput, type SalaryEngineInput, salaryPayDate, salaryPolicyError, salaryPolicyInput, type SalaryPolicy,
} from './salary';
import { toMinor } from './money';

/** Kunal Sharma's October 2026 slip: Basic 15,000, HRA 6,000, Special 9,000, PF from the breakup. */
const KUNAL: BreakupLine[] = [
  { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '15000.00' },
  { key: 'hra', label: 'House Rental Allowance', kind: 'earning', monthly: '6000.00' },
  { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: '9000.00' },
  { key: 'internet', label: 'Internet Allowance', kind: 'variable', monthly: '1000.00' },
  { key: 'employee_pf', label: 'Provident Fund', kind: 'deduction', monthly: '1800.00' },
];

const days = (o: Partial<SalaryDaysInput> = {}): SalaryDaysInput => ({
  calendarDays: 31, workingDays: 22, weeklyOffs: 8, holidays: 1, presentH: 2200, wfhH: 0, hybridH: 0, paidLeave: [], unpaidLeaveFull: 0, unpaidLeaveHalf: 0,
  halfDayLeaves: 0, absentFull: 0, absentHalf: 0, attendanceHalfDays: 0, missingPunch: 0, notEmployedCalendar: 0, notEmployedWorking: 0, attendanceTracked: true, daysAhead: 0, ...o,
});
const policy = (o: Partial<SalaryPolicy> = {}): SalaryPolicy => ({ ...DEFAULT_SALARY_POLICY, ...o });
const input = (o: Partial<SalaryEngineInput> = {}): SalaryEngineInput => ({
  month: '2026-10', currency: 'INR', category: 'permanent', joining: '2025-06-10', exit: null,
  segments: [{ from: '2026-10-01', to: '2026-10-31', calendarDays: 31, workingDays: 22, lines: KUNAL }],
  days: days(), policy: policy(), profile: DEFAULT_SALARY_PROFILE, state: 'Delhi', adjustments: [], ...o,
});
const amt = (s: ReturnType<typeof computeSalaryMonth>, key: string) => [...s.earnings, ...s.deductions, ...s.employer].find((l) => l.key === key)?.amount;

describe('salary engine', () => {
  it("reproduces Kunal's October 2026 slip to the paisa", () => {
    const s = computeSalaryMonth(input());
    expect(s.totals.gross).toBe('30000.00');
    expect(amt(s, 'pf_employee')).toBe('1800.00');
    expect(amt(s, 'pf_employer')).toBe('1800.00');
    expect(s.deductions.find((d) => d.key === 'pf_employer')?.fromSalary).toBe(true);
    expect(s.totals.deductions).toBe('3600.00');
    expect(s.totals.net).toBe('26400.00');
    expect(s.netInWords).toBe('Twenty Six Thousand Four Hundred Only');
    expect(s.days.paid).toBe('31');
    // ESI does not apply above 21,000; the variable Internet Allowance waits for HR's amount.
    expect(s.statutory.esi.applies).toBe(false);
    expect(amt(s, 'internet')).toBe('0.00');
    expect(amt(s, 'esi_employee')).toBeUndefined();
  });

  it("deducts one day's salary per unpaid day (Kunal's 30,000 / 30 example)", () => {
    const s = computeSalaryMonth(input({ policy: policy({ divisor: { method: 'fixed_30', customDays: null } }), days: days({ unpaidLeaveFull: 5 }) }));
    expect(s.dailyRate).toBe('1000.00');
    expect(amt(s, 'lwp')).toBe('5000.00');
    // PF follows the earned Basic: 15,000 - 15,000 x 5 / 30 = 12,500, 12% = 1,500.
    expect(amt(s, 'pf_employee')).toBe('1500.00');
    expect(amt(s, 'pf_employer')).toBe('1500.00');
    expect(s.totals.net).toBe('22000.00');
    expect(s.days.paid).toBe('25');
    expect(s.days.deductible).toBe('5');
  });

  it('never deducts paid leave, weekly offs or holidays', () => {
    const s = computeSalaryMonth(input({ days: days({ paidLeave: [{ name: 'Casual Leave', code: 'CL', days: 200 }, { name: 'Sick Leave', code: 'SL', days: 150 }], presentH: 1850 }) }));
    expect(s.totals.leaveDeduction).toBe('0.00');
    expect(s.days.paidLeaveTotal).toBe('3.5');
    expect(s.totals.net).toBe('26400.00');
  });

  it('counts half days at the policy value, and absences only when the policy says so', () => {
    const s = computeSalaryMonth(input({ days: days({ unpaidLeaveHalf: 1, absentFull: 1, attendanceHalfDays: 2 }) }));
    // 0.5 LWP + 1 absence + 2 x 0.5 half days = 2.5 days on a 31-day month.
    expect(s.days.deductible).toBe('2.5');
    expect(amt(s, 'lwp')).toBe('484.00'); // 30,000 x 0.5 / 31 = 483.87 -> 484
    expect(amt(s, 'absence')).toBe('968.00'); // 30,000 / 31 = 967.74 -> 968
    expect(amt(s, 'half_days')).toBe('968.00');
    const off = computeSalaryMonth(input({ policy: policy({ attendance: { deductUnapprovedAbsence: false, deductAttendanceHalfDays: false } }), days: days({ unpaidLeaveHalf: 1, absentFull: 1, attendanceHalfDays: 2 }) }));
    expect(off.days.deductible).toBe('0.5');
    // Without any attendance recorded only leave counts.
    const untracked = computeSalaryMonth(input({ days: days({ attendanceTracked: false, absentFull: 20 }) }));
    expect(untracked.days.deductible).toBe('0');
    expect(untracked.warnings.join(' ')).toMatch(/No attendance/);
  });

  it('pays a joiner for the days employed only', () => {
    const s = computeSalaryMonth(input({ joining: '2026-10-11', days: days({ notEmployedCalendar: 10, notEmployedWorking: 7 }), segments: [{ from: '2026-10-11', to: '2026-10-31', calendarDays: 21, workingDays: 15, lines: KUNAL }] }));
    expect(s.days.paid).toBe('21');
    expect(amt(s, 'not_employed')).toBe('9677.00'); // 30,000 x 10 / 31
    // Earned Basic 15,000 x 21 / 31 = 10,161.29 -> PF 1,219.35 -> 1,219.
    expect(amt(s, 'pf_employee')).toBe('1219.00');
  });

  it('uses working days when the divisor is working days', () => {
    const s = computeSalaryMonth(input({ policy: policy({ divisor: { method: 'working_days', customDays: null } }), days: days({ unpaidLeaveFull: 2 }) }));
    expect(s.dailyRate).toBe('1363.64'); // 30,000 / 22
    expect(amt(s, 'lwp')).toBe('2727.00');
  });

  it('applies ESI below the threshold, rounded up, and keeps employer ESI apart', () => {
    const lines: BreakupLine[] = [{ key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '9000' }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: '3600' }, { key: 'special', label: 'Special', kind: 'earning', monthly: '5401' }];
    const s = computeSalaryMonth(input({ segments: [{ from: '2026-10-01', to: '2026-10-31', calendarDays: 31, workingDays: 22, lines }] }));
    expect(s.statutory.esi.applies).toBe(true);
    expect(amt(s, 'esi_employee')).toBe('136.00'); // 18,001 x 0.75% = 135.01 -> 136
    expect(amt(s, 'esi_employer')).toBe('586.00'); // 18,001 x 3.25% = 585.03 -> 586
    expect(s.employer.find((l) => l.key === 'esi_employer')).toBeTruthy();
    // No PF line in the breakup: no PF.
    expect(s.statutory.pf.applies).toBe(false);
    expect(s.totals.net).toBe('17865.00');
  });

  it('caps PF at the wage ceiling and lets the profile switch PF on or off', () => {
    const big: BreakupLine[] = [{ key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '40000' }, { key: 'special', label: 'Special', kind: 'earning', monthly: '40000' }, { key: 'employee_pf', label: 'PF', kind: 'deduction', monthly: '1800' }];
    const s = computeSalaryMonth(input({ segments: [{ from: '2026-10-01', to: '2026-10-31', calendarDays: 31, workingDays: 22, lines: big }] }));
    expect(amt(s, 'pf_employee')).toBe('1800.00');
    const off = computeSalaryMonth(input({ profile: { ...DEFAULT_SALARY_PROFILE, pf: 'no' } }));
    expect(off.statutory.pf.applies).toBe(false);
    expect(off.totals.net).toBe('30000.00');
    const outside = computeSalaryMonth(input({ policy: policy({ pf: { ...DEFAULT_SALARY_POLICY.pf, employerFromSalary: false } }) }));
    expect(outside.totals.net).toBe('28200.00');
    expect(outside.totals.employer).toBe('1800.00');
    expect(outside.totals.costToCompany).toBe('31800.00');
  });

  it('applies professional tax by state with the February amount', () => {
    const p = policy({ pt: { ...DEFAULT_SALARY_POLICY.pt, enabled: true } });
    expect(amt(computeSalaryMonth(input({ policy: p, state: 'Maharashtra' })), 'professional_tax')).toBe('200.00');
    const feb = computeSalaryMonth(input({ month: '2027-02', policy: p, state: 'Maharashtra', days: days({ calendarDays: 28 }), segments: [{ from: '2027-02-01', to: '2027-02-28', calendarDays: 28, workingDays: 20, lines: KUNAL }] }));
    expect(amt(feb, 'professional_tax')).toBe('300.00');
    const none = computeSalaryMonth(input({ policy: p, state: 'Delhi' }));
    expect(none.warnings.join(' ')).toMatch(/No professional tax slabs are set for Delhi/);
  });

  it('adds company rules, profile exceptions and the month\'s adjustments', () => {
    const p = policy({
      rules: [
        { ...DEFAULT_SALARY_POLICY.rules[0]!, enabled: true, value: '500' },
        { key: 'medical', label: 'Medical Allowance', type: 'earning', calc: 'percent', value: '5', basis: ['basic'], categories: ['permanent'], maxGross: null, monthlyCap: '600', prorate: false, taxTreatment: 'exempt', effectiveFrom: null, description: null, enabled: true },
      ],
    });
    const s = computeSalaryMonth(input({
      policy: p,
      profile: { ...DEFAULT_SALARY_PROFILE, exceptions: [{ id: 'loan1', label: 'Loan instalment', type: 'deduction', amount: '2000', fromMonth: '2026-09', toMonth: '2026-12', note: null }] },
      adjustments: [{ kind: 'earning', label: 'KRA', amount: '2500', reason: 'Q3 targets met' }],
    }));
    expect(amt(s, 'medical')).toBe('600.00'); // 5% of 15,000 = 750, capped at 600
    expect(amt(s, 'health_insurance')).toBe('500.00');
    expect(amt(s, 'exception_loan1')).toBe('2000.00');
    expect(amt(s, 'adjustment_e1')).toBe('2500.00');
    expect(s.totals.gross).toBe('33100.00');
    expect(s.totals.net).toBe(String((33100 - 3600 - 500 - 2000).toFixed(2)));
    // Probation staff do not get a permanent-only rule.
    expect(amt(computeSalaryMonth(input({ policy: p, category: 'probation' })), 'medical')).toBeUndefined();
  });

  it('weights a revision in the middle of the month by days', () => {
    const raised = KUNAL.map((l) => (l.key === 'special' ? { ...l, monthly: '15200.00' } : l));
    const s = computeSalaryMonth(input({
      segments: [
        { from: '2026-10-01', to: '2026-10-15', calendarDays: 15, workingDays: 11, lines: KUNAL },
        { from: '2026-10-16', to: '2026-10-31', calendarDays: 16, workingDays: 11, lines: raised },
      ],
    }));
    // Special: 9,000 x 15/31 + 15,200 x 16/31 = 4,354.84 + 7,845.16 = 12,200.00
    expect(amt(s, 'special')).toBe('12200.00');
    expect(s.steps.join(' ')).toMatch(/revised on 16 October 2026/);
  });

  it('caps unpaid days at the divisor and flags a negative net', () => {
    const s = computeSalaryMonth(input({ days: days({ unpaidLeaveFull: 40 }) }));
    expect(s.days.paid).toBe('0');
    expect(s.totals.leaveDeduction).toBe('30000.00');
    expect(s.warnings.join(' ')).toMatch(/capped/);
  });

  it('is exact for awkward amounts (no floating point drift)', () => {
    const odd: BreakupLine[] = [{ key: 'basic', label: 'Basic', kind: 'earning', monthly: '12345.67' }, { key: 'special', label: 'Special', kind: 'earning', monthly: '0.33' }];
    const s = computeSalaryMonth(input({ policy: policy({ rounding: 'paise' }), segments: [{ from: '2026-10-01', to: '2026-10-31', calendarDays: 31, workingDays: 22, lines: odd }], days: days({ unpaidLeaveFull: 1 }) }));
    expect(s.totals.gross).toBe('12346.00');
    expect(amt(s, 'lwp')).toBe('398.26'); // 12,346 / 31 = 398.2580...
    expect(toMinor(s.totals.net) + toMinor(s.totals.deductions)).toBe(toMinor(s.totals.gross));
  });
});

describe('pay dates and categories', () => {
  it('pays permanent staff on the 7th and probation on the 15th of the next month', () => {
    expect(salaryPayDate('2026-11', DEFAULT_SALARY_POLICY, { category: 'permanent' }).date).toBe('2026-12-07');
    expect(salaryPayDate('2026-11', DEFAULT_SALARY_POLICY, { category: 'probation' }).date).toBe('2026-12-15');
    expect(salaryPayDate('2026-12', DEFAULT_SALARY_POLICY, { category: 'permanent' }).date).toBe('2027-01-07');
    expect(salaryPayDate('2027-01', DEFAULT_SALARY_POLICY, { category: 'permanent', payDay: 31 }).date).toBe('2027-02-28');
    const dept = { ...DEFAULT_SALARY_POLICY, payDates: { ...DEFAULT_SALARY_POLICY.payDates, departments: { '00000000-0000-4000-8000-000000000001': 10 } } };
    expect(salaryPayDate('2026-11', dept, { category: 'permanent', departmentId: '00000000-0000-4000-8000-000000000001' })).toEqual({ date: '2026-12-10', day: 10, source: 'department' });
  });
  it('reads the category from status and employment type', () => {
    expect(payCategoryOf({ status: 'probation', employment_type: 'full_time' })).toBe('probation');
    expect(payCategoryOf({ status: 'active', employment_type: 'full_time' })).toBe('permanent');
    expect(payCategoryOf({ status: 'active', employment_type: 'contract' })).toBe('contract');
    expect(payCategoryOf({ status: 'active', employment_type: 'intern' })).toBe('intern');
    expect(payCategoryOf({ status: 'probation' }, 'contract')).toBe('contract');
  });
});

describe('words, masks and policy checks', () => {
  it('writes amounts in Indian words', () => {
    expect(amountInWords(2640000n)).toBe('Twenty Six Thousand Four Hundred Only');
    expect(amountInWords(123456789n)).toBe('Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only');
    expect(amountInWords(1000000000n)).toBe('One Crore Only');
  });
  it('masks addresses', () => {
    expect(maskEmail('kunal.sharma@gmail.com')).toBe('k*****a@gmail.com');
  });
  it('accepts the default policy and refuses unknown bases', () => {
    expect(salaryPolicyInput.parse(DEFAULT_SALARY_POLICY)).toBeTruthy();
    expect(salaryPolicyError(DEFAULT_SALARY_POLICY, ['basic', 'hra', 'special'])).toBeNull();
    expect(salaryPolicyError({ ...DEFAULT_SALARY_POLICY, pf: { ...DEFAULT_SALARY_POLICY.pf, basis: ['da'] } }, ['basic'])).toMatch(/da is not a salary component/);
  });
});

describe('payslip email', () => {
  it('fills the template with the same figures as the statement', () => {
    const s = computeSalaryMonth(input());
    const out = renderPayslipEmail(DEFAULT_PAYSLIP_EMAIL, {
      companyName: 'Frequent Research Fieldwork Solutions Pvt. Ltd.', logoUrl: null, firstName: 'Kunal', fullName: 'Kunal Sharma', employeeCode: 'FRFS0080',
      designation: 'Sales Executive', department: 'Sales', payDate: '2026-11-07', statement: s, link: 'https://app.example/salary/payslips',
    });
    expect(out.subject).toBe('Your salary slip for October 2026 | Frequent Research Fieldwork Solutions Pvt. Ltd.');
    expect(out.html).toContain('₹26,400.00');
    expect(out.html).toContain('7 November 2026');
    expect(out.html).toContain('Twenty Six Thousand Four Hundred Only');
    expect(out.html).toContain('PF Employer Contribution');
    expect(out.text).toContain('Net pay for October 2026: ₹26,400.00');
    // Values are escaped.
    const evil = renderPayslipEmail(DEFAULT_PAYSLIP_EMAIL, { companyName: '<script>', logoUrl: null, firstName: 'A', fullName: 'A', employeeCode: 'X', designation: null, department: null, payDate: '2026-11-07', statement: s, link: null });
    expect(evil.html).not.toContain('<script>');
  });
});
