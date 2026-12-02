import type { PolicyAppraisalParameter, PolicyCategory, PolicyPriority, PolicySalaryArea, PolicySubject } from './hr-policies';

/**
 * Ready-to-use HR policy templates for Indian organisations (Part 2 and Part 3 of Kunal's spec, 1 December 2026).
 *
 * These are starting points the Super Workspace edits, never legal advice: no template is presented as compliant for
 * every organisation. Statutory templates name the law they relate to; what applies depends on the state, the type
 * of establishment, the number of employees and each employee's category and wages, so every template can be limited
 * to states and an establishment type, and figures that are notified by government (wage ceilings, contribution rates,
 * minimum wages) are written as "as notified" rather than hard-coded. Square brackets mark what the company decides.
 *
 * Legal context written into the references: India's four Labour Codes (Code on Wages, 2019; Industrial Relations
 * Code, 2020; Code on Social Security, 2020; Occupational Safety, Health and Working Conditions Code, 2020) came into
 * effect on 21 November 2025; central and state rules, notifications and transitional provisions also apply.
 */

export interface PolicyTemplate {
  key: string;
  title: string;
  category: PolicyCategory;
  subject: PolicySubject;
  description: string;
  legalReference: string | null;
  /** A legal obligation where it applies (not just a company preference). */
  statutory: boolean;
  recommended: PolicyPriority;
  /** Employee categories it is meant for. */
  appliesTo: string;
  /** Applicability differs by state or establishment and must be configured. */
  stateConfigurable: boolean;
  clauses: { title: string; body: string; mandatory?: boolean }[];
  salaryAreas?: PolicySalaryArea[];
  appraisalParameters?: PolicyAppraisalParameter[];
}

/** When SampCrew last updated the library text (not a legal review of any company's policies). */
export const POLICY_LIBRARY_UPDATED_ON = '2026-12-01';

export const POLICY_TEMPLATE_DISCLAIMER =
  'Templates are starting points, not legal advice. Applicability depends on your state, establishment type, workforce category and employee eligibility. Have your HR and legal advisers review each policy before you publish it.';

const W = 'Code on Wages, 2019 and applicable state rules';
const SS = 'Code on Social Security, 2020 and applicable schemes and notifications';
const OSH = 'Occupational Safety, Health and Working Conditions Code, 2020 and applicable state rules';
const IR = 'Industrial Relations Code, 2020 and applicable standing orders / state rules';
const ALL = 'All employees';

type T = Omit<PolicyTemplate, 'category' | 'statutory' | 'recommended' | 'appliesTo' | 'stateConfigurable' | 'legalReference'> & Partial<PolicyTemplate>;
const m = (t: T): PolicyTemplate => ({ category: 'monetary', statutory: false, recommended: 'mandatory', appliesTo: ALL, stateConfigurable: false, legalReference: null, ...t });
const n = (t: T): PolicyTemplate => ({ category: 'non_monetary', statutory: false, recommended: 'mandatory', appliesTo: ALL, stateConfigurable: false, legalReference: null, ...t });
const s = (t: T): PolicyTemplate => ({ category: 'statutory', statutory: true, recommended: 'mandatory', appliesTo: ALL, stateConfigurable: true, legalReference: null, ...t });

