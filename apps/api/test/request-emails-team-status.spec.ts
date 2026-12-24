import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Kunal's 30 November 2026 spec: the approved-request email (To and CC, editable subject and message, sent as a record
 * only, never another approval; "sent" only once the mail server accepted it; retry and history) and Team Status
 * (own department for an Employee Workspace, department cards for HR, "not checked in" before "absent").
 */
describe('Approved-request emails and Team Status', () => {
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
  let requestId = '';
  let assembly = '';
  let packing = '';

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { standardLeaveTypes: true });
    assembly = await department(pool, t, 'Assembly');
    packing = await department(pool, t, 'Packing');
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Simran HR' });
    people.mgr = await addMember(pool, t, { roles: ['department_manager'], name: 'Manish Arora' });
    people.emp = await addMember(pool, t, { name: 'Kunal Sharma' });
    people.peer = await addMember(pool, t, { name: 'Pooja Peer' });
    people.other = await addMember(pool, t, { name: 'Omar Other' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    const hire = async (who: string, first: string, extra: Record<string, unknown> = {}) => {
      const body = ok(await as('hr').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201);
      people[who]!.employeeId = body.employee.id;
    };
    await hire('hr', 'Simran');
    await hire('mgr', 'Manish', { departmentId: assembly });
    await hire('emp', 'Kunal', { managerEmployeeId: people.mgr.employeeId, departmentId: assembly });
    await hire('peer', 'Pooja', { managerEmployeeId: people.mgr.employeeId, departmentId: assembly });
    await hire('other', 'Omar', { departmentId: packing });
    for (const who of ['emp', 'mgr', 'peer', 'other']) tokens[who] = (await login(app, people[who]!.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  const draftOf = async (id: string) => ok(await as('emp').get(`/requests/${id}/confirmation`));
  const send = (id: string, body: Record<string, unknown>) => as('emp').post(`/requests/${id}/confirmation`).send(body);

  it('keeps a WFH request’s own fields and refuses the typed form without them', async () => {
    const base = { kind: 'wfh', reason: 'Plumber at home all day', startDate: `${year}-02-03`, endDate: `${year}-02-03`, primaryApproverId: people.mgr.membershipId };
    expect((await as('emp').post('/requests').send({ ...base, typedForm: true })).status).toBe(422);
    const r = ok(await as('emp').post('/requests').send({ ...base, typedForm: true, details: { workLocation: 'Home, Pune', remarks: 'Reachable on phone' } }), 201);
    expect(r).toMatchObject({ formKey: 'wfh', details: { workLocation: 'Home, Pune', remarks: 'Reachable on phone' }, can: { email: false } });
    requestId = r.id;
  });

  it('emails only a fully approved request, and only its requester', async () => {
    expect((await send(requestId, { toIds: [people.hr.membershipId], subject: 'Approved WFH record', body: 'Please file this for the records.' })).body.error.code).toBe('not_approved');
    ok(await as('mgr').post(`/requests/${requestId}/decision`).send({ decision: 'approve', comment: 'Fine' }));
    const r = ok(await as('emp').get(`/requests/${requestId}`));
    expect(r).toMatchObject({ status: 'approved', can: { email: true }, confirmation: null });
    expect((await as('mgr').post(`/requests/${requestId}/confirmation`).send({ toIds: [people.hr.membershipId], subject: 'Approved WFH record', body: 'Please file this for the records.' })).status).toBe(403);
  });

  it('drafts the WFH email with HR in To and the reporting manager in CC', async () => {
    const d = await draftOf(requestId);
    expect(d.draft.subject).toMatch(/^Confirmation of Approved Work from home – .*Kunal.* – REQ-/i);
    expect(d.draft.body).toMatch(/no further approval is needed/);
    expect(d.to.map((p: { membershipId: string }) => p.membershipId)).toContain(people.hr.membershipId);
    expect(d.cc.map((p: { membershipId: string }) => p.membershipId)).toContain(people.mgr.membershipId);
    const rows = d.draft.sections.flatMap((s: { rows: { label: string; value: string }[] }) => s.rows);
    expect(rows.find((x: { value: string }) => x.value === 'Home, Pune')).toBeTruthy();
    expect(rows.find((x: { label: string }) => x.label === 'Approved by')?.value).toContain('Manish');
  });

  it('sends the edited email as a record, without starting another approval, and shows sent only once accepted', async () => {
    const approvalsBefore = await pool.count('approval_requests', { tenant_id: t.id });
    expect((await send(requestId, { toIds: [people.emp.membershipId], subject: 'Approved WFH record', body: 'Please file this for the records.' })).body.error.code).toBe('self_recipient');
    const sent = ok(await send(requestId, { toIds: [people.hr.membershipId], ccIds: [people.mgr.membershipId], subject: 'Edited: approved WFH record', body: 'Dear Simran,\nPlease file this approved WFH for the records.' }));
    expect(sent).toMatchObject({ status: 'sending', subject: 'Edited: approved WFH record' });
    expect(await pool.count('approval_requests', { tenant_id: t.id })).toBe(approvalsBefore);
    const msg = await pool.one('email_messages', { tenant_id: t.id, template: 'request.confirmation.wfh' });
    expect(msg).toBeTruthy();
    expect(String(msg!.to_email)).toContain(people.hr.email);
    expect(msg!.cc_emails).toEqual([people.mgr.email]);
    expect(msg!.reply_to).toBe(people.emp.email);
    expect(String(msg!.html_body)).toContain('Please file this approved WFH');
    expect(ok(await as('emp').get(`/requests/${requestId}`)).confirmation.status).toBe('sending');
    // Issue #198: a second send while the first is with the mail server is refused, with a plain reason.
    const twice = await send(requestId, { toIds: [people.hr.membershipId], subject: 'Edited: approved WFH record', body: 'Dear Simran,\nPlease file this approved WFH for the records.' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('email_in_progress');
    expect(await pool.count('email_messages', { tenant_id: t.id, template: 'request.confirmation.wfh' })).toBe(1);

    // The mail server refuses it: failed, with the reason, and it can be retried.
    await pool.update('email_messages', { id: msg!.id }, { $set: { status: 'failed', last_error: 'SMTP 550 mailbox unavailable' } });
    const history = ok(await as('emp').get(`/requests/${requestId}/emails`));
    expect(history.items[0]).toMatchObject({ status: 'failed', error: 'SMTP 550 mailbox unavailable', canRetry: true, attempts: 1 });
    // Issue #198: the card shows Failed with the reason and Retry, not only the popup.
    expect(ok(await as('emp').get(`/requests/${requestId}`)).confirmation).toMatchObject({ status: 'failed', error: 'SMTP 550 mailbox unavailable', canRetry: true });
    const retried = ok(await as('emp').post(`/requests/${requestId}/confirmation/${history.items[0].id}/retry`));
    expect(retried).toMatchObject({ status: 'sending', attempts: 2 });
    const again = await pool.one('email_messages', { tenant_id: t.id, template: 'request.confirmation.wfh', status: 'queued' });
    await pool.update('email_messages', { id: again!.id }, { $set: { status: 'sent', sent_at: new Date() } });
    const view = ok(await as('emp').get(`/requests/${requestId}`));
    expect(view.confirmation).toMatchObject({ status: 'sent', sentAt: expect.any(String) });
    expect(view.events.map((e: { action: string }) => e.action)).toContain('emailed');
    expect((await as('emp').post(`/requests/${requestId}/confirmation/${history.items[0].id}/retry`)).body.error.code).toBe('invalid_state');
    // Issue #198: once Sent, the email is not sent a second time.
    expect((await send(requestId, { toIds: [people.hr.membershipId], subject: 'Edited: approved WFH record', body: 'Dear Simran,\nPlease file this approved WFH for the records.' })).body.error.code).toBe('already_emailed');
    // The request stays approved: the email never changes it.
    expect(view.status).toBe('approved');
  });

  it('lists approved requests with their email state in My Approvals', async () => {
    const list = ok(await as('emp').get('/requests?status=approved'));
    expect(list.items.find((r: { id: string }) => r.id === requestId)).toMatchObject({ confirmation: { status: 'sent' }, can: { email: true } });
  });

  it('Team Status: an Employee Workspace sees its own department, never another', async () => {
    const v = ok(await as('emp').get('/team-status'));
    expect(v.scope).toBe('department');
    expect(v.department.name).toBe('Assembly');
    const ids = v.members.map((m: { employeeId: string }) => m.employeeId);
    expect(ids).toEqual(expect.arrayContaining([people.emp.employeeId, people.peer.employeeId, people.mgr.employeeId]));
    expect(ids).not.toContain(people.other.employeeId);
    expect(v.departments).toEqual([]);
    // Nobody has checked in: before the shift ends they are not checked in, never "absent" before the rules say so.
    for (const m of v.members) expect(['not_checked_in', 'absent', 'day_off', 'on_leave', 'wfh']).toContain(m.status);
    const me = v.members.find((m: { isMe: boolean }) => m.isMe);
    expect(me.employeeId).toBe(people.emp.employeeId);
  });

  it('Team Status: HR sees department cards, opens one, filters and searches', async () => {
    const v = ok(await as('hr').get('/team-status'));
    expect(v.scope).toBe('organization');
    const names = v.departments.map((d: { name: string }) => d.name);
    expect(names).toEqual(expect.arrayContaining(['Assembly', 'Packing']));
    expect(v.members).toEqual([]);
    const opened = ok(await as('hr').get(`/team-status?department=${packing}`));
    expect(opened.members.map((m: { employeeId: string }) => m.employeeId)).toEqual([people.other.employeeId]);
    const found = ok(await as('hr').get('/team-status?q=pooja'));
    expect(found.members.map((m: { employeeId: string }) => m.employeeId)).toEqual([people.peer.employeeId]);
    const total = v.counts.total;
    expect(total).toBeGreaterThanOrEqual(4);
    expect((await as('hr').get('/team-status?department=00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('Team Status: a department with no employees gets no card (3 December 2026)', async () => {
    const empty = await department(pool, t, 'Quality');
    const left = await department(pool, t, 'Logistics');
    // Logistics' only person has left: nobody current is under it either.
    people.gone = await addMember(pool, t, { name: 'Gita Gone' });
    const hired = ok(await as('hr').post('/employees').send({
      legalEntityId: t.legalEntityId, firstName: 'Gita', lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
      membershipId: people.gone.membershipId, onboardingTemplateId: null, departmentId: left,
    }), 201);
    await pool.update('employees', { id: hired.employee.id }, { $set: { status: 'exited', last_working_day: '2024-06-30' } });
    const v = ok(await as('hr').get('/team-status'));
    const ids = v.departments.map((d: { id: string | null }) => d.id);
    expect(ids).toEqual(expect.arrayContaining([assembly, packing]));
    expect(ids).not.toContain(empty);
    expect(ids).not.toContain(left);
    for (const d of v.departments) expect(d.counts.total).toBeGreaterThan(0);
    // Opening an empty department is a 404, not an empty page.
    expect((await as('hr').get(`/team-status?department=${empty}`)).status).toBe(404);
  });

  it('issue #171: someone without a department sees only themselves, and no colleague shows check-in or check-out times', async () => {
    for (const [who, first] of [['solo1', 'Sona'], ['solo2', 'Sahil']] as const) {
      people[who] = await addMember(pool, t, { name: `${first} Solo` });
      const hired = ok(await as('hr').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null,
      }), 201);
      people[who]!.employeeId = hired.employee.id;
      tokens[who] = (await login(app, people[who]!.email)).accessToken;
    }
    const solo = ok(await as('solo1').get('/team-status'));
    expect(solo.members.map((m: { employeeId: string }) => m.employeeId)).toEqual([people.solo1!.employeeId]);
    const v = ok(await as('emp').get('/team-status'));
    for (const m of v.members.filter((x: { isMe: boolean }) => !x.isMe)) {
      expect(m).toMatchObject({ checkedInAt: null, checkedOutAt: null, breakStartedAt: null, since: null, late: false, lateMinutes: 0 });
    }
  });
});
