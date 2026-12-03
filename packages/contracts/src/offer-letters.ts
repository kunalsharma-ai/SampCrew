import { z } from 'zod';
import { CURRENCY_SYMBOL, formatMoney } from './add-employee';
import { amountInWords } from './salary';

/**
 * Offer letters (3 December 2026, Kunal, item 13): when HR adds a single employee they can make the company's offer
 * letter from a template, change the employee's details in it (name, date of joining, CTC, today's date ...), save it as
 * a draft to finish later, and download it as PDF or Word.
 *
 * A template is plain text with {{placeholders}}. A letter keeps its own copy of the text (so HR can reword one letter
 * without touching the template) and the values typed for it; the placeholders are filled in when it is shown or
 * downloaded, so changing a value always changes the letter.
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
];

export const OFFER_LETTER_PLACEHOLDERS: readonly string[] = [...OFFER_LETTER_FIELDS.map((f) => f.key), ...OFFER_LETTER_DERIVED.map((f) => f.key)];

export const DEFAULT_OFFER_TEMPLATE = {
  name: 'Standard offer letter',
  title: 'Offer of Employment',
  body: `Date: {{letter_date}}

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

Signature: ____________________          Date: ____________________`,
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

/** What each placeholder shows: dates written out, amounts formatted, the derived values worked out. */
export function offerLetterDisplayValues(values: Record<string, string | undefined>, currency = 'INR'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of OFFER_LETTER_FIELDS) {
    const raw = String(values[f.key] ?? '').trim();
    if (!raw) continue;
    if (f.kind === 'date') out[f.key] = offerDate(raw);
    else if (f.kind === 'money') { const m = offerAmountMinor(raw); out[f.key] = m === null ? raw : money(m, currency); }
    else out[f.key] = raw;
  }
  if (!out.first_name && out.employee_name) out.first_name = out.employee_name.split(/\s+/)[0]!;
  const ctc = offerAmountMinor(values.annual_ctc);
  if (ctc !== null && ctc > 0) {
    out.annual_ctc_words = currency === 'INR' ? `Rupees ${amountInWords(BigInt(ctc))}` : `${currency} ${amountInWords(BigInt(ctc))}`;
    out.monthly_ctc = money(Math.round(ctc / 12), currency);
  }
  return out;
}

/** A blank on the page where a value is missing, so the letter can still be printed and filled by hand. */
export const OFFER_BLANK = '__________';

/**
 * The letter's text with its placeholders filled in. A line that only held placeholders with no value (an address
 * left empty) is dropped; elsewhere a missing value prints as a blank to fill by hand.
 */
export function renderOfferLetter(body: string, values: Record<string, string | undefined>, currency = 'INR'): string {
  const shown = offerLetterDisplayValues(values, currency);
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const keys = [...line.matchAll(PLACEHOLDER)].map((m) => m[1]!);
    if (keys.length && line.replace(PLACEHOLDER, '').trim() === '' && keys.every((k) => !shown[k])) continue;
    out.push(line.replace(PLACEHOLDER, (_, k: string) => {
      const v = shown[k];
      if (v === undefined) return OFFER_LETTER_PLACEHOLDERS.includes(k) ? OFFER_BLANK : `{{${k}}}`;
      return v;
    }));
  }
  return out.join('\n');
}

/** Placeholders a text uses that SampCrew does not know (a typo such as {{joining_date}}). */
export function unknownPlaceholders(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]!).filter((k) => !OFFER_LETTER_PLACEHOLDERS.includes(k)))];
}

/** Required details still empty, which keep a letter from being made final. */
export function missingOfferFields(values: Record<string, string | undefined>): OfferLetterField[] {
  return OFFER_LETTER_FIELDS.filter((f) => f.required && !String(values[f.key] ?? '').trim());
}

// ---------------------------------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------------------------------

const body = z.string().trim().min(20, 'Write the letter text').max(20_000).superRefine((s, ctx) => {
  const bad = unknownPlaceholders(s);
  if (bad.length) ctx.addIssue({ code: 'custom', message: `Unknown placeholder: ${bad.map((k) => `{{${k}}}`).join(', ')}. Use one from the list.` });
});

export const offerTemplateInput = z.object({
  name: z.string().trim().min(2, 'Name the template').max(120),
  title: z.string().trim().min(2).max(120).default('Offer of Employment'),
  body,
  signatoryName: z.string().trim().max(120).nullable().optional(),
  signatoryTitle: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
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
  /** Letters made from it. */
  letters: number;
  updatedAt: string;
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
  currency: string;
  /** The text as it prints. */
  text: string;
  status: OfferLetterStatus;
  missing: { key: string; label: string }[];
  employee: { id: string; name: string; code: string | null } | null;
  hireDraftId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  finalizedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
