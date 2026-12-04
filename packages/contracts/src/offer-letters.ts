import { z } from 'zod';
import { COMPENSATION_KINDS, type CompensationKind, CURRENCY_SYMBOL, formatMoney, INVITE_DELIVERY } from './add-employee';
import { amountInWords } from './salary';

/**
 * Offer letters (3 December 2026, Kunal, item 13): when HR adds a single employee they can make the company's offer
 * letter from a template, change the employee's details in it (name, date of joining, CTC, today's date ...), save it as
 * a draft to finish later, and download it as PDF or Word.
 *
 * A template is plain text with {{placeholders}}. A letter keeps its own copy of the text (so HR can reword one letter
 * without touching the template) and the values typed for it; the placeholders are filled in when it is shown or
 * downloaded, so changing a value always changes the letter.
 *
 * 4 December 2026 (Kunal): the letter must look exactly like the company's own: a template keeps its letterhead (a PDF
 * page, or header and footer pictures, and a footer line), can be imported from the company's Word letter, whose blank
 * spaces ("Name: ______", "[Designation]", "<<Joining Date>>", "Dear XXXX,") are found and linked to the employee's
 * details (detectOfferPlaceholders). A letter also carries the salary breakdown ({{salary_table}}) and the optional
 * clauses HR ticks ({{clauses}}), and is sent as a PDF attached to the employee's welcome email.
 */

export const OFFER_LETTER_STATUSES = ['draft', 'final'] as const;
export type OfferLetterStatus = (typeof OFFER_LETTER_STATUSES)[number];
export const OFFER_LETTER_STATUS_LABEL: Record<OfferLetterStatus, string> = { draft: 'Draft', final: 'Final' };

export type OfferFieldKind = 'text' | 'multiline' | 'date' | 'money' | 'number';

export interface OfferLetterField {
  key: string;
  label: string;
  kind: OfferFieldKind;
  /** Needed before a letter can be made final. */
  required?: boolean;
  hint?: string;
}

/** The details HR fills in. Each is a {{placeholder}} a template can use. */
export const OFFER_LETTER_FIELDS: readonly OfferLetterField[] = [
  { key: 'letter_date', label: 'Letter date', kind: 'date', required: true, hint: 'Today, unless you change it' },
  { key: 'employee_name', label: 'Employee name', kind: 'text', required: true },
  { key: 'first_name', label: 'First name (for "Dear ...")', kind: 'text' },
  { key: 'address', label: 'Address', kind: 'multiline' },
  { key: 'designation', label: 'Designation', kind: 'text', required: true },
  { key: 'department', label: 'Department', kind: 'text' },
  { key: 'location', label: 'Work location', kind: 'text' },
  { key: 'employment_type', label: 'Employment type', kind: 'text' },
  { key: 'date_of_joining', label: 'Date of joining', kind: 'date', required: true },
  { key: 'annual_ctc', label: 'Annual CTC', kind: 'money', required: true, hint: 'The yearly cost to company, such as 600000' },
  { key: 'probation_months', label: 'Probation (months)', kind: 'number' },
  { key: 'reporting_manager', label: 'Reporting manager', kind: 'text' },
  { key: 'acceptance_by', label: 'Accept by', kind: 'date', hint: 'The last day to sign and return the letter' },
  { key: 'company_name', label: 'Company name', kind: 'text', required: true },
  { key: 'signatory_name', label: 'Signed by', kind: 'text' },
  { key: 'signatory_title', label: 'Signatory designation', kind: 'text' },
];

/** Worked out from the values, never typed. */
export const OFFER_LETTER_DERIVED: readonly { key: string; label: string }[] = [
  { key: 'annual_ctc_words', label: 'Annual CTC in words' },
  { key: 'monthly_ctc', label: 'Monthly CTC (annual / 12)' },
  { key: 'monthly_gross', label: 'Gross salary a month (from the salary breakdown)' },
  { key: 'take_home_monthly', label: 'Estimated take-home a month (from the salary breakdown)' },
];

/** Placeholders that stand on a line of their own and become a whole block of the letter. */
export const OFFER_LETTER_BLOCKS: readonly { key: string; label: string }[] = [
  { key: 'salary_table', label: 'Salary breakdown table' },
  { key: 'clauses', label: 'Clauses ticked for the letter' },
];

export const OFFER_LETTER_PLACEHOLDERS: readonly string[] = [...OFFER_LETTER_FIELDS.map((f) => f.key), ...OFFER_LETTER_DERIVED.map((f) => f.key), ...OFFER_LETTER_BLOCKS.map((f) => f.key)];

/** Every placeholder with the name HR sees, for the "Insert a detail" chips and the detection report. */
export const OFFER_PLACEHOLDER_LABEL: Record<string, string> = Object.fromEntries([...OFFER_LETTER_FIELDS, ...OFFER_LETTER_DERIVED, ...OFFER_LETTER_BLOCKS].map((f) => [f.key, f.label]));

