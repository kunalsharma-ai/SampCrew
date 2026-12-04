import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_EMPLOYEE_FILTERS } from '@crew/contracts';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * Employees list filters (Kunal, 1 December 2026).
 *
 * - Three dropdowns on the Employees list: staff status (probation, permanent, interns, the ways people left...),
 *   department (every department of the company) and workspace (Super, HR, Employee Workspace, no login, each HR
 *   Workspace). Each option shows how many people it matches, counted with the other two dropdowns applied.
 * - The Super Workspace renames, hides, reorders, adds and deletes options and changes what they mean; an HR Workspace
 *   does so only once the Super Workspace hands it the area.
 */
describe('Employees list filters', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let hrWsId: string;
  let mkt: string;
  let sales: string;
  const ids: Record<string, string> = {};
  let empToken: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const refused = (res: { status: number; body: unknown }) => expect([400, 403, 422], JSON.stringify(res.body)).toContain(res.status);
  const list = async (qs: string, token = owner) => ok(await api(app, token).get(`/employees?limit=200&facets=true&${qs}`));
  const names = (page: Any) => (page.items as Any[]).map((e) => e.firstName as string).filter((n) => n.startsWith('Zf')).sort();
  const settings = async () => {
    const v = ok(await api(app, owner).get('/employee-filters'));
    const byKey = Object.fromEntries((v.dropdowns as Any[]).map((d) => [d.key, d]));
    // What the editor sends back: the saved shape of each dropdown.
    const saved = (k: string) => {
      const { key: _k, param: _p, options, ...rest } = byKey[k];
      return { ...rest, options: (options as Any[]).map(({ auto: _a, archived: _x, ...o }) => o) };
    };
    return { v, byKey, saved };
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['core_hr', 'leave'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    mkt = ok(await api(app, owner).post('/org/departments').send({ name: 'Marketing', code: 'MKT' }), 201).id;
    sales = ok(await api(app, owner).post('/org/departments').send({ name: 'Sales', code: 'SAL' }), 201).id;
    const hire = async (key: string, extra: Record<string, unknown>, withLogin = true) => {
      const m = withLogin ? await addMember(pool, t, { name: `Zf${key} Person` }) : null;
      const e = ok(await api(app, owner).post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: `Zf${key}`, lastName: 'Person', dateOfJoining: '2025-01-06', probationMonths: 0,
        ...(m ? { membershipId: m.membershipId } : {}), onboardingTemplateId: null, ...extra,
      }), 201).employee;
      ids[key] = e.id;
      if (key === 'Perm') empToken = (await login(app, m!.email)).accessToken;
    };
    await hire('Prob', { probationMonths: 6, departmentId: mkt, dateOfJoining: new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10) });
    await hire('Perm', { departmentId: sales });
    await hire('Intern', { departmentId: sales, employmentType: 'intern' });
    await hire('Gone', { probationMonths: 6, departmentId: mkt });
    await hire('Nologin', {}, false);
    // Left suddenly during probation: no resignation on record, last day 30 days after joining.
    await pool.update('employees', { id: ids.Gone }, { $set: { status: 'exited', exit_type: 'termination', last_working_day: '2025-02-05', resignation_date: null } });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('every department and workspace level is an option; everyone may read, only the Super Workspace edits', async () => {
    const { v, byKey } = await settings();
    expect(v.canEdit).toBe(true);
    expect(byKey.staff.options.map((o: Any) => o.id)).toEqual(DEFAULT_EMPLOYEE_FILTERS.staff.options.map((o) => o.id));
    expect(byKey.department.options.map((o: Any) => o.label)).toEqual(expect.arrayContaining(['No department', 'Marketing', 'Sales']));
    // Access levels only: HR Workspaces are not groups of people (2 December 2026).
    expect(byKey.workspace.options.map((o: Any) => o.label)).toEqual(['Super Workspace', 'HR Workspace', 'Employee Workspace', 'No SampCrew login']);
    expect(ok(await api(app, empToken).get('/employee-filters')).canEdit).toBe(false);
    expect(ok(await api(app, hr).get('/employee-filters')).canEdit).toBe(false);
  });

  it('staff status options: probation, permanent, interns and the people who left', async () => {
    expect(names(await list('staff=probation'))).toEqual(['ZfProb']);
    expect(names(await list('staff=permanent'))).toEqual(['ZfNologin', 'ZfPerm']);
    expect(names(await list('staff=intern'))).toEqual(['ZfIntern']);
    expect(names(await list('staff=current'))).toEqual(['ZfIntern', 'ZfNologin', 'ZfPerm', 'ZfProb']);
    expect(names(await list('staff=left'))).toEqual(['ZfGone']);
    expect(names(await list('staff=left_probation'))).toEqual(['ZfGone']);
    expect(names(await list('staff=left_early'))).toEqual(['ZfGone']);
    expect(names(await list('staff=left_sudden'))).toEqual(['ZfGone']);
    expect(names(await list('staff=all'))).toHaveLength(5);
    // Without the filters the list works as before: current staff only.
    expect(names(ok(await api(app, owner).get('/employees?limit=200')))).not.toContain('ZfGone');
  });

  it('department and workspace options, and counts that follow the other dropdowns', async () => {
    expect(names(await list(`dept=dept:${sales}`))).toEqual(['ZfIntern', 'ZfPerm']);
    expect(names(await list(`staff=all&dept=dept:${mkt}`))).toEqual(['ZfGone', 'ZfProb']);
    expect(names(await list('level=no_login'))).toEqual(['ZfNologin']);
    expect(names(await list('dept=no_department&level=no_login'))).toEqual(['ZfNologin']);
    const page = await list(`dept=dept:${sales}`);
    // Staff counts are for Sales; department counts for current staff; workspace counts for current Sales staff.
    expect(page.facets.staff).toMatchObject({ all: 2, current: 2, permanent: 1, intern: 1, left: 0 });
    expect(page.facets.department).toMatchObject({ [`dept:${sales}`]: 2, [`dept:${mkt}`]: 1 });
    expect(page.facets.workspace).toMatchObject({ all: 2, employee: 2, no_login: 0, super: 0 });
    const left = await list('staff=left');
    expect(left.facets.department[`dept:${mkt}`]).toBe(1);
    expect(left.total).toBe(1);
    // An unknown option means the dropdown's default (current staff).
    expect(names(await list('staff=nonsense'))).not.toContain('ZfGone');
  });

  it('the export uses the same filters', async () => {
    const csv = await api(app, owner).get('/employees/export.csv?staff=left');
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('ZfGone');
    expect(csv.text).not.toContain('ZfPerm');
  });

  it('the Super Workspace renames, hides, adds and deletes options and changes what they mean', async () => {
    const { v, saved } = await settings();
    const staff = saved('staff');
    const department = saved('department');
    const workspace = saved('workspace');
    const body = {
      rev: v.rev,
      staff: {
        ...staff,
        label: 'Employment',
        options: [
          ...staff.options.filter((o: Any) => o.id !== 'left_early').map((o: Any) => (o.id === 'contract' ? { ...o, hidden: true } : o.id === 'probation' ? { ...o, label: 'Probationers' } : o)),
          { id: 'terminated', label: 'Terminated', hidden: false, rule: { exitTypes: ['termination'] } },
        ],
      },
      department: {
        ...department,
        options: [
          { id: 'commercial', label: 'Commercial (Sales and Marketing)', hidden: false, rule: { departmentIds: [mkt, sales] } },
          // An automatic option keeps its words and place; its rule always follows the department.
          ...department.options.map((o: Any) => (o.id === `dept:${sales}` ? { ...o, label: 'Sales team', rule: { departmentIds: [mkt] } } : o)),
        ],
      },
      workspace: { ...workspace, enabled: false },
    };
    refused(await api(app, empToken).put('/employee-filters').send(body));
    refused(await api(app, hr).put('/employee-filters').send(body));
    const after = ok(await api(app, owner).put('/employee-filters').send(body));
    const byKey = Object.fromEntries((after.dropdowns as Any[]).map((d) => [d.key, d]));
    expect(byKey.staff.label).toBe('Employment');
    expect(byKey.staff.options.find((o: Any) => o.id === 'probation').label).toBe('Probationers');
    expect(byKey.staff.options.some((o: Any) => o.id === 'left_early')).toBe(false);
    expect(byKey.department.options[0].id).toBe('commercial');
    expect(byKey.department.options.find((o: Any) => o.id === `dept:${sales}`)).toMatchObject({ label: 'Sales team', rule: { departmentIds: [sales] }, auto: true });

    expect(names(await list('staff=terminated'))).toEqual(['ZfGone']);
    expect(names(await list('dept=commercial'))).toEqual(['ZfIntern', 'ZfPerm', 'ZfProb']);
    expect(names(await list(`dept=dept:${sales}`))).toEqual(['ZfIntern', 'ZfPerm']);
    // A hidden option is not offered: the list falls back to the default.
    expect(names(await list('staff=contract'))).toEqual(['ZfIntern', 'ZfNologin', 'ZfPerm', 'ZfProb']);
    // A dropdown switched off does not filter.
    expect(names(await list('level=no_login'))).toHaveLength(4);

    // Saving from an old revision is refused, so two editors never overwrite each other.
    expect((await api(app, owner).put('/employee-filters').send(body)).status).toBe(409);
    // Bad rules and options are refused.
    refused(await api(app, owner).put('/employee-filters').send({ ...body, rev: after.rev, staff: { ...body.staff, defaultOptionId: 'missing' } }));
    refused(await api(app, owner).put('/employee-filters').send({ ...body, rev: after.rev, staff: { ...body.staff, options: [{ id: 'x', label: 'X', rule: { statuses: ['gone'] } }], defaultOptionId: 'all' } }));
    const audit = await pool.one('audit_events', { tenant_id: t.id, action: 'employee_filters.changed' });
    expect(audit?.changes.dropdowns).toEqual(['staff', 'department', 'workspace']);
  });

  it('an HR Workspace edits the filters only while the Super Workspace hands them over', async () => {
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'employee_filters', groupId: hrWsId, on: true }));
    const { v, saved } = await settings();
    expect(ok(await api(app, hr).get('/employee-filters')).canEdit).toBe(true);
    const body = { rev: v.rev, staff: saved('staff'), department: saved('department'), workspace: { ...saved('workspace'), enabled: true } };
    ok(await api(app, hr).put('/employee-filters').send(body));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'employee_filters', groupId: hrWsId, on: false }));
    refused(await api(app, hr).post('/employee-filters/reset').send({}));
  });

  it('reset puts one dropdown or all three back to the defaults', async () => {
    const one = ok(await api(app, owner).post('/employee-filters/reset').send({ dropdown: 'staff' }));
    const byKey = Object.fromEntries((one.dropdowns as Any[]).map((d) => [d.key, d]));
    expect(byKey.staff.label).toBe('Staff status');
    expect(byKey.department.options[0].id).toBe('commercial');
    const all = ok(await api(app, owner).post('/employee-filters/reset').send({}));
    expect((all.dropdowns as Any[]).find((d) => d.key === 'department').options.some((o: Any) => o.id === 'commercial')).toBe(false);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'employee_filters.reset' })).toBe(2);
  });
});
