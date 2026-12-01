import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_EMPLOYEE_HIDDEN } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Issue #102 and the 30 November 2026 feedback file (part 9):
 * - Menu management: the Super Workspace decides which tabs the Employee Workspace and HR Workspace menus show.
 *   Every given section tab shows (Kunal kept them on, 1 December 2026) and can be hidden; nothing else is open to Employee Workspaces
 *   until the Super Workspace opens it; HR tabs are on until switched off. Only the Super Workspace changes it.
 * - Nobody is notified of what they did themselves (raising a request), while the people who must act still are.
 */
describe('Issue #102: menu management and no notices about your own actions', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const year = new Date().getUTCFullYear() + 1;

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    const dept = await department(pool, t, 'Marketing');
    tokens.owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Devashish HR' });
    people.mgr = await addMember(pool, t, { name: 'Simran Lead' });
    people.emp = await addMember(pool, t, { name: 'Ayush Member' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}) => {
      const body = ok(await as('hr').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, departmentId: dept, ...extra,
      }), 201);
      people[who]!.employeeId = body.employee.id;
    };
    await hire('hr', 'Devashish');
    await hire('mgr', 'Simran');
    await hire('emp', 'Ayush', { managerEmployeeId: people.mgr.employeeId });
    for (const who of ['mgr', 'emp']) tokens[who] = (await login(app, people[who]!.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('starts with SampCrew menus: every section tab shown for Employee Workspace, nothing extra, every HR tab on', async () => {
    const view = ok(await as('owner').get('/workspace-control/menu'));
    expect(view.employeeHidden).toEqual([...DEFAULT_EMPLOYEE_HIDDEN].sort());
    expect(view.employeeExtra).toEqual([]);
    expect(view.hrOff).toEqual([]);
    expect(view.customised).toBe(false);
    // Hidden from the menu only: the sections stay given, so their pages still work from a notification.
    expect(view.employeeSections).toEqual(expect.arrayContaining(['documents', 'onboarding_documents', 'interviews']));
    const me = ok(await as('mgr').get('/me'));
    expect(me.menu).toEqual({ employeeExtra: [], employeeHidden: [...DEFAULT_EMPLOYEE_HIDDEN].sort(), hrOff: [] });
    expect(me.sections).toEqual(expect.arrayContaining(['documents', 'interviews']));
  });

  it('only the Super Workspace changes the menus; every Employee and HR Workspace follows at once, with who and when', async () => {
    for (const who of ['hr', 'emp']) {
      expect((await as(who).get('/workspace-control/menu')).status).toBe(403);
      expect((await as(who).put('/workspace-control/menu').send({ employeeExtra: ['/employees'], employeeHidden: [], hrOff: [] })).status).toBe(403);
    }
    // Not a web address: refused.
    expect((await as('owner').put('/workspace-control/menu').send({ employeeExtra: ['employees'], employeeHidden: null, hrOff: [] })).status).toBe(422);
    const saved = ok(await as('owner').put('/workspace-control/menu').send({ employeeExtra: ['/employees', '/employees'], employeeHidden: ['/documents'], hrOff: ['/staffing/bids', '/automation'] }));
    expect(saved).toMatchObject({ employeeExtra: ['/employees'], employeeHidden: ['/documents'], hrOff: ['/automation', '/staffing/bids'], customised: true });
    expect(saved.updatedAt).toBeTruthy();
    expect(saved.updatedBy).toBeTruthy();
    expect(ok(await as('emp').get('/me')).menu).toEqual({ employeeExtra: ['/employees'], employeeHidden: ['/documents'], hrOff: ['/automation', '/staffing/bids'] });
    expect(ok(await as('hr').get('/me')).menu.hrOff).toEqual(['/automation', '/staffing/bids']);
    // Audited and versioned.
    const audit = await pool.find('audit_events', { tenant_id: t.id, action: 'workspace.menu_changed' });
    expect(audit.length).toBe(1);
    expect(await pool.count('config_versions', { tenant_id: t.id, action: 'workspace_menu_changed' })).toBe(1);
    // Saving the same menu again changes nothing.
    ok(await as('owner').put('/workspace-control/menu').send({ employeeExtra: ['/employees'], employeeHidden: ['/documents'], hrOff: ['/automation', '/staffing/bids'] }));
    expect(await pool.count('config_versions', { tenant_id: t.id, action: 'workspace_menu_changed' })).toBe(1);
    // Reset puts SampCrew's default (nothing hidden) back.
    const reset = ok(await as('owner').put('/workspace-control/menu').send({ employeeExtra: [], employeeHidden: null, hrOff: [] }));
    expect(reset).toMatchObject({ employeeExtra: [], employeeHidden: [...DEFAULT_EMPLOYEE_HIDDEN].sort(), hrOff: [], customised: false });
  });

  it('opening a tab to Employee Workspaces never gives access: a team lead still sees only their own team', async () => {
    ok(await as('owner').put('/workspace-control/menu').send({ employeeExtra: ['/employees'], employeeHidden: null, hrOff: [] }));
    const list = ok(await as('mgr').get('/employees?limit=100'));
    const ids = (list.items ?? list.data ?? []).map((e: any) => e.id);
    expect(ids).toContain(people.emp.employeeId);
    expect(ids).not.toContain(people.hr.employeeId);
    ok(await as('owner').put('/workspace-control/menu').send({ employeeExtra: [], employeeHidden: null, hrOff: [] }));
  });

  it('raising a request does not notify the person who raised it; the approver is told', async () => {
    const r = ok(await as('emp').post('/requests').send({ kind: 'wfh', reason: 'Internet engineer visiting', startDate: `${year}-03-03`, endDate: `${year}-03-03`, primaryApproverId: people.mgr.membershipId }), 201);
    const mine = ok(await as('emp').get('/notifications?limit=50')).items as any[];
    expect(mine.filter((n) => n.resource?.id === r.id || (n.link ?? '').includes(r.id))).toEqual([]);
    expect(mine.some((n) => n.kind === 'request.submitted' || n.kind === 'approval.submitted')).toBe(false);
    const approver = ok(await as('mgr').get('/notifications?limit=50')).items as any[];
    expect(approver.some((n) => n.kind === 'approval.requested')).toBe(true);
    // The decision is someone else's action: the person who asked is told.
    ok(await as('mgr').post(`/requests/${r.id}/decision`).send({ decision: 'approve', comment: 'Fine' }));
    const after = ok(await as('emp').get('/notifications?limit=50')).items as any[];
    expect(after.some((n) => n.kind === 'request.approved')).toBe(true);
  });

  it('Requests & leave lists every request for HR and the Super Workspace, also on the default Pending view', async () => {
    const r = ok(await as('emp').post('/requests').send({ kind: 'wfh', reason: 'Society meeting at home', startDate: `${year}-04-07`, endDate: `${year}-04-07`, primaryApproverId: people.mgr.membershipId }), 201);
    for (const who of ['hr', 'owner']) {
      const pending = ok(await as(who).get('/requests/approvals?view=pending&limit=200'));
      expect(pending.oversees).toBe(true);
      // Not their decision, so not under Pending, but counted under All on every view.
      expect(pending.counts.pending).toBe(0);
      expect(pending.counts.all).toBeGreaterThanOrEqual(1);
      const all = ok(await as(who).get('/requests/approvals?view=all&limit=200'));
      expect(all.counts).toEqual(pending.counts);
      expect(all.items.map((x: any) => x.id)).toContain(r.id);
    }
    // The approver sees it under Pending, the person who raised it under their own requests.
    const mgr = ok(await as('mgr').get('/requests/approvals?view=pending&limit=200'));
    expect(mgr.items.map((x: any) => x.id)).toContain(r.id);
    expect(ok(await as('emp').get('/requests?limit=200')).items.map((x: any) => x.id)).toContain(r.id);
  });

  it('a team lead in the Employee Workspace sees only their own leave balance; HR sees everyone they look after', async () => {
    const other = await as('mgr').get(`/leave/balances?employeeId=${people.emp.employeeId}`);
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe('leave_balances_hr_only');
    ok(await as('mgr').get('/leave/balances'));
    const overview = ok(await as('mgr').get('/leave/balances/overview'));
    expect(overview.rows.map((r: any) => r.employeeId)).toEqual([people.mgr.employeeId]);
    const hrView = ok(await as('hr').get('/leave/balances/overview'));
    expect(hrView.rows.map((r: any) => r.employeeId)).toEqual(expect.arrayContaining([people.mgr.employeeId, people.emp.employeeId]));
    ok(await as('hr').get(`/leave/balances?employeeId=${people.emp.employeeId}`));
  });
});
