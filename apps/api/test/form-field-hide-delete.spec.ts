import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, allowDeletes, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * Kunal, 4 December 2026: an added dropdown field on Add Employee ("HR Workplace") could be neither hidden ("Some
 * fields need attention") nor deleted ("15 records hold a value ... Archive it instead") while the list said "0 in
 * use". Causes: a quick switch sent zod's defaults for every other setting (options: [] and the rest), and the usage
 * count read the aggregation's _id after the data layer had renamed it to id.
 */
describe('Form management: hiding and deleting added fields', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const field = async (who: string, id: string) => (ok(await api(app, who).get('/forms/add_employee')).customFields as Any[]).find((f) => f.id === id);

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    const hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['leave', 'attendance_basic', 'core_hr', 'documents'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    ok(await api(app, owner).put('/forms/managers').send({ groupId: hrWsId, on: true }));
    await allowDeletes(pool, t, 'hr', ['people'], hrWsId);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('hides and shows a dropdown field without losing its options, access or settings, and counts its answers', async () => {
    const created = ok(await api(app, hr).post('/custom-fields').send({
      entity: 'employee', label: 'HR Workplace', type: 'dropdown', required: true, searchable: true, viewRoles: ['hr_workspace'], editRoles: ['hr_workspace'],
      options: [{ value: 'qwerty', label: 'qwerty' }, { value: 'asd', label: 'asd' }], config: { placeholder: 'Pick one' },
    }), 201);
    for (const [i, v] of ['qwerty', 'asd', 'qwerty'].entries()) {
      ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: `Person${i}`, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0, onboardingTemplateId: null, customFields: { hr_workplace: v } }), 201);
    }
    expect(await field(hr, created.id)).toMatchObject({ valueCount: 3 });
    expect(ok(await api(app, owner).get('/custom-fields?entity=employee')).find((f: Any) => f.id === created.id).valueCount).toBe(3);

    // Hidden: only the switch and Required change.
    ok(await api(app, hr).patch(`/custom-fields/${created.id}`).send({ enabled: false, required: false }));
    const hidden = await field(hr, created.id);
    expect(hidden).toMatchObject({
      enabled: false, required: false, searchable: true, viewRoles: ['hr_workspace'], editRoles: ['hr_workspace'], config: { placeholder: 'Pick one' },
      options: [{ value: 'qwerty', label: 'qwerty' }, { value: 'asd', label: 'asd' }],
    });
    // Shown again, then Required on its own: nothing else moves either.
    ok(await api(app, hr).patch(`/custom-fields/${created.id}`).send({ enabled: true }));
    ok(await api(app, hr).patch(`/custom-fields/${created.id}`).send({ required: true }));
    expect(await field(hr, created.id)).toMatchObject({ enabled: true, required: true, searchable: true, viewRoles: ['hr_workspace'], options: [{ value: 'qwerty' }, { value: 'asd' }] });
  });

  it('Delete archives a field with answers (kept, can come back) and removes an unused one', async () => {
    const used = ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Shirt size', type: 'dropdown', required: true, options: [{ value: 's', label: 'S' }, { value: 'm', label: 'M' }] }), 201);
    for (const [i, v] of ['m', 's'].entries()) {
      ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: `Shirt${i}`, lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0, onboardingTemplateId: null, customFields: { shirt_size: v, hr_workplace: 'asd' } }), 201);
    }
    expect(await field(owner, used.id)).toMatchObject({ valueCount: 2 });
    // HR (Form management handed over) presses Delete: one request, the field leaves every form, the answers stay.
    expect(ok(await api(app, hr).delete(`/custom-fields/${used.id}`))).toEqual({ archived: true, valuesKept: 2 });
    expect(await field(hr, used.id)).toMatchObject({ archivedAt: expect.any(String), required: false, valueCount: 2 });
    // A new hire no longer needs it.
    ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'After', lastName: 'Test', dateOfJoining: '2024-01-01', probationMonths: 0, onboardingTemplateId: null, customFields: { hr_workplace: 'asd' } }), 201);
    // Brought back with its options and answers.
    ok(await api(app, hr).post(`/custom-fields/${used.id}/archive`).send({ archived: false }), 201);
    expect(await field(hr, used.id)).toMatchObject({ archivedAt: null, valueCount: 2, options: [{ value: 's' }, { value: 'm' }] });

    const unused = ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Locker number', type: 'number' }), 201);
    expect(await field(owner, unused.id)).toMatchObject({ valueCount: 0 });
    expect(ok(await api(app, owner).delete(`/custom-fields/${unused.id}`))).toEqual({ archived: false, valuesKept: 0 });
    expect(await field(owner, unused.id)).toBeUndefined();
  });
});
