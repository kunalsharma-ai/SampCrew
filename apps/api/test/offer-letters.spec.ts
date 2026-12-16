import type { INestApplication } from '@nestjs/common';
import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * 3 December 2026 (Kunal), items 13 and 14 of his list:
 *  - offer letters made from a template while adding a single employee: editable details (name, joining date, CTC,
 *    today's date ...), saved as a draft, made final, downloaded as PDF or Word, linked to the employee;
 *  - the HR Workspace switch "Add new assets", given by the Super Workspace, which lets HR people add assets even
 *    when their own access covers other areas only.
 */
describe('offer letters and the HR "Add new assets" switch', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let recruiter: string;
  let staff: string;

  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  const values = {
    letter_date: '2026-12-03', employee_name: 'Riya Kapoor', designation: 'Quality Engineer', department: 'Quality', location: 'Pune plant',
    employment_type: 'Full time', date_of_joining: '2027-01-04', annual_ctc: '6,00,000', probation_months: '6', reporting_manager: 'Farhan Qureshi',
    acceptance_by: '2026-12-10', company_name: 'Northwind Tools Pvt Ltd',
  };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    hr = (await loginWithMfa(app, pool, (await addMember(pool, t, { roles: ['hr_admin'], name: 'Hina HR' })).email)).accessToken;
    recruiter = (await loginWithMfa(app, pool, (await addMember(pool, t, { roles: ['recruiter'], name: 'Rehan Recruiter' })).email)).accessToken;
    staff = (await login(app, (await addMember(pool, t, { name: 'Sam Staff' })).email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  describe('offer letters', () => {
    let templateId: string;
    let letterId: string;

    it('starts every company with the standard template, and HR can add its own', async () => {
      const list = ok(await api(app, hr).get('/offer-letters/templates')) as unknown as { id: string; name: string; isDefault: boolean; body: string }[];
      expect(list).toHaveLength(1);
      expect(list[0]!.name).toBe('Standard offer letter');
      expect(list[0]!.isDefault).toBe(true);
      expect(list[0]!.body).toContain('{{annual_ctc}}');
      // A typo in a placeholder is caught before it reaches a letter.
      const bad = await api(app, hr).post('/offer-letters/templates').send({ name: 'Interns', body: 'Dear {{first_name}}, you join on {{joining_date}} as an intern.' });
      expect(bad.status).toBe(422);
      expect(JSON.stringify(bad.body)).toContain('joining_date');
      const mine = ok(await api(app, hr).post('/offer-letters/templates').send({
        name: 'Interns', title: 'Internship Offer', body: 'Dear {{first_name}},\n\nYou join {{company_name}} on {{date_of_joining}} as {{designation}} with a stipend of {{monthly_ctc}} a month.',
        signatoryName: 'Hina HR', signatoryTitle: 'HR Manager',
      }), 201);
      expect(mine.isDefault).toBe(false);
      expect((await api(app, hr).post('/offer-letters/templates').send({ name: 'interns', body: mine.body })).status).toBe(422);
      templateId = mine.id;
      // Making it the default takes the default from the standard one.
      ok(await api(app, owner).patch(`/offer-letters/templates/${templateId}`).send({ isDefault: true }));
      const after = ok(await api(app, hr).get('/offer-letters/templates')) as unknown as { id: string; isDefault: boolean }[];
      expect(after.filter((x) => x.isDefault).map((x) => x.id)).toEqual([templateId]);
      // The default cannot be archived until another one is the default.
      expect((await api(app, owner).patch(`/offer-letters/templates/${templateId}`).send({ archived: true })).status).toBe(409);
      ok(await api(app, owner).patch(`/offer-letters/templates/${list[0]!.id}`).send({ isDefault: true }));
    });

    it('makes a draft from the template with the details typed, and fills them in the letter', async () => {
      const standard = (ok(await api(app, hr).get('/offer-letters/templates')) as unknown as { id: string; isDefault: boolean }[]).find((x) => x.isDefault)!;
      const letter = ok(await api(app, hr).post('/offer-letters').send({ templateId: standard.id, values: { ...values, address: '' } }), 201);
      letterId = letter.id;
      expect(letter.code).toMatch(/^OL-\d{4}$/);
      expect(letter.status).toBe('draft');
      expect(letter.text).toContain('Dear Riya,');
      expect(letter.text).toContain('3 December 2026');
      expect(letter.text).toContain('You will join us on 4 January 2027.');
      expect(letter.text).toContain('₹6,00,000 (Rupees Six Lakh Only), that is ₹50,000 a month');
      expect(letter.text).toContain('You will report to Farhan Qureshi.');
      // The empty address line is left out; the signatory, never typed, prints as a blank to fill by hand.
      expect(letter.text).not.toMatch(/Riya Kapoor\n\n\nSubject/);
      expect(letter.text).toContain('__________');
      expect(letter.missing).toEqual([]);
      // Wrong values are refused with the field named.
      const wrong = await api(app, hr).patch(`/offer-letters/${letterId}`).send({ values: { ...values, annual_ctc: 'six lakh', date_of_joining: '04/01/2027' } });
      expect(wrong.status).toBe(422);
      expect(JSON.stringify(wrong.body)).toContain('annual_ctc');
      expect(JSON.stringify(wrong.body)).toContain('date_of_joining');
    });

    it('edits the details and the wording of one letter without touching the template', async () => {
      const edited = ok(await api(app, hr).patch(`/offer-letters/${letterId}`).send({
        values: { ...values, annual_ctc: '720000', date_of_joining: '2027-01-11', signatory_name: 'Aarav Mehta', signatory_title: 'Managing Director' },
      }));
      expect(edited.text).toContain('₹7,20,000 (Rupees Seven Lakh Twenty Thousand Only), that is ₹60,000 a month');
      expect(edited.text).toContain('11 January 2027');
      expect(edited.text).toContain('Aarav Mehta\nManaging Director');
      const reworded = ok(await api(app, hr).patch(`/offer-letters/${letterId}`).send({ body: `${edited.body}\n\nP.S. Lunch is on us on your first day, {{first_name}}.` }));
      expect(reworded.customised).toBe(true);
      expect(reworded.text).toContain('Lunch is on us on your first day, Riya.');
      const template = (ok(await api(app, hr).get('/offer-letters/templates')) as unknown as { id: string; body: string }[]).find((x) => x.id === reworded.templateId)!;
      expect(template.body).not.toContain('Lunch');
      const reset = ok(await api(app, hr).patch(`/offer-letters/${letterId}`).send({ resetBody: true }));
      expect(reset.customised).toBe(false);
      expect(await pool.count('audit_events', { tenant_id: t.id, resource_id: letterId, action: 'offer_letter.updated' })).toBeGreaterThanOrEqual(3);
    });

    it('downloads the letter as PDF and Word, marked as a draft until final', async () => {
      const pdf = await api(app, hr).get(`/offer-letters/${letterId}/file/pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      expect(pdf.headers['content-disposition']).toContain('offer-letter-Riya-Kapoor-');
      expect(pdf.headers['content-disposition']).toContain('-draft.pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      const docx = await api(app, hr).get(`/offer-letters/${letterId}/file/docx`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(docx.status).toBe(200);
      const xml = strFromU8(unzipSync(new Uint8Array(docx.body as Buffer))['word/document.xml']!);
      expect(xml).toContain('DRAFT OL-');
      expect(xml).toContain('Dear Riya,');
      expect(xml).toContain('Rupees Seven Lakh Twenty Thousand Only');
      expect(await pool.count('audit_events', { tenant_id: t.id, resource_id: letterId, action: 'offer_letter.downloaded' })).toBe(2);
    });

    it('makes a letter final only with the required details, locks it, and reopens it as a draft', async () => {
      const missing = await api(app, hr).patch(`/offer-letters/${letterId}`).send({ values: { ...values, company_name: '' }, status: 'final' });
      expect(missing.status).toBe(422);
      expect(JSON.stringify(missing.body)).toContain('Company name is needed');
      const fin = ok(await api(app, hr).patch(`/offer-letters/${letterId}`).send({ status: 'final' }));
      expect(fin.status).toBe('final');
      expect(fin.finalizedAt).toBeTruthy();
      const locked = await api(app, hr).patch(`/offer-letters/${letterId}`).send({ values: { ...values, annual_ctc: '1' } });
      expect(locked.status).toBe(409);
      expect(locked.body.error.code).toBe('offer_letter_final');
      const docx = await api(app, hr).get(`/offer-letters/${letterId}/file/docx`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(strFromU8(unzipSync(new Uint8Array(docx.body as Buffer))['word/document.xml']!)).not.toContain('DRAFT');
      const reopened = ok(await api(app, hr).patch(`/offer-letters/${letterId}`).send({ status: 'draft' }));
      expect(reopened.status).toBe('draft');
      expect(reopened.finalizedAt).toBeNull();
    });

    it('is linked to the employee once the hire completes, and found by hire draft, employee and name', async () => {
      const draftId = '7c9a3a52-5b0e-4d0c-9a51-2a4a6f3b1f10';
      const fromHire = ok(await api(app, hr).post('/offer-letters').send({ templateId, values: { employee_name: 'Kiran Rao', company_name: 'Northwind' }, hireDraftId: draftId }), 201);
      expect((ok(await api(app, hr).get(`/offer-letters?hireDraftId=${draftId}`)) as unknown as { id: string }[]).map((x) => x.id)).toEqual([fromHire.id]);
      // The template's signatory goes into the letter.
      expect(fromHire.values.signatory_name).toBe('Hina HR');
      const hired = ok(await api(app, hr).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Kiran', lastName: 'Rao', dateOfJoining: '2026-12-03', probationMonths: 0, onboardingTemplateId: null }), 201);
      const employeeId = hired.employee.id as string;
      const linked = ok(await api(app, hr).patch(`/offer-letters/${fromHire.id}`).send({ employeeId }));
      expect(linked.employee).toMatchObject({ id: employeeId, name: 'Kiran Rao' });
      expect((ok(await api(app, hr).get(`/offer-letters?employeeId=${employeeId}`)) as unknown as { id: string }[]).map((x) => x.id)).toEqual([fromHire.id]);
      expect((ok(await api(app, hr).get('/offer-letters?q=kiran')) as unknown as { id: string }[]).map((x) => x.id)).toEqual([fromHire.id]);
      expect((await api(app, hr).patch(`/offer-letters/${fromHire.id}`).send({ employeeId: '7c9a3a52-5b0e-4d0c-9a51-2a4a6f3b1f11' })).status).toBe(422);
    });

    it('is only for people who may add employees', async () => {
      expect((await api(app, staff).get('/offer-letters')).status).toBe(403);
      expect((await api(app, staff).get('/offer-letters/templates')).status).toBe(403);
      // The Super Workspace switches "Create employees" off for HR Workspace: offer letters go with it.
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'employees.create': false } }));
      expect((await api(app, hr).get('/offer-letters')).status).toBe(403);
      expect((await api(app, owner).get('/offer-letters')).status).toBe(200);
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'employees.create': true } }));
      expect((await api(app, hr).get('/offer-letters')).status).toBe(200);
    });
  });

  describe('HR Workspace: Add new assets', () => {
    let categoryId: string;
    const register = (token: string, name: string) => api(app, token).post('/assets').send({ name, categoryId, condition: 'new' });

    beforeAll(async () => {
      categoryId = (ok(await api(app, owner).get('/assets/categories')) as unknown as { id: string }[])[0]!.id;
    });

    it('is on Workspace Permissions under Asset Management, on by default', async () => {
      const view = ok(await api(app, owner).get('/workspace-permissions?level=hr&groupId=central'));
      const cat = (view.categories as { key: string; label: string; items: { key: string; on: boolean; label: string }[] }[]).find((c) => c.key === 'asset_management')!;
      expect(cat.label).toBe('Assets: company property');
      // Issue #141: view, add, edit, assign and allocation records, each its own switch.
      expect(cat.items.map((i) => [i.key, i.label, i.on])).toEqual([
        ['assets.view', 'View Asset Management', true], ['assets.add', 'Add new assets', true], ['assets.edit', 'Edit and update asset details', true],
        ['assets.assign', 'Assign and distribute assets to employees', true], ['assets.records', 'Manage asset allocation records', true],
      ]);
      // assets:create is no longer listed twice (it was a switch of its own in the Assets list).
      const all = (view.categories as { items: { key: string }[] }[]).flatMap((c) => c.items.map((i) => i.key));
      expect(all).not.toContain('perm.assets:create');
      expect(all).not.toContain('perm.assets:view');
    });

    it('lets every HR person add assets while on, a recruiter included, and nobody on the HR side once off', async () => {
      // A recruiter's own access covers recruitment only; the switch gives them asset registration and the inventory.
      expect((await api(app, recruiter).get('/me')).body.permissions['assets:create']).toBe('tenant');
      ok(await register(recruiter, 'Dell Latitude 5440'), 201);
      ok(await register(hr, 'iPhone 15'), 201);
      const inventory = ok(await api(app, recruiter).get('/assets'));
      expect(inventory.canCreate).toBe(true);

      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.add': false } }));
      for (const token of [recruiter, hr]) {
        expect((await register(token, 'Blocked laptop')).status).toBe(403);
        expect((await api(app, token).get('/me')).body.permissions['assets:create']).toBeUndefined();
      }
      // The Super Workspace always can.
      ok(await register(owner, 'Owner laptop'), 201);
      // Employee Workspace never gets it from the HR switch.
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.add': true } }));
      expect((await register(staff, 'Staff laptop')).status).toBe(403);
      ok(await register(recruiter, 'Back on'), 201);
    });

    it('switches editing, assigning and allocation records off separately (issue #141)', async () => {
      const asset = ok(await register(hr, 'ThinkPad X1'), 201);
      const employeeId = (ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Asset', lastName: 'Holder', dateOfJoining: '2026-01-05', probationMonths: 0, onboardingTemplateId: null }), 201)).employee.id as string;
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.edit': false, 'assets.assign': false, 'assets.records': false } }));
      expect((await api(app, hr).patch(`/assets/${asset.id}`).send({ location: 'Floor 2' })).status).toBe(403);
      expect((await api(app, hr).post(`/assets/${asset.id}/assign`).send({ employeeId, assignedOn: '2026-12-01', condition: 'new' })).status).toBe(403);
      // The asset page stops offering them.
      expect(ok(await api(app, hr).get(`/assets/${asset.id}`)).can).toMatchObject({ edit: false, assign: false, files: false });
      // Viewing and adding stay on; the Super Workspace is never limited.
      ok(await api(app, hr).get('/assets'));
      ok(await api(app, owner).patch(`/assets/${asset.id}`).send({ location: 'Floor 2' }));
      // Assign on, records off: HR hands the asset over but cannot take the return.
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.assign': true } }));
      ok(await api(app, hr).post(`/assets/${asset.id}/assign`).send({ employeeId, assignedOn: '2026-12-01', condition: 'new' }), 201);
      expect((await api(app, hr).post(`/assets/${asset.id}/return`).send({ returnedOn: '2026-12-02', condition: 'good' })).status).toBe(403);
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.edit': true, 'assets.records': true } }));
      ok(await api(app, hr).post(`/assets/${asset.id}/return`).send({ returnedOn: '2026-12-02', condition: 'good' }), 201);
      // View off: the inventory goes; the assets they hold themselves stay theirs.
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.view': false, 'assets.add': false } }));
      expect((await api(app, hr).get('/me')).body.permissions['assets:view']).not.toBe('tenant');
      ok(await api(app, owner).put('/workspace-permissions').send({ level: 'hr', groupId: 'central', permissions: { 'assets.view': true, 'assets.add': true } }));
    });

    it('keeps the value a company saved before under the old switch', async () => {
      // Saved before 3 December 2026: the switch was perm.assets:create (keys hold dots, so the map is set whole).
      await pool.platform(async (tx) => {
        const where = { tenant_id: t.id, subject_type: 'hr_workspace', subject_id: 'central' };
        const row = await tx.collection('level_permissions').findOne(where);
        const { 'assets.add': _new, ...rest } = row!.permissions as Record<string, boolean>;
        await tx.collection('level_permissions').update(where, { $set: { permissions: { ...rest, 'perm.assets:create': false } } });
      });
      expect((await register(hr, 'Old switch off')).status).toBe(403);
      const view = ok(await api(app, owner).get('/workspace-permissions?level=hr&groupId=central'));
      const item = (view.categories as { key: string; items: { key: string; on: boolean }[] }[]).find((c) => c.key === 'asset_management')!.items.find((i) => i.key === 'assets.add')!;
      expect(item.on).toBe(false);
    });
  });
});
