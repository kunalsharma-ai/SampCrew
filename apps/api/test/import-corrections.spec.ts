import type { INestApplication } from '@nestjs/common';
import { EMPLOYEE_IMPORT_FIELDS, EMPLOYEE_TEMPLATE_KEYS, templateFormat, templateRowKind, templateSample } from '@crew/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readXlsx, toXlsxBook } from '../src/platform/export/tabular';
import { addMember, adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * Kunal's import list of 3 December 2026, through the HTTP API: the template's format and sample rows (skipped when
 * uploaded back), the columns of the template a file lacks (for the popup before matching), the outcome of an import,
 * correcting employment details and a salary entered wrongly, and a re-import correcting a salary.
 */
describe('Employee import: template guide rows, missing columns and corrections', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let template: string[][];
  let personId: string;

  const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n'));
  const binary = (res: { on: (e: string, cb: (c?: Buffer) => void) => void }, cb: (err: Error | null, body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on('data', (c?: Buffer) => chunks.push(c!));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  };
  const finish = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const j = await api(app, hr).get(`/imports/${id}`);
      if (j.body.status !== 'importing') return j.body;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('import did not finish');
  };
  const col = (label: RegExp) => {
    const i = template[0]!.findIndex((h) => label.test(h));
    expect(i, `template column ${label}`).toBeGreaterThanOrEqual(0);
    return i;
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business', standardLeaveTypes: true });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const member = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hema HR' });
    hr = (await loginWithMfa(app, pool, member.email)).accessToken;
    const other = await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Taken', lastName: 'Code', dateOfJoining: '2022-01-10', probationMonths: 0, onboardingTemplateId: null, employeeCode: 'TAKEN-1' });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('recognises the format and sample rows, and only those', () => {
    const fields = EMPLOYEE_IMPORT_FIELDS.filter((f) => f.key !== 'fullName');
    expect(templateRowKind(fields.map(templateFormat), fields)).toBe('format');
    expect(templateRowKind(fields.map(templateSample), fields)).toBe('sample');
    // A sample row the person typed over is their own data.
    const own = fields.map((f) => (['employeeCode', 'firstName', 'lastName', 'workEmail', 'personalEmail', 'phone', 'dateOfJoining', 'dateOfBirth'].includes(f.key) ? 'x' : ''));
    expect(templateRowKind(own, fields)).toBeNull();
    expect(templateRowKind(['FR-0142', 'Ravi', 'Kumar'], fields.slice(0, 3))).toBeNull();
  });

  it('gives a template with a format row and a sample row under the headings', async () => {
    const r = await api(app, hr).get('/imports/templates/employees').buffer(true).parse(binary);
    expect(r.status).toBe(200);
    template = readXlsx(r.body as Buffer);
    expect(template.length).toBe(3);
    expect(template[1]![col(/^Work email$/)]).toMatch(/^Optional · Email address/);
    expect(template[2]![col(/^First name$/)]).toBe('Asha');
    // Every column has a sample value.
    expect(template[2]!.filter((c) => c === '').length).toBe(0);
    // Issue #134: only the personal, contact, bank and identity columns, in that order. Issue #147: not the date of
    // joining either (a person imported without one joins today). Job, salary, skills and education are added later.
    const label = (k: string) => EMPLOYEE_IMPORT_FIELDS.find((f) => f.key === k)!.label;
    expect(template[0]).toEqual(EMPLOYEE_TEMPLATE_KEYS.map(label));
    expect(template[0]!.some((h) => /joining/i.test(h))).toBe(false);
    expect(template[0]).not.toContain('Department');
    expect(template[0]!.some((h) => /^Basic/.test(h))).toBe(false);
  });

  it('skips the format and sample rows when the template is uploaded back, and finds no column missing', async () => {
    const row = template[0]!.map(() => '');
    row[col(/^Employee ID$/)] = 'COR-1';
    row[col(/^First name$/)] = 'Meena';
    row[col(/^Last name$/)] = 'Shah';
    // A column not in the template (the salary) is still imported when the file has it.
    const file = toXlsxBook([{ name: 'Employees', rows: [[...template[0]!, 'Basic'], [...template[1]!, ''], [...template[2]!, ''], [...row, '20000']] }]);
    const up = await api(app, hr).post('/imports?type=employees').attach('file', file, { filename: 'people.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.rowCount).toBe(1);
    expect(up.body.templateRowsSkipped).toEqual([2, 3]);
    expect(up.body.missingColumns).toEqual([]);
    const mapping = up.body.suggestions.map((s: { column: number; field: string | null }) => ({ column: s.column, field: s.field }));
    const m = await api(app, hr).put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { duplicates: 'skip', matchBy: ['employeeCode'], addMissingValues: true } });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    expect(m.body.summary).toMatchObject({ total: 1, errors: 0, new: 1 });
    expect((await api(app, hr).post(`/imports/${up.body.id}/run`)).status).toBeLessThan(300);
    const done = await finish(up.body.id);
    expect(done.status).toBe('completed');
    expect(done.summary).toMatchObject({ imported: 1, failed: 0 });
    const e = await pool.one('employees', { tenant_id: t.id, employee_code: 'COR-1' });
    // Issue #147: imported without a joining date, she joins on the import day (HR changes it on the profile).
    expect(e).toMatchObject({ first_name: 'Meena', date_of_joining: new Date().toISOString().slice(0, 10) });
    personId = e!.id as string;
    expect((await pool.one('employee_compensations', { tenant_id: t.id, employee_id: personId }))!.gross_monthly_minor).toBe(2000000);
  });

  it('lists the template columns a file lacks, required ones first, and lets the upload be cancelled', async () => {
    const up = await api(app, hr).post('/imports?type=employees').attach('file', csv([['Full name', 'Work email'], ['Kavya Iyer', 'kavya@acme.test']]), { filename: 'few.csv', contentType: 'text/csv' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const missing = up.body.missingColumns as { key: string; required: boolean }[];
    // Issue #147: nothing in the template is required any more, and the date of joining is not asked for.
    expect(missing.every((c) => !c.required)).toBe(true);
    const keys = missing.map((c) => c.key);
    expect(keys).toEqual(expect.arrayContaining(['employeeCode', 'phone', 'pan', 'bankAccountNumber']));
    // Only template columns are asked about (issue #134): the department is not in the template.
    expect(keys).not.toContain('department');
    expect(keys).not.toContain('dateOfJoining');
    // A Full name column stands for First name and Last name.
    expect(keys).not.toContain('firstName');
    expect(keys).not.toContain('lastName');
    expect(keys).not.toContain('workEmail');
    // "Check and upload again" cancels this upload.
    const c = await api(app, hr).post(`/imports/${up.body.id}/cancel`);
    expect(c.status, JSON.stringify(c.body)).toBeLessThan(300);
    expect(c.body.status).toBe('cancelled');
  });

  it('refuses a file holding only the template rows', async () => {
    const file = toXlsxBook([{ name: 'Employees', rows: template }]);
    const up = await api(app, hr).post('/imports?type=employees').attach('file', file, { filename: 'empty.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    expect(up.status).toBe(400);
    expect(up.body.error.code).toBe('no_rows');
  });

  it('lets HR correct a salary entered wrongly, in place, with a reason', async () => {
    const before = await api(app, hr).get(`/employees/${personId}/compensation`);
    expect(before.status).toBe(200);
    const cur = before.body.current;
    const body = { currency: 'INR', effectiveFrom: cur.effectiveFrom, payDayFrom: 1, payDayTo: 7, lines: [{ key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '25000' }] };
    expect((await api(app, hr).put(`/employees/${personId}/compensation/${cur.id}`).send(body)).status).toBe(422);
    const r = await api(app, hr).put(`/employees/${personId}/compensation/${cur.id}`).send({ ...body, note: 'Basic typed as 20000 instead of 25000' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.history).toHaveLength(1);
    expect(r.body.current).toMatchObject({ id: cur.id, note: 'Basic typed as 20000 instead of 25000' });
    expect(r.body.current.correctedAt).toBeTruthy();
    expect((await pool.one('employee_compensations', { id: cur.id }))!.gross_monthly_minor).toBe(2500000);
    expect(await pool.count('audit_events', { tenant_id: t.id, resource_id: personId, action: 'employee.compensation_corrected' })).toBe(1);
  });

  it('corrects the current salary when the person is imported again with new amounts', async () => {
    const basic = 'Basic';
    const up = await api(app, hr).post('/imports?type=employees').attach('file', csv([['Employee ID', 'Full name', basic], ['COR-1', 'Meena Shah', '30000']]), { filename: 'fix.csv', contentType: 'text/csv' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const mapping = up.body.suggestions.map((s: { column: number; field: string | null }) => ({ column: s.column, field: s.field }));
    const m = await api(app, hr).put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { duplicates: 'update', matchBy: ['employeeCode'], addMissingValues: true } });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    expect((await api(app, hr).post(`/imports/${up.body.id}/run`)).status).toBeLessThan(300);
    const done = await finish(up.body.id);
    expect(done.summary, JSON.stringify(done.summary)).toMatchObject({ updated: 1, failed: 0 });
    const pay = await pool.find('employee_compensations', { tenant_id: t.id, employee_id: personId });
    expect(pay).toHaveLength(1);
    expect(pay[0]!.gross_monthly_minor).toBe(3000000);
  });

  it('lets HR correct employment details after an import, with a reason, and moves the salary with the joining date', async () => {
    const url = `/employees/${personId}/employment`;
    expect((await api(app, hr).put(url).send({ grade: 'G2' })).status).toBe(422);
    expect((await api(app, hr).put(url).send({ employeeCode: 'TAKEN-1', reason: 'Wrong ID' })).status).toBe(409);
    const r = await api(app, hr).put(url).send({ employeeCode: 'COR-1A', dateOfJoining: '2023-01-15', employmentType: 'contract', grade: 'G2', reason: 'Imported with the wrong details' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ employeeCode: 'COR-1A', dateOfJoining: '2023-01-15', employmentType: 'contract', grade: 'G2' });
    const first = await pool.find('employment_records', { tenant_id: t.id, employee_id: personId }, { sort: { effective_from: 1 } });
    expect(first[0]).toMatchObject({ effective_from: '2023-01-15', employment_type: 'contract', grade: 'G2' });
    expect((await pool.one('employee_compensations', { tenant_id: t.id, employee_id: personId }))!.effective_from).toBe('2023-01-15');
    const audit = await pool.one('audit_events', { tenant_id: t.id, resource_id: personId, action: 'employee.employment_corrected' });
    expect(audit!.metadata).toMatchObject({ reason: 'Imported with the wrong details' });
    expect((await api(app, hr).put(url).send({ grade: 'G2', reason: 'Same again' })).status).toBe(400);
    // A probation end before the joining date is refused.
    expect((await api(app, hr).put(url).send({ probationEndDate: '2022-12-31', reason: 'Probation' })).status).toBe(422);
  });

  it('keeps any qualification or skill as written, even when it is not in master data (issue #134)', async () => {
    const up = await api(app, hr).post('/imports?type=employees').attach('file', csv([
      ['Employee ID', 'First name', 'Last name', 'Date of joining', 'Highest qualification', 'Skills'],
      ['EDU-1', 'Ravi', 'Menon', '02/03/2024', 'M.Tech', 'Prompt Engineering; Kubernetes; prompt engineering'],
    ]), { filename: 'edu.csv', contentType: 'text/csv' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const mapping = up.body.suggestions.map((s: { column: number; field: string | null }) => ({ column: s.column, field: s.field }));
    expect(mapping.map((m: { field: string | null }) => m.field)).toEqual(expect.arrayContaining(['highestQualification', 'skills']));
    // Not adding new values to master data used to make "M.Tech is not in education" an error.
    const m = await api(app, hr).put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { duplicates: 'skip', matchBy: ['employeeCode'], addMissingValues: false } });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    expect(m.body.summary, JSON.stringify(m.body.summary)).toMatchObject({ errors: 0, new: 1 });
    expect((await api(app, hr).post(`/imports/${up.body.id}/run`)).status).toBeLessThan(300);
    expect((await finish(up.body.id)).summary).toMatchObject({ imported: 1, failed: 0 });
    const e = await pool.one('employees', { tenant_id: t.id, employee_code: 'EDU-1' });
    const p = await api(app, hr).get(`/profile/${e!.id}`);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body.sections.education.highestQualification).toBe('M.Tech');
    expect(p.body.sections.skills.skills).toEqual(['Prompt Engineering', 'Kubernetes']);
  });
});
