import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * What remains of Communication since all communication moved to Sam Connect (23 December 2026): the people list and
 * HR's groups, used as Announcements audiences. SampCrew Chat, HR emails, the dashboard and the employee
 * communication record are gone, and their old records are left untouched in the database.
 */
describe('communication', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let eng: string;
  let ops: string;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    eng = await department(pool, t, 'Engineering');
    ops = await department(pool, t, 'Operations');
    const platformTeam = await department(pool, t, 'Platform team', eng);
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    people.mgr = await addMember(pool, t, { roles: ['department_manager'], name: 'Mona Manager', departmentId: eng });
    people.emp = await addMember(pool, t, { managerId: people.mgr.membershipId, name: 'Eli Employee', departmentId: eng });
    people.sub = await addMember(pool, t, { name: 'Sam Sub', departmentId: platformTeam });
    people.other = await addMember(pool, t, { name: 'Omar Other', departmentId: ops });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    const designation = (await pool.insert('designations', { tenant_id: t.id, name: 'Engineer' })).id as string;
    const hire = async (who: string, first: string, departmentId: string, extra: Record<string, unknown> = {}) => {
      const body = ok(await as('hr').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0, departmentId,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201);
      people[who]!.employeeId = body.employee.id;
    };
    await hire('mgr', 'Mona', eng);
    await hire('emp', 'Eli', eng, { managerEmployeeId: people.mgr.employeeId, designationId: designation });
    await hire('sub', 'Sam', platformTeam, { designationId: designation });
    await hire('other', 'Omar', ops);
    for (const who of ['emp', 'mgr', 'sub', 'other']) tokens[who] = (await login(app, people[who]!.email)).accessToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('chat, HR emails, the dashboard and the employee communication record are gone; old records stay untouched', async () => {
    const old = await pool.insert('chat_conversations', { tenant_id: t.id, kind: 'hr', title: 'Eli Employee', created_by_membership_id: people.emp.membershipId, employee_membership_id: people.emp.membershipId });
    await pool.insert('chat_messages', { tenant_id: t.id, conversation_id: old.id, sender_membership_id: people.emp.membershipId, body: 'Kept as it was' });
    for (const [method, path] of [
      ['get', '/communication/conversations'], ['post', '/communication/conversations'], ['get', `/communication/conversations/${old.id}`],
      ['get', '/communication/unread'], ['get', '/communication/search?q=kept'], ['post', '/communication/files'],
      ['get', '/communication/emails'], ['post', '/communication/emails/send'], ['get', '/communication/dashboard'], ['get', `/communication/employees/${people.emp.employeeId}`],
    ] as const) expect((await as('hr')[method](path).send({})).status, `${method} ${path}`).toBe(404);
    expect(await pool.count('chat_messages', { conversation_id: old.id })).toBe(1);
  });

  it('people can be found for an audience by name or department', async () => {
    const found = ok(await as('emp').get('/communication/people').query({ q: 'engineering' })).items;
    expect(found.some((p: any) => p.membershipId === people.mgr.membershipId)).toBe(true);
    expect(found.some((p: any) => p.membershipId === people.other.membershipId)).toBe(false);
  });

  it('HR groups and audience previews for announcements', async () => {
    expect((await as('emp').get('/communication/groups')).status).toBe(403);
    const group = ok(await as('hr').post('/communication/groups').send({ name: 'First aiders', membershipIds: [people.other.membershipId, people.mgr.membershipId] }), 201);
    expect((await as('hr').post('/communication/groups').send({ name: 'first AIDERS', membershipIds: [people.emp.membershipId] })).status).toBe(409);
    const preview = ok(await as('hr').post('/communication/audience/preview').send({ designationIds: [(await pool.one('designations', { tenant_id: t.id, name: 'Engineer' }))!.id], groupIds: [group.id] }));
    expect(preview.count).toBe(4); // Eli and Sam (Engineer), Omar and Mona (group)
    expect(ok(await as('hr').post('/communication/audience/preview').send({ all: true })).count).toBe(6); // the owner and the five people above
    ok(await as('hr').put(`/communication/groups/${group.id}`).send({ name: 'First aid team', membershipIds: [people.other.membershipId] }));
    expect(ok(await as('hr').get('/communication/groups')).items.map((g: any) => g.name)).toEqual(['First aid team']);
    ok(await as('hr').delete(`/communication/groups/${group.id}`));
    expect(ok(await as('hr').get('/communication/groups')).items).toHaveLength(0);
  });
});
