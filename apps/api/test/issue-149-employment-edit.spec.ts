import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Issue #149 (4 December 2026): the HR Workspace edits the Employment section of a person's profile, including who
 * they report to and their HR manager, and saves it again whenever needed.
 */
describe('issue #149: HR edits employment, Reports To and HR manager', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  const ids: Record<string, string> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    const ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Pune', code: 'PUN', kind: 'branch', features: ['leave', 'core_hr'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const hire = async (key: string, first: string, body: Record<string, unknown>) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-01-15', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', ...body }), 201).employee.id;
    };
    await hire('hema', 'Hema', { membershipId: h.membershipId, hrWorkspaceId: ws });
    await hire('lead', 'Lalit', { hrWorkspaceId: ws });
    await hire('newLead', 'Nina', { hrWorkspaceId: ws });
    await hire('staff', 'Sonu', { hrWorkspaceId: ws });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('the HR Workspace sets Reports To and HR manager; the old manager stays in the job history', async () => {
    const p = ok(await api(app, hr).get(`/employees/${ids.staff}`));
    expect(p.can.update).toBe(true);
    const first = ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ managerEmployeeId: ids.lead, hrManagerEmployeeId: ids.hema, reason: 'Joined the Pune team' }));
    expect(first).toMatchObject({ managerEmployeeId: ids.lead, hrManagerEmployeeId: ids.hema, hrManagerName: 'Hema Test' });

    // Whenever needed: a new manager later on.
    const again = ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ managerEmployeeId: ids.newLead, reason: 'Team change' }));
    expect(again.managerEmployeeId).toBe(ids.newLead);
    const history = ok(await api(app, hr).get(`/employees/${ids.staff}/history`));
    const current = history.records.find((r: Any) => r.effectiveFrom <= today() && (!r.effectiveTo || r.effectiveTo >= today()));
    expect(current.managerName).toBe('Nina Test');
    // The record from hire (no manager) is kept; two changes on the same day are one record.
    expect(history.records.some((r: Any) => r.managerName === null && r.effectiveFrom === '2024-01-15')).toBe(true);
    expect(history.events.some((ev: Any) => ev.kind === 'manager_changed')).toBe(true);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'employee.employment_corrected', resource_id: ids.staff })).toBe(1);
    // Their new manager sees them on the team.
    expect((ok(await api(app, owner).get(`/employees/${ids.newLead}/reports`)) as unknown as Any[]).map((r) => r.id)).toContain(ids.staff);

    // Clearing the HR manager.
    expect(ok(await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ hrManagerEmployeeId: null, reason: 'Hema moved on' })).hrManagerEmployeeId).toBeNull();
  });

  it('refuses their own manager, a reporting loop, and a save that changes nothing', async () => {
    expect((await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ managerEmployeeId: ids.staff, reason: 'Oops' })).status).toBe(400);
    expect((await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ hrManagerEmployeeId: ids.staff, reason: 'Oops' })).status).toBe(422);
    // Nina manages Sonu, so Nina cannot report to Sonu.
    const loop = await api(app, hr).put(`/employees/${ids.newLead}/employment`).send({ managerEmployeeId: ids.staff, reason: 'Loop' });
    expect(loop.status).toBe(400);
    expect(JSON.stringify(loop.body)).toContain('reporting loop');
    // Nothing to change.
    expect((await api(app, hr).put(`/employees/${ids.staff}/employment`).send({ managerEmployeeId: ids.newLead, reason: 'Same' })).status).toBe(400);
  });
});
