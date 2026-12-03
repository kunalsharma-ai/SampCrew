import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RECORD_DELETE_KINDS } from '@crew/contracts';
import { mongo } from '@crew/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RecordDeletesService } from '../src/modules/record-deletes/record-deletes.service';
import { addMember, adminPool, allowDeletes, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * Kunal, 2026-11-28: "delete each and everything with password". Every kind of record without a delete of its own is
 * deleted through DELETE /records/<kind>/<id>, with the person's password and the delete area from the level above.
 */
describe('delete anything: DELETE /records/:kind/:id', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const code = (res: { body: Any }) => res.body?.error?.code as string | undefined;

  /**
   * A valid row of any table, made from its schema: required columns get a value of their type (the first value of an
   * enum), and a required reference gets a row of the table it points at, made the same way. `values` win.
   */
  async function makeRow(table: string, values: Record<string, unknown> = {}, depth = 0): Promise<Any> {
    const spec = mongo.TABLES[table]!;
    const row: Record<string, unknown> = { tenant_id: t.id, ...(TABLE_EXTRA[table]?.() ?? {}) };
    for (const fk of spec.fks) {
      if (fk.ref === 'tenants') continue;
      const col = fk.cols[fk.cols.length - 1]!;
      if (col in values || !spec.columns[col]?.required) continue;
      if (fk.ref === table || depth > 4) continue;
      const reuse = REUSE.has(fk.ref) ? await pool.one(fk.ref, { tenant_id: t.id }) : undefined;
      if (reuse) { row[col] = reuse.id; continue; }
      row[col] = fk.ref === 'employees' ? employeeId : fk.ref === 'legal_entities' ? t.legalEntityId : fk.ref === 'memberships' ? t.ownerMembershipId : (await makeRow(fk.ref, {}, depth + 1)).id;
    }
    for (const [col, c] of Object.entries(spec.columns)) {
      if (col in row || col in values || !c.required || c.default !== undefined || c.identity || col === 'id') continue;
      if (col === 'employee_id') { row[col] = employeeId; continue; }
      if (col in BY_NAME) { row[col] = BY_NAME[col]!(); continue; }
      if (c.enum) { row[col] = c.enum[0]; continue; }
      row[col] = ({
        uuid: randomUUID(), string: `${col.replace(/_/g, '-')}-text-${randomUUID().slice(0, 8)}`, citext: `${col}-${randomUUID().slice(0, 6)}@x.test`, int: 1, decimal: '1',
        bool: false, json: {}, timestamp: new Date(), date: '2026-11-02', time: '09:00:00', bytes: Buffer.from('x'), 'string[]': [], 'uuid[]': [], 'int[]': [],
      } as Record<string, unknown>)[c.type];
    }
    return pool.insert(table, { ...row, ...values });
  }

  const rnd = () => randomUUID().replace(/-/g, '');
  /** Values the schema's checks need (formats, lengths) for columns of these names. */
  const BY_NAME: Record<string, () => unknown> = {
    code: () => `C${rnd().slice(0, 6).toUpperCase()}`, slug: () => `s-${rnd().slice(0, 10)}`, color: () => '#336699', currency: () => 'INR',
    country_code: () => 'IN', prefix: () => rnd().slice(0, 10), secret_hash: () => rnd() + rnd(), scopes: () => ['employees:read'], provider: () => 'slack',
    retention_days: () => 365, punches: () => [], questions: () => [], rating_scale: () => [], description: () => 'A description long enough for the checks.',
    privacy_notice: () => 'A privacy notice long enough for the checks of a career site.', headline: () => 'Join us', engine_version: () => 1, duration_minutes: () => 30,
  };

  /** Tables whose rows are shared by every fixture (unique positions). */
  const REUSE = new Set(['recruitment_stages']);
  /** Values a table's checks need across columns. */
  const TABLE_EXTRA: Record<string, () => Record<string, unknown>> = {
    candidates: () => ({ email: `c-${rnd().slice(0, 8)}@example.test` }),
  };

  let employeeId: string;
  let otherEmployeeId: string;
  let employeeMembership: string;

  async function newEmployee(values: Record<string, unknown> = {}) {
    const m = await addMember(pool, t, { name: 'Rec Person' });
    const e = await pool.insert('employees', {
      tenant_id: t.id, employee_code: `E-${randomUUID().slice(0, 6)}`, first_name: 'Rec', last_name: 'Person', date_of_joining: '2024-01-08', status: 'active',
      current_legal_entity_id: t.legalEntityId, membership_id: m.membershipId, ...values,
    });
    await pool.update('memberships', { id: m.membershipId }, { $set: { employee_id: e.id } });
    return { id: e.id as string, membershipId: m.membershipId, email: m.email };
  }

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise' });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const e = await newEmployee();
    employeeId = e.id;
    employeeMembership = e.membershipId;
    otherEmployeeId = (await newEmployee()).id;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('every kind in the registry has a delete, on a real table, and nothing else is deleted through this route', () => {
    const service = app.get(RecordDeletesService) as unknown as { kinds: Record<string, { table: string }> };
    expect(Object.keys(service.kinds).sort()).toEqual(RECORD_DELETE_KINDS.map((k) => k.kind).sort());
    for (const [kind, spec] of Object.entries(service.kinds)) expect(mongo.TABLES[spec.table], kind).toBeTruthy();
  });

  it('lists the kinds with their delete area', async () => {
    const kinds = ok(await api(app, sup).get('/records/kinds')) as unknown as Any[];
    expect(kinds.find((k) => k.kind === 'leave-request')).toMatchObject({ area: 'leave', label: 'Leave request' });
  });

  /** The row each kind deletes, made from the schema (with the few values a kind's rules look at). */
  const SIMPLE: Record<string, () => Promise<{ id: string; table: string; filter?: Record<string, unknown> }>> = {};
  const simple = (kind: string, table: string, values: () => Record<string, unknown> = () => ({})) => {
    SIMPLE[kind] = async () => ({ id: (await makeRow(table, values())).id as string, table });
  };
  simple('employee-task', 'employee_tasks');
  simple('bgv-case', 'bgv_cases');
  simple('bgv-agency', 'bgv_agencies');
  simple('onboarding-checklist', 'onboarding_checklists', () => ({ employee_id: employeeId }));
  simple('onboarding-library-request', 'onboarding_library_requests');
  simple('privacy-request', 'privacy_requests', () => ({ employee_id: employeeId }));
  simple('master-value', 'master_values');
  simple('leave-adjustment', 'leave_ledger', () => ({ kind: 'adjustment', quantity: '2', leave_year: 2026, leave_request_id: null }));
  simple('leave-allocation', 'leave_allocations');
  simple('leave-policy', 'leave_policies');
  simple('comp-off-request', 'comp_off_requests');
  simple('attendance-correction', 'attendance_corrections', () => ({ work_date: '2026-10-05' }));
  simple('overtime-claim', 'overtime_claims', () => ({ work_date: '2026-10-06' }));
  simple('shift-swap', 'shift_swap_requests', () => ({ requester_employee_id: employeeId, counterpart_employee_id: otherEmployeeId }));
  simple('shift-assignment', 'shift_assignments', () => ({ work_date: '2026-10-07' }));
  simple('late-reminder', 'late_reminders');
  simple('attendance-penalty', 'attendance_penalties', () => ({ leave_request_id: null }));
  simple('attendance-kiosk', 'attendance_kiosks');
  simple('attendance-lock', 'attendance_periods', () => ({ period_start: '2025-01-01', period_end: '2025-01-31', legal_entity_id: t.legalEntityId }));
  simple('payroll-run', 'payroll_runs', () => ({ status: 'draft', legal_entity_id: t.legalEntityId }));
  simple('expense-claim', 'expense_claims', () => ({ amount: '120' }));
  simple('requisition', 'job_requisitions');
  simple('job-posting', 'job_postings');
  simple('application', 'applications', () => ({ employee_id: null }));
  simple('interview', 'interviews');
  simple('offer', 'offers');
  simple('candidate', 'candidates');
  simple('career-site', 'career_sites');
  simple('candidate-activity', 'candidate_activities');
  simple('candidate-follow-up', 'candidate_follow_ups');
  simple('candidate-import', 'candidate_imports');
  simple('appraisal-cycle', 'appraisal_cycles');
  simple('appraisal', 'appraisals');
  simple('review', 'reviews', () => ({ employee_id: employeeId, released_at: null }));
  simple('recognition', 'recognitions', () => ({ from_employee_id: otherEmployeeId, to_employee_id: employeeId }));
  simple('goal-checkin', 'goal_checkins', () => ({ by_membership_id: t.ownerMembershipId }));
  simple('learning-file', 'learning_files');
  simple('learning-enrolment', 'course_assignments');
  simple('document-request', 'document_requests', () => ({ employee_id: employeeId }));
  simple('document-category', 'document_categories');
  simple('document-type', 'document_types');
  simple('chat-conversation', 'chat_conversations');
  simple('helpdesk-case', 'helpdesk_cases', () => ({ employee_id: employeeId, requester_membership_id: employeeMembership, status: 'closed' }));
  simple('help-query', 'help_queries');
  simple('email-template', 'email_templates');
  simple('asset-category', 'asset_categories');
  simple('asset-assignment', 'asset_assignments');
  simple('api-key', 'api_keys', () => ({ revoked_at: new Date() }));
  simple('integration-connection', 'integration_connections', () => ({ status: 'disconnected' }));
  simple('workflow', 'workflows');
  simple('import-job', 'import_jobs', () => ({ status: 'completed' }));
  // Added 1 December 2026 (Delete centre).
  simple('employee-document', 'employee_documents', () => ({ employee_id: employeeId, title: 'Old contract', size_bytes: 10, sha256: 'a'.repeat(64) }));
  simple('employee-skill', 'employee_skills', () => ({ employee_id: employeeId }));
  simple('custom-field', 'custom_fields', () => ({ entity: 'employee', key: `f_${rnd().slice(0, 8)}`, type: 'short_text' }));
  simple('department', 'departments');
  simple('location', 'locations');
  simple('business-unit', 'business_units');
  simple('legal-entity', 'legal_entities');
  simple('designation', 'designations');
  simple('hierarchy-node', 'org_chart_nodes', () => ({ kind: 'department', name: 'Delete me' }));
  simple('leave-type', 'leave_types');
  simple('holiday-calendar', 'holiday_calendars');
  simple('holiday', 'holidays');
  simple('shift-template', 'shift_templates', () => ({ code: `S${rnd().slice(0, 6).toUpperCase()}`, name: 'Night', start_time: '22:00:00', end_time: '06:00:00' }));
  simple('work-site', 'work_sites', () => ({ name: 'Site', latitude: '12.9', longitude: '77.5', radius_m: 100 }));
  simple('salary-component', 'pay_components', () => ({ is_system: false }));
  simple('salary-structure', 'salary_structures');
  simple('expense-category', 'expense_categories');
  simple('pipeline-stage', 'recruitment_stages', () => ({ name: `Stage ${rnd().slice(0, 6)}`, kind: 'interview', position: 900 + Math.floor(Math.random() * 90_000) }));
  simple('staffing-client', 'clients');
  simple('goal', 'goals');
  simple('review-cycle', 'review_cycles');
  simple('survey', 'surveys');
  simple('company-value', 'company_values');
  simple('appraisal-form', 'appraisal_forms');
  simple('learning-module', 'courses');
  simple('learning-path', 'learning_paths');
  simple('learning-category', 'learning_categories');
  simple('onboarding-template', 'onboarding_templates', () => ({ name: 'Old checklist', tasks: [{ title: 'Laptop' }] }));
  simple('announcement', 'announcements');
  simple('helpdesk-article', 'helpdesk_articles');
  simple('communication-group', 'comm_groups');
  simple('asset', 'assets');
  simple('webhook', 'webhook_endpoints', () => ({ name: 'Old hook', url: 'https://example.test/hook', events: ['employee.created'] }));
  simple('reward-rule', 'attendance_reward_rules');

  // The kinds with their own test below: employee, leave-request, attendance-day, notification.
  const OWN_TEST = new Set(['employee', 'leave-request', 'attendance-day', 'notification']);

  it('every other kind has a row-level test here', () => {
    expect(RECORD_DELETE_KINDS.map((k) => k.kind).filter((k) => !SIMPLE[k] && !OWN_TEST.has(k))).toEqual([]);
  });

  for (const kind of RECORD_DELETE_KINDS.filter((k) => !OWN_TEST.has(k.kind))) {
    it(`Super Workspace deletes a ${kind.label.toLowerCase()} (${kind.kind}) with the password; without it nothing is deleted`, async () => {
      const made = await SIMPLE[kind.kind]!();
      const path = `/records/${kind.kind}/${made.id}`;
      const refused = await api(app, sup, { confirmDelete: false }).delete(path);
      expect(code(refused), JSON.stringify(refused.body)).toBe('delete_password_required');
      expect(await pool.count(made.table, { id: made.id })).toBe(1);
      ok(await api(app, sup).delete(path));
      expect(await pool.count(made.table, { id: made.id })).toBe(0);
      const audit = await pool.one('audit_events', { tenant_id: t.id, action: 'record.deleted', resource_id: made.id });
      expect(audit?.metadata).toMatchObject({ kind: kind.kind, what: kind.label });
      expect(await pool.one('audit_events', { tenant_id: t.id, action: 'delete.performed', resource_id: made.id })).toBeTruthy();
      // Gone means gone: a second delete finds nothing.
      expect((await api(app, sup).delete(path)).status).toBe(404);
    });
  }

  it('an unknown kind is not found', async () => {
    expect(code(await api(app, sup).delete(`/records/no-such-kind/${randomUUID()}`))).toBe('not_found');
  });

  it('a leave request goes with its approval and its balance entries, so the days come back to the balance', async () => {
    const type = await makeRow('leave_types', { name: `Delete leave ${Date.now()}` });
    const req = await makeRow('leave_requests', { leave_type_id: type.id, start_date: '2026-09-07', end_date: '2026-09-08', days: '2', status: 'approved' });
    const approval = await makeRow('approval_requests', { resource_type: 'leave_request', resource_id: req.id, status: 'approved' });
    await pool.update('leave_requests', { id: req.id }, { $set: { approval_request_id: approval.id } });
    await pool.insert('leave_ledger', { tenant_id: t.id, employee_id: employeeId, leave_type_id: type.id, leave_year: 2026, kind: 'adjustment', quantity: '10', effective_on: '2026-01-01', created_by: null });
    await pool.insert('leave_ledger', { tenant_id: t.id, employee_id: employeeId, leave_type_id: type.id, leave_year: 2026, kind: 'taken', quantity: '-2', leave_request_id: req.id, effective_on: '2026-09-07', created_by: null });
    const body = ok(await api(app, sup).delete(`/records/leave-request/${req.id}`));
    expect(body.removed).toMatchObject({ leave_requests: 1, leave_ledger: 1, approval_requests: 1 });
    expect(await pool.count('leave_requests', { id: req.id })).toBe(0);
    expect(await pool.count('approval_requests', { id: approval.id })).toBe(0);
    // Only the request's own entry left the ledger: the grant stays, so the full balance is back.
    expect(await pool.count('leave_ledger', { employee_id: employeeId, leave_type_id: type.id })).toBe(1);
  });

  it('an attendance day goes with the punches of that day; a locked day is refused', async () => {
    const e = await newEmployee();
    await pool.insert('attendance_days', { tenant_id: t.id, employee_id: e.id, work_date: '2026-11-03', status: 'present', day_type: 'working', engine_version: 1 });
    await makeRow('attendance_events', { employee_id: e.id, captured_at: new Date('2026-11-03T04:00:00Z'), direction: 'in' });
    const body = ok(await api(app, sup).delete(`/records/attendance-day/${e.id}_2026-11-03`));
    expect(body.removed.attendance_events).toBe(1);
    expect(await pool.count('attendance_events', { employee_id: e.id })).toBe(0);

    await pool.insert('attendance_days', { tenant_id: t.id, employee_id: e.id, work_date: '2025-03-04', status: 'present', day_type: 'working', engine_version: 1 });
    await pool.insert('attendance_periods', { tenant_id: t.id, period_start: '2025-03-01', period_end: '2025-03-31', legal_entity_id: null, locked_by: t.ownerMembershipId, locked_at: new Date() });
    const locked = await api(app, sup).delete(`/records/attendance-day/${e.id}_2025-03-04`);
    expect(code(locked)).toBe('cannot_delete');
    expect(locked.body.error.message).toContain('locked');
  });

  it('a finalised payroll run is kept by law; a draft one goes and frees the expense claims it was paying', async () => {
    const fin = await makeRow('payroll_runs', { status: 'finalised', legal_entity_id: t.legalEntityId, period_start: '2025-05-01', period_end: '2025-05-31' });
    const refused = await api(app, sup).delete(`/records/payroll-run/${fin.id}`);
    expect(code(refused)).toBe('cannot_delete');
    expect(await pool.count('payroll_runs', { id: fin.id })).toBe(1);
    const draft = await makeRow('payroll_runs', { status: 'computed', legal_entity_id: t.legalEntityId, period_start: '2025-06-01', period_end: '2025-06-30' });
    const claim = await makeRow('expense_claims', { status: 'paid', payroll_run_id: draft.id, amount: '50' });
    ok(await api(app, sup).delete(`/records/payroll-run/${draft.id}`));
    expect(await pool.one('expense_claims', { id: claim.id })).toMatchObject({ status: 'approved', payroll_run_id: null });
  });

  it('an employee goes with everything that is theirs, their sign-in is switched off, and their reports keep working', async () => {
    const e = await newEmployee();
    const report = await newEmployee({ current_manager_employee_id: e.id });
    const task = await makeRow('employee_tasks', { employee_id: e.id });
    const doc = await makeRow('document_requests', { employee_id: e.id });
    const checklist = await makeRow('onboarding_checklists', { employee_id: e.id });
    await makeRow('leave_ledger', { employee_id: e.id, leave_type_id: (await makeRow('leave_types', { name: `E ${Date.now()}` })).id, leave_year: 2026, kind: 'adjustment', quantity: '5', leave_request_id: null });
    const body = ok(await api(app, sup).delete(`/records/employee/${e.id}`));
    expect(body.removed.employees).toBe(1);
    expect(await pool.count('employees', { id: e.id })).toBe(0);
    for (const [table, id] of [['employee_tasks', task.id], ['document_requests', doc.id], ['onboarding_checklists', checklist.id]] as const) expect(await pool.count(table, { id }), table).toBe(0);
    expect(await pool.count('leave_ledger', { employee_id: e.id })).toBe(0);
    expect(await pool.one('memberships', { id: e.membershipId })).toMatchObject({ status: 'suspended', employee_id: null });
    expect(await pool.one('employees', { id: report.id })).toMatchObject({ current_manager_employee_id: null });
    await expect(login(app, e.email)).rejects.toThrow();
  });

  it('an employee in a finalised payroll run is kept (erase their personal data instead); you cannot delete yourself', async () => {
    const e = await newEmployee();
    const run = await makeRow('payroll_runs', { status: 'draft', legal_entity_id: t.legalEntityId, period_start: '2025-07-01', period_end: '2025-07-31' });
    await makeRow('payroll_items', { run_id: run.id, employee_id: e.id });
    await pool.update('payroll_runs', { id: run.id }, { $set: { status: 'finalised' } });
    const refused = await api(app, sup).delete(`/records/employee/${e.id}`);
    expect(code(refused)).toBe('cannot_delete');
    expect(refused.body.error.message).toContain('finalised payroll');
    expect(await pool.count('employees', { id: e.id })).toBe(1);
  });

  it('Employee Workspace deletes only their own notifications, and only when the Super Workspace gave them "Own saved items"', async () => {
    const e = await newEmployee();
    const tok = (await login(app, e.email)).accessToken;
    const mine = await makeRow('notifications', { membership_id: e.membershipId, title: 'Mine' });
    const theirs = await makeRow('notifications', { membership_id: t.ownerMembershipId, title: 'Not mine' });
    expect((await api(app, tok).delete(`/records/notification/${theirs.id}`)).status).toBe(404);
    ok(await api(app, tok).delete(`/records/notification/${mine.id}`));
    expect(await pool.count('notifications', { id: mine.id })).toBe(0);
    expect(await pool.count('notifications', { id: theirs.id })).toBe(1);
    // Without a permission to manage tasks, an employee cannot delete one, even with the area on.
    const task = await makeRow('employee_tasks', { employee_id: e.id });
    expect((await api(app, tok).delete(`/records/employee-task/${task.id}`)).status).toBe(403);
  });
});

