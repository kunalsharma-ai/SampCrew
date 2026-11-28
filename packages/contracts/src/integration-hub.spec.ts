import { describe, expect, it } from 'vitest';
import {
  customProviderDef, customProviderInput, defaultHubPlanRule, EMPTY_COMPANY_ACCESS, HUB_CATEGORIES, HUB_PROVIDERS, hubAccessFor, hubActions, templateFields,
} from './integration-hub';

const RUNTIME = new Set(['text', 'to', 'now']);

describe('API & Integrations catalogue', () => {
  it('has unique keys, known categories and every category filled', () => {
    const keys = HUB_PROVIDERS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    const cats = new Set(HUB_CATEGORIES.map((c) => c.key));
    for (const p of HUB_PROVIDERS) expect(cats.has(p.category), p.key).toBe(true);
    for (const c of cats) expect(HUB_PROVIDERS.some((p) => p.category === c), c).toBe(true);
    expect(HUB_PROVIDERS.length).toBeGreaterThan(180);
  });

  it('covers the providers Kunal listed', () => {
    const want = ['smtp', 'outlook', 'microsoft_365', 'gmail', 'google_workspace', 'whatsapp_cloud', 'twilio', 'slack', 'microsoft_teams', 'telegram', 'salesforce', 'hubspot', 'zoho_crm', 'pipedrive', 'freshsales',
      'tally', 'quickbooks', 'xero', 'zoho_books', 'google_drive', 'onedrive', 'dropbox', 'sharepoint', 'amazon_s3', 'jira', 'trello', 'asana', 'clickup', 'monday', 'notion', 'google_oauth', 'microsoft_entra',
      'sso_saml', 'ldap', 'two_factor', 'google_analytics', 'power_bi', 'tableau', 'looker_studio', 'incoming_webhook', 'outgoing_webhooks', 'api_keys', 'custom_api', 'stripe', 'razorpay', 'paypal', 'payu',
      'openai', 'anthropic', 'zapier', 'make', 'n8n', 'surveymonkey', 'qualtrics', 'cint', 'forsta', 'careers_website', 'sampconnect'];
    for (const k of want) expect(HUB_PROVIDERS.some((p) => p.key === k), k).toBe(true);
  });

  it('only uses placeholders that the provider has a field for', () => {
    for (const p of HUB_PROVIDERS) {
      const fields = new Set(p.fields.map((f) => f.key));
      const templates = [p.test?.url, p.test?.body, ...Object.values(p.test?.headers ?? {}), p.api?.base, ...Object.values(p.api?.headers ?? {}), ...Object.values(p.api?.query ?? {}), p.message?.url, p.message?.body].filter(Boolean) as string[];
      for (const t of templates) for (const f of templateFields(t)) expect(fields.has(f) || RUNTIME.has(f), `${p.key}: {{${f}}}`).toBe(true);
      if (p.build === 'page') expect(p.manageHref, p.key).toBeTruthy();
      if (p.message?.needsTo) expect(p.message.body ?? p.message.url).toContain('{{to}}');
      expect(p.steps.length, p.key).toBeGreaterThanOrEqual(2);
    }
  });

  it('works out access from the catalogue, the plan and the company', () => {
    const slack = HUB_PROVIDERS.find((p) => p.key === 'slack')!;
    const jira = HUB_PROVIDERS.find((p) => p.key === 'jira')!;
    const all = defaultHubPlanRule('enterprise', true);
    const basic = defaultHubPlanRule('starter', false);
    expect(hubAccessFor(jira, 'offered', all, EMPTY_COMPANY_ACCESS)).toBe('included');
    expect(hubAccessFor(jira, 'offered', basic, EMPTY_COMPANY_ACCESS)).toBe('not_in_plan');
    expect(hubAccessFor(slack, 'offered', basic, EMPTY_COMPANY_ACCESS)).toBe('included');
    expect(hubAccessFor(jira, 'offered', { ...basic, addonProviders: ['jira'] }, EMPTY_COMPANY_ACCESS)).toBe('addon');
    expect(hubAccessFor(jira, 'offered', basic, { ...EMPTY_COMPANY_ACCESS, granted: ['jira'] })).toBe('granted');
    expect(hubAccessFor(jira, 'offered', all, { ...EMPTY_COMPANY_ACCESS, blockedCategories: ['productivity'] })).toBe('blocked');
    expect(hubAccessFor(jira, 'hidden', all, { ...EMPTY_COMPANY_ACCESS, granted: ['jira'] })).toBe('withdrawn');
    expect(hubAccessFor(jira, 'offered', { ...basic, categories: ['productivity'] }, EMPTY_COMPANY_ACCESS)).toBe('included');
  });

  it('turns a Console-made provider into a connector that each company fills in', () => {
    const input = customProviderInput.parse({ name: 'Acme Panel', category: 'survey', description: 'Acme research panel API', baseUrl: '', auth: 'header', authName: 'X-Acme-Key', testPath: '/me', extraFields: [{ key: 'panelId', label: 'Panel id' }] });
    const d = customProviderDef('x_acme_panel', input);
    expect(d.fields.map((f) => f.key)).toEqual(['baseUrl', 'panelId', 'apiKey']);
    expect(d.api?.headers).toEqual({ 'X-Acme-Key': '{{apiKey}}' });
    expect(d.test?.url).toBe('{{baseUrl}}/me');
    expect(hubActions(d)).toEqual(['call']);
    // Not offered to anyone until the Console offers it.
    expect(hubAccessFor(d, undefined, defaultHubPlanRule('enterprise', true), EMPTY_COMPANY_ACCESS)).toBe('withdrawn');
    expect(hubAccessFor(d, 'offered', defaultHubPlanRule('enterprise', true), EMPTY_COMPANY_ACCESS)).toBe('not_in_plan');
  });
});