/** The standard template's wording as PR #138 (migration 0560) added it: 0600 updates a template still holding it. */
export const DEFAULT_OFFER_BODY_0560 = `Date: {{letter_date}}

{{employee_name}}
{{address}}

Subject: Offer of employment as {{designation}}

Dear {{first_name}},

We are pleased to offer you the position of {{designation}} in the {{department}} department of {{company_name}}, based at {{location}}. This is a {{employment_type}} position.

1. Date of joining
You will join us on {{date_of_joining}}.

2. Compensation
Your annual cost to company (CTC) will be {{annual_ctc}} ({{annual_ctc_words}}), that is {{monthly_ctc}} a month. Your salary breakup is attached as Annexure A. Salary is paid monthly, after the deductions the law requires.

3. Probation
You will be on probation for {{probation_months}} months from your date of joining. On completing it successfully, your employment will be confirmed in writing.

4. Reporting
You will report to {{reporting_manager}}.

5. Documents
Please bring your identity and address proof, educational certificates, relieving letter from your previous employer and two passport size photographs on your first day.

6. Confidentiality
During and after your employment you will keep the company's business information confidential.

This offer depends on your documents and background verification being satisfactory. Please sign and return a copy of this letter by {{acceptance_by}} to confirm your acceptance.

We look forward to welcoming you to {{company_name}}.

Yours sincerely,
For {{company_name}}


{{signatory_name}}
{{signatory_title}}


Acceptance
I have read and accept this offer on the terms above.

Name: {{employee_name}}

Signature: ____________________          Date: ____________________`;

export const DEFAULT_OFFER_TEMPLATE = {
  name: 'Standard offer letter',
  title: 'Offer of Employment',
  body: `Date: {{letter_date}}

**{{employee_name}}**
{{address}}

Subject: Offer of employment as {{designation}}

Dear {{first_name}},

We are pleased to offer you the position of **{{designation}}** in the {{department}} department of {{company_name}}, based at {{location}}. This is a {{employment_type}} position.

1. Date of joining
You will join us on **{{date_of_joining}}**.

2. Compensation
Your annual cost to company (CTC) will be **{{annual_ctc}}** ({{annual_ctc_words}}), that is {{monthly_ctc}} a month. The full salary breakdown is given in Annexure A. Salary is paid monthly, after the deductions the law requires.

3. Probation
You will be on probation for {{probation_months}} months from your date of joining. On completing it successfully, your employment will be confirmed in writing.

4. Reporting
You will report to {{reporting_manager}}.

5. Documents
Please share the documents listed in your welcome email (identity and address proof, educational certificates, relieving letter from your previous employer and photographs) before or on your first day.

6. Confidentiality
During and after your employment you will keep the company's business information confidential.

{{clauses}}

This offer depends on your documents and background verification being satisfactory. Please sign and return a copy of this letter by {{acceptance_by}} to confirm your acceptance.

We look forward to welcoming you to {{company_name}}.

Yours sincerely,
For {{company_name}}


{{signatory_name}}
{{signatory_title}}


Acceptance
I have read and accept this offer on the terms above.

Name: {{employee_name}}

Signature: ____________________          Date: ____________________

[page break]
# Annexure A: Salary breakdown

{{salary_table}}`,
  /** Clauses HR can switch on for one letter (on: ticked for new letters). */
  clauses: [
    { title: 'Notice period', body: 'After confirmation, either side may end the employment by giving 60 days\' written notice or salary in lieu of notice. During probation the notice period is 15 days.', on: true },
    { title: 'Working hours', body: 'Your working hours, weekly offs and holidays follow the company\'s attendance policy for your location, as published on the employee portal.', on: false },
    { title: 'Non-solicitation', body: 'For 12 months after you leave, you will not ask any employee, client or supplier of the company to leave it or move their business.', on: false },
    { title: 'Relocation', body: 'Your role may need you to work from another office or client site of the company. You will be told in writing in good time.', on: false },
  ],
} as const;

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 2026-12-03 -> 3 December 2026 (anything else as typed). */
export function offerDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

