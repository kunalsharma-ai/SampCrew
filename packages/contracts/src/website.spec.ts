import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEBSITE_SETTINGS, FEATURE_SLUGS, findWebsiteRedirect, LEGACY_SIGN_IN_PATH, SITE_PAGES, websiteEnquiryInput, websitePageLabel, websiteSettings,
  websiteSettingsInput,
} from './index';

describe('one sign-in address for every workspace', () => {
  it('recognises the old per-level sign-in addresses', () => {
    for (const p of ['/hr-login', '/super-login', '/employee-login', '/manager/login', '/admin-login', '/hr-workspace-login', '/workforce/sign-in', '/signin', '/sign-in', '/log-in', '/HR-Login/']) {
      expect(LEGACY_SIGN_IN_PATH.test(p), p).toBe(true);
    }
  });
  it('leaves other pages alone', () => {
    for (const p of ['/features', '/hr-policies', '/employees', '/login-help', '/super', '/team-status']) expect(LEGACY_SIGN_IN_PATH.test(p), p).toBe(false);
  });
});

describe('website settings', () => {
  it('fills every section with defaults', () => {
    expect(websiteSettings.parse({})).toEqual(DEFAULT_WEBSITE_SETTINGS);
  });
  it('a change to one section leaves the other sections out, so saved redirects survive', () => {
    const v = websiteSettingsInput.parse({ analytics: { ga4Id: 'G-ABC1234' } });
    expect(Object.keys(v)).toEqual(['analytics']);
    expect(v.analytics).toEqual({ ga4Id: 'G-ABC1234', gtmId: '', googleVerification: '', bingVerification: '' });
  });
  it('checks analytics IDs, social addresses and lengths', () => {
    expect(websiteSettingsInput.safeParse({ analytics: { ga4Id: 'UA-1234' } }).success).toBe(false);
    expect(websiteSettingsInput.safeParse({ analytics: { gtmId: 'GTM-AB12CD' } }).success).toBe(true);
    expect(websiteSettingsInput.safeParse({ contact: { linkedin: 'javascript:alert(1)' } }).success).toBe(false);
    expect(websiteSettingsInput.safeParse({ seo: { pages: { home: { title: 'x'.repeat(71) } } } }).success).toBe(false);
  });
  it('refuses redirects of the home and sign-in pages, and a redirect to itself', () => {
    for (const from of ['/', '/login', '/login/', '/website']) expect(websiteSettingsInput.safeParse({ redirects: [{ from, to: '/features' }] }).success, from).toBe(false);
    expect(websiteSettingsInput.safeParse({ redirects: [{ from: '/a', to: '/a' }] }).success).toBe(false);
    expect(websiteSettingsInput.safeParse({ redirects: [{ from: '/old-pricing', to: 'https://example.com/pricing' }] }).success).toBe(true);
  });
  it('finds a redirect whatever the case or trailing slash', () => {
    const list = [{ from: '/Old-Page', to: '/features', permanent: true }];
    expect(findWebsiteRedirect(list, '/old-page/')?.to).toBe('/features');
    expect(findWebsiteRedirect(list, '/other')).toBeNull();
  });
});

describe('the website pages', () => {
  it('lists every page once, with a feature page for each of the 15 features', () => {
    const keys = SITE_PAGES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(SITE_PAGES.map((p) => p.path)).size).toBe(keys.length);
    expect(FEATURE_SLUGS).toHaveLength(15);
    for (const s of FEATURE_SLUGS) expect(keys).toContain(`feature:${s}`);
    expect(websitePageLabel('feature:payroll-compensation')).toBe('Feature: Payroll compensation');
    expect(websitePageLabel('why')).toBe('Why SampCrew');
  });
});

describe('website enquiries', () => {
  const ok = { name: 'Asha Rao', email: 'asha@example.com', company: 'Example Co', consent: true as const };
  it('needs consent and a real email, and fills the rest', () => {
    expect(websiteEnquiryInput.parse(ok)).toMatchObject({ topic: 'demo', message: '', website: '' });
    expect(websiteEnquiryInput.safeParse({ ...ok, consent: false }).success).toBe(false);
    expect(websiteEnquiryInput.safeParse({ ...ok, email: 'nope' }).success).toBe(false);
  });
  it('refuses a filled bot trap field', () => {
    expect(websiteEnquiryInput.safeParse({ ...ok, website: 'http://spam' }).success).toBe(false);
  });
});
