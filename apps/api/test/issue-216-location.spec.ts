import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkModeService } from '../src/modules/attendance/work-mode.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/** The issue's office, and the reading the browser gave: the internet provider's area, accurate to about 15 km. */
const OFFICE = { latitude: 28.6519, longitude: 77.1909 };
const GUESS = { latitude: 28.635955, longitude: 77.142426, accuracyM: 15314 };

/**
 * Issue #216 (31 December 2026): an employee at the office was "Not verified" all day. A reading that is only an
 * internet-area guess decides nothing (never Work From Home, never office); check-in, check-out and Update my location
 * use one geofence rule; HR sees the same status as the employee, with the reading's accuracy, and the office network
 * settles the day.
 */
describe('issue #216: office attendance with rough browser locations', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let office: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const punch = (who: string, body: Record<string, unknown>, ip = '100.64.1.1') =>
    api(app, tokens[who]!).post('/attendance/punch').set('x-forwarded-for', ip).send({ clientEventId: `i216-${who}-${Math.random().toString(36).slice(2, 10)}`, direction: 'in', ...body });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    office = (await pool.insert('locations', { tenant_id: t.id, legal_entity_id: t.legalEntityId, name: 'Delhi Office', kind: 'office', timezone: 'Asia/Kolkata', country_code: 'IN' })).id as string;
    for (const key of ['ana', 'bo', 'cy', 'di']) {
      const m = await addMember(pool, t, { name: `${key} Staff` });
      const res = await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: key, lastName: 'Test', locationId: office, membershipId: m.membershipId, hrWorkspaceId: null });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      ids[key] = res.body.employee.id;
      tokens[key] = (await login(app, m.email)).accessToken;
    }
    await pool.tenant(t.id, async (tx) => {
      await app.get(WorkModeService).settings(tx);
      // Classify from long ago: a run just after midnight checks in on a shift day that started yesterday, before a
      // classify_from of "today" (the work-mode switch is new in each test workspace).
      await tx.collection('work_mode_settings').updateOne({}, { $set: { classify_from: '2020-01-01' } });
    });
    const g = await api(app, owner).put(`/attendance/work-mode/offices/${office}`).send({ ...OFFICE, radiusM: 200, networks: ['203.0.113.0/24'] });
    expect(g.status, JSON.stringify(g.body)).toBe(200);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('a check-in with a 15 km reading stays "Location too vague", and the day waits for verification (never home)', async () => {
    const r = await punch('ana', { locationStatus: 'ok', ...GUESS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.punch).toMatchObject({ workZone: 'unverified', verification: 'poor_accuracy' });
    const today = await api(app, tokens.ana!).get('/attendance/today');
    expect(today.body.workMode.state).toBe('pending_verification');
  });

  it('Update my location applies the same rule: a 15 km reading centred on the office settles nothing', async () => {
    const cp = await api(app, tokens.ana!).post('/attendance/work-mode/checkpoint').set('x-forwarded-for', '100.64.1.1').send({ locationStatus: 'ok', ...OFFICE, accuracyM: 15314 });
    expect(cp.status, JSON.stringify(cp.body)).toBe(201);
    expect(cp.body).toMatchObject({ zone: { zone: 'unverified', verification: 'poor_accuracy' }, settled: 0 });
  });

  it('a rough Wi-Fi reading centred inside the office counts as office on a check-in, as it already did on an update', async () => {
    const r = await punch('bo', { locationStatus: 'ok', latitude: OFFICE.latitude + 0.0005, longitude: OFFICE.longitude, accuracyM: 900 });
    expect(r.body.punch).toMatchObject({ workZone: 'office', place: 'Delhi Office', verification: 'verified' });
  });

  it('the same 15 km reading sent from the office network counts as office', async () => {
    const r = await punch('cy', { locationStatus: 'ok', ...GUESS }, '203.0.113.50');
    expect(r.body.punch).toMatchObject({ workZone: 'office', verification: 'network', signal: 'network' });
  });

  it('HR sees the same status as the employee, with the reading accuracy, and can correct the day', async () => {
    // The attendance day of the check-ins (just after midnight it is still yesterday's shift day), not the calendar date.
    const date = (await api(app, tokens.ana!).get('/attendance/today')).body.date as string;
    const reg = await api(app, owner).get(`/attendance/work-mode/register?from=${date}&to=${date}`);
    expect(reg.status, JSON.stringify(reg.body)).toBe(200);
    const row = (key: string) => reg.body.rows.find((x: { employeeId: string }) => x.employeeId === ids[key]);
    for (const key of ['ana', 'bo', 'cy']) {
      const mine = await api(app, tokens[key]!).get('/attendance/today');
      expect(row(key).mode, key).toBe(mine.body.workMode.state);
    }
    expect(row('ana').mode).toBe('pending_verification');
    const detail = await api(app, owner).get(`/attendance/work-mode/days/${ids.ana}/${date}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.punches[0]).toMatchObject({ verification: 'poor_accuracy', accuracyM: 15314 });
    expect(detail.body.checkpoints[0]).toMatchObject({ verification: 'poor_accuracy', accuracyM: 15314 });
    expect(typeof detail.body.checkpoints[0].distanceM).toBe('number');
    expect(detail.body.canVerify).toBe(true);
    const fixed = await api(app, owner).post('/attendance/work-mode/override').send({ employeeId: ids.ana, workDate: date, mode: 'office', reason: 'Seen at the office (issue #216)' });
    expect(fixed.status, JSON.stringify(fixed.body)).toBeLessThan(300);
    const after = await api(app, tokens.ana!).get('/attendance/today');
    expect(after.body.workMode.state).toBe('office');
  });
});