/** "6,00,000" or "600000.50" -> minor units (paise), or null when it is not an amount. */
export function offerAmountMinor(v: string | undefined | null): number | null {
  const s = String(v ?? '').replace(/[,\s₹]/g, '');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const money = (minor: number, currency: string) => `${CURRENCY_SYMBOL[currency] ?? `${currency} `}${formatMoney(minor, currency)}`;

// ---------------------------------------------------------------------------------------------------------------------
// Salary breakdown and clauses
// ---------------------------------------------------------------------------------------------------------------------

/** One line of the salary breakdown in the letter: the amount each month, as typed (rupees, not paise). */
export interface OfferSalaryLine {
  label: string;
  kind: CompensationKind;
  monthly: string;
}

export interface OfferSalaryTable {
  sections: { kind: CompensationKind; title: string; rows: { label: string; monthly: string; annual: string }[]; total: { label: string; monthly: string; annual: string } | null }[];
  /** Fixed + variable + employer cost. */
  ctc: { monthly: string; annual: string };
  takeHome: { monthly: string; annual: string } | null;
  /** In minor units, for the derived placeholders. */
  minor: { grossMonthly: number; ctcMonthly: number; takeHomeMonthly: number };
}

const SECTION_TITLE: Record<CompensationKind, string> = { earning: 'Fixed pay', variable: 'Variable pay', benefit: 'Employer contributions', deduction: 'Deductions from salary' };
const SECTION_TOTAL: Record<CompensationKind, string> = { earning: 'Gross salary (A)', variable: 'Variable pay (B)', benefit: 'Employer contributions (C)', deduction: 'Total deductions' };

/** The breakdown as the letter shows it: fixed pay with the gross, variable pay, employer cost, the CTC, deductions and take-home. */
export function offerSalaryTable(lines: readonly OfferSalaryLine[] | null | undefined, currency = 'INR'): OfferSalaryTable | null {
  const rows = (lines ?? []).map((l) => ({ ...l, minor: offerAmountMinor(l.monthly) ?? 0 })).filter((l) => l.minor > 0 && l.label.trim());
  if (!rows.length) return null;
  const sum = (k: CompensationKind) => rows.filter((r) => r.kind === k).reduce((n, r) => n + r.minor, 0);
  const sections: OfferSalaryTable['sections'] = [];
  for (const kind of COMPENSATION_KINDS) {
    const of = rows.filter((r) => r.kind === kind);
    if (!of.length) continue;
    const total = sum(kind);
    sections.push({
      kind, title: SECTION_TITLE[kind],
      rows: of.map((r) => ({ label: r.label.trim(), monthly: money(r.minor, currency), annual: money(r.minor * 12, currency) })),
      total: of.length > 1 || kind === 'earning' ? { label: SECTION_TOTAL[kind], monthly: money(total, currency), annual: money(total * 12, currency) } : null,
    });
  }
  const gross = sum('earning');
  const ctc = gross + sum('variable') + sum('benefit');
  const deductions = sum('deduction');
  const takeHome = Math.max(0, gross - deductions);
  return {
    sections,
    ctc: { monthly: money(ctc, currency), annual: money(ctc * 12, currency) },
    takeHome: deductions > 0 ? { monthly: money(takeHome, currency), annual: money(takeHome * 12, currency) } : null,
    minor: { grossMonthly: gross, ctcMonthly: ctc, takeHomeMonthly: takeHome },
  };
}

/** A clause HR can add to a letter: kept on the template (on = ticked for new letters) and copied into each letter. */
export interface OfferClause {
  title: string;
  body: string;
  on: boolean;
}

export interface OfferLetterExtras {
  salary?: readonly OfferSalaryLine[] | null;
  clauses?: readonly OfferClause[] | null;
  currency?: string;
}

/** What each placeholder shows: dates written out, amounts formatted, the derived values worked out. */
export function offerLetterDisplayValues(values: Record<string, string | undefined>, currency = 'INR', salary?: readonly OfferSalaryLine[] | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of OFFER_LETTER_FIELDS) {
    const raw = String(values[f.key] ?? '').trim();
    if (!raw) continue;
    if (f.kind === 'date') out[f.key] = offerDate(raw);
    else if (f.kind === 'money') { const m = offerAmountMinor(raw); out[f.key] = m === null ? raw : money(m, currency); }
    else out[f.key] = raw;
  }
  if (!out.first_name && out.employee_name) out.first_name = out.employee_name.split(/\s+/)[0]!;
  const table = offerSalaryTable(salary, currency);
  // Without an annual CTC typed, the breakdown gives it.
  let ctc = offerAmountMinor(values.annual_ctc);
  if ((ctc === null || ctc === 0) && table) { ctc = table.minor.ctcMonthly * 12; out.annual_ctc = money(ctc, currency); }
  if (ctc !== null && ctc > 0) {
    out.annual_ctc_words = currency === 'INR' ? `Rupees ${amountInWords(BigInt(ctc))}` : `${currency} ${amountInWords(BigInt(ctc))}`;
    out.monthly_ctc = money(Math.round(ctc / 12), currency);
  }
  if (table) {
    out.monthly_gross = money(table.minor.grossMonthly, currency);
    out.take_home_monthly = money(table.minor.takeHomeMonthly, currency);
  }
  return out;
}

/** A blank on the page where a value is missing, so the letter can still be printed and filled by hand. */
export const OFFER_BLANK = '__________';

/** Numbered clause headings ("1. Date of joining"), "Subject: ...", "Acceptance" and "Annexure ..." print in bold. */
export const isOfferHeading = (line: string) =>
  (/^\d{1,2}\.\s+\S/.test(line) && line.length <= 80) || /^Subject:/i.test(line) || /^Acceptance$/i.test(line.trim()) || /^Annexure\b/i.test(line.trim());

/** "[page break]" (or "---page---") on a line of its own starts a new page. */
const PAGE_BREAK = /^\s*(\[page break\]|-{3}\s*page\s*-{3})\s*$/i;

/** One piece of a letter, as the PDF, the Word file and the preview draw it. */
export type OfferBlock =
  | { type: 'text'; text: string; heading: boolean; center?: boolean }
  | { type: 'gap' }
  | { type: 'salary'; table: OfferSalaryTable }
  | { type: 'pagebreak' };

/** "Pay **₹6,00,000** a year" -> runs with bold marked, for the renderers. */
export function offerInlineRuns(text: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const parts = text.split(/\*\*/);
  // An odd ** count leaves the last one as typed.
  const even = parts.length % 2 === 1;
  parts.forEach((p, i) => {
    if (!p) return;
    const bold = i % 2 === 1 && (even || i < parts.length - 1);
    out.push({ text: !even && i === parts.length - 1 && i % 2 === 1 ? `**${p}` : p, bold });
  });
  return out;
}

