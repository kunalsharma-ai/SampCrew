import { describe, expect, it } from 'vitest';
import { detectMailProvider, effectiveSmtpSecurity, explainMailError } from './email-connections';
import { MAIL_PRESETS } from './integration-hub';

describe('SMTP port and security always agree', () => {
  it('port 465 is implicit TLS whatever was picked (465 + STARTTLS hangs until "Greeting never received")', () => {
    expect(effectiveSmtpSecurity(465, 'starttls')).toBe('tls');
    expect(effectiveSmtpSecurity(465, 'none')).toBe('tls');
    expect(effectiveSmtpSecurity(465, 'tls')).toBe('tls');
  });
  it('ports 587, 25 and 2525 upgrade with STARTTLS (SSL/TLS there fails with "wrong version number")', () => {
    for (const port of [587, 25, 2525]) {
      expect(effectiveSmtpSecurity(port, 'tls')).toBe('starttls');
      expect(effectiveSmtpSecurity(port, 'starttls')).toBe('starttls');
    }
    // Plain SMTP stays plain on test servers.
    expect(effectiveSmtpSecurity(2525, 'none')).toBe('none');
  });
  it('any other port keeps what was chosen', () => {
    expect(effectiveSmtpSecurity(8465, 'tls')).toBe('tls');
    expect(effectiveSmtpSecurity(1025, 'starttls')).toBe('starttls');
  });
});

describe('Zoho servers', () => {
  it('a company domain on Zoho (India) uses smtppro.zoho.in on 465 SSL/TLS', () => {
    expect(detectMailProvider('hr@frequent.example', ['mx.zoho.in', 'mx2.zoho.in'])).toEqual({ provider: 'zoho', server: { host: 'smtppro.zoho.in', port: 465, security: 'tls' } });
    expect(detectMailProvider('hr@acme.example', ['mx.zoho.com']).server?.host).toBe('smtppro.zoho.com');
  });
  it('a personal Zoho address uses smtp.zoho.*', () => {
    expect(detectMailProvider('me@zoho.in').server).toEqual({ host: 'smtp.zoho.in', port: 465, security: 'tls' });
    expect(detectMailProvider('me@zohomail.com').server?.host).toBe('smtp.zoho.com');
  });
  it('the Zoho preset is the company-domain server', () => {
    expect(MAIL_PRESETS.zoho).toMatchObject({ host: 'smtppro.zoho.in', port: 465, security: 'tls' });
  });
});

describe('mail errors in plain words', () => {
  it('"Greeting never received" points at the port and security', () => {
    const p = explainMailError('Greeting never received', 'zoho');
    expect(p.title).toMatch(/port and security do not match/);
    expect(p.fix).toMatch(/465 needs "SSL\/TLS"/);
  });
  it('a refused password stays "not accepted"', () => {
    expect(explainMailError('Invalid login: 535 5.7.8 Authentication Failed', 'zoho').title).toBe('The password was not accepted');
  });
  it('a timeout is still "did not answer"', () => {
    expect(explainMailError('Connection timeout', 'custom').title).toBe('The mail server did not answer');
  });
});
