import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HrPolicyJobsService } from '../src/modules/hr-policies/hr-policy-jobs.service';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * HR Policies & Compliance (Kunal, 1 December 2026).
 *
 * - The Super Workspace creates policies (from scratch or Indian templates), controls each clause, publishes versions.
 * - HR and Employee Workspaces see the policies that apply to them and acknowledge them: per policy or Select all, one
 *   declaration, one Submit; each acknowledgment is an immutable, version-specific record with server time, IP, device.
 * - A concern never marks a policy accepted; a revision asks again only when its changes need it.
 * - HR edits only when handed over (publishing stays with the Super Workspace); reports for the people it looks after.
 * - Appraisal observations are evidence-based and never come from acknowledgments; monetary revisions open a salary
 *   review and never change pay.
 */
describe('HR Policies & Compliance', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let hrWsId: string;
  let sales: string;
  let ops: string;
  let policyId: string;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string; token?: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const refused = (res: { status: number; body: unknown }) => expect([400, 403, 404, 409, 422], JSON.stringify(res.body)).toContain(res.status);
  const mine = async (who: string) => ok(await api(app, people[who]!.token!).get('/hr-policies/mine'));
  const card = async (who: string, id = policyId) => (await mine(who)).policies.find((p: Any) => p.id === id);

  const policy = (extra: Any = {}) => ({
    title: 'Attendance & Punctuality Policy', category: 'non_monetary', subject: 'attendance', description: 'How we keep time.',
    ackDeadline: '2099-12-31', appraisalParameters: ['punctuality'],
    clauses: [
      { title: 'Office reporting time', body: 'Report at 9:30 AM.' },
      { title: 'Grace period', body: 'Ten minutes, three times a month.' },
      { title: 'Sales field visits', body: 'Sales checks in from the client site.', audience: { levels: ['hr', 'employee'], all: false, departmentIds: [sales] } },
      { title: 'Draft rule', body: 'Not ready yet.', visible: false },
    ],
    ...extra,
  });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    sales = ok(await api(app, owner).post('/org/departments').send({ name: 'Sales', code: 'SAL' }), 201).id;
    ops = ok(await api(app, owner).post('/org/departments').send({ name: 'Operations', code: 'OPS' }), 201).id;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['core_hr', 'leave'], adminMembershipIds: [h.membershipId] }), 201).id;
    people.hr = h;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}, member?: { email: string; membershipId: string }) => {
      people[who] = member ?? (await addMember(pool, t, { name: `${first} Test` }));
      const e = ok(await api(app, owner).post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201).employee;
      people[who]!.employeeId = e.id;
      people[who]!.token = (await login(app, people[who]!.email)).accessToken;
    };
    await hire('hr', 'Hema', { hrWorkspaceId: hrWsId, departmentId: ops }, h);
    hr = people.hr!.token!;
    await hire('mgr', 'Meera', { departmentId: sales, hrWorkspaceId: hrWsId });
    await hire('emp', 'Kabir', { departmentId: sales, managerEmployeeId: people.mgr!.employeeId, hrWorkspaceId: hrWsId });
    await hire('ops', 'Om', { departmentId: ops });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('only the Super Workspace creates policies; a draft reaches nobody', async () => {
    refused(await api(app, people.emp!.token!).post('/hr-policies/admin').send(policy()));
    refused(await api(app, hr).post('/hr-policies/admin').send(policy()));
    const d = ok(await api(app, owner).post('/hr-policies/admin').send(policy()), 201);
    policyId = d.id;
    expect(d.code).toMatch(/^POL-\d{4}$/);
    expect(Object.values(d.clauseCodes)).toEqual([`${d.code}-C01`, `${d.code}-C02`, `${d.code}-C03`, `${d.code}-C04`]);
    expect(d.status).toBe('draft');
    expect(await card('emp')).toBeUndefined();
    refused(await api(app, hr).post(`/hr-policies/admin/${policyId}/publish`).send({}));
  });

  it('publishing version 1.0 asks everyone it applies to, with only the clauses that apply to them', async () => {
    const p = ok(await api(app, owner).post(`/hr-policies/admin/${policyId}/publish`).send({ changeSummary: 'First version' }));
    expect(p.version).toBe(1);
    const c = await card('emp');
    expect(c).toMatchObject({ status: 'pending', version: 1, priority: 'mandatory', ackRequired: true });
    const detail = ok(await api(app, people.emp!.token!).get(`/hr-policies/${policyId}`));
    expect(detail.clauses.map((x: Any) => x.title)).toEqual(['Office reporting time', 'Grace period', 'Sales field visits']);
    const opsDetail = ok(await api(app, people.ops!.token!).get(`/hr-policies/${policyId}`));
    expect(opsDetail.clauses.map((x: Any) => x.title)).toEqual(['Office reporting time', 'Grace period']);
    // HR Workspace sees it too; the person is told (bell).
    expect((await card('hr'))?.status).toBe('pending');
    const notices = ok(await api(app, people.emp!.token!).get('/notifications')) as Any;
    const list = (notices.items ?? notices) as Any[];
    expect(list.some((n) => n.kind === 'hr_policy.published' && n.link === `/hr-policies/${policyId}`)).toBe(true);
  });

  it('acknowledges version-specifically, with server time, IP, device, time open and a receipt; records cannot be changed', async () => {
    const detail = ok(await api(app, people.emp!.token!).get(`/hr-policies/${policyId}`));
    ok(await api(app, people.emp!.token!).post(`/hr-policies/views/${detail.viewId}/ping`).send({}));
    // The declaration is required, and the version shown must still be the current one.
    refused(await api(app, people.emp!.token!).post('/hr-policies/acknowledge').send({ items: [{ policyId, version: 1 }] }));
    refused(await api(app, people.emp!.token!).post('/hr-policies/acknowledge').send({ items: [{ policyId, version: 2 }], declaration: true }));
    const r = ok(await api(app, people.emp!.token!).post('/hr-policies/acknowledge').set('user-agent', 'PolicyTest/1.0').send({ items: [{ policyId, version: 1 }], declaration: true, selectAll: true }));
    expect(r.acknowledged).toBe(1);
    expect(r.receipt).toMatch(/^ACK-\d{8}-[0-9A-F]{6}$/);
    expect((await card('emp'))?.status).toBe('accepted');
    // Submitting again adds nothing.
    expect(ok(await api(app, people.emp!.token!).post('/hr-policies/acknowledge').send({ items: [{ policyId, version: 1 }], declaration: true })).acknowledged).toBe(0);
    const row = await pool.one('hr_policy_acknowledgments', { policy_id: policyId, employee_id: people.emp!.employeeId });
    expect(row).toMatchObject({ version: 1, status: 'accepted', select_all: true, level: 'employee', user_agent: 'PolicyTest/1.0' });
    expect(row!.clause_codes).toHaveLength(3);
    expect(row!.ip).toBeTruthy();
    expect(typeof row!.open_seconds).toBe('number');
    // Nobody can change or remove an acknowledgment from a workspace (the collection is insert and read only).
    const history = ok(await api(app, people.emp!.token!).get('/hr-policies/mine/history')) as Any[];
    expect(history[0]).toMatchObject({ policyId, version: 1, receipt: r.receipt });
  });

  it('a concern is separate from acknowledging: the policy shows as disputed until it is answered', async () => {
    const c = ok(await api(app, people.ops!.token!).post('/hr-policies/concerns').send({ policyId, kind: 'disagree', message: 'Three late arrivals a month is too strict for night shifts.' }), 201);
    expect((await card('ops'))?.status).toBe('disputed');
    // The person cannot answer their own concern, an employee cannot answer anyone's.
    refused(await api(app, people.ops!.token!).put(`/hr-policies/concerns/${c.id}`).send({ response: 'ok' }));
    refused(await api(app, people.emp!.token!).put(`/hr-policies/concerns/${c.id}`).send({ response: 'ok' }));
    const all = ok(await api(app, owner).get('/hr-policies/concerns?status=open')) as Any[];
    expect(all.map((x) => x.id)).toContain(c.id);
    ok(await api(app, owner).put(`/hr-policies/concerns/${c.id}`).send({ response: 'Night shifts follow the shift policy instead.', status: 'closed' }));
    expect((await card('ops'))?.status).toBe('pending');
  });

  it('a revision asks for fresh acknowledgment only when the words people acknowledge changed', async () => {
    const d = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}`));
    // Hiding the sales clause only: no fresh acknowledgment.
    const hidden = d.input.clauses.map((c: Any) => (c.title === 'Sales field visits' ? { ...c, visible: false } : c));
    const saved = ok(await api(app, owner).put(`/hr-policies/admin/${policyId}`).send({ ...d.input, clauses: hidden, rev: d.rev }));
    expect(saved.unpublishedChanges).toBe(true);
    expect(saved.wouldAskFreshAck).toBe(false);
    // An editor working from an old copy is refused.
    expect((await api(app, owner).put(`/hr-policies/admin/${policyId}`).send({ ...d.input, rev: d.rev })).status).toBe(409);
    ok(await api(app, owner).post(`/hr-policies/admin/${policyId}/publish`).send({ changeSummary: 'Sales clause hidden' }));
    expect(await card('emp')).toMatchObject({ version: 2, status: 'accepted' });
    // Rewording the grace period: version 3.0 asks again; the older acknowledgment stays in the history.
    const d2 = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}`));
    const reworded = d2.input.clauses.map((c: Any) => (c.title === 'Grace period' ? { ...c, body: 'Five minutes, twice a month.' } : c));
    const s2 = ok(await api(app, owner).put(`/hr-policies/admin/${policyId}`).send({ ...d2.input, clauses: reworded, rev: d2.rev }));
    expect(s2.wouldAskFreshAck).toBe(true);
    expect(s2.pendingDiff.changed).toHaveLength(1);
    ok(await api(app, owner).post(`/hr-policies/admin/${policyId}/publish`).send({ changeSummary: 'Shorter grace period' }));
    const c = await card('emp');
    expect(c).toMatchObject({ version: 3, status: 'reack_required', changedClauses: 1 });
    const detail = ok(await api(app, people.emp!.token!).get(`/hr-policies/${policyId}`));
    expect(detail.clauses.find((x: Any) => x.title === 'Grace period').changedSinceMyAck).toBe(true);
    expect(detail.history.map((h: Any) => h.version)).toEqual([1]);
    expect(detail.clauses.map((x: Any) => x.title)).not.toContain('Sales field visits');
    ok(await api(app, people.emp!.token!).post('/hr-policies/acknowledge').send({ items: [{ policyId, version: 3 }], declaration: true }));
    expect((await card('emp'))?.status).toBe('accepted');
    const versions = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}`)).versions as Any[];
    expect(versions.map((v) => [v.version, v.freshAck])).toEqual([[3, true], [2, false], [1, true]]);
    const v1 = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}/versions/1`));
    expect(v1.snapshot.clauses.find((x: Any) => x.title === 'Grace period').body).toBe('Ten minutes, three times a month.');
  });

  it('hiding a policy or narrowing who it applies to takes effect at once', async () => {
    ok(await api(app, owner).put(`/hr-policies/admin/${policyId}/quick`).send({ visible: false }));
    expect(await card('emp')).toBeUndefined();
    ok(await api(app, owner).put(`/hr-policies/admin/${policyId}/quick`).send({ visible: true, priority: 'optional' }));
    expect((await card('emp'))?.priority).toBe('optional');
    const d = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}`));
    ok(await api(app, owner).put(`/hr-policies/admin/${policyId}`).send({ ...d.input, priority: 'mandatory', audience: { levels: ['employee'], all: true }, rev: d.rev }));
    expect(await card('hr')).toBeUndefined();
    expect(await card('emp')).toBeDefined();
    const d2 = ok(await api(app, owner).get(`/hr-policies/admin/${policyId}`));
    ok(await api(app, owner).put(`/hr-policies/admin/${policyId}`).send({ ...d2.input, audience: { levels: ['hr', 'employee'], all: true }, rev: d2.rev }));
  });

  it('an HR Workspace edits only when handed over, sends for review, and never publishes', async () => {
    refused(await api(app, hr).put(`/hr-policies/admin/${policyId}/quick`).send({ visible: false }));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'policies', switch: 'admin.policies', groupId: hrWsId, on: true }));
    const created = ok(await api(app, hr).post('/hr-policies/admin').send(policy({ title: 'Noida Shift Policy', category: 'department' })), 201);
    const reviewed = ok(await api(app, hr).post(`/hr-policies/admin/${created.id}/review`).send({ action: 'send', note: 'Please check' }));
    expect(reviewed.reviewState).toBe('in_review');
    refused(await api(app, hr).post(`/hr-policies/admin/${created.id}/review`).send({ action: 'approve' }));
    refused(await api(app, hr).post(`/hr-policies/admin/${created.id}/publish`).send({}));
    expect(ok(await api(app, owner).post(`/hr-policies/admin/${created.id}/review`).send({ action: 'approve' })).reviewState).toBe('approved');
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'policies', switch: 'admin.policies', groupId: hrWsId, on: false }));
    refused(await api(app, hr).put(`/hr-policies/admin/${created.id}`).send(policy()));
    ok(await api(app, owner).delete(`/hr-policies/admin/${created.id}`));
  });

  it('templates: Indian monetary and non-monetary library, by state, without duplicates', async () => {
    const list = ok(await api(app, owner).get('/hr-policies/templates')) as Any[];
    expect(list.filter((x) => x.category === 'monetary').length).toBeGreaterThanOrEqual(24);
    expect(list.filter((x) => x.category === 'non_monetary').length).toBeGreaterThanOrEqual(40);
    expect(list.find((x) => x.key === 'posh')).toMatchObject({ statutory: true, stateConfigurable: true });
    refused(await api(app, people.emp!.token!).get('/hr-policies/templates'));
    const pf = ok(await api(app, owner).post('/hr-policies/admin/from-template').send({ templateKey: 'salary_payment', stateCodes: ['MH'] }), 201);
    expect(pf.input.clauses.length).toBeGreaterThanOrEqual(4);
    expect(pf.input.salaryAreas).toContain('payment');
    expect(pf.input.stateCodes).toEqual(['MH']);
    expect((await api(app, owner).post('/hr-policies/admin/from-template').send({ templateKey: 'salary_payment', stateCodes: ['MH'] })).status).toBe(409);
    ok(await api(app, owner).post('/hr-policies/admin/from-template').send({ templateKey: 'salary_payment', stateCodes: ['KA'] }), 201);
    expect((await api(app, owner).get('/hr-policies/templates')).body.find((x: Any) => x.key === 'salary_payment').usedBy).toBeTruthy();
    // A monetary policy's revision opens a salary review; nobody's pay changes.
    ok(await api(app, owner).post(`/hr-policies/admin/${pf.id}/publish`).send({}));
    const d = ok(await api(app, owner).get(`/hr-policies/admin/${pf.id}`));
    ok(await api(app, owner).put(`/hr-policies/admin/${pf.id}`).send({ ...d.input, clauses: d.input.clauses.map((c: Any, i: number) => (i === 1 ? { ...c, body: 'Salaries are paid on the 5th.' } : c)), rev: d.rev }));
    ok(await api(app, owner).post(`/hr-policies/admin/${pf.id}/publish`).send({ changeSummary: 'Pay date' }));
    const reviews = ok(await api(app, owner).get('/hr-policies/salary-reviews')) as Any[];
    expect(reviews.filter((r) => r.policyId === pf.id).map((r) => r.version)).toEqual([2, 1]);
    refused(await api(app, people.emp!.token!).get('/hr-policies/salary-reviews'));
    expect(ok(await api(app, owner).post(`/hr-policies/salary-reviews/${reviews[0].id}/done`).send({ note: 'Payroll pay day moved to 5th by HR.' })).status).toBe('reviewed');
  });

  it('compliance dashboard and reports: the Super Workspace sees everyone, HR only its people, downloads in Excel and PDF', async () => {
    const dash = ok(await api(app, owner).get('/hr-policies/dashboard'));
    expect(dash.totals.accepted).toBeGreaterThanOrEqual(1);
    expect(dash.totals.pending + dash.totals.reack).toBeGreaterThanOrEqual(1);
    expect(dash.policies.some((p: Any) => p.id === policyId)).toBe(true);
    const all = ok(await api(app, owner).get(`/hr-policies/records?policyId=${policyId}`));
    expect(all.rows.map((r: Any) => r.name)).toEqual(expect.arrayContaining(['Om Test', 'Kabir Test', 'Meera Test', 'Hema Test']));
    // HR sees nothing until the Super Workspace hands the reports over, then only the Noida people.
    refused(await api(app, hr).get('/hr-policies/dashboard'));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'policies', switch: 'policies.reports', groupId: hrWsId, on: true }));
    const hrRows = ok(await api(app, hr).get(`/hr-policies/records?policyId=${policyId}`));
    expect(hrRows.rows.map((r: Any) => r.name)).not.toContain('Om Test');
    expect(hrRows.rows.map((r: Any) => r.name)).toContain('Kabir Test');
    const accepted = ok(await api(app, owner).get(`/hr-policies/records?policyId=${policyId}&status=accepted`));
    expect(accepted.rows.every((r: Any) => r.status === 'accepted')).toBe(true);
    const log = ok(await api(app, owner).get('/hr-policies/acknowledgments'));
    expect(log.rows[0]).toMatchObject({ policyCode: expect.stringMatching(/^POL-/), receipt: expect.stringMatching(/^ACK-/) });
    refused(await api(app, people.emp!.token!).get('/hr-policies/dashboard'));
    const xlsx = await api(app, owner).get('/hr-policies/report?format=xlsx').buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
    expect(xlsx.status).toBe(200);
    expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    const pdf = await api(app, owner).get('/hr-policies/report?format=pdf').buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // The Super Workspace takes the reports away from the HR Workspace.
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'policies', switch: 'policies.reports', groupId: hrWsId, on: false }));
    refused(await api(app, hr).get('/hr-policies/dashboard'));
  });

  it('appraisal: the reporting manager records evidence-based observations, the employee answers; acknowledgment is never a rating', async () => {
    const map = ok(await api(app, people.mgr!.token!).get('/hr-policies/appraisal'));
    expect(map.canObserve).toBe(true);
    expect(map.people.map((p: Any) => p.name)).toEqual(['Kabir Test']);
    const base = { employeeId: people.emp!.employeeId, policyId, parameter: 'punctuality', period: 'Q4 2026' };
    refused(await api(app, people.mgr!.token!).post('/hr-policies/observations').send({ ...base, rating: 4 }));
    refused(await api(app, people.mgr!.token!).post('/hr-policies/observations').send({ ...base, parameter: 'teamwork', positives: 'x' }));
    refused(await api(app, people.ops!.token!).post('/hr-policies/observations').send({ ...base, positives: 'On time every day' }));
    refused(await api(app, people.emp!.token!).post('/hr-policies/observations').send({ ...base, employeeId: people.emp!.employeeId, positives: 'Me' }));
    const o = ok(await api(app, people.mgr!.token!).post('/hr-policies/observations').send({ ...base, rating: 4, positives: 'On time all quarter', evidence: 'Attendance register Oct-Dec' }), 201);
    const own = ok(await api(app, people.emp!.token!).get('/hr-policies/observations')) as Any[];
    expect(own.map((x) => x.id)).toEqual([o.id]);
    expect(ok(await api(app, people.emp!.token!).put(`/hr-policies/observations/${o.id}/comment`).send({ comment: 'Thank you.' })).employeeComment).toBe('Thank you.');
    expect(ok(await api(app, people.ops!.token!).get('/hr-policies/observations'))).toEqual([]);
  });

  it('a deleted policy leaves every workspace but its versions and acknowledgments stay', async () => {
    const noPassword = await api(app, owner, { confirmDelete: false }).delete(`/hr-policies/admin/${policyId}`);
    expect(JSON.stringify(noPassword.body)).toContain('delete_password_required');
    const before = await pool.count('hr_policy_acknowledgments', { policy_id: policyId });
    expect(ok(await api(app, owner).delete(`/hr-policies/admin/${policyId}`)).versionsKept).toBe(3);
    expect(await card('emp')).toBeUndefined();
    expect(await pool.count('hr_policy_acknowledgments', { policy_id: policyId })).toBe(before);
    expect(await pool.count('hr_policy_versions', { policy_id: policyId })).toBe(3);
    expect((ok(await api(app, people.emp!.token!).get('/hr-policies/mine/history')) as Any[]).length).toBe(2);
  });

  it('reminds people before the deadline, once a day', async () => {
    // Dates from today (India), so the test does not expire: the deadline is two days away.
    const day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
    const p = ok(await api(app, owner).post('/hr-policies/admin').send(policy({ title: 'Information Security Policy', ackDeadline: day(2), clauses: [{ title: 'Passwords', body: 'Use two-step sign-in.' }] })), 201);
    ok(await api(app, owner).post(`/hr-policies/admin/${p.id}/publish`).send({ notify: false }));
    const jobs = app.get(HrPolicyJobsService);
    const sent = await jobs.runTenant(t.id, day(0));
    expect(sent).toBeGreaterThanOrEqual(4);
    expect(await jobs.runTenant(t.id, day(0))).toBe(0);
    const n = await pool.one('notifications', { membership_id: people.emp!.membershipId, kind: 'hr_policy.deadline' });
    expect(n?.title).toContain('Information Security Policy');
  });
});
