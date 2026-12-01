import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TokenService } from '../src/platform/auth/token.service';
import { createApp } from './helpers';

/**
 * The request limit counts per signed-in person (1 December 2026): a whole office behind one internet address no longer
 * shares one allowance. Requests without a valid sign-in still count per address.
 */
describe('request limit per person', () => {
  let app: INestApplication;
  const saved = { limit: process.env.API_RATE_LIMIT_PER_MINUTE, on: process.env.CREW_TEST_RATE_LIMITS };
  beforeAll(async () => {
    process.env.API_RATE_LIMIT_PER_MINUTE = '5';
    process.env.CREW_TEST_RATE_LIMITS = 'true';
    app = await createApp();
  });
  afterAll(async () => {
    await app.close();
    process.env.API_RATE_LIMIT_PER_MINUTE = saved.limit;
    process.env.CREW_TEST_RATE_LIMITS = saved.on;
  });

  const call = (ip: string, token?: string) => {
    const r = request(app.getHttpServer()).get('/api/v1/me').set('x-forwarded-for', ip);
    return (token ? r.set('authorization', `Bearer ${token}`) : r).then((res) => res.status);
  };

  it('gives each signed-in person on the same address their own allowance', async () => {
    const tokens = app.get(TokenService);
    const sign = () => tokens.signAccess({ sub: randomUUID(), tid: randomUUID(), mid: randomUUID(), sid: randomUUID(), mfa: false });
    const [a, b] = await Promise.all([sign(), sign()]);
    const office = '198.51.100.20';
    const first: number[] = [];
    for (let i = 0; i < 6; i++) first.push(await call(office, a));
    // Five answered (by the sign-in check: these people do not exist), the sixth is over the limit.
    expect(first.slice(0, 5).every((s) => s !== 429)).toBe(true);
    expect(first[5]).toBe(429);
    // A colleague behind the same address is not affected.
    expect(await call(office, b)).not.toBe(429);
  });

  it('still limits requests without a valid sign-in by address, whatever token they send', async () => {
    const ip = '198.51.100.21';
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push(await call(ip, i % 2 ? `forged.${i}.token` : undefined));
    expect(statuses[5]).toBe(429);
  });
});
