import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeleteCentreService } from '../src/modules/record-deletes/delete-centre';
import { StorageService } from '../src/platform/storage/storage.service';
import { addMember, adminPool, api, createApp, createTenant, department, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * Kunal, 1 December 2026: "Super Workspace can delete each and everything, any particular field, any learning module,
 * any hierarchy, one by one or everything at once, after typing their password. HR Workspace can delete only when the
 * Super Workspace gives them the permission." Plus Recently deleted: every delete can be restored for 30 days.
 */
describe('Delete centre, employee fields and Recently deleted', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let sup: string;
  let hr: string;
  let hrMembership: string;
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const code = (res: { body: Any }) => res.body?.error?.code as string | undefined;

  async function newEmployee(values: Record<string, unknown> = {}) {
    const m = await addMember(pool, t, { name: 'Field Person' });
    const e = await pool.insert('employees', {
      tenant_id: t.id, employee_code: `E-${randomUUID().slice(0, 6)}`, first_name: 'Field', last_name: 'Person', date_of_joining: '2024-01-08', status: 'active',
      current_legal_entity_id: t.legalEntityId, membership_id: m.membershipId, phone: '+919800000001', personal_email: `p-${randomUUID().slice(0, 6)}@x.test`, ...values,
    });
    await pool.update('memberships', { id: m.membershipId }, { $set: { employee_id: e.id } });
    return { id: e.id as string, membershipId: m.membershipId };
  }

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    // Deletes start off for HR Workspace here: the Super Workspace switches them on in the tests.
    t = await createTenant(pool, { plan: 'enterprise', deletes: false });
    sup = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    hrMembership = h.membershipId;
    hr = (await loginWithMfa(app, pool, h.email)).accessToken;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('lists every kind the Super Workspace may delete with counts, and one kind page by page with search', async () => {
    const tag = randomUUID().slice(0, 6);
    for (let i = 0; i < 3; i++) await department(pool, t, `Count ${tag} ${i}`);
    const kinds = ok(await api(app, sup).get('/delete-centre/kinds')) as unknown as Any[];
    expect(kinds.find((k) => k.kind === 'department')?.count).toBeGreaterThanOrEqual(3);
    expect(kinds.find((k) => k.kind === 'learning-module')).toBeTruthy();
    expect(kinds.find((k) => k.kind === 'hierarchy-node')).toBeTruthy();
    expect(kinds.find((k) => k.kind === 'notification')).toBeUndefined();
    const page = ok(await api(app, sup).get(`/delete-centre/kinds/department?q=${tag}&pageSize=2`));
    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(2);
    expect(page.items[0].name).toContain(tag);
  });

  it('deletes ticked records with one password, nothing without it, and the whole delete can be restored', async () => {
    const tag = randomUUID().slice(0, 6);
    const ids = [await department(pool, t, `Bulk ${tag} A`), await department(pool, t, `Bulk ${tag} B`), await department(pool, t, `Bulk ${tag} C`)];
    const refused = await api(app, sup, { confirmDelete: false }).post('/delete-centre/delete').send({ kind: 'department', ids: ids.slice(0, 2) });
    expect(code(refused)).toBe('delete_password_required');
    expect(await pool.count('departments', { id: { $in: ids } })).toBe(3);

    const r = ok(await api(app, sup).post('/delete-centre/delete').send({ kind: 'department', ids: ids.slice(0, 2) }));
    expect(r).toMatchObject({ asked: 2, deleted: 2, failed: [] });
    expect(await pool.count('departments', { id: { $in: ids } })).toBe(1);
    expect(await pool.one('audit_events', { tenant_id: t.id, action: 'record.bulk_deleted', resource_id: r.batchId })).toBeTruthy();

    const recent = ok(await api(app, sup).get('/deleted')) as unknown as Any[];
    const batch = recent.find((b) => b.id === r.batchId)!;
    expect(batch).toMatchObject({ source: 'bulk', status: 'in_bin', items: 2, canRestore: true, canPurge: true, level: 'super' });
    expect(batch.label).toContain('2 department records');
    expect(new Date(batch.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);

    const restored = ok(await api(app, sup).post(`/deleted/${r.batchId}/restore`));
    expect(restored.restored).toBe(2);
    expect(await pool.count('departments', { id: { $in: ids } })).toBe(3);
    expect(code(await api(app, sup).post(`/deleted/${r.batchId}/restore`))).toBe('already_restored');
  });

  it('select all deletes every record of the kind matching the search, and only those', async () => {
    const tag = randomUUID().slice(0, 6);
    const keep = await department(pool, t, `Keep ${randomUUID().slice(0, 6)}`);
    for (let i = 0; i < 4; i++) await department(pool, t, `All ${tag} ${i}`);
    const r = ok(await api(app, sup).post('/delete-centre/delete').send({ kind: 'department', all: true, q: tag }));
    expect(r).toMatchObject({ asked: 4, deleted: 4 });
    expect(await pool.count('departments', { name: { $regex: tag } })).toBe(0);
    expect(await pool.count('departments', { id: keep })).toBe(1);
  });

  it('reports what could not be deleted (still used) and deletes the rest', async () => {
    const used = await department(pool, t, `Used ${randomUUID().slice(0, 6)}`);
    const free = await department(pool, t, `Free ${randomUUID().slice(0, 6)}`);
    await newEmployee({ current_department_id: used });
    const r = ok(await api(app, sup).post('/delete-centre/delete').send({ kind: 'department', ids: [used, free] }));
    expect(r.deleted).toBe(1);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]).toMatchObject({ id: used });
    expect(r.failed[0].message).toMatch(/still used by employee records/);
  });

  it('restoring an employee brings back the record, what went with it and their sign-in', async () => {
    const e = await newEmployee();
    await pool.insert('employee_profiles', { tenant_id: t.id, employee_id: e.id, nationality: 'Indian' });
    ok(await api(app, sup).delete(`/records/employee/${e.id}`));
    expect(await pool.count('employees', { id: e.id })).toBe(0);
    expect(await pool.count('employee_profiles', { employee_id: e.id })).toBe(0);
    expect((await pool.one('memberships', { id: e.membershipId }))?.status).toBe('suspended');

    const batch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.kind === 'employee' && b.status === 'in_bin')!;
    expect(batch.summary.find((s: Any) => s.table === 'employees')?.count).toBe(1);
    ok(await api(app, sup).post(`/deleted/${batch.id}/restore`));
    expect(await pool.one('employees', { id: e.id })).toMatchObject({ first_name: 'Field', membership_id: e.membershipId });
    expect((await pool.one('employee_profiles', { employee_id: e.id }))?.nationality).toBe('Indian');
    expect(await pool.one('memberships', { id: e.membershipId })).toMatchObject({ status: 'active', employee_id: e.id });
  });

  it('a restore is refused, with nothing changed, when something with the same details was added after the delete', async () => {
    const name = `Clash ${randomUUID().slice(0, 6)}`;
    const id = await department(pool, t, name);
    const r = ok(await api(app, sup).post('/delete-centre/delete').send({ kind: 'department', ids: [id] }));
    await department(pool, t, name);
    const res = await api(app, sup).post(`/deleted/${r.batchId}/restore`);
    expect(code(res), JSON.stringify(res.body)).toBe('restore_conflict');
    expect(await pool.count('departments', { id })).toBe(0);
    expect((ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.id === r.batchId)?.status).toBe('in_bin');
  });

  it('files stay while a delete can be restored, and go when it is deleted for good', async () => {
    const storage = app.get(StorageService);
    const e = await newEmployee();
    const key = `${randomUUID()}/${randomUUID()}`;
    await storage.put(key, Buffer.from('%PDF-1.4 test'));
    const doc = await pool.insert('employee_documents', { tenant_id: t.id, employee_id: e.id, title: 'Contract', category: 'contract', file_name: 'c.pdf', content_type: 'application/pdf', size_bytes: 13, sha256: 'b'.repeat(64), storage_key: key });
    ok(await api(app, sup).delete(`/records/employee-document/${doc.id}`));
    expect((await storage.open(key)).size).toBe(13);
    const batch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.kind === 'employee-document')!;
    expect(batch.files).toBe(1);
    // HR cannot delete for good; the Super Workspace can (with the password).
    expect((await api(app, hr).delete(`/deleted/${batch.id}`)).status).toBeGreaterThanOrEqual(400);
    expect(code(await api(app, sup, { confirmDelete: false }).delete(`/deleted/${batch.id}`))).toBe('delete_password_required');
    ok(await api(app, sup).delete(`/deleted/${batch.id}`));
    await expect(storage.open(key)).rejects.toBeTruthy();
    expect(await pool.count('deleted_items', { batch_id: batch.id })).toBe(0);
    expect(code(await api(app, sup).post(`/deleted/${batch.id}/restore`))).toBe('purged');
  });

  it('deletes past the 30 days are removed for good by the hourly purge', async () => {
    const id = await department(pool, t, `Old ${randomUUID().slice(0, 6)}`);
    const r = ok(await api(app, sup).post('/delete-centre/delete').send({ kind: 'department', ids: [id] }));
    await pool.update('delete_batches', { id: r.batchId }, { $set: { expires_at: new Date(Date.now() - 1000) } });
    expect(await app.get(DeleteCentreService).purgeExpired()).toBeGreaterThanOrEqual(1);
    expect((await pool.one('delete_batches', { id: r.batchId }))?.status).toBe('purged');
    expect(await pool.count('deleted_items', { batch_id: r.batchId })).toBe(0);
  });

  it('clears single fields on one employee or many with one password, and puts them back on restore', async () => {
    const a = await newEmployee();
    const b = await newEmployee();
    await pool.insert('employee_sensitive', { tenant_id: t.id, employee_id: a.id, bank_name: 'State Bank', account_holder_name: 'Field Person' });
    const catalogue = ok(await api(app, sup).get('/delete-centre/employee-fields'));
    expect(catalogue.fields.map((f: Any) => f.key)).toEqual(expect.arrayContaining(['phone', 'bank', 'address', 'department']));
    expect(catalogue.kept.map((k: Any) => k.label)).toContain('Employee code');
    const before = ok(await api(app, sup).get(`/delete-centre/employee-fields/${a.id}`));
    expect(before.fields.find((f: Any) => f.key === 'phone').value).toBe('+919800000001');
    expect(before.fields.find((f: Any) => f.key === 'bank').value).toBe('Saved');

    expect(code(await api(app, sup).post('/delete-centre/employee-fields/clear').send({ fields: ['employee_code'], employeeIds: [a.id] }))).toBe('unknown_field');
    expect(code(await api(app, sup, { confirmDelete: false }).post('/delete-centre/employee-fields/clear').send({ fields: ['phone'], employeeIds: [a.id] }))).toBe('delete_password_required');
    const r = ok(await api(app, sup).post('/delete-centre/employee-fields/clear').send({ fields: ['phone', 'personal_email', 'bank'], employeeIds: [a.id, b.id] }));
    expect(r.failed, JSON.stringify(r.failed)).toEqual([]);
    expect(r).toMatchObject({ employees: 2, failed: [] });
    expect(await pool.one('employees', { id: a.id })).toMatchObject({ phone: null, personal_email: null, first_name: 'Field' });
    expect(await pool.one('employees', { id: b.id })).toMatchObject({ phone: null });
    expect((await pool.one('employee_sensitive', { employee_id: a.id }))?.bank_name).toBeNull();
    const after = ok(await api(app, sup).get(`/delete-centre/employee-fields/${a.id}`));
    expect(after.fields.find((f: Any) => f.key === 'phone').value).toBeNull();

    const batch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((x) => x.id === r.batchId)!;
    expect(batch).toMatchObject({ source: 'fields', area: 'people' });
    ok(await api(app, sup).post(`/deleted/${r.batchId}/restore`));
    expect((await pool.one('employees', { id: a.id }))?.phone).toBe('+919800000001');
    expect((await pool.one('employees', { id: b.id }))?.phone).toBe('+919800000001');
    expect((await pool.one('employee_sensitive', { employee_id: a.id }))?.bank_name).toBe('State Bank');
  });

  it('HR Workspace deletes nothing until the Super Workspace switches the area on (Admin Control Centre), then only that area', async () => {
    const id = await department(pool, t, `HR ${randomUUID().slice(0, 6)}`);
    const refused = await api(app, hr).post('/delete-centre/delete').send({ kind: 'department', ids: [id] });
    expect(code(refused)).toBe('delete_not_permitted');
    expect((ok(await api(app, hr).get('/delete-centre/kinds')) as unknown as Any[]).length).toBe(0);

    // HR cannot hand itself delete rights.
    expect((await api(app, hr).put('/admin-centre/hand-over').send({ area: 'deletes', switch: 'delete.organization', groupId: 'central', on: true })).status).toBe(403);
    const centre = ok(await api(app, sup).put('/admin-centre/hand-over').send({ area: 'deletes', switch: 'delete.organization', groupId: 'central', on: true }));
    const area = centre.areas.find((a: Any) => a.key === 'deletes');
    expect(area.switches.find((s: Any) => s.key === 'delete.organization').handOver.find((h: Any) => h.groupId === 'central').on).toBe(true);

    const r = ok(await api(app, hr).post('/delete-centre/delete').send({ kind: 'department', ids: [id] }));
    expect(r.deleted).toBe(1);
    const kinds = ok(await api(app, hr).get('/delete-centre/kinds')) as unknown as Any[];
    expect(new Set(kinds.map((k) => k.area))).toEqual(new Set(['organization']));
    expect(code(await api(app, hr).post('/delete-centre/employee-fields/clear').send({ fields: ['phone'], all: true }))).toBe('delete_not_permitted');

    // HR sees and restores its own deletes, not the Super Workspace's.
    const mine = ok(await api(app, hr).get('/deleted')) as unknown as Any[];
    expect(mine.every((b) => b.level === 'hr')).toBe(true);
    expect(mine.find((b) => b.id === r.batchId)?.canRestore).toBe(true);
    const supBatch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.level === 'super' && b.status === 'in_bin')!;
    expect((await api(app, hr).post(`/deleted/${supBatch.id}/restore`)).status).toBe(403);
    ok(await api(app, hr).post(`/deleted/${r.batchId}/restore`));
    expect(await pool.count('departments', { id })).toBe(1);

    // Taken back: refused again.
    ok(await api(app, sup).put('/admin-centre/hand-over').send({ area: 'deletes', switch: 'delete.organization', groupId: 'central', on: false }));
    expect(code(await api(app, hr).post('/delete-centre/delete').send({ kind: 'department', ids: [id] }))).toBe('delete_not_permitted');
    expect(await pool.one('audit_events', { tenant_id: t.id, action: 'delete.denied', 'metadata.level': 'hr' })).toBeTruthy();
    expect(hrMembership).toBeTruthy();
  });

  it('a learning module goes with its enrolments; an Organization Hierarchy box with the boxes under it, with the password', async () => {
    const course = await pool.insert('courses', { tenant_id: t.id, title: `Module ${randomUUID().slice(0, 6)}`, status: 'published', format: 'online' });
    const e = await newEmployee();
    await pool.insert('course_assignments', { tenant_id: t.id, course_id: course.id, employee_id: e.id, source: 'assigned' });
    ok(await api(app, sup).delete(`/records/learning-module/${course.id}`));
    expect(await pool.count('courses', { id: course.id })).toBe(0);
    expect(await pool.count('course_assignments', { course_id: course.id })).toBe(0);

    const top = await pool.insert('org_chart_nodes', { tenant_id: t.id, kind: 'department', name: 'Top box' });
    const child = await pool.insert('org_chart_nodes', { tenant_id: t.id, kind: 'department', name: 'Child box', parent_id: top.id });
    expect(code(await api(app, sup, { confirmDelete: false }).delete(`/org-hierarchy/nodes/${child.id}`))).toBe('delete_password_required');
    ok(await api(app, sup).delete(`/records/hierarchy-node/${top.id}`));
    expect(await pool.count('org_chart_nodes', { id: { $in: [top.id, child.id] } })).toBe(0);
  });

  it('form fields and request types are deleted with the password and come back from Recently deleted', async () => {
    expect(code(await api(app, sup, { confirmDelete: false }).delete('/forms/expense_claim/fields/description'))).toBe('delete_password_required');
    const form = await api(app, sup).delete('/forms/expense_claim/fields/description');
    {
      expect(form.status, JSON.stringify(form.body)).toBe(200);
      expect(form.body.resolved.find((f: Any) => f.key === 'description')?.deleted).toBe(true);
      const batch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.label === 'Form field' && b.status === 'in_bin')!;
      ok(await api(app, sup).post(`/deleted/${batch.id}/restore`));
      const back = ok(await api(app, sup).get('/forms/expense_claim'));
      expect(back.resolved.find((f: Any) => f.key === 'description')?.deleted).toBe(false);
    }
    // A field SampCrew needs is refused with the reason.
    expect(code(await api(app, sup).delete('/forms/expense_claim/fields/amount'))).toBe('cannot_delete');

    const settings = ok(await api(app, sup).get('/requests/settings')).settings;
    const type = settings.categories.find((c: Any) => !c.deleted && c.key !== 'leave')!;
    expect(code(await api(app, sup, { confirmDelete: false }).delete(`/requests/types/${type.key}`))).toBe('delete_password_required');
    ok(await api(app, sup).delete(`/requests/types/${type.key}`));
    expect(ok(await api(app, sup).get('/requests/settings')).settings.categories.find((c: Any) => c.key === type.key).deleted).toBe(true);
    const batch = (ok(await api(app, sup).get('/deleted')) as unknown as Any[]).find((b) => b.label === 'Request type' && b.status === 'in_bin')!;
    ok(await api(app, sup).post(`/deleted/${batch.id}/restore`));
    expect(ok(await api(app, sup).get('/requests/settings')).settings.categories.find((c: Any) => c.key === type.key).deleted).toBe(false);
  });
});
