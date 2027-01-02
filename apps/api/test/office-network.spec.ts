import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkModeService } from '../src/modules/attendance/work-mode.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const PUNE = { latitude: 18.5204, longitude: 73.8567 };
const HOME = { latitude: 18.58, longitude: 73.8567 };
const PUNE_NET = '203.0.113.0/24';
const COMPANY_NET = '2001:db8:42::/48';

/**
 * The office network check (29 December 2026): office public addresses (IPv4 / IPv6, ranges) saved company-wide and per
 * office; a live check-in from one of them counts as office when the location is missing or vague; another network
 * never makes a punch home (unless the company reads no locations at all); the sign used is shown in the register.
 */
describe('office network attendance', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let office: string;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  /** A web punch sent from a given public address (the proxy in front of the API sets X-Forwarded-For). */
  const punchFrom = (who: string, ip: string, body: Record<string, unknown>) =>
    api(app, tokens[who]!).post('/attendance/punch').set('x-forwarded-for', ip).send({ clientEventId: `net-${who}-${Math.random().toString(36).slice(2, 10)}`, ...body });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    office = (await pool.insert('locations', { tenant_id: t.id, legal_entity_id: t.legalEntityId, name: 'Pune Office', kind: 'office', timezone: 'Asia/Kolkata', country_code: 'IN' })).id as string;
    for (const key of ['amy', 'ben', 'cal', 'dev', 'eve']) {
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
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('saves office networks company-wide and per office, refusing ranges that take in a whole provider', async () => {
    const g = await api(app, owner).put(`/attendance/work-mode/offices/${office}`).send({ ...PUNE, radiusM: 200, networks: [PUNE_NET] });
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    expect((await api(app, owner).put(`/attendance/work-mode/offices/${office}`).send({ ...PUNE, radiusM: 200, networks: ['10.0.0.0/8'] })).status).toBe(422);
    expect((await api(app, tokens.amy!).put(`/attendance/work-mode/offices/${office}`).send({ ...PUNE, radiusM: 200, networks: ['198.51.100.1'] })).status).toBe(403);
    const base = (await api(app, owner).get('/attendance/work-mode/settings')).body;
    const { updatedAt: _u, classifyFrom: _c, ...settings } = base.settings;
    const saved = await api(app, owner).put('/attendance/work-mode/settings').send({ ...settings, officeIps: [COMPANY_NET, '198.51.100.9'] });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.officeIps).toEqual([COMPANY_NET, '198.51.100.9']);
    const bad = await api(app, owner).put('/attendance/work-mode/settings').send({ ...settings, officeIps: ['0.0.0.0/0'] });
    expect(bad.status).toBe(422);
    const places = await api(app, owner).get('/attendance/work-mode/places').set('x-forwarded-for', '203.0.113.44');
    expect(places.body.offices.find((o: { id: string }) => o.id === office).networks).toEqual([PUNE_NET]);
    expect(places.body.settings.officeIps).toEqual([COMPANY_NET, '198.51.100.9']);
    expect(places.body.yourIp).toBe('203.0.113.44');
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'work_mode.office_updated' })).toBeGreaterThan(0);
  });

  it('a check-in from the office network with location refused counts as office, named by the office', async () => {
    const r = await punchFrom('amy', '203.0.113.20', { locationStatus: 'denied' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.punch).toMatchObject({ workZone: 'office', place: 'Pune Office', verification: 'network', networkMatch: 'office', signal: 'network' });
    const ev = await pool.one('attendance_events', { tenant_id: t.id, employee_id: ids.amy });
    expect(ev).toMatchObject({ work_zone: 'office', location_verification: 'network', network_match: 'office', network_place_name: 'Pune Office', remote_ip: '203.0.113.20' });
    const today = await api(app, tokens.amy!).get('/attendance/today');
    expect(today.body.workMode).toMatchObject({ state: 'office', current: { zone: 'office', signal: 'network' } });
    expect(today.body.punches[0]).toMatchObject({ workZone: 'office', signal: 'network' });
  });

  it('the company list matches IPv6 ranges; another network leaves a vague punch for HR, never home', async () => {
    const v6 = await punchFrom('ben', '2001:db8:42:9::17', { locationStatus: 'unavailable' });
    expect(v6.body.punch).toMatchObject({ workZone: 'office', verification: 'network', signal: 'network' });
    const other = await punchFrom('cal', '100.64.10.20', { locationStatus: 'denied' });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    expect(other.body.punch).toMatchObject({ workZone: 'unverified', networkMatch: 'other', signal: 'none' });
    const today = await api(app, tokens.cal!).get('/attendance/today');
    expect(today.body.workMode.state).toBe('pending_verification');
  });

  it('a verified location wins over the network: at home on the office VPN is still away', async () => {
    const r = await punchFrom('dev', '203.0.113.21', { ...HOME, accuracyM: 15 });
    expect(r.body.punch).toMatchObject({ workZone: 'remote', verification: 'verified', networkMatch: 'office', signal: 'location_network' });
  });

  it('Update my location without coordinates settles the day from the office network', async () => {
    const r = await punchFrom('cal', '100.64.10.20', { locationStatus: 'denied' }); // second punch: check-out, still pending
    expect(r.status).toBe(201);
    const refused = await api(app, tokens.cal!).post('/attendance/work-mode/checkpoint').set('x-forwarded-for', '100.64.10.20').send({ locationStatus: 'denied' });
    expect(refused.status).toBe(400);
    const cp = await api(app, tokens.cal!).post('/attendance/work-mode/checkpoint').set('x-forwarded-for', '203.0.113.30').send({ locationStatus: 'denied' });
    expect(cp.status, JSON.stringify(cp.body)).toBe(201);
    expect(cp.body.zone).toMatchObject({ zone: 'office', verification: 'network' });
    expect(cp.body.settled).toBe(2);
    // Both punches (seconds apart, so no working time yet) now count at the office.
    expect(await pool.count('attendance_locations', { tenant_id: t.id, employee_id: ids.cal, kind: 'punch', settled_zone: 'office' })).toBe(2);
    expect(await pool.count('attendance_locations', { tenant_id: t.id, employee_id: ids.cal, kind: 'checkpoint', verification: 'network', network_match: 'office', latitude: null })).toBe(1);
  });

  it('the register shows the sign each check-in was decided by', async () => {
    // The attendance day of the check-ins (just after midnight it is still yesterday's shift day), not the calendar date.
    const date = (await api(app, tokens.amy!).get('/attendance/today')).body.date as string;
    const reg = await api(app, owner).get(`/attendance/work-mode/register?from=${date}&to=${date}`);
    expect(reg.status, JSON.stringify(reg.body)).toBe(200);
    const row = (key: string) => reg.body.rows.find((x: { employeeId: string }) => x.employeeId === ids[key]);
    expect(row('amy')).toMatchObject({ checkInSignal: 'network', checkInZone: 'office' });
    expect(row('dev')).toMatchObject({ checkInSignal: 'location_network', checkInZone: 'remote' });
    const detail = await api(app, owner).get(`/attendance/work-mode/days/${ids.amy}/${date}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.punches[0]).toMatchObject({ signal: 'network', network: 'office', networkPlace: 'Pune Office' });
  });

  it('a company that reads no locations counts another network as home', async () => {
    await pool.tenant(t.id, (tx) => tx.collection('work_mode_settings').updateOne({}, { $set: { location_tracking: 'off' } }));
    const r = await punchFrom('eve', '100.64.10.99', {});
    expect(r.body.punch).toMatchObject({ workZone: 'remote', verification: 'network', signal: 'network' });
    await pool.tenant(t.id, (tx) => tx.collection('work_mode_settings').updateOne({}, { $set: { location_tracking: 'punch' } }));
  });
});