/**
 * The letter as blocks with its placeholders filled in. A line that only held placeholders with no value (an address
 * left empty) is dropped; elsewhere a missing value prints as a blank to fill by hand. {{salary_table}} and {{clauses}}
 * on a line of their own become the table and the ticked clauses; when the wording has no {{clauses}} the ticked ones go
 * before the sign-off, and with no {{salary_table}} a breakdown goes on a page of its own at the end (Annexure A).
 */
export function renderOfferBlocks(body: string, values: Record<string, string | undefined>, extras: OfferLetterExtras = {}): OfferBlock[] {
  const currency = extras.currency ?? 'INR';
  const shown = offerLetterDisplayValues(values, currency, extras.salary);
  const table = offerSalaryTable(extras.salary, currency);
  const clauses = (extras.clauses ?? []).filter((c) => c.on && c.title.trim() && c.body.trim());
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const hasClauses = lines.some((l) => /^\s*\{\{\s*clauses\s*\}\}\s*$/.test(l));
  const hasSalary = lines.some((l) => /^\s*\{\{\s*salary_table\s*\}\}\s*$/.test(l));
  // Clauses carry on the letter's numbering ("6. Confidentiality" is followed by "7. Notice period").
  const lastNumber = () => {
    for (let i = out.length - 1; i >= 0; i--) {
      const b = out[i]!;
      const m = b.type === 'text' && b.heading ? /^(?:\*\*)?(\d{1,2})\.\s/.exec(b.text) : null;
      if (m) return Number(m[1]);
    }
    return 0;
  };
  const clauseBlocks = (): OfferBlock[] => { const n = lastNumber(); return clauses.flatMap((c, i) => [
    { type: 'text', text: n && !/^\d{1,2}\.\s/.test(c.title.trim()) ? `${n + 1 + i}. ${c.title.trim()}` : c.title.trim(), heading: true } as OfferBlock,
    ...c.body.trim().split('\n').map((t) => (t.trim() ? { type: 'text', text: t, heading: false } : { type: 'gap' }) as OfferBlock),
    { type: 'gap' } as OfferBlock,
  ]); };
  const out: OfferBlock[] = [];
  const signOff = hasClauses ? -1 : lines.findIndex((l) => /^\s*(yours (sincerely|faithfully|truly)|warm regards|regards|sincerely)\b/i.test(l));
  lines.forEach((raw, i) => {
    if (i === signOff && clauses.length) out.push(...clauseBlocks());
    const line = raw.replace(/\s+$/, '');
    const only = /^\s*\{\{\s*([a-z_]+)\s*\}\}\s*$/.exec(line)?.[1];
    if (only === 'clauses') { out.push(...clauseBlocks()); return; }
    if (only === 'salary_table') { if (table) out.push({ type: 'salary', table }); return; }
    if (PAGE_BREAK.test(line)) { out.push({ type: 'pagebreak' }); return; }
    if (!line.trim()) { out.push({ type: 'gap' }); return; }
    const keys = [...line.matchAll(PLACEHOLDER)].map((m) => m[1]!);
    if (keys.length && line.replace(PLACEHOLDER, '').replace(/\*\*/g, '').trim() === '' && keys.every((k) => !shown[k])) return;
    let text = line.replace(PLACEHOLDER, (_, k: string) => {
      const v = shown[k];
      if (v === undefined) return OFFER_LETTER_PLACEHOLDERS.includes(k) ? OFFER_BLANK : `{{${k}}}`;
      return v;
    });
    let heading = isOfferHeading(text.replace(/\*\*/g, ''));
    if (/^#\s+/.test(text)) { text = text.replace(/^#\s+/, ''); heading = true; }
    out.push({ type: 'text', text, heading });
  });
  if (signOff === -1 && !hasClauses && clauses.length) out.push({ type: 'gap' }, ...clauseBlocks());
  if (!hasSalary && table) out.push({ type: 'pagebreak' }, { type: 'text', text: 'Annexure A: Salary breakdown', heading: true }, { type: 'gap' }, { type: 'salary', table });
  // No empty line twice in a row, none at the start or end, none on either side of a page break.
  const tidy: OfferBlock[] = [];
  for (const b of out) {
    const prev = tidy[tidy.length - 1];
    if (b.type === 'gap' && (!prev || prev.type === 'gap' || prev.type === 'pagebreak')) continue;
    if (b.type === 'pagebreak' && prev?.type === 'gap') tidy.pop();
    if (b.type === 'pagebreak' && (!tidy.length || tidy[tidy.length - 1]!.type === 'pagebreak')) continue;
    tidy.push(b);
  }
  while (tidy.length && (tidy[tidy.length - 1]!.type === 'gap' || tidy[tidy.length - 1]!.type === 'pagebreak')) tidy.pop();
  return tidy;
}

/** The salary table as lines of text (Word copy, plain-text views). */
export function offerSalaryText(t: OfferSalaryTable): string[] {
  const out: string[] = ['Component | Monthly | Annual'];
  for (const s of t.sections) {
    out.push(`${s.title}`);
    for (const r of s.rows) out.push(`  ${r.label} | ${r.monthly} | ${r.annual}`);
    if (s.total) out.push(`  ${s.total.label} | ${s.total.monthly} | ${s.total.annual}`);
    if (s.kind === 'benefit' || (s.kind !== 'deduction' && !t.sections.some((x) => x.kind === 'benefit') && s === t.sections.filter((x) => x.kind !== 'deduction').at(-1))) {
      out.push(`Total cost to company (CTC) | ${t.ctc.monthly} | ${t.ctc.annual}`);
    }
  }
  if (t.takeHome) out.push(`Estimated take-home | ${t.takeHome.monthly} | ${t.takeHome.annual}`);
  return out;
}

/** The letter's text with its placeholders filled in (bold marks removed): lists, search and the plain view. */
export function renderOfferLetter(body: string, values: Record<string, string | undefined>, currencyOrExtras: string | OfferLetterExtras = 'INR'): string {
  const extras = typeof currencyOrExtras === 'string' ? { currency: currencyOrExtras } : currencyOrExtras;
  const out: string[] = [];
  for (const b of renderOfferBlocks(body, values, extras)) {
    if (b.type === 'text') out.push(b.text.replace(/\*\*/g, ''));
    else if (b.type === 'gap') out.push('');
    else if (b.type === 'pagebreak') out.push('', '');
    else out.push(...offerSalaryText(b.table));
  }
  return out.join('\n');
}

/** Placeholders a text uses that SampCrew does not know (a typo such as {{joining_date}}). */
export function unknownPlaceholders(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]!).filter((k) => !OFFER_LETTER_PLACEHOLDERS.includes(k)))];
}

