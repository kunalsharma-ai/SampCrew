import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncArea } from '../src/platform/http/device-sync.interceptor';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const today = () => new Date().toISOString().slice(0, 10);

describe('syncArea: which part of the app a change belongs to (issue #157)', () => {
  it('names the first path segment, and skips sign-in and keep-alive calls', () => {
    expect(syncArea('/api/v1/attendance/punch')).toEqual({ area: 'attendance', rest: 'attendance/punch' });
    expect(syncArea('/api/v1/leave/requests/123?x=1')?.area).toBe('leave');
    expect(syncArea('/api/v1/profile/me/changes')?.area).toBe('profile');
    expect(syncArea('/api/v1/auth/login')).toBeNull();
    expect(syncArea('/api/v1/attendance/heartbeat')).toBeNull();
    expect(syncArea('/api/v1/tasks/abc/seen')).toBeNull();
    expect(syncArea('/api/v1/communication/delivered')).toBeNull();
    expect(syncArea('/api/v1/me/session-location')).toBeNull();
    expect(syncArea('/api/v1/')).toBeNull();
  });
});

describe('Holidays and weekly offs managed centrally by HR and Super Workspace (issue #156)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let central: string;
  let branchHr: string;
  let emp: string;
  let noida: string;
  let pune: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const c = await addMember(pool, t, { roles: ['hr_admin'], name: 'Chetan Central HR' });
    central = (await login(app, c.email)).accessToken;
    const b = await addMember(pool, t, { name: 'Bina Branch HR' });
    noida = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Noida', code: 'NOIDA', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [b.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    pune = ok(await api(app, sup).post('/hr-workspaces').send({ name: 'Pune', code: 'PUNE', kind: 'branch', features: ['leave', 'attendance_basic'], adminMembershipIds: [b.membershipId], permissionTemplate: { template: 'all' } }), 201).id;
    branchHr = (await login(app, b.email)).accessToken;
    const m = await addMember(pool, t, { name: 'Esha Staff' });
    ok(await api(app, sup).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: 'Esha', lastName: 'Test', membershipId: m.membershipId, hrWorkspaceId: noida }), 201);
    emp = (await login(app, m.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('lets a company-wide HR Workspace set the weekly off for everyone, on any weekdays', async () => {
    const v = ok(await api(app, central).get('/attendance/weekly-off'));
    expect(v.canEditCompany).toBe(true);
    // Sunday only (not Saturday and Sunday), from today.
    ok(await api(app, central).put('/attendance/weekly-off').send({ scope: 'company', days: [{ weekday: 0, weeks: [] }], effectiveFrom: today() }));
    const after = ok(await api(app, sup).get('/attendance/weekly-off'));
    expect(after.company.description).toBe('Sunday');
    // The holiday calendar shows the weekly off as it is set now, not the Settings calendar's Saturday and Sunday.
    const cal = ok(await api(app, sup).get('/holiday-calendar'));
    expect(cal.weeklyOffs).toEqual([0]);
    expect(cal.weeklyOffDescription).toBe('Sunday');
    expect(cal.canManageWeeklyOff).toBe(true);
  });

  it('keeps an HR Workspace of named branches to its own people, for each of them', async () => {
    const v = ok(await api(app, branchHr).get('/attendance/weekly-off'));
    expect(v.canEditCompany).toBe(false);
    expect(v.hrWorkspaces.filter((g: Any) => g.canEdit).map((g: Any) => g.id).sort()).toEqual([noida, pune].sort());
    const refused = await api(app, branchHr).put('/attendance/weekly-off').send({ scope: 'company', days: [{ weekday: 5, weeks: [] }], effectiveFrom: today() });
    expect(refused.status).toBe(403);
    // Friday and the 2nd and 4th Saturday for Noida: any days, some weeks of the month.
    ok(await api(app, branchHr).put('/attendance/weekly-off').send({ scope: 'hr_workspace', hrWorkspaceId: noida, days: [{ weekday: 5, weeks: [] }, { weekday: 6, weeks: [2, 4] }], effectiveFrom: today() }));
    const after = ok(await api(app, sup).get('/attendance/weekly-off'));
    expect(after.hrWorkspaces.find((g: Any) => g.id === noida).effective).toMatch(/Friday/);
    expect(after.hrWorkspaces.find((g: Any) => g.id === pune).effective).toBe('Sunday');
  });

  it("shows each employee their own weekly off on the holiday calendar and tells them it changed", async () => {
    const cal = ok(await api(app, emp).get('/holiday-calendar'));
    expect(cal.weeklyOffs).toEqual([5]);
    expect(cal.weeklyOffDescription).toMatch(/Friday/);
    expect(cal.weeklyOffDescription).toMatch(/Saturday/);
    expect(cal.canManageWeeklyOff).toBe(false);
    const notes = ok(await api(app, emp).get('/notifications?limit=20'));
    expect(notes.items.some((n: Any) => /weekly off/i.test(n.title))).toBe(true);
  });

  it('lets HR mark a holiday for everyone, and the employee calendar follows it', async () => {
    const day = (() => {
      let d = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 3) d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      return d;
    })();
    const mark = ok(await api(app, central).post('/holiday-calendar/marks').send({ kind: 'public', name: 'Founders Day', startDate: day }), 201);
    expect(mark.covers).toBe('Everyone');
    const cal = ok(await api(app, emp).get(`/holiday-calendar?year=${day.slice(0, 4)}`));
    expect(cal.days.find((d: Any) => d.date === day)?.name).toBe('Founders Day');
  });
});

describe('Two-way sync between the Web Portal and the phone app (issue #157)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let membershipId: string;

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const owner = await pool.one('users', { email: t.ownerEmail });
    membershipId = (await pool.one('memberships', { tenant_id: t.id, user_id: owner!.id }))!.id as string;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const syncEvents = (): Promise<Any[]> => pool.find('live_events', { tenant_id: t.id, type: 'sync.changed' }, { sort: { created_at: 1 } });

  it("sends every change to the person's own other devices, naming the area and the session that made it", async () => {
    const before = (await syncEvents()).length;
    const res = await api(app, sup).post('/hr-workspaces').send({ name: 'Sync Branch', code: 'SYNC', kind: 'branch', features: ['leave'] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    // Written just after the answer: wait a moment for it.
    let rows: Any[] = [];
    for (let i = 0; i < 30 && rows.length <= before; i++) {
      rows = await syncEvents();
      if (rows.length <= before) await new Promise((r) => setTimeout(r, 100));
    }
    const ev = rows.at(-1);
    expect(ev).toBeTruthy();
    expect(ev.membership_ids).toEqual([membershipId]);
    expect(ev.data.area).toBe('hr-workspaces');
    expect(ev.data.method).toBe('POST');
    expect(typeof ev.data.origin).toBe('string');
  });

  it('sends nothing for reads', async () => {
    const before = (await syncEvents()).length;
    await api(app, sup).get('/hr-workspaces');
    await new Promise((r) => setTimeout(r, 300));
    expect((await syncEvents()).length).toBe(before);
  });
});
