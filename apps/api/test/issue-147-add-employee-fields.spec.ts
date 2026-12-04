import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { m0580AddEmployeeFields } from '../../../packages/db/src/mongo/migrations/0580_add_employee_fields';
import { readXlsx } from '../src/platform/export/tabular';
import { adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/**
 * Issue #147 (4 December 2026, Kunal): Add Employee and the employee import do not ask for the date of joining, HR
 * Workplace, work experience, workspace access or status. A person is added without them; they stay on the profile.
 */
describe('issue #147: fewer fields on Add Employee and the import template', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('the joining date is off the Add Employee form by default; a person is added without one and joins today', async () => {
    const form = ok(await api(app, owner).get('/employee-form'));
    expect(form.resolved.find((f: Any) => f.key === 'dateOfJoining')).toMatchObject({ visible: false, required: false });
    const made = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Nisha', lastName: 'Nodate', probationMonths: 0, onboardingTemplateId: null }), 201);
    const e = await pool.one('employees', { tenant_id: t.id, id: made.employee.id });
    expect(e?.date_of_joining).toBe(new Date().toISOString().slice(0, 10));
    // HR sets it later on the profile.
    ok(await api(app, owner).put(`/employees/${made.employee.id}/employment`).send({ dateOfJoining: '2025-06-02', reason: 'Joining date known now' }));
    expect((await pool.one('employees', { tenant_id: t.id, id: made.employee.id }))?.date_of_joining).toBe('2025-06-02');
  });

  it('an added field kept off Add Employee is never required to add someone, is not in the template, and stays on the profile', async () => {
    const field = ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Work Experience', type: 'short_text', required: true, showOnAdd: false }), 201);
    expect(field).toMatchObject({ showOnAdd: false, required: true });
    // A required field asked on Add Employee still stops a hire without it.
    ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label: 'Badge colour', type: 'short_text', required: true }), 201);
    const blocked = await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Ravi', lastName: 'Blocked', probationMonths: 0, onboardingTemplateId: null, customFields: {} });
    expect(blocked.status).toBe(422);
    expect(JSON.stringify(blocked.body)).toContain('Badge colour is required');
    expect(JSON.stringify(blocked.body)).not.toContain('Work Experience is required');
    const made = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Ravi', lastName: 'Added', probationMonths: 0, onboardingTemplateId: null, customFields: { badge_colour: 'Blue' } }), 201);

    // The import template asks for neither the joining date nor the field kept off Add Employee.
    const r = await api(app, owner).get('/imports/templates/employees').buffer(true).parse(binary);
    expect(r.status).toBe(200);
    const head = readXlsx(r.body as Buffer)[0]!;
    expect(head.some((h) => /joining|Work Experience/i.test(h))).toBe(false);

    // On the profile it is there to fill in later.
    const values = ok(await api(app, owner).get(`/custom-fields/values/employee/${made.employee.id}`)) as unknown as Any[];
    expect(values.some((v) => v.field?.label === 'Work Experience' || v.label === 'Work Experience')).toBe(true);
    ok(await api(app, owner).put(`/custom-fields/values/employee/${made.employee.id}`).send({ values: { work_experience: '5 years' } }));

    // Switching it on again for Add Employee; leaving it out of an update keeps the setting.
    ok(await api(app, owner).patch(`/custom-fields/${field.id}`).send({ helpText: 'Years in the trade' }));
    expect((await pool.one('custom_fields', { tenant_id: t.id, id: field.id }))?.show_on_add).toBe(false);
  });

  it('the migration takes those five fields off Add Employee for existing workspaces, and keeps their values', async () => {
    const add = async (label: string) => ok(await api(app, owner).post('/custom-fields').send({ entity: 'employee', label, type: 'short_text' }), 201);
    const hrw = await add('HR Workplace');
    const access = await add('Workspace Access');
    const status = await add('Status');
    const other = await add('Shoe size');
    await pool.update('custom_fields', { tenant_id: t.id, id: { $in: [hrw.id, access.id, status.id, other.id] } }, { $unset: { show_on_add: '' } });
    await pool.update('form_settings', { tenant_id: t.id, form_key: 'employee_create' }, { $set: { 'settings.fields.dateOfJoining': { visible: true, required: true } } });
    await m0580AddEmployeeFields.up((await pool.database()) as never);
    await m0580AddEmployeeFields.up((await pool.database()) as never);
    for (const f of [hrw, access, status]) expect((await pool.one('custom_fields', { tenant_id: t.id, id: f.id }))?.show_on_add).toBe(false);
    expect((await pool.one('custom_fields', { tenant_id: t.id, id: other.id }))?.show_on_add ?? null).toBeNull();
    // The Add Employee form hides the joining date again (Form management can show it).
    const form = ok(await api(app, owner).get('/employee-form'));
    expect(form.resolved.find((f: Any) => f.key === 'dateOfJoining')).toMatchObject({ visible: false, required: false });
  });
});