/** Required details still empty, which keep a letter from being made final. */
export function missingOfferFields(values: Record<string, string | undefined>, salary?: readonly OfferSalaryLine[] | null): OfferLetterField[] {
  const fromSalary = offerSalaryTable(salary) !== null;
  return OFFER_LETTER_FIELDS.filter((f) => f.required && !String(values[f.key] ?? '').trim() && !(f.key === 'annual_ctc' && fromSalary));
}

// ---------------------------------------------------------------------------------------------------------------------
// Finding the blank spaces of the company's own letter (4 December 2026, Kunal)
// ---------------------------------------------------------------------------------------------------------------------

/** What people write for each detail in their own letters. Compared after lower-casing and dropping punctuation. */
export const OFFER_PLACEHOLDER_ALIASES: Record<string, readonly string[]> = {
  employee_name: ['employee name', 'name of employee', 'name of the employee', 'candidate name', 'name of candidate', 'name of the candidate', 'full name', 'name', 'candidate', 'employee', 'mr ms', 'mr', 'ms', 'mrs'],
  first_name: ['first name', 'firstname', 'given name'],
  address: ['address', 'candidate address', 'residential address', 'employee address', 'correspondence address'],
  designation: ['designation', 'position', 'role', 'job title', 'job role', 'title', 'post', 'designation offered', 'position offered'],
  department: ['department', 'dept', 'team', 'division', 'function'],
  location: ['location', 'work location', 'place of posting', 'posting', 'office location', 'base location', 'job location', 'place of work', 'work place', 'branch'],
  employment_type: ['employment type', 'type of employment', 'nature of employment'],
  date_of_joining: ['date of joining', 'joining date', 'doj', 'start date', 'date of commencement', 'commencement date', 'joining', 'joining_date', 'date joining', 'expected date of joining'],
  annual_ctc: ['annual ctc', 'ctc', 'cost to company', 'annual cost to company', 'annual salary', 'salary', 'annual package', 'package', 'gross annual salary', 'ctc per annum', 'salary per annum', 'compensation', 'remuneration'],
  monthly_ctc: ['monthly ctc', 'monthly salary', 'salary per month', 'ctc per month', 'monthly package'],
  annual_ctc_words: ['ctc in words', 'salary in words', 'amount in words', 'annual ctc in words', 'in words'],
  monthly_gross: ['gross salary', 'monthly gross', 'gross monthly salary', 'gross per month'],
  take_home_monthly: ['take home', 'net salary', 'take home salary', 'net take home', 'in hand salary'],
  probation_months: ['probation', 'probation period', 'probation months', 'months of probation', 'probation period in months'],
  reporting_manager: ['reporting manager', 'reporting to', 'reports to', 'report to', 'manager', 'reporting authority', 'supervisor', 'reporting manager name', 'line manager'],
  acceptance_by: ['acceptance date', 'accept by', 'last date of acceptance', 'offer valid till', 'valid till', 'valid until', 'last date to accept', 'acceptance by'],
  company_name: ['company name', 'company', 'organisation', 'organization', 'employer', 'organisation name', 'organization name', 'company legal name'],
  letter_date: ['date', 'letter date', 'offer date', 'date of offer', 'issue date', 'date of issue', 'dated', 'today date', 'todays date', 'current date'],
  signatory_name: ['signatory', 'authorised signatory', 'authorized signatory', 'signed by', 'hr name', 'signatory name', 'hr manager name'],
  signatory_title: ['signatory designation', 'hr designation', 'signatory title'],
  salary_table: ['salary breakup', 'salary breakdown', 'salary structure', 'salary annexure', 'compensation details', 'ctc breakup', 'ctc structure', 'salary table'],
  clauses: ['clauses', 'additional clauses', 'other clauses', 'special clauses', 'additional terms'],
};

