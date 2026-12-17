import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createTransport } from 'nodemailer';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classifyMailError, CommCredentials } from '../src/modules/communication-settings/comm-credentials';
import { encryptField } from '../src/platform/auth/crypto';
import type { AppConfig } from '../src/platform/config/config';
import { smtpOptions as consoleSmtpOptions } from '../src/platform/integrations/platform-integrations.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Why an approved-request email can stay at "Sending" with "Greeting never received" (17 December 2026): on an
 * implicit-TLS port (465) the server waits for the TLS handshake before it says hello, while a client that was told
 * STARTTLS waits for that hello first. Both wait until the greeting timeout. SampCrew now always speaks TLS on 465
 * and STARTTLS on 587/25, whatever the form said, and says so in plain words when a greeting never comes.
 */
describe('SMTP port and security: the "Greeting never received" fix', () => {
  const key = randomBytes(32).toString('base64');
  const otherKey = randomBytes(32).toString('base64');
  const creds = (keys = key) => new CommCredentials({} as any, { INTEGRATIONS_ALLOW_PRIVATE_URLS: 'true', fieldKeys: keys } as AppConfig);
  const row = (over: Record<string, unknown>) => ({
    id: 'c1', tenant_id: 't1', host: '127.0.0.1', port: 587, security: 'starttls', auth_method: 'password',
    email: 'hr@frequent.example', username: 'hr@frequent.example', secrets_enc: encryptField(JSON.stringify({ password: 'app-pass' }), key), ...over,
  });

  // A server that speaks TLS from the first byte, like smtppro.zoho.in:465 (smtp-server's built-in test certificate).
  let tlsServer: SMTPServer;
  let tlsPort = 0;
  const received: string[] = [];
  beforeAll(async () => {
    tlsServer = new SMTPServer({
      secure: true, authOptional: true, logger: false,
      onData(stream, session, cb) {
        stream.resume();
        stream.on('end', () => { received.push(session.envelope.rcptTo.map((r) => r.address).join(',')); cb(); });
      },
    });
    // The client that gave up on the greeting drops its socket; that is expected here, not a test failure.
    tlsServer.on('error', () => undefined);
    await new Promise<void>((resolve) => tlsServer.listen(0, '127.0.0.1', resolve));
    tlsPort = ((tlsServer as any).server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => tlsServer.close(() => resolve())));

  it('reproduces the bug: STARTTLS against an implicit-TLS port never gets a greeting', async () => {
    const t = createTransport({ host: '127.0.0.1', port: tlsPort, secure: false, requireTLS: true, greetingTimeout: 1500, connectionTimeout: 3000, tls: { rejectUnauthorized: false } });
    await expect(t.verify()).rejects.toThrow(/Greeting never received/);
    t.close();
    expect(classifyMailError('Greeting never received', 'zoho')).toMatchObject({ code: 'connection', title: expect.stringMatching(/port and security do not match/) });
  });

  it('the same server works with SSL/TLS, the mode SampCrew now always uses on 465', async () => {
    const t = createTransport({ host: '127.0.0.1', port: tlsPort, secure: true, greetingTimeout: 3000, tls: { rejectUnauthorized: false } });
    await t.sendMail({ from: 'hr@frequent.example', to: 'admin@frequent.example', subject: 'Early leaving', text: 'Approved' });
    t.close();
    expect(received).toContain('admin@frequent.example');
  });

  it('a Mail setup connection saved as 465 + STARTTLS connects with TLS; 587 + SSL/TLS with STARTTLS', async () => {
    const on465 = await creds().smtpOptions(row({ port: 465, security: 'starttls' }));
    expect(on465).toMatchObject({ port: 465, secure: true, requireTLS: false, greetingTimeout: 10_000 });
    const on587 = await creds().smtpOptions(row({ port: 587, security: 'tls' }));
    expect(on587).toMatchObject({ port: 587, secure: false, requireTLS: true });
    // The saved app password is decrypted and the full address is the user name (Zoho, Gmail and Microsoft 365 want that).
    expect(on465.auth).toEqual({ user: 'hr@frequent.example', pass: 'app-pass' });
  });

  it('the Console email server gets the same port rule and timeouts, so a silent server cannot hold the queue', () => {
    expect(consoleSmtpOptions({ host: 'smtp.example.com', port: 465, security: 'starttls', username: 'u' }, { password: 'p' })).toMatchObject({ secure: true, requireTLS: false, greetingTimeout: 10_000, connectionTimeout: 10_000 });
  });

  it('a saved password the server cannot decrypt is reported as such, never sent as an empty password (a misleading 535)', async () => {
    await expect(creds(otherKey).smtpOptions(row({}))).rejects.toThrow(/SavedPasswordUnreadable/);
    expect(classifyMailError('SavedPasswordUnreadable: ...', 'zoho')).toMatchObject({ code: 'auth', title: 'The saved password can no longer be read' });
    // A password typed for a test is used as typed.
    expect((await creds(otherKey).smtpOptions(row({}), 'typed')).auth).toEqual({ user: 'hr@frequent.example', pass: 'typed' });
  });

  it('Zoho\'s "535 Authentication Failed" stays a password problem', () => {
    expect(classifyMailError('Invalid login: 535 Authentication Failed', 'zoho')).toMatchObject({ code: 'auth', title: 'The password was not accepted' });
  });
});
