import type { INestApplication } from '@nestjs/common';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cookieToken } from '../src/platform/auth/auth.guard';
import { clockEvent } from '../src/modules/events/events.controller';
import { adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** The server clock stream (GET /api/v1/events, 4 December 2026): cookie sign-in, a "time" event every second. */
describe('server clock events', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let base: string;
  let token: string;

  beforeAll(async () => {
    app = await createApp();
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    pool = adminPool();
    t = await createTenant(pool);
    token = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
  });

  /** Opens the stream and collects blocks until `count` time events arrived (or 6 seconds passed). */
  const open = (headers: Record<string, string>, count = 2) =>
    new Promise<{ res: IncomingMessage; blocks: string[]; times: { id: string; data: string; at: number }[] }>((resolve, reject) => {
      const req = httpRequest(`${base}/api/v1/events`, { headers: { accept: 'text/event-stream', ...headers } }, (res) => {
        const blocks: string[] = [];
        const times: { id: string; data: string; at: number }[] = [];
        let buf = '';
        const done = () => {
          clearTimeout(timer);
          req.destroy();
          resolve({ res, blocks, times });
        };
        const timer = setTimeout(done, 6000);
        if (res.statusCode !== 200) {
          res.resume();
          return done();
        }
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buf += chunk;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            blocks.push(block);
            if (/^event: time$/m.test(block)) times.push({ id: /^id: (.+)$/m.exec(block)![1]!, data: /^data: (.+)$/m.exec(block)![1]!, at: Date.now() });
            if (times.length >= count) return done();
          }
        });
      });
      req.on('error', (err) => (err.message.includes('socket hang up') ? undefined : reject(err)));
      req.end();
    });

  it('sends the server time at once and then every second, as YYYY-MM-DDTHH:MM:SS.sssZ with the Unix ms as id', async () => {
    const s = await open({ cookie: `authorization=Bearer ${token}` });
    expect(s.res.statusCode).toBe(200);
    expect(s.res.headers['content-type']).toContain('text/event-stream');
    expect(s.blocks[0]).toBe('retry: 3000');
    expect(s.times).toHaveLength(2);
    for (const e of s.times) {
      expect(e.data).toMatch(ISO_MS);
      expect(Number(e.id)).toBe(Date.parse(e.data));
      expect(Math.abs(Date.parse(e.data) - e.at)).toBeLessThan(1500);
    }
    // The second event comes on the next whole second.
    expect(Date.parse(s.times[1]!.data) % 1000).toBeLessThan(250);
    expect(Date.parse(s.times[1]!.data)).toBeGreaterThan(Date.parse(s.times[0]!.data));
  });

  it('signs in from the authorization cookie (with or without Bearer, encoded or not), the portal cookie or the header', async () => {
    expect((await open({ cookie: `theme=dark; authorization=${encodeURIComponent(`Bearer ${token}`)}` }, 1)).res.statusCode).toBe(200);
    expect((await open({ cookie: `authorization=${token}` }, 1)).res.statusCode).toBe(200);
    expect((await open({ cookie: `crew_at=${token}` }, 1)).res.statusCode).toBe(200);
    expect((await open({ authorization: `Bearer ${token}` }, 1)).res.statusCode).toBe(200);
  });

  it('refuses no key, a wrong key, and cookies on routes that are not streams', async () => {
    expect((await open({}, 1)).res.statusCode).toBe(401);
    expect((await open({ cookie: 'authorization=Bearer not-a-token' }, 1)).res.statusCode).toBe(401);
    // Cookies sign in only to the clock stream: every other route still needs the Authorization header.
    const me = await api(app).get('/me').set('cookie', `authorization=Bearer ${token}`);
    expect(me.status).toBe(401);
  });

  it('reads cookies the way browsers send them', () => {
    expect(cookieToken(undefined)).toBeUndefined();
    expect(cookieToken('a=1; authorization=Bearer abc.def.ghi; b=2')).toBe('abc.def.ghi');
    expect(cookieToken('Authorization="Bearer%20abc"')).toBe('abc');
    expect(cookieToken('crew_at=xyz')).toBe('xyz');
    expect(cookieToken('authorization=Bearer abc; crew_at=xyz')).toBe('abc');
    expect(cookieToken('authorization=; other=1')).toBeUndefined();
    expect(clockEvent(Date.UTC(2026, 11, 4, 13, 28, 0, 5))).toBe('event: time\nid: 1796390880005\ndata: 2026-12-04T13:28:00.005Z\n\n');
  });
});