const norm = (s: string) => s.toLowerCase().replace(/(\w)['’]s\b/g, '$1').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS_INDEX = new Map<string, string>();
for (const [key, list] of Object.entries(OFFER_PLACEHOLDER_ALIASES)) {
  ALIAS_INDEX.set(norm(key), key);
  for (const a of list) if (!ALIAS_INDEX.has(norm(a))) ALIAS_INDEX.set(norm(a), key);
}

/** The detail a label names ("Date of Joining", "Candidate's Name", "joining_date"), or null. */
export function offerPlaceholderFor(label: string): string | null {
  return ALIAS_INDEX.get(norm(label)) ?? null;
}

export interface OfferDetection {
  /** What was in the letter, such as "[Candidate Name]" or "Date of Joining: ______". */
  found: string;
  key: string;
  label: string;
}

export interface OfferDetectionResult {
  body: string;
  linked: OfferDetection[];
  /** Spaces left as they are because no detail fits; HR links them by hand. */
  unlinked: string[];
}

const BLANK = /(?:_{3,}|\.{4,}|…{2,}|X{3,}|x{4,})/;
const BRACKETED = /\[\s*([^[\]\n]{1,40}?)\s*\]|<<\s*([^<>\n]{1,40}?)\s*>>|«\s*([^«»\n]{1,40}?)\s*»|\{\{\s*([^{}\n]{1,40}?)\s*\}\}|(?<!\{)\{\s*([^{}\n]{1,40}?)\s*\}(?!\})|<\s*([A-Za-z][^<>\n]{0,38}?)\s*>/g;

/**
 * Finds the spaces the company left for the employee's details in its own letter and puts the matching placeholder
 * there: bracketed names ([Candidate Name], <<Designation>>, «DOJ», {Name}, {{joining_date}}), a label followed by a
 * blank ("Date of Joining: ________", "Reporting to ......"), and "Dear ____," / "Dear XXXX,". Lines about signatures
 * and everything after the acceptance heading keep their blanks: the employee fills those in by hand. "Date" alone
 * fills only the first date of the letter.
 */
export function detectOfferPlaceholders(text: string): OfferDetectionResult {
  const linked: OfferDetection[] = [];
  const unlinked: string[] = [];
  let usedLetterDate = /\{\{\s*letter_date\s*\}\}/.test(text);
  let acceptance = false;
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((line) => {
    if (/^\s*(acceptance|declaration|acknowledg(e)?ment|i accept|i hereby accept|accepted by)/i.test(line)) acceptance = true;
    if (acceptance || /signature|signed\s*:/i.test(line)) return line;
    const take = (found: string, key: string) => {
      if (key === 'letter_date') { if (usedLetterDate) return null; usedLetterDate = true; }
      linked.push({ found: found.trim(), key, label: OFFER_PLACEHOLDER_LABEL[key] ?? key });
      return `{{${key}}}`;
    };
    // 1. Bracketed names.
    let out = line.replace(BRACKETED, (whole, a, b, c, d, e, f, at: number, all: string) => {
      const inner = String(a ?? b ?? c ?? d ?? e ?? f ?? '');
      if (d !== undefined && OFFER_LETTER_PLACEHOLDERS.includes(inner.trim())) return whole;
      // "<b>" and other markup-like or long sentences are left alone.
      const key = offerPlaceholderFor(inner.replace(/\bmr\.?\s*\/\s*ms\.?\b/i, 'mr ms'));
      if (!key) {
        if (d !== undefined || /^(name|date|insert|enter|fill|add)\b/i.test(inner)) unlinked.push(whole);
        return whole;
      }
      // "Dear [Candidate Name]," greets by first name.
      const greeting = key === 'employee_name' && /\bDear\s+(?:(?:Mr|Ms|Mrs|Miss|Mx)\.?\s+)?$/i.test(all.slice(0, at));
      return take(whole, greeting ? 'first_name' : key) ?? whole;
    });
    // 2. "Dear ____," / "Dear Mr./Ms. XXXX".
    out = out.replace(new RegExp(`^(\\s*Dear\\s+(?:(?:Mr|Ms|Mrs|Miss|Mx)\\.?(?:\\s*\\/\\s*(?:Mr|Ms|Mrs|Miss)\\.?)?\\s+)?)${BLANK.source}`, 'i'), (whole, lead: string) => `${lead}${take(whole, 'first_name') ?? whole.slice(lead.length)}`);
    // 3. A label and a blank: "Date of Joining: ______", "reporting to ......".
    out = out.replace(new RegExp(`((?:[A-Za-z][A-Za-z'’()/&.-]*\\s+){0,5}[A-Za-z][A-Za-z'’()/&.-]*)(\\s*[:\\-–—]?\\s*)${BLANK.source}`, 'g'), (whole, label: string, sep: string) => {
      const words = label.trim().split(/\s+/);
      for (let n = Math.min(words.length, 6); n >= 1; n--) {
        const tail = words.slice(-n).join(' ');
        const key = offerPlaceholderFor(tail.replace(/\bof the\b/i, 'of'));
        if (!key) continue;
        const r = take(`${tail}${sep}${whole.slice(label.length + sep.length)}`, key);
        if (!r) return whole;
        const space = sep.trim() ? `${sep.replace(/\s+$/, '')} ` : ' ';
        return `${label}${space}${r}`;
      }
      unlinked.push(whole.trim());
      return whole;
    });
    return out;
  });
  return { body: lines.join('\n'), linked, unlinked: [...new Set(unlinked)].slice(0, 30) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Letterhead (template design)
// ---------------------------------------------------------------------------------------------------------------------

export const OFFER_IMAGE_ALIGN = ['full', 'left', 'center', 'right'] as const;
export type OfferImageAlign = (typeof OFFER_IMAGE_ALIGN)[number];
export const OFFER_IMAGE_ALIGN_LABEL: Record<OfferImageAlign, string> = { full: 'Full width', left: 'Left', center: 'Centre', right: 'Right' };

/** A header or footer picture: its size on the page (mm) and where it sits. */
export interface OfferDesignImageView {
  fileName: string;
  contentType: 'image/png' | 'image/jpeg';
  widthMm: number;
  heightMm: number;
  align: OfferImageAlign;
}

export interface OfferTemplateDesignView {
  /** A PDF letterhead: its first page is printed under every page of the letter. */
  letterhead: { fileName: string } | null;
  header: OfferDesignImageView | null;
  footer: OfferDesignImageView | null;
  /** A line or two printed at the foot of every page (address, registration number, website). */
  footerText: string | null;
  /** Space kept free at the top and bottom of every page, for the letterhead (mm). */
  marginTopMm: number;
  marginBottomMm: number;
  /** The company name in large type at the top of the first page; off when the letterhead already shows it. */
  showCompanyName: boolean;
  /** Where the design came from: drawn here, or imported from a Word letter. */
  importedFrom: string | null;
}

export const OFFER_DEFAULT_DESIGN: OfferTemplateDesignView = {
  letterhead: null, header: null, footer: null, footerText: null, marginTopMm: 20, marginBottomMm: 20, showCompanyName: true, importedFrom: null,
};

/** Top and bottom space for a design: room for the header and footer pictures, at least what was set. */
export function offerDesignMargins(d: Pick<OfferTemplateDesignView, 'header' | 'footer' | 'footerText' | 'marginTopMm' | 'marginBottomMm'>): { top: number; bottom: number } {
  const top = Math.max(d.marginTopMm, d.header ? d.header.heightMm + 14 : 0);
  const bottom = Math.max(d.marginBottomMm, (d.footer ? d.footer.heightMm + 8 : 0) + (d.footerText ? 4 + 4 * d.footerText.split('\n').length : 0) + 12);
  return { top, bottom };
}

export const OFFER_DESIGN_PARTS = ['letterhead', 'header', 'footer'] as const;
export type OfferDesignPart = (typeof OFFER_DESIGN_PARTS)[number];

export const offerDesignUpdate = z.object({
  footerText: z.string().trim().max(400).nullable(),
  marginTopMm: z.number().int().min(10).max(100),
  marginBottomMm: z.number().int().min(10).max(90),
  showCompanyName: z.boolean(),
  headerHeightMm: z.number().min(5).max(80),
  headerAlign: z.enum(OFFER_IMAGE_ALIGN),
  footerHeightMm: z.number().min(4).max(60),
  footerAlign: z.enum(OFFER_IMAGE_ALIGN),
}).partial().strict();
export type OfferDesignUpdate = z.infer<typeof offerDesignUpdate>;

// ---------------------------------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------------------------------

const body = z.string().trim().min(20, 'Write the letter text').max(30_000).superRefine((s, ctx) => {
  const bad = unknownPlaceholders(s);
  if (bad.length) ctx.addIssue({ code: 'custom', message: `Unknown placeholder: ${bad.map((k) => `{{${k}}}`).join(', ')}. Use one from the list, or "Find blank spaces" to link it.` });
});

export const offerClauseInput = z.object({
  title: z.string().trim().min(1, 'Name the clause').max(120),
  body: z.string().trim().min(1, 'Write the clause').max(4000),
  on: z.boolean().default(true),
}).strict();
const clauses = z.array(offerClauseInput).max(30);

export const offerSalaryLineInput = z.object({
  label: z.string().trim().min(1, 'Name the component').max(60),
  kind: z.enum(COMPENSATION_KINDS),
  monthly: z.string().trim().max(20).refine((v) => v === '' || offerAmountMinor(v) !== null, 'Enter an amount a month, such as 25000'),
}).strict();
const salary = z.array(offerSalaryLineInput).max(30);

export const offerTemplateInput = z.object({
  name: z.string().trim().min(2, 'Name the template').max(120),
  title: z.string().trim().min(2).max(120).default('Offer of Employment'),
  body,
  signatoryName: z.string().trim().max(120).nullable().optional(),
  signatoryTitle: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
  clauses: clauses.optional(),
}).strict();
export type OfferTemplateInput = z.infer<typeof offerTemplateInput>;

export const offerTemplateUpdate = offerTemplateInput.partial().extend({ archived: z.boolean().optional() }).strict();
export type OfferTemplateUpdate = z.infer<typeof offerTemplateUpdate>;

const fieldKey = z.enum(OFFER_LETTER_FIELDS.map((f) => f.key) as [string, ...string[]]);
export const offerLetterValues = z.partialRecord(fieldKey, z.string().max(2000)).superRefine((v, ctx) => {
  for (const f of OFFER_LETTER_FIELDS) {
    const raw = String(v[f.key] ?? '').trim();
    if (!raw) continue;
    if (f.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) ctx.addIssue({ code: 'custom', path: [f.key], message: `${f.label}: choose a date` });
    if (f.kind === 'money' && offerAmountMinor(raw) === null) ctx.addIssue({ code: 'custom', path: [f.key], message: `${f.label}: enter an amount, such as 600000` });
    if (f.kind === 'number' && !/^\d{1,3}$/.test(raw)) ctx.addIssue({ code: 'custom', path: [f.key], message: `${f.label}: enter a whole number` });
  }
});

export const offerLetterInput = z.object({
  templateId: z.uuid(),
  values: offerLetterValues.default({}),
  /** The salary breakdown, usually from Add employee's Compensation step. */
  salary: salary.optional(),
  /** The clauses of this letter; left out, the template's clauses are copied (the ticked ones on). */
  clauses: clauses.optional(),
  /** The employee it is for, once they exist (the hire links it when it completes). */
  employeeId: z.uuid().nullable().optional(),
  /** The hire draft it was started from, so a resumed hire finds it again. */
  hireDraftId: z.uuid().nullable().optional(),
}).strict();
export type OfferLetterInput = z.infer<typeof offerLetterInput>;

export const offerLetterUpdate = z.object({
  values: offerLetterValues.optional(),
  title: z.string().trim().min(2).max(120).optional(),
  /** The letter's own wording (placeholders allowed); the template is not changed. */
  body: body.optional(),
  /** Back to the template's wording. */
  resetBody: z.literal(true).optional(),
  salary: salary.optional(),
  clauses: clauses.optional(),
  employeeId: z.uuid().nullable().optional(),
  status: z.enum(OFFER_LETTER_STATUSES).optional(),
}).strict();
export type OfferLetterUpdate = z.infer<typeof offerLetterUpdate>;

export const offerLetterListQuery = z.object({
  status: z.enum(OFFER_LETTER_STATUSES).optional(),
  employeeId: z.uuid().optional(),
  hireDraftId: z.uuid().optional(),
  q: z.string().trim().max(80).optional(),
});

/**
 * Send a letter to its employee (4 December 2026, Kunal): one welcome email with the letter as a PDF attachment, the
 * sign-in name and a temporary password (withLogin), and the documents to upload. withLogin false sends the letter
 * with the sign-in name only, for someone who already uses SampCrew. Sending makes a draft final.
 */
export const offerSendInput = z.object({
  deliverTo: z.enum(INVITE_DELIVERY).default('work'),
  withLogin: z.boolean().default(true),
  /** A few words from HR, shown in the email above the letter. */
  note: z.string().trim().max(1000).optional(),
}).strict();
export type OfferSendInput = z.infer<typeof offerSendInput>;

// ---------------------------------------------------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------------------------------------------------

export interface OfferTemplateView {
  id: string;
  name: string;
  title: string;
  body: string;
  signatoryName: string | null;
  signatoryTitle: string | null;
  isDefault: boolean;
  archived: boolean;
  clauses: OfferClause[];
  design: OfferTemplateDesignView;
  /** Letters made from it. */
  letters: number;
  updatedAt: string;
}

/** What a Word import found: the template it made, and the blank spaces it linked or could not link. */
export interface OfferTemplateImportResult {
  template: OfferTemplateView;
  linked: OfferDetection[];
  unlinked: string[];
  /** What came across from the Word file besides the text. */
  found: { header: boolean; footer: boolean; footerText: boolean };
}

export interface OfferLetterSendView {
  at: string;
  to: string[];
  withLogin: boolean;
  by: string | null;
  status: 'sending' | 'sent' | 'not_sent' | 'failed';
}

export interface OfferLetterView {
  id: string;
  /** OL-0001. */
  code: string;
  templateId: string;
  templateName: string;
  title: string;
  body: string;
  /** The wording differs from the template's. */
  customised: boolean;
  values: Record<string, string>;
  salary: OfferSalaryLine[];
  clauses: OfferClause[];
  currency: string;
  /** The text as it prints. */
  text: string;
  status: OfferLetterStatus;
  missing: { key: string; label: string }[];
  employee: { id: string; name: string; code: string | null; signedIn: boolean } | null;
  hireDraftId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  finalizedAt: string | null;
  /** Every time it was emailed to the employee, newest first. */
  sends: OfferLetterSendView[];
  createdAt: string;
  updatedAt: string;
}

/** The file name of the letter's PDF, as it is downloaded and attached: offer-letter-Riya-Kapoor-OL-0001.pdf. */
export function offerLetterFileName(letter: Pick<OfferLetterView, 'values' | 'code' | 'status'>, format: 'pdf' | 'docx' = 'pdf'): string {
  const who = (letter.values.employee_name ?? 'employee').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'employee';
  return `offer-letter-${who}-${letter.code}${letter.status === 'draft' ? '-draft' : ''}.${format}`;
}
