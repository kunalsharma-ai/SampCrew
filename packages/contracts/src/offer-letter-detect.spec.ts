import { describe, expect, it } from 'vitest';
import { detectOfferPlaceholders, offerInlineRuns, offerPlaceholderFor, offerSalaryTable, renderOfferBlocks, renderOfferLetter, DEFAULT_OFFER_TEMPLATE, unknownPlaceholders } from './offer-letters';

/** 4 December 2026 (Kunal): the company's own letter, with its blank spaces found and linked to the employee's details. */
describe('offer letters: finding the blank spaces of the company letter', () => {
  const letter = [
    'Date: ____________',
    '',
    'To,',
    '[Candidate Name]',
    '<<Address>>',
    '',
    'Dear XXXX,',
    '',
    'We are pleased to offer you the position of «Designation» in our {Department} team.',
    'Date of Joining: ________________',
    'Reporting to ..........',
    'Your annual CTC will be Rs. [CTC] ([Amount in words]).',
    'Location : ____',
    'Please confirm by {{joining_date}}.',
    'Something [unclear thing] here, and a stray blank ______ alone.',
    '',
    'Acceptance',
    'Name: ____________     Date: ____________',
    'Signature: ____________',
  ].join('\n');

  it('links bracketed names, label + blank, Dear XXXX and alias placeholders; leaves the acceptance blanks', () => {
    const r = detectOfferPlaceholders(letter);
    const lines = r.body.split('\n');
    expect(lines[0]).toBe('Date: {{letter_date}}');
    expect(lines[3]).toBe('{{employee_name}}');
    expect(lines[4]).toBe('{{address}}');
    expect(lines[6]).toBe('Dear {{first_name}},');
    expect(lines[8]).toBe('We are pleased to offer you the position of {{designation}} in our {{department}} team.');
    expect(lines[9]).toBe('Date of Joining: {{date_of_joining}}');
    expect(lines[10]).toBe('Reporting to {{reporting_manager}}');
    expect(lines[11]).toBe('Your annual CTC will be Rs. {{annual_ctc}} ({{annual_ctc_words}}).');
    expect(lines[12]).toBe('Location : {{location}}');
    expect(lines[13]).toBe('Please confirm by {{date_of_joining}}.');
    expect(lines[14]).toContain('[unclear thing]');
    // The employee signs and dates the acceptance by hand.
    expect(lines.slice(16).join('\n')).toBe('Acceptance\nName: ____________     Date: ____________\nSignature: ____________');
    expect(r.linked.map((x) => x.key)).toContain('reporting_manager');
    expect(r.unlinked.length).toBeGreaterThan(0);
    expect(unknownPlaceholders(r.body)).toEqual([]);
  });

  it('knows the usual names for each detail', () => {
    expect(offerPlaceholderFor("Candidate's Name")).toBe('employee_name');
    expect(offerPlaceholderFor('DOJ')).toBe('date_of_joining');
    expect(offerPlaceholderFor('Reports To')).toBe('reporting_manager');
    expect(offerPlaceholderFor('Salary Breakup')).toBe('salary_table');
    expect(offerPlaceholderFor('favourite colour')).toBeNull();
    expect(detectOfferPlaceholders('Dear [Candidate Name],').body).toBe('Dear {{first_name}},');
  });
});

describe('offer letters: salary breakdown, clauses and blocks', () => {
  const salary = [
    { label: 'Basic', kind: 'earning' as const, monthly: '25000' },
    { label: 'HRA', kind: 'earning' as const, monthly: '10000' },
    { label: 'KRA', kind: 'variable' as const, monthly: '5000' },
    { label: 'PF (employer)', kind: 'benefit' as const, monthly: '1800' },
    { label: 'PF', kind: 'deduction' as const, monthly: '1800' },
  ];

  it('builds the table with gross, CTC and take-home', () => {
    const t = offerSalaryTable(salary)!;
    expect(t.sections.map((s) => s.title)).toEqual(['Fixed pay', 'Variable pay', 'Employer contributions', 'Deductions from salary']);
    expect(t.sections[0]!.total).toEqual({ label: 'Gross salary (A)', monthly: '₹35,000', annual: '₹4,20,000' });
    expect(t.ctc).toEqual({ monthly: '₹41,800', annual: '₹5,01,600' });
    expect(t.takeHome?.monthly).toBe('₹33,200');
  });

  it('fills the standard template: CTC from the breakdown, ticked clauses, Annexure on its own page', () => {
    const blocks = renderOfferBlocks(DEFAULT_OFFER_TEMPLATE.body, { employee_name: 'Riya Kapoor', designation: 'Engineer' }, {
      salary, clauses: DEFAULT_OFFER_TEMPLATE.clauses.map((c) => ({ ...c })),
    });
    const text = blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n');
    expect(text).toContain('**₹5,01,600**');
    expect(text).toContain('Rupees Five Lakh One Thousand Six Hundred Only');
    expect(text).toContain('7. Notice period');
    expect(text).not.toContain('Non-solicitation');
    expect(blocks.some((b) => b.type === 'salary')).toBe(true);
    expect(blocks.findIndex((b) => b.type === 'pagebreak')).toBeLessThan(blocks.findIndex((b) => b.type === 'salary'));
  });

  it('adds clauses before the sign-off and the breakdown at the end when the wording has no place for them', () => {
    const t = renderOfferLetter('Dear {{first_name}},\n\nWelcome.\n\nYours sincerely,\nHR', { employee_name: 'Riya Kapoor' }, { salary, clauses: [{ title: 'Travel', body: 'You may travel.', on: true }] });
    expect(t.indexOf('Travel')).toBeLessThan(t.indexOf('Yours sincerely'));
    expect(t).toContain('Annexure A: Salary breakdown');
    expect(t).toContain('Total cost to company (CTC) | ₹41,800 | ₹5,01,600');
  });

  it('splits bold runs', () => {
    expect(offerInlineRuns('Pay **₹6,00,000** a year')).toEqual([{ text: 'Pay ', bold: false }, { text: '₹6,00,000', bold: true }, { text: ' a year', bold: false }]);
    expect(offerInlineRuns('a ** b')).toEqual([{ text: 'a ', bold: false }, { text: '** b', bold: false }]);
  });
});
