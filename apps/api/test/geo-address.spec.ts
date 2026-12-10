import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Country > State > City > PIN / postal code from the predefined list (10 December 2026, Kunal): the lists are served
 * to every form, and every address the API saves is checked against them (the postal code against the country and,
 * in India, the state), with spellings tidied. Imports warn and go ahead instead of stopping.
 */
describe('countries, states, cities and postal codes', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let hr: string;
  let employeeId: string;
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  const fieldErrors = (res: { status: number; body: unknown }) => {
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    return Object.fromEntries(((res.body as { error: { details: { path: string; message: string }[] } }).error.details).map((d) => [d.path, d.message]));
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    const m = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    hr = (await loginWithMfa(app, pool, m.email)).accessToken;
    employeeId = ok(await api(app, hr).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Asha', lastName: 'Rao', dateOfJoining: '2025-01-01', probationMonths: 0, membershipId: m.membershipId,
      onboardingTemplateId: null, workEmail: 'asha@work.example',
    }), 201).employee.id;
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('serves the lists without a sign-in, cached for a day', async () => {
    const countries = await api(app).get('/geo/countries');
    expect(ok(countries).countries.length).toBeGreaterThanOrEqual(245);
    expect(countries.headers['cache-control']).toContain('max-age=86400');
    expect(ok(await api(app).get('/geo/countries/IN/states')).states).toHaveLength(36);
    expect(ok(await api(app).get('/geo/countries/IN/states/HR/cities')).cities).toContain('Gurugram');
    expect(ok(await api(app).get('/geo/search?q=bengal')).places[0]).toMatchObject({ city: 'Bengaluru', state: 'Karnataka', country: 'India' });
    expect((await api(app).get('/geo/countries/ZZ/states')).status).toBe(404);
    expect((await api(app).get('/geo/countries/IN/states/ZZ/cities')).status).toBe(404);
  });

  it('checks the profile address: state of the country, PIN code of the state, and tidies the spelling', async () => {
    const base = { line1: '12 MG Road', line2: '', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' };
    const send = (current: Record<string, string>) => api(app, hr).put(`/profile/${employeeId}/sections/address`).send({ current, permanentSameAsCurrent: true, permanent: null });
    expect(fieldErrors(await send({ ...base, postalCode: '110001' }))['current.postalCode']).toMatch(/not in Maharashtra.*Delhi/);
    expect(fieldErrors(await send({ ...base, state: 'California' }))['current.state']).toMatch(/not a state of India/);
    expect(fieldErrors(await send({ ...base, country: 'Atlantis' }))['current.country']).toBeTruthy();
    expect(fieldErrors(await send({ ...base, postalCode: '41100' }))['current.postalCode']).toMatch(/6 digits/);
    ok(await send({ ...base, city: 'poona', state: 'maharashtra', country: 'IN', postalCode: '411 001' }));
    const p = ok(await api(app, hr).get(`/profile/${employeeId}`));
    expect(p.sections.address.current).toMatchObject({ city: 'Pune', state: 'Maharashtra', country: 'India', postalCode: '411001' });
  });

  it('checks the address on Add Employee', async () => {
    const hire = (address: Record<string, string>) => api(app, hr).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Ravi', lastName: 'Kumar', dateOfJoining: '2025-02-01', probationMonths: 0, onboardingTemplateId: null,
      workEmail: `ravi.${Math.random().toString(36).slice(2, 7)}@work.example`, address,
    });
    expect(fieldErrors(await hire({ country: 'India', state: 'Karnataka', city: 'Bengaluru', postalCode: '400001' })).postalCode).toMatch(/Maharashtra/);
    const id = ok(await hire({ country: 'India', city: 'Bangalore', postalCode: '560001', line1: '1 Residency Road' }), 201).employee.id;
    const p = ok(await api(app, hr).get(`/profile/${id}`));
    expect(p.sections.address.current).toMatchObject({ city: 'Bengaluru', state: 'Karnataka', country: 'India', postalCode: '560001' });
  });

  it('checks a location: the region is a state of its country', async () => {
    const loc = (body: Record<string, unknown>) => api(app, hr).post('/org/locations').send({ name: `Plant ${Math.random().toString(36).slice(2, 6)}`, legalEntityId: t.legalEntityId, timezone: 'Asia/Kolkata', countryCode: 'IN', ...body });
    expect(fieldErrors(await loc({ region: 'Texas', city: 'Austin' })).region).toMatch(/not a state of India/);
    expect(fieldErrors(await loc({ region: 'Haryana', city: 'Pune' })).city).toMatch(/not in Haryana/);
    const made = ok(await loc({ city: 'Gurgaon', postalCode: '122003' }), 201);
    expect(made).toMatchObject({ city: 'Gurugram', region: 'Haryana', postalCode: '122003' });
    expect(fieldErrors(await api(app, hr).patch(`/org/locations/${made.id}`).send({ postalCode: '560001' })).postalCode).toMatch(/Karnataka/);
  });
});