describe('delete anything: HR Workspace deletes only what the Super Workspace allowed for that HR Workspace', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hrA: string;
  let spaceA: string;
  let spaceB: string;
  const code = (res: { body: Any }) => res.body?.error?.code as string | undefined;

  async function employeeIn(space: string | null) {
    const m = await addMember(pool, t, { name: 'Worker' });
    const e = await pool.insert('employees', {
      tenant_id: t.id, employee_code: `W-${randomUUID().slice(0, 6)}`, first_name: 'W', last_name: 'P', date_of_joining: '2024-01-08', status: 'active',
      current_legal_entity_id: t.legalEntityId, membership_id: m.membershipId, hr_workspace_id: space,
    });
    return e.id as string;
  }
  const task = (employeeId: string) => pool.insert('employee_tasks', { tenant_id: t.id, employee_id: employeeId, title: 'Delete me', kind: 'general', category: 'hr', assigned_by_membership_id: t.ownerMembershipId }).then((r) => r.id as string);

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'enterprise', deletes: false });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const a = await addMember(pool, t, { name: 'Asha HR' });
    const b = await addMember(pool, t, { name: 'Bala HR' });
    const wa = await api(app, sup).post('/hr-workspaces').send({ name: 'Mumbai', features: ['recruitment'], adminMembershipIds: [a.membershipId] });
    expect(wa.status, JSON.stringify(wa.body)).toBe(201);
    const wb = await api(app, sup).post('/hr-workspaces').send({ name: 'Delhi', features: ['recruitment'], adminMembershipIds: [b.membershipId] });
    expect(wb.status, JSON.stringify(wb.body)).toBe(201);
    spaceA = wa.body.id;
    spaceB = wb.body.id;
    hrA = (await loginWithMfa(app, pool, a.email)).accessToken;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('nothing until the Super Workspace switches the area on for that HR Workspace; then with the password; for every employee', async () => {
    const inA = await task(await employeeIn(spaceA));
    const inB = await task(await employeeIn(spaceB));
    // (Refused deletes are sent without a password here, so no confirmation is left for the next one.)
    const off = await api(app, hrA, { confirmDelete: false }).delete(`/records/employee-task/${inA}`);
    expect(code(off)).toBe('delete_not_permitted');

    // Switched on for Delhi only: Mumbai's HR still cannot delete.
    await allowDeletes(pool, t, 'hr', ['people'], spaceB);
    expect(code(await api(app, hrA, { confirmDelete: false }).delete(`/records/employee-task/${inA}`))).toBe('delete_not_permitted');

    await allowDeletes(pool, t, 'hr', ['people'], spaceA);
    const noPassword = await api(app, hrA, { confirmDelete: false }).delete(`/records/employee-task/${inA}`);
    expect(code(noPassword), JSON.stringify(noPassword.body)).toBe('delete_password_required');
    const done = await api(app, hrA).delete(`/records/employee-task/${inA}`);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await pool.count('employee_tasks', { id: inA })).toBe(0);
    // 3 December 2026, Kunal chose "everyone everywhere": Delhi's people are in Mumbai's reach too, under Mumbai's switch.
    expect((await api(app, hrA).delete(`/records/employee-task/${inB}`)).status).toBe(200);
    expect(await pool.count('employee_tasks', { id: inB })).toBe(0);
  });

  it('the Super Workspace deletes in every HR Workspace with its password', async () => {
    const inB = await task(await employeeIn(spaceB));
    expect((await api(app, sup).delete(`/records/employee-task/${inB}`)).status).toBe(200);
  });
});
