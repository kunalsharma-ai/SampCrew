import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;
const rule = (over: Record<string, unknown> = {}) => ({ visible: true, required: false, label: null, hint: null, placeholder: null, ...over });

/**
 * Issues #167 and #173 item 6 (16 December 2026): every field of every form in Form management gets a type, options,
 * a default, validation (with a ReDoS guard), extra rules (trim, unique, lock after first save) and Employee / HR view
 * and edit permissions, all checked by the API. Each form keeps its own settings (Kunal's choice).
 */
describe('issues #167 / #173: field settings in Form management', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let emp: string;
  const ids: Record<string, string> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const saveForm = (key: string, fields: Record<string, unknown>, extras: unknown[] = []) => api(app, owner).put(`/forms/${key}`).send({ fields, extras });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    const ws = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Pune', code: 'PUN', kind: 'branch', features: ['leave', 'core_hr'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const e = await addMember(pool, t, { name: 'Esha Emp' });
    const hire = async (key: string, first: string, body: Record<string, unknown> = {}) => {
      ids[key] = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, dateOfJoining: '2024-02-01', probationMonths: 0, onboardingTemplateId: null, firstName: first, lastName: 'Test', hrWorkspaceId: ws, ...body }), 201).employee.id;
    };
    await hire('hema', 'Hema', { membershipId: h.membershipId });
    await hire('esha', 'Esha', { membershipId: e.membershipId, employeeCode: 'EMP-900' });
    await hire('sima', 'Sima');
    emp = (await login(app, e.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('saved forms load with safe defaults: text, no validation, everyone may view and edit, a fixed key', async () => {
    const view = ok(await api(app, owner).get('/forms/employee_profile'));
    const phone = view.resolved.find((r: Any) => r.key === 'phone');
    expect(phone.settings).toMatchObject({ key: 'phone', type: 'phone', defaultValue: null, rules: { unique: false, trim: false, lockAfterFirstSave: false }, permissions: { employee: { view: true, edit: true }, hr: { view: true, edit: true } } });
    expect(view.resolved.find((r: Any) => r.key === 'workEmail').settings.key).toBe('work_email');
    expect(view.viewerLevel).toBe('super');
  });

  it('refuses unsafe or broken settings: slow or invalid patterns, empty dropdowns, nobody able to edit, a bad default', async () => {
    const bad = async (settings: Record<string, unknown>) => (await saveForm('employee_employment', { grade: rule(settings) })).status;
    expect(await bad({ validation: { pattern: '(a+)+$' } })).toBe(422);
    expect(await bad({ validation: { pattern: '([a-z]|x)*' } })).toBe(422);
    expect(await bad({ validation: { pattern: '[a-' } })).toBe(422);
    expect(await bad({ validation: { pattern: 'a'.repeat(201) } })).toBe(422);
    expect(await bad({ type: 'dropdown', options: { choices: [] } })).toBe(422);
    expect(await bad({ type: 'dropdown', options: { choices: ['A', 'a'] } })).toBe(422);
    expect(await bad({ permissions: { employee: { view: true, edit: false }, hr: { view: false, edit: false } } })).toBe(422);
    expect(await bad({ validation: { pattern: '^G[0-9]$' }, defaultValue: 'X1' })).toBe(422);
    // A field SampCrew needs keeps its type.
    expect((await saveForm('employee_employment', { reason: rule({ required: true, type: 'number' }) })).status).toBe(422);
  });

  it('validation, trim and the custom message are checked by the API, whatever the browser sends', async () => {
    ok(await saveForm('employee_employment', { grade: rule({ validation: { pattern: '^G[0-9]$', message: 'Use a grade such as G3.' }, rules: { trim: true } }) }));
    const res = await api(app, hr).put(`/employees/${ids.sima}/employment`).send({ grade: 'band 3', reason: 'Wrong grade' });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('Use a grade such as G3.');
    expect(ok(await api(app, hr).put(`/employees/${ids.sima}/employment`).send({ grade: '  G3 ', reason: 'Grade set' })).grade).toBe('G3');
  });

  it('Lock after first save: HR cannot change a saved value, the Super Workspace can', async () => {
    ok(await saveForm('employee_employment', { employeeCode: rule({ rules: { lockAfterFirstSave: true } }) }));
    const res = await api(app, hr).put(`/employees/${ids.esha}/employment`).send({ employeeCode: 'EMP-901', reason: 'Renumber' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('field_locked');
    expect(ok(await api(app, owner).put(`/employees/${ids.esha}/employment`).send({ employeeCode: 'EMP-901', reason: 'Renumber' })).employeeCode).toBe('EMP-901');
  });

  it('Unique across employees: the same value (any case, extra spaces) is refused for another person', async () => {
    ok(await saveForm('employee_profile', { workEmail: rule({ rules: { unique: true } }) }));
    ok(await api(app, owner).patch(`/employees/${ids.esha}`).send({ workEmail: 'esha@example.com' }));
    const res = await api(app, owner).patch(`/employees/${ids.sima}`).send({ workEmail: ' ESHA@example.com ' });
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(JSON.stringify(res.body)).toContain('must be unique');
    ok(await api(app, owner).patch(`/employees/${ids.sima}`).send({ workEmail: 'sima@example.com' }));
  });

  it('Edit off for HR: HR cannot change the field (403) and may send it back unchanged; the Super Workspace still can', async () => {
    ok(await saveForm('employee_employment', { grade: rule({ permissions: { hr: { view: true, edit: false } } }) }));
    const res = await api(app, hr).put(`/employees/${ids.sima}/employment`).send({ grade: 'G4', reason: 'Promotion' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('field_read_only');
    expect(ok(await api(app, owner).put(`/employees/${ids.sima}/employment`).send({ grade: 'G4', reason: 'Promotion' })).grade).toBe('G4');
    ok(await saveForm('employee_employment', {}));
  });

  it('View off for the Employee Workspace: the person does not get the value of that field', async () => {
    ok(await api(app, owner).put(`/employees/${ids.esha}/employment`).send({ grade: 'G2', reason: 'Grade' }));
    expect(ok(await api(app, emp).get('/profile/me')).professional.grade).toBe('G2');
    ok(await saveForm('employee_profile', { grade: rule({ permissions: { employee: { view: false, edit: false } } }) }));
    expect(ok(await api(app, emp).get('/profile/me')).professional.grade).toBeNull();
    expect(ok(await api(app, owner).get(`/profile/${ids.esha}`)).professional.grade).toBe('G2');
    ok(await saveForm('employee_profile', {}));
  });

  it('the person\'s own details follow the field settings too', async () => {
    ok(await saveForm('employee_profile', { phone: rule({ validation: { pattern: '^\\+91 ?98', message: 'Enter a company SIM number starting with +91 98.' } }) }));
    const me = ok(await api(app, emp).get('/profile/me'));
    const bad = await api(app, emp).put('/profile/me/draft/sections/personal').send({ data: { ...me.sections.personal, phone: '+91 70201 23456' } });
    expect(bad.status, JSON.stringify(bad.body)).toBe(422);
    expect(JSON.stringify(bad.body), JSON.stringify(bad.body)).toContain('company SIM number');
    ok(await saveForm('employee_profile', {}));
  });

  it('added fields carry the same settings (validation on a request form\'s added field)', async () => {
    ok(await saveForm('helpdesk_case', {}, [{ key: 'x_ticket', label: 'Ticket number', type: 'short_text', validation: { pattern: '^TCK-[0-9]{4}$', message: 'Use TCK- and four digits.' } }]));
    const view = ok(await api(app, owner).get('/forms/helpdesk_case'));
    expect(view.extras[0].validation.pattern).toBe('^TCK-[0-9]{4}$');
    expect((await saveForm('helpdesk_case', {}, [{ key: 'x_ticket', label: 'Ticket number', type: 'short_text', validation: { pattern: '(x+)+' } }])).status).toBe(422);
  });
});
