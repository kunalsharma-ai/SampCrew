import type { INestApplication } from '@nestjs/common';
import { leaveMath, zonedTime } from '@crew/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoService as DatabaseService } from '../src/platform/database/mongo.service';
import { calendarFor } from '../src/modules/payroll/payroll-common';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #174 item 2 (Kunal, 16 December 2026): one holiday setup. Holiday lists moved onto the Holidays page, and
 * payroll and Team Status now read the days marked on the Holiday calendar too, as attendance and leave already did.
 */
describe('Issue #174: Holiday calendar marks count in payroll and Team Status', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let emp: string;
  let empId = '';
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  // Two weekdays a few weeks ahead (Tuesday and Wednesday), clear of weekends.
  const tue = (() => { let d = plus(new Date().toISOString().slice(0, 10), 21); while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 2) d = plus(d, 1); return d; })();
  const wed = plus(tue, 1);
  const mark = (body: Record<string, unknown>) => api(app, sup).post('/attendance/schedules').send({ pattern: 'dates', appliesTo: 'all', ...body });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const e = await addMember(pool, t, { name: 'Hari Day' });
    empId = ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Hari', lastName: 'Day', dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, membershipId: e.membershipId }), 201).employee.id;
    emp = (await login(app, e.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('payroll: a holiday marked only on the Holiday calendar is not a working day; a working day marked there beats the list', async () => {
    ok(await mark({ dayType: 'holiday', startDate: tue, endDate: tue, reason: 'Office move' }), 201);
    const def = (ok(await api(app, sup).get('/leave/calendars')) as unknown as { id: string; isDefault: boolean }[]).find((c) => c.isDefault)!;
    ok(await api(app, sup).post(`/leave/calendars/${def.id}/holidays`).send({ date: wed, name: 'Listed day' }), 201);
    ok(await mark({ dayType: 'working', startDate: wed, endDate: wed, reason: 'Audit day' }), 201);

    await app.get(DatabaseService).tenant(async (tx) => {
      const cal = await calendarFor(tx, t.legalEntityId, null, null, empId);
      expect(cal.holidays.has(tue)).toBe(true);
      expect(leaveMath.isWorkingDay(tue, cal)).toBe(false);
      expect(cal.holidays.has(wed)).toBe(false);
      expect(leaveMath.isWorkingDay(wed, cal)).toBe(true);
      // Without the person, only the list counts (old behaviour, kept for callers that have no one).
      const listOnly = await calendarFor(tx, t.legalEntityId, null);
      expect(listOnly.holidays.has(tue)).toBe(false);
      expect(listOnly.holidays.has(wed)).toBe(true);
    }, { tenantId: t.id });
  });

  it('Team Status: today marked as a holiday on the Holiday calendar shows the person as on a holiday with its reason', async () => {
    const tenant = await pool.one('tenants', { id: t.id });
    const today = zonedTime.localToday((tenant?.timezone as string) ?? 'Asia/Kolkata', Date.now());
    ok(await mark({ dayType: 'holiday', startDate: today, endDate: today, reason: 'Founders Day' }), 201);
    const v = ok(await api(app, emp).get('/team-status'));
    const members = (v.groups ?? v.departments ?? []).flatMap((g: { members?: unknown[] }) => g.members ?? []) as { employeeId: string; status: string; detail: string }[];
    const me = (members.length ? members : (v.members ?? [])).find((m: { employeeId: string }) => m.employeeId === empId);
    expect(me, JSON.stringify(v).slice(0, 400)).toBeTruthy();
    expect(me!.status).toBe('day_off');
    expect(me!.detail).toContain('Founders Day');
  });
});
