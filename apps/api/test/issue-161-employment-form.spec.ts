import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HrJobsService } from '../src/modules/hr-jobs/hr-jobs.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const today = () => new Date().toISOString().slice(0, 10);
const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const addMonths = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); const day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate(); x.setUTCDate(Math.min(day, last)); return x.toISOString().slice(0, 10); };
const rule = (over: Record<string, unknown> = {}) => ({ visible: true, required: false, label: null, hint: null, placeholder: null, ...over });

/**
 * Issue #161 (10 December 2026): Edit employment details on an employee page follows Form management > Edit
 * employment details. Designation, department, Reports To, HR manager and every other field there can be changed
 * when turned on, are refused when turned off, required ones cannot be emptied, and fields added there are kept.
 */
describe('issue #161: Edit employment details follows Form management', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let hariMembership: string;
  const ids: Record<string, string> = {};
  let hireOne: (key: string, first: string, body?: Record<string, unknown>) => Promise<void>;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hari HR' });
    const ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Delhi', code: 'DEL', kind: 'branch', features: ['leave', 'core_hr'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    hariMembership = h.membershipId;
    const hire = hireOne = async (key: string, first: string, body: Record<string, unknown> = {}) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-02-01', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', hrWorkspaceId: ws, ...body }), 201).employee.id;
    };
    await hire('hari', 'Hari', { membershipId: h.membershipId });
    await hire('lead', 'Lata');
    await hire('staff', 'Sima');
    await hire('newbie', 'Neel', { dateOfJoining: plus(-40), probationMonths: 6 });
    ids.designation = ok(await api(app, owner).post('/designations').send({ name: 'Research Analyst' }), 201).id;
    ids.department = ok(await api(app, owner).post('/org/departments').send({ name: 'Research', legalEntityId: t.legalEntityId }), 201).id;
    ids.location = ok(await api(app, owner).post('/org/locations').send({ name: 'Delhi office', legalEntityId: t.legalEntityId, timezone: 'Asia/Kolkata', countryCode: 'IN' }), 201).id;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('Form management lists Edit employment details with every field of the dialog', async () => {
    const forms = ok(await api(app, owner).get('/forms')) as unknown as Any[];
    expect(forms.find((f) => f.key === 'employee_employment')).toMatchObject({ label: 'Edit employment details', levels: ['super', 'hr'] });
    const view = ok(await api(app, owner).get('/forms/employee_employment'));
    expect(view.resolved.map((r: Any) => r.key)).toEqual([
      'designationId', 'departmentId', 'managerEmployeeId', 'hrManagerEmployeeId', 'locationId', 'legalEntityId',
      'employmentType', 'grade', 'employeeCode', 'dateOfJoining', 'confirmationDate', 'reason',
    ]);
    expect(view.canChange).toBe(true);
    // The reason stays: the audit trail needs it.
    expect((await api(app, owner).put('/forms/employee_employment').send({ fields: { reason: rule({ visible: false }) }, extras: [] })).status).toBe(422);
  });

  it('the Super Workspace sets designation, department, office, Reports To and HR manager in one save', async () => {
    const after = ok(await api(app, owner).put(`/employees/${ids.staff}/employment`).send({
      designationId: ids.designation, departmentId: ids.department, locationId: ids.location, managerEmployeeId: ids.lead, hrManagerEmployeeId: ids.hari, grade: 'L2', reason: 'Moved to the research team',
    }));
    expect(after).toMatchObject({
      designationId: ids.designation, designationName: 'Research Analyst', departmentId: ids.department, departmentName: 'Research', locationId: ids.location,
      managerEmployeeId: ids.lead, hrManagerEmployeeId: ids.hari, grade: 'L2',
    });
    // One job change from today; the record from hire is kept.
    const history = ok(await api(app, owner).get(`/employees/${ids.staff}/history`));
    const current = history.records.find((r: Any) => r.effectiveFrom <= today() && (!r.effectiveTo || r.effectiveTo >= today()));
    expect(current).toMatchObject({ designationName: 'Research Analyst', departmentName: 'Research', managerName: 'Lata Test', effectiveFrom: today() });
    expect(history.records.some((r: Any) => r.effectiveFrom === '2024-02-01' && r.departmentName === null)).toBe(true);
    // The HR Workspace can do the same.
    expect(ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ departmentId: null, reason: 'Department closed' })).departmentId).toBeNull();
  });

  it('a field turned off in Form management cannot be changed; a required one cannot be emptied', async () => {
    ok(await api(app, owner).put('/forms/employee_employment').send({ fields: { departmentId: rule({ visible: false }), grade: rule({ required: true, label: 'Band' }) }, extras: [] }));
    const off = await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ departmentId: ids.department, reason: 'Try anyway' });
    expect(off.status).toBe(422);
    expect(JSON.stringify(off.body)).toContain('turned off in Form management');
    const empty = await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ grade: null, reason: 'Clear the band' });
    expect(empty.status).toBe(422);
    expect(JSON.stringify(empty.body)).toContain('Band is required');
    // Other fields still save.
    expect(ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ grade: 'L3', reason: 'Promoted a band' })).grade).toBe('L3');
    // Turned back on: it saves again.
    ok(await api(app, owner).put('/forms/employee_employment').send({ fields: {}, extras: [] }));
    expect(ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ departmentId: ids.department, reason: 'Back to research' })).departmentId).toBe(ids.department);
  });

  it('only Confirmed on is asked: on probation until that date, then permanent, also when the date arrives later', async () => {
    expect(ok(await api(app, owner).get(`/employees/${ids.newbie}`)).status).toBe('probation');
    // A future date: still on probation, ending the day before.
    const later = ok(await api(app, hr).put(`/employees/${ids.newbie}/employment`).send({ confirmationDate: plus(20), reason: 'Confirmation planned' }));
    expect(later).toMatchObject({ status: 'probation', confirmationDate: plus(20), probationEndDate: plus(19) });
    // The daily HR job before the date changes nothing; on the date they become permanent, and are told.
    await app.get(HrJobsService).runTenant(t.id, plus(19));
    expect(ok(await api(app, owner).get(`/employees/${ids.newbie}`)).status).toBe('probation');
    const run = await app.get(HrJobsService).runTenant(t.id, plus(20));
    expect(run.probationsConfirmed).toBe(1);
    expect(ok(await api(app, owner).get(`/employees/${ids.newbie}`)).status).toBe('active');
    expect(await pool.count('lifecycle_events', { tenant_id: t.id, employee_id: ids.newbie, kind: 'confirmed' })).toBe(1);

    // Moved back to a future date: on probation again. A date today or earlier: permanent at once.
    expect(ok(await api(app, hr).put(`/employees/${ids.newbie}/employment`).send({ confirmationDate: plus(30), reason: 'Probation extended' })).status).toBe('probation');
    const now = ok(await api(app, hr).put(`/employees/${ids.newbie}/employment`).send({ confirmationDate: today(), reason: 'Confirmed early' }));
    expect(now).toMatchObject({ status: 'active', confirmationDate: today(), probationEndDate: plus(-1) });
    expect(await pool.count('lifecycle_events', { tenant_id: t.id, employee_id: ids.newbie, kind: 'confirmed' })).toBe(2);
  });

  it('a new person joins on probation with Confirmed on = joining date + 6 months; an old joiner is already permanent', async () => {
    const fresh = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: today(), onboardingTemplateId: null, firstName: 'Fresh', lastName: 'Joiner' }), 201).employee;
    expect(fresh).toMatchObject({ status: 'probation', confirmationDate: addMonths(today(), 6) });
    const old = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2025-01-10', onboardingTemplateId: null, firstName: 'Old', lastName: 'Joiner' }), 201).employee;
    expect(old).toMatchObject({ status: 'active', confirmationDate: '2025-07-10' });
  });

  it('HR is reminded a month and a week before, goes ahead or extends, and is told to start paid leave once permanent', async () => {
    await hireOne('soon', 'Sonal', { dateOfJoining: plus(-150), probationMonths: 6, hrManagerEmployeeId: ids.hari });
    ok(await api(app, owner).put(`/employees/${ids.soon}/employment`).send({ confirmationDate: plus(25), reason: 'Probation review date' }));
    const jobs = app.get(HrJobsService);
    const dueNotices = async () => (await pool.find('notifications', { tenant_id: t.id, membership_id: hariMembership, kind: 'employee.confirmation_due' })).filter((n) => String(n.dedupe_key).includes(ids.soon!)).length;
    // A month before: one email and notice to the HR manager, once.
    expect((await jobs.runTenant(t.id, today())).confirmationReminders).toBeGreaterThanOrEqual(1);
    expect(await dueNotices()).toBe(1);
    await jobs.runTenant(t.id, today());
    expect(await dueNotices()).toBe(1);
    // The pop-up lists them for their HR manager.
    const pending = ok(await api(app, hr).get('/employees/confirmations/pending'));
    expect(pending.due.map((d: Any) => d.employeeId)).toContain(ids.soon);

    // Extend: a new Confirmed on date, still on probation; the reminders start again for the new date.
    const ext = ok(await api(app, hr).post(`/employees/${ids.soon}/confirmation`).send({ decision: 'extend', confirmationDate: plus(28), note: 'Needs another review' }));
    expect(ext).toMatchObject({ status: 'probation', confirmationDate: plus(28), probationEndDate: plus(27), confirmationApproved: false });
    expect((await api(app, hr).post(`/employees/${ids.soon}/confirmation`).send({ decision: 'extend', confirmationDate: plus(10) })).status).toBe(422);
    await jobs.runTenant(t.id, today());
    expect(await dueNotices()).toBe(2);

    // Go ahead: approved; the week reminder is then not needed.
    expect(ok(await api(app, hr).post(`/employees/${ids.soon}/confirmation`).send({ decision: 'confirm' })).confirmationApproved).toBe(true);
    expect((ok(await api(app, hr).get('/employees/confirmations/pending')).due as Any[]).some((d) => d.employeeId === ids.soon)).toBe(false);
    await jobs.runTenant(t.id, plus(22));
    expect(await dueNotices()).toBe(2);

    // On the date: permanent, and the HR manager is told to start their paid leave from that month.
    await jobs.runTenant(t.id, plus(28));
    expect(ok(await api(app, owner).get(`/employees/${ids.soon}`)).status).toBe('active');
    const perm = await pool.one('notifications', { tenant_id: t.id, membership_id: hariMembership, kind: 'employee.permanent' });
    expect(perm?.title).toContain('is now permanent');
    const after = ok(await api(app, hr).get('/employees/confirmations/pending'));
    expect(after.permanent.map((p: Any) => p.employeeId)).toContain(ids.soon);
    ok(await api(app, hr).post(`/employees/${ids.soon}/permanent-seen`));
    expect((ok(await api(app, hr).get('/employees/confirmations/pending')).permanent as Any[]).some((p) => p.employeeId === ids.soon)).toBe(false);
  });

  it('fields added to Edit employment details are saved with the person and audited', async () => {
    ok(await api(app, owner).put('/forms/employee_employment').send({
      fields: {},
      extras: [{ key: 'x_cost_centre', label: 'Cost centre', type: 'short_text', required: true }, { key: 'x_remote', label: 'Remote eligible', type: 'yes_no' }],
    }));
    // Required added field left empty.
    expect((await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ extras: { x_cost_centre: '' }, reason: 'Cost centre' })).status).toBe(422);
    ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ extras: { x_cost_centre: 'CC-104', x_remote: 'yes' }, reason: 'Cost centre set' }));
    expect(ok(await api(app, hr).get(`/employees/${ids.staff}/employment-extras`))).toEqual({ x_cost_centre: 'CC-104', x_remote: 'yes' });
    // Nothing changes: refused.
    expect((await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ extras: { x_cost_centre: 'CC-104', x_remote: 'yes' }, reason: 'Same again' })).status).toBe(400);
    const audit = await pool.one('audit_events', { tenant_id: t.id, action: 'employee.employment_corrected', resource_id: ids.staff, 'metadata.reason': 'Cost centre set' });
    expect(Object.keys((audit?.changes ?? {}) as object)).toEqual(expect.arrayContaining(['form.x_cost_centre', 'form.x_remote']));
  });
});