export const POLICY_TEMPLATES: readonly PolicyTemplate[] = [
  // ---------------------------------------------------------------------------------------------------------------
  // A. Monetary policies
  m({
    key: 'salary_structure', title: 'Salary Structure Policy', subject: 'salary', salaryAreas: ['structure'], legalReference: `${W} (definition of wages and the 50% remuneration rule)`, stateConfigurable: true,
    description: 'How pay is made up: basic salary, HRA, allowances, gross salary and cost to company (CTC).',
    clauses: [
      { title: 'Components of pay', body: 'Each employee\'s pay is made up of Basic salary, House Rent Allowance (HRA) and the allowances listed in their offer letter. Gross salary is the total of these; CTC also includes the employer\'s statutory contributions and benefits shown in the offer.' },
      { title: 'Wage definition', body: 'Components are classified as "wages" or excluded payments as defined in the Code on Wages. Where excluded components together exceed the limit set by law (currently one half of total remuneration), the excess is treated as wages for statutory purposes.' },
      { title: 'Pay grades and bands', body: 'Salaries are set within the pay band of the employee\'s grade [company sets bands]. Any exception needs written approval from [approver].' },
      { title: 'Salary confidentiality', body: 'An employee\'s salary details are shared only with the employee and people who need them for payroll, compliance and management decisions.', mandatory: false },
    ],
  }),
  m({
    key: 'salary_payment', title: 'Salary Payment Policy', subject: 'salary', salaryAreas: ['payment'], legalReference: `${W} (wage period, time limit for payment, wage slips)`, stateConfigurable: true,
    description: 'The monthly salary cycle, payment dates and salary slips.',
    clauses: [
      { title: 'Wage period', body: 'Salaries are paid monthly. A wage period never exceeds one month.' },
      { title: 'Payment date', body: 'Monthly salaries are paid on or before [day] of the following month and in any case within the time limit set by the Code on Wages (generally before the seventh day of the succeeding month).' },
      { title: 'Mode of payment', body: 'Salaries are paid by bank transfer to the employee\'s own account. Employees must keep their bank details up to date in SampCrew.' },
      { title: 'Salary slips', body: 'A salary slip is issued for every month, showing earnings, deductions and net pay, and is available in My Salary / Payslips.' },
      { title: 'Final wages on leaving', body: 'When employment ends, wages due are paid within the time limit set by law (generally within two working days of the last working day under the Code on Wages).' },
    ],
  }),
  m({
    key: 'attendance_salary', title: 'Attendance-Based Salary Policy', subject: 'attendance', salaryAreas: ['attendance_pay'], appraisalParameters: ['punctuality'],
    description: 'How paid days, unpaid days and authorised absence are counted for salary.',
    clauses: [
      { title: 'Paid days', body: 'Salary is paid for days worked, weekly offs, paid holidays and approved paid leave in the month.' },
      { title: 'Salary divisor', body: 'A day\'s salary is the monthly salary divided by [calendar days / 26 / 30] as set in Salary Management.' },
      { title: 'Unauthorised absence', body: 'Days of unauthorised absence are unpaid. Before any deduction the employee is told and may give a reason.' },
      { title: 'Attendance records', body: 'Salary uses the attendance recorded in SampCrew. Corrections must be requested before the payroll cut-off on [day].' },
    ],
  }),
  m({
    key: 'late_deduction', title: 'Late Arrival & Salary Deduction Policy', subject: 'attendance', salaryAreas: ['deductions', 'attendance_pay'], appraisalParameters: ['punctuality', 'discipline'], legalReference: `${W} (authorised deductions and their limits)`,
    description: 'Rules for late attendance and the only deductions that may follow.',
    clauses: [
      { title: 'Grace period', body: 'Arrival up to [10] minutes after the shift start is within the grace period. [N] late arrivals in a month are allowed.' },
      { title: 'Consequence of repeated late arrival', body: 'Beyond the allowance, [each late arrival / every 3 late arrivals] may be adjusted as [half a day of leave / half a day absent], only as allowed by law.' },
      { title: 'No arbitrary penalties', body: 'No fine or deduction is made except those allowed by law and this policy. Total deductions in a wage period never exceed the legal limit.' },
      { title: 'Right to explain', body: 'Before any adjustment, the employee can explain the late arrival (for example a transport disruption) through SampCrew Requests.' },
    ],
  }),
  m({
    key: 'lwp', title: 'Leave Without Pay Policy', subject: 'leave', salaryAreas: ['lwp', 'attendance_pay'],
    description: 'When unpaid leave is granted and how salary is calculated for it.',
    clauses: [
      { title: 'When LWP applies', body: 'Leave without pay applies when no paid leave balance is left, or for approved unpaid leave on request.' },
      { title: 'Calculation', body: 'Salary for LWP days is not paid, using the same day value as the Attendance-Based Salary Policy.' },
      { title: 'Approval', body: 'LWP needs the reporting manager\'s and HR\'s approval, except where the law gives the employee a right to the absence.' },
    ],
  }),
  m({
    key: 'overtime', title: 'Overtime Payment Policy', subject: 'salary', salaryAreas: ['overtime'], legalReference: `${OSH} and ${W} (overtime wages)`, stateConfigurable: true,
    description: 'Who is eligible, how overtime is approved, calculated and paid.',
    clauses: [
      { title: 'Eligibility', body: 'Overtime applies to employees covered by the overtime provisions of applicable law [and to these grades]. Others are compensated as set out in their terms.' },
      { title: 'Prior approval', body: 'Overtime must be approved in advance by the reporting manager in SampCrew, except in emergencies (approved afterwards).' },
      { title: 'Rate', body: 'Overtime is paid at not less than twice the ordinary rate of wages, or a higher rate if the state rules require it.' },
      { title: 'Limits', body: 'Overtime hours stay within the daily, weekly and quarterly limits set by the applicable law and state rules.' },
    ],
  }),
  m({
    key: 'pf', title: 'Provident Fund (PF) Policy', subject: 'statutory', statutory: true, salaryAreas: ['pf', 'deductions'], legalReference: `${SS} (Employees' Provident Fund scheme)`,
    description: 'Employee and employer PF contributions, eligibility and compliance.',
    clauses: [
      { title: 'Coverage', body: 'Employees are enrolled in the Employees\' Provident Fund as required for the establishment and the employee\'s wages. Voluntary enrolment above the wage ceiling is as per company choice and scheme rules.' },
      { title: 'Contribution', body: 'The usual contribution is 12% of PF wages by the employee and 12% by the employer, subject to the applicable wage ceiling, establishment and coverage rules. The company shows both on the salary slip.' },
      { title: 'Deposit and UAN', body: 'Contributions are deposited by the due date each month. Each employee receives and keeps their Universal Account Number (UAN).' },
      { title: 'Transfer and withdrawal', body: 'Transfers and withdrawals follow the scheme rules. HR helps employees with the forms.' },
    ],
  }),
  m({
    key: 'esi', title: 'Employee State Insurance (ESI) Policy', subject: 'statutory', statutory: true, salaryAreas: ['esi', 'deductions', 'benefits'], legalReference: `${SS} (Employees' State Insurance)`, stateConfigurable: true,
    description: 'ESI eligibility, contributions and benefits.',
    clauses: [
      { title: 'Eligibility', body: 'Employees whose wages are within the ESI wage ceiling, in establishments and areas where ESI applies, are covered. The ceiling and rates are taken from current notifications, not fixed in this policy.' },
      { title: 'Contributions', body: 'Employee and employer contributions are deducted and paid at the notified rates and shown on the salary slip.' },
      { title: 'Benefits', body: 'Covered employees and their dependants can use ESI medical, sickness, maternity, disablement and dependants\' benefits as per the scheme.' },
    ],
  }),
  m({
    key: 'gratuity', title: 'Gratuity Policy', subject: 'statutory', statutory: true, salaryAreas: ['gratuity', 'settlement'], legalReference: `${SS} (Chapter on gratuity)`,
    description: 'Eligibility for gratuity, how it is calculated and paid.',
    clauses: [
      { title: 'Eligibility', body: 'Gratuity is paid on leaving after the continuous service required by law (generally five years; shorter periods apply to fixed-term employees and in cases of death or disablement as provided by law).' },
      { title: 'Calculation', body: 'Gratuity is 15 days\' wages for every completed year of service (or part over six months), using the last drawn wages as defined by law, up to the notified maximum.' },
      { title: 'Payment', body: 'Gratuity is paid within the time limit set by law after it becomes payable. Nominations are recorded in SampCrew.' },
    ],
  }),
  m({
    key: 'bonus', title: 'Statutory Bonus Policy', subject: 'statutory', statutory: true, salaryAreas: ['bonus'], legalReference: `${W} (payment of bonus)`,
    description: 'Eligibility, minimum and maximum bonus and when it is paid.',
    clauses: [
      { title: 'Eligibility', body: 'Employees whose wages are within the notified wage ceiling and who worked the minimum number of days required in the accounting year are eligible.' },
      { title: 'Rate', body: 'The bonus is at least the minimum (8.33% of applicable wages) and at most the maximum (20%) set by law, depending on the allocable surplus.' },
      { title: 'Payment', body: 'Bonus is paid within the time allowed after the end of the accounting year. Disqualifications are only those set by law.' },
    ],
  }),
  m({
    key: 'performance_incentive', title: 'Performance Incentive Policy', subject: 'performance', recommended: 'optional', salaryAreas: ['incentives'], appraisalParameters: ['productivity'],
    description: 'Monthly, quarterly and annual incentives and how they are earned.',
    clauses: [
      { title: 'Incentive plans', body: 'Incentive plans for each role are published in writing at the start of the period, with targets and payout tables.' },
      { title: 'Measurement', body: 'Achievement is measured from the records named in the plan. Disputes are raised within [15] days of the result.' },
      { title: 'Payment', body: 'Incentives are paid with the salary of [the month after the period] and are subject to tax.' },
      { title: 'Discretion and changes', body: 'The company may revise a plan for future periods with notice; earned incentives are not taken back except for proven misreporting.' },
    ],
  }),
  m({
    key: 'sales_commission', title: 'Sales Commission Policy', subject: 'performance', recommended: 'optional', appliesTo: 'Sales roles', salaryAreas: ['incentives'], appraisalParameters: ['productivity'],
    description: 'Commission slabs, targets and when commission is payable.',
    clauses: [
      { title: 'Slabs', body: 'Commission is paid as per the slab table for the role [company sets slabs].' },
      { title: 'When earned', body: 'Commission is earned when the order is [booked / invoiced / paid] and the customer has not cancelled within [N] days.' },
      { title: 'Clawback', body: 'Commission on orders later cancelled or found invalid is adjusted only from future commission, within the deduction limits of law.' },
    ],
  }),
  m({
    key: 'appraisal_increment', title: 'Annual Appraisal & Increment Policy', subject: 'performance', salaryAreas: ['increments'], appraisalParameters: ['productivity'],
    description: 'Salary revision, performance rating and increments.',
    clauses: [
      { title: 'Appraisal cycle', body: 'Appraisals run once a year in [month], through SampCrew Appraisals: self review, manager review and HR review.' },
      { title: 'Basis of rating', body: 'Ratings are based on documented goals, conduct and performance during the period. Acknowledging HR policies is never itself a basis for a rating.' },
      { title: 'Increments', body: 'Increments follow the rating guidelines and budget approved for the year and take effect from [date]. Revisions are recorded as salary revisions.' },
      { title: 'Employee response', body: 'Employees can comment on their appraisal and ask HR to review it within [15] days of publication.' },
    ],
  }),
  m({
    key: 'reimbursement', title: 'Reimbursement Policy', subject: 'travel', salaryAreas: ['reimbursements'],
    description: 'Approved business expenses and the bills needed to claim them.',
    clauses: [
      { title: 'Eligible expenses', body: 'Reasonable expenses incurred for company work and approved in advance are reimbursed, within the limits for the employee\'s grade.' },
      { title: 'Claims and bills', body: 'Claims are submitted in SampCrew Expenses within [30] days with original bills or valid digital receipts.' },
      { title: 'Payment', body: 'Approved claims are paid with the next salary or by separate transfer.' },
      { title: 'False claims', body: 'Submitting a false or inflated claim is misconduct under the Disciplinary Action Policy.' },
    ],
  }),
  m({
    key: 'travel_allowance', title: 'Travel Allowance Policy', subject: 'travel', salaryAreas: ['reimbursements'],
    description: 'Local conveyance, domestic and international travel.',
    clauses: [
      { title: 'Local conveyance', body: 'Official local travel is reimbursed at [rate per km / actuals] for approved trips.' },
      { title: 'Domestic travel', body: 'Travel class, hotel and daily allowance by grade are as per the travel table [company sets].' },
      { title: 'International travel', body: 'International travel needs prior approval from [approver]; per diem is paid in the destination currency as per the table.' },
    ],
  }),
  m({
    key: 'medical_benefits', title: 'Medical Benefits Policy', subject: 'benefits', recommended: 'optional', salaryAreas: ['benefits'],
    description: 'Medical insurance and other healthcare benefits.',
    clauses: [
      { title: 'Group health insurance', body: 'Employees [and dependants] are covered under the group health insurance for sum insured [amount] from the date of joining.' },
      { title: 'ESI-covered employees', body: 'Employees covered under ESI receive ESI medical benefits; company insurance is in addition where the company decides.' },
      { title: 'Claims', body: 'Cashless and reimbursement claims follow the insurer\'s process. HR helps with claims.' },
    ],
  }),
  m({
    key: 'leave_encashment', title: 'Leave Encashment Policy', subject: 'leave', salaryAreas: ['encashment'], legalReference: `${OSH} (annual leave with wages) and applicable state Shops & Establishments rules`, stateConfigurable: true,
    description: 'Which leave can be encashed and how the amount is calculated.',
    clauses: [
      { title: 'Encashable leave', body: 'Earned / privilege leave can be encashed [at year end above N days / on leaving], as required or allowed by applicable law.' },
      { title: 'Calculation', body: 'Encashment is paid at [basic + DA / gross] per day for the number of encashable days.' },
      { title: 'Taxation', body: 'Encashment is taxed as per income tax rules; exemptions apply only where the law allows.' },
    ],
  }),
  m({
    key: 'advance_loan', title: 'Advance Salary & Employee Loan Policy', subject: 'salary', recommended: 'optional', salaryAreas: ['advances', 'deductions'], legalReference: `${W} (deductions for recovery of advances and loans)`,
    description: 'Salary advances, loans and how they are recovered.',
    clauses: [
      { title: 'Eligibility', body: 'Confirmed employees may request an advance of up to [one month\'s net salary] for genuine needs.' },
      { title: 'Recovery', body: 'Advances and loans are recovered in agreed instalments from salary, within the legal limits on deductions, as agreed in writing.' },
      { title: 'On leaving', body: 'Any balance outstanding on leaving is recovered from the final settlement as agreed and as allowed by law.' },
    ],
  }),
  m({
    key: 'notice_fnf', title: 'Notice Period & Full and Final Settlement Policy', subject: 'exit', salaryAreas: ['settlement', 'deductions'], legalReference: `${W} (final wages) and ${IR}`,
    description: 'Notice pay, recoveries and how final settlement is calculated.',
    clauses: [
      { title: 'Notice period', body: 'The notice period is [30 / 60 / 90] days as per the appointment letter. The company may relieve early by waiving or paying in lieu of notice.' },
      { title: 'Notice pay', body: 'If the notice period is not served, notice pay may be recovered only as agreed in the employment terms and as allowed by law.' },
      { title: 'Settlement contents', body: 'The settlement includes salary to the last day, leave encashment, bonus and gratuity where due, less agreed recoveries.' },
      { title: 'Timeline', body: 'Wages due on leaving are paid within the time limit of law; other settlement items follow their statutory timelines.' },
    ],
  }),
  m({
    key: 'retention_allowance', title: 'Retention & Special Allowance Policy', subject: 'salary', recommended: 'optional', salaryAreas: ['structure', 'incentives'],
    description: 'Retention benefits and other additional compensation.',
    clauses: [
      { title: 'Retention bonus', body: 'A retention bonus may be offered in writing for staying until a stated date; it is paid on that date if the employee is still employed.' },
      { title: 'Special allowances', body: 'Special allowances (for example shift or location allowances) are paid as per the published table.' },
    ],
  }),
  m({
    key: 'holiday_pay', title: 'Holiday & Weekly Off Payment Policy', subject: 'attendance', salaryAreas: ['overtime', 'attendance_pay'], stateConfigurable: true, legalReference: 'Applicable state Shops & Establishments / Factories rules and the National and Festival Holidays Acts of the state',
    description: 'Pay for working on holidays or weekly offs.',
    clauses: [
      { title: 'Working on a holiday', body: 'An employee asked to work on a paid holiday gets [double pay / a compensatory off], or what state rules require.' },
      { title: 'Working on a weekly off', body: 'Work on a weekly off is compensated with a substituted rest day within the period required by law [and overtime where applicable].' },
    ],
  }),
  m({
    key: 'maternity', title: 'Maternity Benefit Policy', subject: 'leave', statutory: true, salaryAreas: ['benefits', 'attendance_pay'], legalReference: `${SS} (maternity benefit)`, appliesTo: 'Eligible women employees',
    description: 'Maternity benefits and the protections that come with them.',
    clauses: [
      { title: 'Entitlement', body: 'Eligible women employees receive paid maternity leave of the duration set by law (generally up to 26 weeks; different durations apply for a third child, adoption and commissioning mothers).' },
      { title: 'Protection', body: 'No employee is dismissed or disadvantaged because of pregnancy or maternity leave.' },
      { title: 'Creche and nursing breaks', body: 'Creche facility and nursing breaks are provided where the law requires them for the establishment.' },
      { title: 'Work from home', body: 'Where the nature of work allows, work from home after maternity leave may be agreed.', mandatory: false },
    ],
  }),
  m({
    key: 'paternity_parental', title: 'Paternity & Parental Leave Policy', subject: 'leave', recommended: 'optional', salaryAreas: ['attendance_pay'],
    description: 'Company-provided leave for new parents.',
    clauses: [
      { title: 'Paternity leave', body: 'Employees become eligible for [N] days of paid paternity leave, to be used within [N] months of the birth.' },
      { title: 'Adoption leave', body: 'Employees adopting a child get [N] days of paid leave.' },
    ],
  }),
  m({
    key: 'relocation', title: 'Relocation Allowance Policy', subject: 'travel', recommended: 'optional', salaryAreas: ['reimbursements'],
    description: 'Transfer and relocation expenses.',
    clauses: [
      { title: 'Covered costs', body: 'For a company-requested transfer, travel for the family, movement of household goods and [N] days of temporary stay are covered.' },
      { title: 'Repayment', body: 'If the employee leaves within [12] months of relocating, the company may recover relocation costs as agreed in writing.' },
    ],
  }),

  // ---------------------------------------------------------------------------------------------------------------
  // B. Non-monetary policies
  n({
    key: 'code_of_conduct', title: 'Employee Code of Conduct', subject: 'conduct', appraisalParameters: ['professional_behaviour', 'professionalism'],
    description: 'Professional conduct and ethical responsibilities.',
    clauses: [
      { title: 'Integrity', body: 'Act honestly and fairly with colleagues, clients, vendors and the public.' },
      { title: 'Respect', body: 'Treat everyone with dignity. Abuse, intimidation and discrimination are not allowed.' },
      { title: 'Compliance', body: 'Follow the law and company policies. Report anything that appears unlawful or unsafe.' },
      { title: 'Company property', body: 'Use company property and information only for company purposes and protect it from loss or misuse.' },
    ],
  }),
  n({
    key: 'attendance_punctuality', title: 'Attendance & Punctuality Policy', subject: 'attendance', appraisalParameters: ['punctuality'],
    description: 'Check-in, check-out, grace period and attendance rules.',
    clauses: [
      { title: 'Office reporting time', body: 'Employees report at the start time of their shift as shown in SampCrew.' },
      { title: 'Grace period', body: 'A grace period of [10] minutes applies, [N] times in a month.' },
      { title: 'Late arrival procedure', body: 'If you will be late, tell your reporting manager before the shift starts and record a late-coming request in SampCrew.' },
      { title: 'Half-day rules', body: 'Working less than [4] hours, or arriving more than [2] hours late, is marked a half day unless approved otherwise.' },
      { title: 'Unauthorised absence', body: 'Absence without approval or information for [3] consecutive days may be treated under the Disciplinary Action Policy.' },
      { title: 'Work-from-home attendance', body: 'On approved work-from-home days, check in and out in SampCrew and stay reachable during working hours.' },
      { title: 'Attendance correction requests', body: 'Missed punches are corrected through a request in SampCrew within [3] working days.' },
    ],
  }),
  n({
    key: 'working_hours', title: 'Working Hours Policy', subject: 'attendance', legalReference: `${OSH} (hours of work, rest intervals, weekly holiday)`, stateConfigurable: true,
    description: 'Office hours, shifts and work schedules.',
    clauses: [
      { title: 'Working hours', body: 'Normal working hours are [9] hours a day including a [1] hour break, within the daily and weekly limits of applicable law.' },
      { title: 'Shifts', body: 'Shift schedules are published in SampCrew at least [7] days ahead.' },
      { title: 'Rest and weekly off', body: 'Every employee gets the rest intervals and weekly holiday required by law.' },
    ],
  }),
  n({ key: 'wfh', title: 'Work From Home Policy', subject: 'attendance', recommended: 'optional', appraisalParameters: ['discipline'], description: 'Eligibility for work from home, permissions and availability.', clauses: [
    { title: 'Eligibility', body: 'Roles that can be done remotely may work from home with the manager\'s approval through a SampCrew request.' },
    { title: 'Availability', body: 'Be reachable on company channels during working hours and attend scheduled meetings.' },
    { title: 'Security', body: 'Follow the Remote Work Security Policy when working outside the office.' },
  ] }),
  n({ key: 'hybrid', title: 'Hybrid Working Policy', subject: 'attendance', recommended: 'optional', description: 'Office and home working arrangements.', clauses: [
    { title: 'Office days', body: 'Hybrid employees work from the office on [N] days a week as agreed with the team.' },
    { title: 'Recording location', body: 'Record each day\'s work mode (office or home) in SampCrew attendance.' },
  ] }),
  n({ key: 'leave_management', title: 'Leave Management Policy', subject: 'leave', legalReference: `${OSH} (annual leave with wages) and applicable state rules`, stateConfigurable: true, description: 'How leave is applied for, approved and reported.', clauses: [
    { title: 'Leave types', body: 'Leave types and yearly quantities are those shown in SampCrew Leave Management for your workspace.' },
    { title: 'Applying for leave', body: 'Apply in SampCrew [N] days in advance for planned leave; inform your manager the same day for unplanned leave.' },
    { title: 'Approval', body: 'Leave is approved by the reporting manager and/or HR as set for the leave type.' },
  ] }),
  n({ key: 'workplace_behaviour', title: 'Workplace Behaviour Policy', subject: 'conduct', appraisalParameters: ['professional_behaviour'], description: 'Respectful conduct and professional relationships.', clauses: [
    { title: 'Respectful language', body: 'Use courteous language in person, on calls and in writing.' },
    { title: 'Shared spaces', body: 'Keep shared spaces tidy and respect colleagues\' focus time.' },
    { title: 'Personal relationships', body: 'Disclose a close personal relationship with someone in your reporting line to HR so conflicts can be managed.', mandatory: false },
  ] }),
  n({ key: 'anti_harassment', title: 'Anti-Harassment Policy', subject: 'conduct', appraisalParameters: ['professional_behaviour'], description: 'Preventing and reporting harassment of any kind.', clauses: [
    { title: 'Zero tolerance', body: 'Harassment, bullying and intimidation of any kind are prohibited, by anyone, towards anyone.' },
    { title: 'Reporting', body: 'Report harassment to your manager, HR or through the Whistleblower or Grievance channels. Reports are handled confidentially.' },
    { title: 'No retaliation', body: 'No one is penalised for reporting in good faith.' },
  ] }),
  n({
    key: 'posh', title: 'POSH Policy (Prevention of Sexual Harassment)', subject: 'conduct', statutory: true, stateConfigurable: true, legalReference: 'Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 and Rules',
    description: 'Prevention of sexual harassment, the Internal Committee and complaint procedures.',
    clauses: [
      { title: 'Prohibited conduct', body: 'Sexual harassment as defined in the POSH Act is prohibited at the workplace, including on business travel, client sites and online.' },
      { title: 'Internal Committee', body: 'An Internal Committee is constituted as required for workplaces with 10 or more employees, with the composition set by law. Members: [names and contacts].' },
      { title: 'Complaints', body: 'A complaint can be made in writing to the Internal Committee within the time limit set by law. Inquiries follow the prescribed procedure and timelines.' },
      { title: 'Confidentiality', body: 'The identity of the complainant, respondent and witnesses and the proceedings are kept confidential as required by law.' },
      { title: 'Awareness', body: 'Employees complete POSH awareness training [yearly]. The company files the annual report required by law.' },
    ],
  }),
  n({ key: 'confidentiality', title: 'Confidentiality Policy', subject: 'security', appraisalParameters: ['data_security'], description: 'Protecting company and client information.', clauses: [
    { title: 'Confidential information', body: 'Business plans, client data, pricing, code, designs and employee data are confidential.' },
    { title: 'Use and disclosure', body: 'Use confidential information only for your work and do not share it outside the company without authorisation.' },
    { title: 'After leaving', body: 'The duty of confidentiality continues after employment ends.' },
  ] }),
  n({ key: 'data_protection', title: 'Data Protection Policy', subject: 'security', appraisalParameters: ['data_security'], legalReference: 'Digital Personal Data Protection Act, 2023 and Rules, where applicable', description: 'Handling employee and customer personal data.', clauses: [
    { title: 'Purpose limitation', body: 'Collect and use personal data only for the purpose it was collected for and only as much as needed.' },
    { title: 'Access', body: 'Access personal data only when your role needs it. Do not download or forward it without a business need.' },
    { title: 'Breaches', body: 'Report any suspected data breach to [IT/security contact] immediately.' },
  ] }),
  n({ key: 'information_security', title: 'Information Security Policy', subject: 'security', appraisalParameters: ['data_security'], description: 'Passwords, devices, access and cybersecurity.', clauses: [
    { title: 'Passwords and two-step sign-in', body: 'Use strong, unique passwords and two-step verification. Never share credentials.' },
    { title: 'Devices', body: 'Lock devices when away, keep them updated and use company-approved security software.' },
    { title: 'Phishing', body: 'Do not open suspicious links or attachments. Report them to IT.' },
  ] }),
  n({ key: 'it_assets', title: 'IT & Asset Usage Policy', subject: 'it', appraisalParameters: ['professionalism'], description: 'Company laptops, phones and other assets.', clauses: [
    { title: 'Issue and care', body: 'Assets issued to you are recorded in SampCrew Assets. Take reasonable care of them.' },
    { title: 'Permitted use', body: 'Use company assets mainly for work. Do not install unlicensed software.' },
    { title: 'Loss or damage', body: 'Report loss or damage immediately. Recovery for negligent loss is only as agreed and as allowed by law.' },
  ] }),
  n({ key: 'internet_email', title: 'Internet & Email Usage Policy', subject: 'it', description: 'Professional use of the internet and email.', clauses: [
    { title: 'Professional use', body: 'Company email is for business. Personal use should be limited and appropriate.' },
    { title: 'Monitoring', body: 'Company systems may be monitored for security, as explained in the privacy notice.' },
  ] }),
  n({ key: 'social_media', title: 'Social Media Policy', subject: 'communication', recommended: 'optional', appraisalParameters: ['professionalism'], description: 'How employees represent the organisation online.', clauses: [
    { title: 'Speaking for the company', body: 'Only authorised people speak for the company on social media.' },
    { title: 'Confidential information', body: 'Never post confidential information, client names or internal matters.' },
    { title: 'Personal views', body: 'Make clear that personal posts are your own views.' },
  ] }),
  n({ key: 'communication', title: 'Communication Policy', subject: 'communication', appraisalParameters: ['communication'], description: 'Internal and external communication standards.', clauses: [
    { title: 'Channels', body: 'Use SampCrew Chat and company email for work communication. Decisions are confirmed in writing.' },
    { title: 'Response times', body: 'Reply to colleagues within [one working day] and to clients within [the agreed time].' },
    { title: 'Tone', body: 'Communicate clearly, respectfully and professionally.' },
  ] }),
  n({ key: 'reporting', title: 'Reporting & Documentation Policy', subject: 'performance', appraisalParameters: ['reporting'], description: 'Daily, weekly and monthly reporting.', clauses: [
    { title: 'Reports due', body: 'Submit the daily / weekly / monthly reports set for your role by their due times.' },
    { title: 'Accuracy', body: 'Reports must be accurate and complete. Correct mistakes as soon as you notice them.' },
  ] }),
  n({ key: 'performance_management', title: 'Performance Management Policy', subject: 'performance', appraisalParameters: ['productivity'], description: 'Targets, KPIs and performance standards.', clauses: [
    { title: 'Goals', body: 'Goals and KPIs are agreed with your manager in SampCrew Goals at the start of each period.' },
    { title: 'Check-ins', body: 'Managers hold regular check-ins and record feedback.' },
    { title: 'Improvement plans', body: 'Where performance falls short, a written improvement plan with support and a fair time to improve is agreed first.' },
  ] }),
  n({ key: 'appraisal_evaluation', title: 'Appraisal & Evaluation Policy', subject: 'performance', appraisalParameters: ['productivity', 'professional_behaviour'], description: 'Evaluation criteria and review processes.', clauses: [
    { title: 'Criteria', body: 'Evaluations use the published appraisal form: goals, competencies and documented conduct.' },
    { title: 'Evidence-based', body: 'Ratings must be supported by observed conduct and evidence. Acknowledging a policy is never evidence of good or poor performance.' },
    { title: 'Right to respond', body: 'Employees can comment on every observation and their final appraisal.' },
  ] }),
  n({ key: 'disciplinary', title: 'Disciplinary Action Policy', subject: 'conduct', appraisalParameters: ['discipline'], legalReference: `${IR} (standing orders, where applicable)`, stateConfigurable: true, description: 'Investigation, warnings and disciplinary procedures.', clauses: [
    { title: 'Fair process', body: 'Before any action, the employee is told the allegation in writing and given a fair chance to respond.' },
    { title: 'Investigation', body: 'Serious matters are investigated by someone not involved, and findings are recorded.' },
    { title: 'Actions', body: 'Actions are proportionate: counselling, written warning, final warning, suspension or termination, as allowed by law and standing orders.' },
    { title: 'Appeal', body: 'The employee may appeal to [appeal authority] within [7] days.' },
  ] }),
  n({ key: 'conflict_of_interest', title: 'Conflict of Interest Policy', subject: 'conduct', appraisalParameters: ['professionalism'], description: 'Personal interests and business responsibilities.', clauses: [
    { title: 'Disclosure', body: 'Disclose any personal, financial or family interest that could affect your work decisions.' },
    { title: 'Outside work', body: 'Outside employment or business needs written approval if it competes with or affects your work.' },
  ] }),
  n({ key: 'anti_bribery', title: 'Anti-Bribery & Anti-Corruption Policy', subject: 'conduct', appraisalParameters: ['professionalism'], legalReference: 'Prevention of Corruption Act, 1988 (as amended)', description: 'Ethical business practices.', clauses: [
    { title: 'No bribes', body: 'Never offer, give, ask for or accept a bribe or improper payment, directly or through others.' },
    { title: 'Gifts', body: 'Gifts and hospitality above [amount] are declared to HR and refused if they could influence a decision.' },
  ] }),
  n({ key: 'whistleblower', title: 'Whistleblower Policy', subject: 'conduct', description: 'Reporting misconduct and protecting those who report.', clauses: [
    { title: 'What to report', body: 'Report fraud, corruption, harassment, safety risks or other serious misconduct.' },
    { title: 'How to report', body: 'Report to [ethics contact / email], anonymously if you prefer.' },
    { title: 'Protection', body: 'Good-faith reporters are protected from retaliation; their identity is kept confidential.' },
  ] }),
  n({ key: 'grievance', title: 'Employee Grievance Policy', subject: 'conduct', legalReference: `${IR} (Grievance Redressal Committee, where applicable)`, stateConfigurable: true, description: 'Complaints and how they are resolved.', clauses: [
    { title: 'Raising a grievance', body: 'Raise a grievance with your manager, HR or through SampCrew Help & Support.' },
    { title: 'Committee', body: 'Where the law requires a Grievance Redressal Committee, it is constituted and works within the prescribed timelines.' },
    { title: 'Timelines', body: 'Grievances are acknowledged within [2] working days and resolved within [the time set by law or 30 days].' },
  ] }),
  n({ key: 'team_collaboration', title: 'Team Collaboration Policy', subject: 'conduct', appraisalParameters: ['teamwork'], description: 'Teamwork and cross-department coordination.', clauses: [
    { title: 'Shared goals', body: 'Support colleagues and other departments to meet shared goals.' },
    { title: 'Hand-offs', body: 'Hand over work clearly with status, open points and files.' },
  ] }),
  n({ key: 'client_communication', title: 'Client Communication Policy', subject: 'communication', appraisalParameters: ['communication', 'professionalism'], description: 'Client handling and professional etiquette.', clauses: [
    { title: 'Professional etiquette', body: 'Be courteous, accurate and timely with clients.' },
    { title: 'Commitments', body: 'Only commit to what is approved. Escalate client complaints to [manager] the same day.' },
  ] }),
  n({ key: 'vendor_management', title: 'Vendor Management Policy', subject: 'conduct', recommended: 'optional', appliesTo: 'Employees who deal with vendors', description: 'Vendor selection and professional conduct.', clauses: [
    { title: 'Fair selection', body: 'Vendors are selected on merit through the approved process.' },
    { title: 'Conduct', body: 'Do not accept favours from vendors. Declare any relationship with a vendor.' },
  ] }),
  n({ key: 'training_learning', title: 'Training & Learning Policy', subject: 'learning', appraisalParameters: ['productivity'], description: 'Mandatory training and employee development.', clauses: [
    { title: 'Mandatory training', body: 'Complete the mandatory courses assigned in SampCrew Learning by their due dates.' },
    { title: 'Development', body: 'Employees can request courses and certifications that support their role.', mandatory: false },
  ] }),
  n({ key: 'health_safety', title: 'Health & Workplace Safety Policy', subject: 'safety', statutory: true, stateConfigurable: true, appraisalParameters: ['safety'], legalReference: OSH, description: 'Workplace safety and emergency procedures.', clauses: [
    { title: 'Safe workplace', body: 'The company provides a safe workplace and the safety measures required by law for the establishment.' },
    { title: 'Your duties', body: 'Follow safety instructions, use protective equipment where required and report hazards and accidents immediately.' },
    { title: 'Emergencies', body: 'Know the emergency exits and assembly points. Take part in drills.' },
  ] }),
  n({ key: 'cleanliness', title: 'Office Cleanliness Policy', subject: 'safety', recommended: 'optional', description: 'Workplace hygiene and shared facilities.', clauses: [
    { title: 'Clean desk', body: 'Keep your desk and shared areas clean and clear documents at the end of the day.' },
  ] }),
  n({ key: 'smoking_substance', title: 'Smoking & Substance Use Policy', subject: 'safety', appraisalParameters: ['safety', 'discipline'], legalReference: 'Cigarettes and Other Tobacco Products Act, 2003 (smoking in public places)', description: 'Workplace restrictions and safety.', clauses: [
    { title: 'Smoking', body: 'Smoking is allowed only in designated areas, where provided.' },
    { title: 'Alcohol and drugs', body: 'Working under the influence of alcohol or drugs is prohibited.' },
  ] }),
  n({ key: 'mobile_phone', title: 'Mobile Phone Usage Policy', subject: 'it', recommended: 'optional', description: 'Appropriate phone use during working hours.', clauses: [
    { title: 'During work', body: 'Keep personal calls short and phones silent in meetings and on the floor.' },
    { title: 'Restricted areas', body: 'Phones and cameras are not allowed in [restricted areas].' },
  ] }),
  n({ key: 'ai_tools', title: 'AI Tools Usage Policy', subject: 'security', appraisalParameters: ['data_security'], description: 'Permitted AI tools, confidentiality and checking AI output.', clauses: [
    { title: 'Approved tools', body: 'Use only AI tools approved by the company for work.' },
    { title: 'Confidential data', body: 'Do not enter confidential, client or personal data into AI tools unless the tool is approved for it.' },
    { title: 'Verify output', body: 'Check AI output for accuracy before using it. You remain responsible for your work.' },
  ] }),
  n({ key: 'remote_security', title: 'Remote Work Security Policy', subject: 'security', appraisalParameters: ['data_security'], description: 'Secure access and handling of company information away from the office.', clauses: [
    { title: 'Secure connection', body: 'Use the company VPN or approved secure connections. Avoid public Wi-Fi for company work.' },
    { title: 'Screen privacy', body: 'Keep screens and calls private from others at home or in public.' },
  ] }),
  n({ key: 'exit_handover', title: 'Employee Exit & Handover Policy', subject: 'exit', description: 'Resignation, knowledge transfer and asset return.', clauses: [
    { title: 'Resignation', body: 'Resign in writing (in SampCrew) and serve the notice period in your terms.' },
    { title: 'Handover', body: 'Hand over work, files and knowledge to the person your manager names.' },
    { title: 'Asset return', body: 'Return all company assets and access cards on or before the last working day.' },
  ] }),
  n({ key: 'conflict_resolution', title: 'Conflict Resolution Policy', subject: 'conduct', appraisalParameters: ['teamwork'], description: 'Professional disagreement and escalation.', clauses: [
    { title: 'Talk first', body: 'Try to resolve disagreements directly and respectfully.' },
    { title: 'Escalation', body: 'If unresolved, escalate to your manager, then HR.' },
  ] }),
  n({ key: 'ip', title: 'Intellectual Property Policy', subject: 'security', appraisalParameters: ['data_security'], description: 'Ownership and protection of company work.', clauses: [
    { title: 'Ownership', body: 'Work created in the course of employment belongs to the company, as set out in the employment terms.' },
    { title: 'Third-party material', body: 'Respect copyrights and licences of others.' },
  ] }),
  n({ key: 'equal_opportunity', title: 'Equal Opportunity & Non-Discrimination Policy', subject: 'conduct', statutory: true, stateConfigurable: true, legalReference: `${W} (no gender discrimination in wages and recruitment), Rights of Persons with Disabilities Act, 2016, Transgender Persons (Protection of Rights) Act, 2019`, description: 'Fair and respectful treatment at work.', clauses: [
    { title: 'Equal treatment', body: 'Decisions on hiring, pay, promotion and other conditions are made on merit, without discrimination on grounds prohibited by law.' },
    { title: 'Equal pay', body: 'There is no discrimination on the ground of gender in wages for the same or similar work.' },
    { title: 'Reasonable accommodation', body: 'The company provides reasonable accommodation to employees with disabilities as required by law.' },
  ] }),
  n({ key: 'anti_retaliation', title: 'Anti-Retaliation Policy', subject: 'conduct', description: 'Protection against retaliation for reporting concerns.', clauses: [
    { title: 'No retaliation', body: 'No one is punished, demoted or treated badly for raising a concern or taking part in an inquiry in good faith.' },
    { title: 'Reporting retaliation', body: 'Report retaliation to HR or the ethics contact; it is treated as misconduct.' },
  ] }),
  n({ key: 'training_attendance', title: 'Employee Training Attendance Policy', subject: 'learning', appraisalParameters: ['discipline'], description: 'Taking part in and completing assigned learning.', clauses: [
    { title: 'Attendance', body: 'Attend assigned training sessions in full and on time.' },
    { title: 'Completion', body: 'Complete assessments and course work by the due date shown in SampCrew Learning.' },
  ] }),

  // ---------------------------------------------------------------------------------------------------------------
  // Important statutory policies (the parts not covered above)
  s({ key: 'minimum_wages', title: 'Minimum Wages Compliance Policy', subject: 'salary', salaryAreas: ['structure'], legalReference: `${W} (minimum wages and the floor wage)`, description: 'Paying at least the applicable notified minimum wage.', clauses: [
    { title: 'Minimum wage', body: 'Every employee is paid at least the minimum wage notified for their state, skill category and area, as revised from time to time.' },
    { title: 'Revisions', body: 'When minimum wages are revised, payroll is updated from the effective date. SampCrew flags salary review for the affected employees; pay is changed only after authorisation.' },
  ] }),
  s({ key: 'wage_records', title: 'Wage Records & Registers Policy', subject: 'statutory', salaryAreas: ['payment'], legalReference: `${W} and ${SS} (registers, records and returns)`, description: 'Keeping wage slips, registers and statutory records.', clauses: [
    { title: 'Registers', body: 'Registers of employees, wages, deductions, overtime and attendance are kept in the form required, electronically where allowed.' },
    { title: 'Retention', body: 'Records are kept for the period required by law and produced to inspectors on request.' },
  ] }),
  s({ key: 'working_hours_overtime_compliance', title: 'Working Hours, Rest Day & Overtime Compliance', subject: 'attendance', legalReference: OSH, appraisalParameters: ['punctuality'], description: 'Applicable working-hour, rest-day and overtime provisions.', clauses: [
    { title: 'Daily and weekly limits', body: 'Work schedules stay within the daily and weekly hours of work set by applicable law and state rules.' },
    { title: 'Rest day', body: 'Every employee gets a weekly rest day, or a substituted day as the law allows.' },
    { title: 'Women at night', body: 'Women employees work night shifts only with their consent and the safeguards required by law.' },
  ] }),
  s({ key: 'social_security_compliance', title: 'Social Security Compliance Policy', subject: 'statutory', salaryAreas: ['pf', 'esi', 'gratuity'], legalReference: SS, description: 'PF, ESI, gratuity and other statutory coverage.', clauses: [
    { title: 'Coverage review', body: 'HR reviews, at least [quarterly], which employees and contract workers must be covered under PF, ESI and other schemes.' },
    { title: 'Gig and platform workers', body: 'Contributions for gig and platform workers are made where the company is notified as liable.', mandatory: false },
  ] }),
];

export const policyTemplate = (key: string) => POLICY_TEMPLATES.find((t) => t.key === key);
