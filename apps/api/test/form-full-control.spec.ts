import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const rule = (over: Record<string, unknown> = {}) => ({ visible: true, required: false, label: null, hint: null, placeholder: null, deleted: false, info: null, ...over });
const fieldErrors = (body: { error?: { details?: { path: string; message: string }[] } }) => Object.fromEntries((body.error?.details ?? []).map((d) => [d.path, d.message]));
// The `ahead`-th working day from today: different offsets always give different days
// (adding calendar days and then skipping the weekend could land two offsets on the same Monday).
const weekday = (ahead: number) => {
  let d = Date.now();
  for (let left = ahead; left > 0; ) {
    d += 86_400_000;
    if (![0, 6].includes(new Date(d).getUTCDay())) left--;
  }
  return new Date(d).toISOString().slice(0, 10);
};

/**
 * Form management with full control (Kunal, 1 December 2026): every field of every form can be renamed, reordered,
 * required, hidden, deleted and brought back, with its own "i" text; fields can be added to any form and are saved
 * with the record; only the few fields SampCrew cannot work without stay, with the reason; and the Super Workspace
 * can hand Form management to an HR Workspace.
 */
describe('Form management: full control', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let hrWsId: string;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string; token?: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr', 'documents'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}) => {
      people[who] = await addMember(pool, t, { name: `${first} Test` });
      const e = ok(await api(app, owner).post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201).employee;
      people[who]!.employeeId = e.id;
      people[who]!.token = (await login(app, people[who]!.email)).accessToken;
    };
    await hire('mgr', 'Manisha');
    await hire('emp', 'Kabir', { managerEmployeeId: people.mgr!.employeeId });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('deletes, renames, reorders and explains fields, and a request goes through without the deleted ones', async () => {
    const before = ok(await api(app, owner).get('/forms/request_wfh'));
    expect(before.resolved.find((f: Any) => f.key === 'reason')).toMatchObject({ required: true, deleted: false, core: null });
    expect(before.resolved.find((f: Any) => f.key === 'workLocation')).toMatchObject({ required: true, deleted: false });

    const saved = ok(await api(app, owner).put('/forms/request_wfh').send({
      fields: {
        reason: rule({ deleted: true, visible: false, order: 9 }),
        workLocation: rule({ label: 'Working from', required: true, order: 0, info: 'The address you will work from that day' }),
      },
      extras: [],
    }));
    expect(saved.resolved[0]).toMatchObject({ key: 'workLocation', label: 'Working from', info: 'The address you will work from that day', required: true });
    expect(saved.resolved.find((f: Any) => f.key === 'reason')).toMatchObject({ deleted: true, visible: false, required: false });
    // Everyone gets the form as set up.
    expect(ok(await api(app, people.emp!.token!).get('/forms/request_wfh')).resolved[0].label).toBe('Working from');

    const wfh = { kind: 'wfh', startDate: weekday(10), endDate: weekday(10), primaryApproverId: people.mgr!.membershipId, typedForm: true };
    const noPlace = await api(app, people.emp!.token!).post('/requests').send(wfh);
    expect(noPlace.status, JSON.stringify(noPlace.body)).toBe(422);
    expect(Object.values(fieldErrors(noPlace.body)).join(' ')).toMatch(/Working from is required/);
    // No reason at all: the reason field is deleted.
    ok(await api(app, people.emp!.token!).post('/requests').send({ ...wfh, details: { workLocation: 'Home, Noida' } }), 201);

    // Untick Required on the work location too: nothing on the form is forced.
    ok(await api(app, owner).put('/forms/request_wfh').send({ fields: { reason: rule({ deleted: true, visible: false }), workLocation: rule() }, extras: [] }));
    ok(await api(app, people.emp!.token!).post('/requests').send({ ...wfh, startDate: weekday(12), endDate: weekday(12) }), 201);

    // Bring the reason back.
    const back = ok(await api(app, owner).put('/forms/request_wfh').send({ fields: {}, extras: [] }));
    expect(back.resolved.find((f: Any) => f.key === 'reason')).toMatchObject({ deleted: false, visible: true, required: true });
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'form.changed' })).toBeGreaterThanOrEqual(3);
  });

  it('adds fields to a form, checks them and keeps their values with the request', async () => {
    ok(await api(app, owner).put('/forms/request_wfh').send({
      fields: { reason: rule(), workLocation: rule() },
      extras: [
        { key: 'x_laptop', label: 'Laptop tag', type: 'short_text', required: true, info: 'The asset tag on the laptop you take home' },
        { key: 'x_shift', label: 'Shift', type: 'dropdown', options: ['Day', 'Night'] },
      ],
    }));
    const wfh = { kind: 'wfh', startDate: weekday(15), endDate: weekday(15), primaryApproverId: people.mgr!.membershipId, typedForm: true };
    const missing = await api(app, people.emp!.token!).post('/requests').send(wfh);
    expect(missing.status).toBe(422);
    expect(fieldErrors(missing.body)['formExtras.x_laptop']).toMatch(/Laptop tag is required/);
    const wrong = await api(app, people.emp!.token!).post('/requests').send({ ...wfh, formExtras: { x_laptop: 'LT-9', x_shift: 'Evening' } });
    expect(fieldErrors(wrong.body)['formExtras.x_shift']).toMatch(/choose one of the listed values/);

    const r = ok(await api(app, people.emp!.token!).post('/requests').send({ ...wfh, formExtras: { x_laptop: 'LT-9', x_shift: 'Night' } }), 201);
    const id = r.id ?? r.request?.id;
    const view = ok(await api(app, people.mgr!.token!).get(`/requests/${id}`));
    const extras = view.formExtras ?? view.request?.formExtras;
    expect(extras).toEqual([{ key: 'x_laptop', label: 'Laptop tag', value: 'LT-9' }, { key: 'x_shift', label: 'Shift', value: 'Night' }]);

    // Deleting an added field stops asking for it.
    ok(await api(app, owner).put('/forms/request_wfh').send({ fields: { reason: rule(), workLocation: rule() }, extras: [] }));
    const after = ok(await api(app, owner).get('/forms/request_wfh'));
    expect(after.extras.every((x: Any) => x.deleted)).toBe(true);
    ok(await api(app, people.emp!.token!).post('/requests').send({ ...wfh, startDate: weekday(17), endDate: weekday(17) }), 201);
    ok(await api(app, owner).put('/forms/request_wfh').send({ fields: {}, extras: [] }));
  });

  it('keeps on its form only what SampCrew cannot work without, and says why', async () => {
    const view = ok(await api(app, owner).get('/forms/helpdesk_case'));
    const subject = view.resolved.find((f: Any) => f.key === 'subject');
    expect(subject.core).toBeTruthy();
    const refused = await api(app, owner).put('/forms/helpdesk_case').send({ fields: { subject: rule({ deleted: true, visible: false }) }, extras: [] });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/Subject stays on the form/);

    // The question itself can go: the case then reads its subject.
    ok(await api(app, owner).put('/forms/helpdesk_case').send({ fields: { description: rule({ deleted: true, visible: false }) }, extras: [] }));
    const cats = ok(await api(app, people.emp!.token!).get('/helpdesk/categories')) as unknown as Any[];
    const c = ok(await api(app, people.emp!.token!).post('/helpdesk/cases').send({ categoryId: cats[0]!.id, subject: 'Payslip for November' }), 201);
    expect(ok(await api(app, people.emp!.token!).get(`/helpdesk/cases/${c.id}`)).description).toBe('Payslip for November');
    ok(await api(app, owner).put('/forms/helpdesk_case').send({ fields: {}, extras: [] }));
  });

  it('the goal form: added fields saved with the goal, and a hidden field keeps what the goal had', async () => {
    ok(await api(app, owner).put('/forms/goal').send({ fields: {}, extras: [{ key: 'x_kpi', label: 'KPI code', type: 'short_text', required: true }] }));
    const body = { title: 'Cut night-shift defects', description: 'Fewer handover errors', periodStart: '2027-01-01', periodEnd: '2027-12-31', weight: 20 };
    const missing = await api(app, people.emp!.token!).post('/goals').send(body);
    expect(missing.status).toBe(422);
    const g = ok(await api(app, people.emp!.token!).post('/goals').send({ ...body, formExtras: { x_kpi: 'Q-12' } }), 201);
    expect(ok(await api(app, people.emp!.token!).get(`/goals/${g.id}`)).formExtras).toEqual([{ key: 'x_kpi', label: 'KPI code', value: 'Q-12' }]);

    // With "Why it matters" and the weight hidden, an edit does not send them and the goal keeps both.
    ok(await api(app, owner).put('/forms/goal').send({ fields: { description: rule({ visible: false }), weight: rule({ deleted: true, visible: false }) }, extras: [{ key: 'x_kpi', label: 'KPI code', type: 'short_text', required: true }] }));
    ok(await api(app, people.emp!.token!).put(`/goals/${g.id}`).send({ title: 'Cut night-shift defects by half', periodStart: '2027-01-01', periodEnd: '2027-12-31', formExtras: { x_kpi: 'Q-13' } }));
    const after = ok(await api(app, people.emp!.token!).get(`/goals/${g.id}`));
    expect(after).toMatchObject({ title: 'Cut night-shift defects by half', description: 'Fewer handover errors', weight: 20 });
    expect(after.formExtras).toEqual([{ key: 'x_kpi', label: 'KPI code', value: 'Q-13' }]);
    ok(await api(app, owner).put('/forms/goal').send({ fields: {}, extras: [] }));
  });

  it('the Super Workspace hands Form management to an HR Workspace and takes it back', async () => {
    expect(ok(await api(app, hr).get('/forms/request_wfh')).canChange).toBe(false);
    expect((await api(app, hr).put('/forms/request_wfh').send({ fields: {}, extras: [] })).status).toBe(403);
    expect((await api(app, hr).put('/forms/managers').send({ groupId: hrWsId, on: true })).status).toBe(403);

    const list = ok(await api(app, owner).get('/forms/managers'));
    expect(list.canChange).toBe(true);
    expect(list.workspaces.find((w: Any) => w.id === hrWsId)).toMatchObject({ name: 'Noida', on: false });
    const on = ok(await api(app, owner).put('/forms/managers').send({ groupId: hrWsId, on: true }));
    expect(on.workspaces.find((w: Any) => w.id === hrWsId).on).toBe(true);

    expect(ok(await api(app, hr).get('/forms/request_wfh')).canChange).toBe(true);
    ok(await api(app, hr).put('/forms/request_wfh').send({ fields: { reason: rule({ label: 'Why at home' }) }, extras: [] }));
    expect(ok(await api(app, people.emp!.token!).get('/forms/request_wfh')).resolved.find((f: Any) => f.key === 'reason').label).toBe('Why at home');

    ok(await api(app, owner).put('/forms/managers').send({ groupId: hrWsId, on: false }));
    expect((await api(app, hr).put('/forms/request_wfh').send({ fields: {}, extras: [] })).status).toBe(403);
    ok(await api(app, owner).put('/forms/request_wfh').send({ fields: {}, extras: [] }));
  });
});
