import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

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
  let asha: string;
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
    ok(await api(app, hr).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Hana', lastName: 'HR', dateOfJoining: '2025-01-01', probationMonths: 0, membershipId: m.membershipId,
      onboardingTemplateId: null, workEmail: 'hana@work.example',
    }), 201);
    const a = await addMember(pool, t, { name: 'Asha Rao' });
    employeeId = ok(await api(app, hr).post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Asha', lastName: 'Rao', dateOfJoining: '2025-01-01', probationMonths: 0, membershipId: a.membershipId,
      onboardingTemplateId: null, workEmail: 'asha@work.example',
    }), 201).employee.id;
    asha = (await login(app, a.email)).accessToken;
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

  it('an address change carries address proof files that HR sees and approves with it', async () => {
    const proof = ok(await api(app, asha).post(`/employees/${employeeId}/documents`).field('category', 'address_proof').field('title', 'Address proof').attach('file', PDF, { filename: 'electricity-bill.pdf', contentType: 'application/pdf' }), 201);
    const current = { line1: '4 FC Road', line2: '', city: 'Pune', state: 'Maharashtra', postalCode: '411004', country: 'India' };
    const u = ok(await api(app, asha).post(`/profile/${employeeId}/updates`).send({ section: 'address', data: { current, permanentSameAsCurrent: true, permanent: null, proofDocumentIds: [proof.id] } }), 201);
    const review = ok(await api(app, hr).get(`/profile/updates/${u.id}`));
    expect(review.documents).toEqual(expect.arrayContaining([expect.objectContaining({ id: proof.id, fileName: 'electricity-bill.pdf' })]));
    expect(review.changes.find((c: { field: string }) => c.field === 'proofDocumentIds.0')).toMatchObject({ kind: 'file', label: 'Address proof 1', old: null, newFile: { id: proof.id } });
    ok(await api(app, hr).post(`/profile/updates/${u.id}/decide`).send({ decision: 'approve' }));
    expect(ok(await api(app, asha).get('/profile/me')).sections.address).toMatchObject({ current: { city: 'Pune', postalCode: '411004' }, proofDocumentIds: [proof.id] });
    // Another person's file cannot be attached, and there is a limit.
    const other = ok(await api(app, hr).get('/profile/me')).employee.id as string;
    const theirs = ok(await api(app, hr).post(`/employees/${other}/documents`).field('category', 'address_proof').field('title', 'X').attach('file', PDF, { filename: 'x.pdf', contentType: 'application/pdf' }), 201);
    expect((await api(app, asha).post(`/profile/${employeeId}/updates`).send({ section: 'address', data: { current, permanentSameAsCurrent: true, permanent: null, proofDocumentIds: [proof.id, theirs.id] } })).status).toBe(400);
    expect(fieldErrors(await api(app, asha).post(`/profile/${employeeId}/updates`).send({ section: 'address', data: { current, proofDocumentIds: Array.from({ length: 6 }, () => proof.id) } })).proofDocumentIds).toMatch(/up to 5/);
  });

  it('bank details carry a cancelled cheque or other bank documents for HR', async () => {
    const cheque = ok(await api(app, asha).post(`/employees/${employeeId}/documents`).field('category', 'other').field('title', 'Cancelled cheque').attach('file', PDF, { filename: 'cheque.pdf', contentType: 'application/pdf' }), 201);
    const letter = ok(await api(app, asha).post(`/employees/${employeeId}/documents`).field('category', 'other').field('title', 'Cancelled cheque').attach('file', PDF, { filename: 'bank-letter.pdf', contentType: 'application/pdf' }), 201);
    const bank = { accountHolderName: 'Asha Rao', bankName: 'State Bank of India', accountNumber: '123456789012', ifsc: 'SBIN0001234', branchName: null, accountType: 'savings', proofDocumentIds: [cheque.id, letter.id] };
    const u = ok(await api(app, asha).post(`/profile/${employeeId}/updates`).send({ section: 'bank', data: bank }), 201);
    const review = ok(await api(app, hr).get(`/profile/updates/${u.id}`));
    const files = review.changes.filter((c: { field: string }) => c.field.startsWith('proofDocumentIds.'));
    expect(files.map((c: { label: string }) => c.label)).toEqual(['Cancelled cheque / bank document 1', 'Cancelled cheque / bank document 2']);
    expect(files[0]).toMatchObject({ kind: 'file', new: 'Cancelled cheque (cheque.pdf)', newFile: { id: cheque.id } });
    ok(await api(app, hr).post(`/profile/updates/${u.id}/decide`).send({ decision: 'approve' }));
    expect(ok(await api(app, asha).get('/profile/me')).sections.bank).toMatchObject({ accountNumber: '••••••••9012', proofDocumentIds: [cheque.id, letter.id] });
  });

  it('India IDs: Aadhaar is exactly 12 digits and PAN is 5 letters, 4 digits, 1 letter', async () => {
    const send = (data: Record<string, unknown>) => api(app, hr).put(`/profile/${employeeId}/sections/identity`).send({ otherIdType: null, otherIdNumber: null, ...data });
    expect(fieldErrors(await send({ aadhaar: '12345678901', pan: null })).aadhaar).toMatch(/exactly 12 digits/);
    expect(fieldErrors(await send({ aadhaar: '1234567890AB', pan: null })).aadhaar).toMatch(/12 digits/);
    expect(fieldErrors(await send({ aadhaar: null, pan: 'ABCD12345F' })).pan).toMatch(/5 letters, 4 digits and 1 letter/);
    expect(fieldErrors(await send({ aadhaar: null, pan: 'ABCDE1234' })).pan).toBeTruthy();
    ok(await send({ aadhaar: '1234-5678-9012', pan: 'abcde 1234 f' }));
    // HR's tax and national ID boxes follow the same rules for an Indian legal entity.
    expect(fieldErrors(await api(app, hr).put(`/employees/${employeeId}/sensitive`).send({ taxId: 'NOTAPAN' })).taxId).toMatch(/PAN/);
    expect(fieldErrors(await api(app, hr).put(`/employees/${employeeId}/sensitive`).send({ nationalId: '1234' })).nationalId).toMatch(/12 digits/);
    ok(await api(app, hr).put(`/employees/${employeeId}/sensitive`).send({ taxId: 'abcde1234f', nationalId: '1234 5678 9012' }));
    expect(ok(await api(app, hr).get(`/employees/${employeeId}/sensitive`))).toMatchObject({ taxId: 'ABCDE1234F', nationalId: '123456789012' });
  });
});
