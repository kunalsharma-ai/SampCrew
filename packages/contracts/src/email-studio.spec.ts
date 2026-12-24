import { describe, expect, it } from 'vitest';
import {
  EMPTY_BRAND,
  renderStudioEmail,
  STUDIO_CATEGORIES,
  STUDIO_DESIGN_LIST,
  STUDIO_EVENTS,
  STUDIO_SAMPLE_VARS,
  STUDIO_VARIABLES,
  studioBlock,
  studioEventForTemplate,
  studioEventsForAudit,
  fillText,
  unknownVariables,
} from './index';

const brand = { ...EMPTY_BRAND, companyName: 'Acme', address: '12 MG Road', socials: { linkedin: 'https://linkedin.com/company/acme' } };

describe('Email Studio library', () => {
  it('covers every category of Kunal’s list with unique keys and valid blocks', () => {
    const keys = new Set(STUDIO_EVENTS.map((e) => e.key));
    expect(keys.size).toBe(STUDIO_EVENTS.length);
    for (const c of STUDIO_CATEGORIES) expect(STUDIO_EVENTS.filter((e) => e.category === c).length).toBeGreaterThanOrEqual(10);
    expect(STUDIO_EVENTS.length).toBeGreaterThanOrEqual(215);
    for (const e of STUDIO_EVENTS) for (const b of e.blocks) expect(studioBlock.safeParse(b).success, `${e.key} ${JSON.stringify(b)}`).toBe(true);
  });

  it('uses only variables SampCrew knows', () => {
    for (const e of STUDIO_EVENTS) expect(unknownVariables(JSON.stringify(e.blocks) + e.subject), e.key).toEqual([]);
  });

  it('maps every email SampCrew sends to an event', () => {
    expect(studioEventForTemplate('leave.approved', 'employee')?.key).toBe('employee.leave_approved');
    expect(studioEventForTemplate('invitation')?.category).toBe('account');
    expect(studioEventForTemplate('candidate.interview')?.key).toBe('recruitment.interview_invitation');
    expect(studioEventForTemplate('request.confirmation.wfh')?.key).toBe('employee.leave_submitted');
    expect(studioEventForTemplate('something.unknown')?.key).toBe('employee.general');
    expect(studioEventForTemplate('hr_policy.unheard')?.key).toBe('hr.general');
    expect(studioEventsForAudit('auth.login').map((e) => e.key)).toContain('account.new_device');
  });

  it('never leaves a raw {{variable}} or an empty gap', () => {
    expect(fillText('Hi {{employee_name}} {{leave_type|time off}} {{unknown_thing}}', {})).toBe('Hi the employee time off ');
  });
});

describe('Email Studio designs', () => {
  it('renders every design as email-safe HTML with fallbacks', () => {
    const e = STUDIO_EVENTS.find((x) => x.key === 'performance.recognition')!;
    for (const d of STUDIO_DESIGN_LIST) {
      const out = renderStudioEmail({
        design: d.key,
        subject: e.subject,
        preheader: e.preheader,
        blocks: e.blocks as never,
        vars: STUDIO_SAMPLE_VARS,
        brand,
        artBaseUrl: 'https://api.example.com/api/v1/email-studio/art',
        messageHtml: '<p>Great work</p>',
        unsubscribeUrl: 'https://x/u',
      });
      expect(out.html).toContain('role="presentation"');
      expect(out.html).toContain('max-width:600px');
      expect(out.html).toContain('@media only screen');
      expect(out.html).not.toMatch(/\{\{/);
      expect(out.html).not.toMatch(/<script/i);
      // Every coloured surface has a bgcolor fallback for Outlook.
      expect(out.html).toContain(`bgcolor="${d.page}"`);
      expect(out.html).toContain('https://api.example.com/api/v1/email-studio/art/trophy.png');
      expect(out.html).toContain('Unsubscribe');
      expect(out.text).toContain('Priya');
    }
  });

  it('escapes data and refuses unsafe links', () => {
    const out = renderStudioEmail({
      design: 'minimal',
      subject: 'Hi {{employee_name}}',
      blocks: [
        { type: 'text', text: 'Hello {{employee_name}}', align: 'left', size: 15 },
        { type: 'button', label: 'Go', url: '{{action_url}}', align: 'left' },
      ],
      vars: { employee_name: '<img src=x onerror=alert(1)>', action_url: 'javascript:alert(1)' },
      brand,
      artBaseUrl: '',
    });
    expect(out.html).not.toContain('<img src=x');
    expect(out.html).toContain('&lt;img');
    expect(out.html).not.toContain('javascript:');
  });

  it('documents every variable with a fallback or a sample', () => {
    for (const v of STUDIO_VARIABLES) expect(v.description.length).toBeGreaterThan(3);
  });
});

describe('Email Studio no-code builder (issue #199)', () => {
  const base = { subject: 'Hello', vars: STUDIO_SAMPLE_VARS, artBaseUrl: 'https://api.example/art', unsubscribeUrl: null };

  it('leaves hidden sections out of the email and its plain-text copy', () => {
    const r = renderStudioEmail({ ...base, design: 'corporate', brand, blocks: [{ type: 'heading', text: 'Shown title', size: 'l', align: 'left' }, { type: 'text', text: 'Secret paragraph', align: 'left', size: 15, hidden: true }] });
    expect(r.html).toContain('Shown title');
    expect(r.html).not.toContain('Secret paragraph');
    expect(r.text).not.toContain('Secret paragraph');
    expect(studioBlock.safeParse({ type: 'text', text: 'x', hidden: true }).success).toBe(true);
  });

  it('paints each part in the colour chosen in Branding, on any design, with readable text', () => {
    const colours = { header: '#7c3aed', background: '#fef9c3', card: '#fffdf5', heading: '#065f46', text: '#334155', button: '#facc15', link: '#be123c', footer: '#111827' };
    for (const design of ['corporate', 'minimal', 'card_layout'] as const) {
      const r = renderStudioEmail({ ...base, design, brand: { ...brand, colours, disclaimer: 'Confidential: for the named person only.' }, blocks: [{ type: 'heading', text: 'Title', size: 'l', align: 'left' }, { type: 'text', text: 'See [the policy](https://acme.example/p)', align: 'left', size: 15 }, { type: 'button', label: 'Open', url: 'https://acme.example', align: 'left' }] });
      for (const c of Object.values(colours)) expect(r.html, `${design} ${c}`).toContain(c);
      // A yellow button gets dark text; a dark footer light text.
      expect(r.html).toMatch(/#facc15[^>]*>[\s\S]{0,40}<a [^>]*color:#111827/);
      expect(r.html).toContain('Confidential: for the named person only.');
      expect(r.text).toContain('Confidential: for the named person only.');
    }
  });

  it('offers the requested ready-made designs, Card layout included', () => {
    const keys = STUDIO_DESIGN_LIST.map((d) => d.key);
    for (const k of ['corporate', 'minimal', 'modern_gradient', 'card_layout', 'dark_premium']) expect(keys).toContain(k);
  });
});

