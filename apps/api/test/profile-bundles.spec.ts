import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, department, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
// The smallest file that reads as a PNG (signature and an IHDR start); the API only checks the leading bytes.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

/**
 * One profile update for every change (1 December 2026, Kunal): the employee changes several sections and their photo,
 * each kept in a draft only they see, then presses Submit once. HR (or the Super Workspace) gets one request showing
 * every change old against new, with files and the photo, and approves all, rejects all with a reason, or approves
 * some changes and rejects others. The employee sees what is waiting and the outcome of each change.
 */
describe('profile changes sent to HR as one request', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let engineering: string;
  const people: Record<string, { email: string; membershipId: string; employeeId?: string }> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  const notes = (who: string, kind: string) => pool.count('notifications', { tenant_id: t.id, membership_id: people[who]!.membershipId, kind });
  const inbox = async (who: string) => (ok(await as(who).get('/approvals/inbox')) as unknown as Record<string, any>[]).filter((i) => i.resourceType === 'profile_update');

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    engineering = await department(pool, t, 'Engineering');
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    people.ravi = await addMember(pool, t, { departmentId: engineering, name: 'Ravi Kumar' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    const hire = async (who: string, first: string, departmentId: string | null = engineering) => {
      const body = ok(await as('hr').post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: 'Kumar', dateOfJoining: '2025-01-01', probationMonths: 0, membershipId: people[who]!.membershipId,
        departmentId, onboardingTemplateId: null, workEmail: `${first.toLowerCase()}@work.example`,
      }), 201);
      people[who]!.employeeId = body.employee.id;
    };
    await hire('hr', 'Hana', null);
    await hire('ravi', 'Ravi');
    tokens.ravi = (await login(app, people.ravi.email)).accessToken;
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  let certificate: string;
  it('changes wait in the employee\'s draft: nothing reaches HR or the record until Submit', async () => {
    const before = ok(await as('ravi').get('/profile/me')).sections.personal;
    let d = ok(await as('ravi').put('/profile/me/draft/sections/personal').send({ data: { ...before, firstName: 'Ravindra', nationality: 'Indian', bloodGroup: 'O+' } })).draft;
    expect(d).toMatchObject({ sections: ['personal'], count: 3 });
    d = ok(await as('ravi').put('/profile/me/draft/sections/address').send({ data: { current: { line1: '7 Park Street', line2: '', city: 'Kolkata', state: 'West Bengal', postalCode: '700016', country: 'India' }, permanentSameAsCurrent: true, permanent: null } })).draft;
    const doc = ok(await as('ravi').post(`/employees/${people.ravi.employeeId}/documents`).field('category', 'certificate').field('title', 'B.Tech degree').attach('file', PDF, { filename: 'btech.pdf', contentType: 'application/pdf' }), 201);
    certificate = doc.id;
    d = ok(await as('ravi').put('/profile/me/draft/sections/education').send({ data: { highestQualification: 'B.Tech', records: [{ level: 'graduation', degree: 'B.Tech', institution: 'Jadavpur University', yearCompleted: 2018, percentage: 78, documentId: doc.id }] } })).draft;
    d = ok(await as('ravi').put('/profile/me/draft/photo').attach('file', PNG, { filename: 'me.png', contentType: 'image/png' })).draft;
    expect(d.sections).toEqual(['photo', 'personal', 'address', 'education']);
    expect(d.photo).toBe(true);
    // Saving a section again replaces its changes; a section saved unchanged is refused.
    d = ok(await as('ravi').put('/profile/me/draft/sections/personal').send({ data: { ...before, firstName: 'Ravindra', nationality: 'Indian', bloodGroup: 'B+' } })).draft;
    expect(d.changes.filter((c: { section: string }) => c.section === 'personal').map((c: { new: string }) => c.new).sort()).toEqual(['B+', 'Indian', 'Ravindra']);
    expect((await as('ravi').put('/profile/me/draft/sections/skills').send({ data: { skills: [], languages: [], certifications: [] } })).status).toBe(400);
    // The draft is the employee's alone.
    const me = ok(await as('ravi').get('/profile/me'));
    expect(me.draft).toMatchObject({ count: 8 });
    expect(me.sections.personal.firstName).toBe('Ravi');
    expect(me.employee.pendingPhoto).toMatchObject({ status: 'draft' });
    expect((await as('ravi').get('/profile/me/draft/photo')).status).toBe(200);
    expect(await inbox('hr')).toHaveLength(0);
    expect(ok(await as('hr').get('/profile/updates'))).toHaveLength(0);
    expect(ok(await as('hr').get(`/profile/${people.ravi.employeeId}`)).draft).toBeNull();
    // A section can be taken out again.
    ok(await as('ravi').put('/profile/me/draft/sections/skills').send({ data: { skills: ['Python'], languages: [], certifications: [] } }));
    expect(ok(await as('ravi').delete('/profile/me/draft/sections/skills')).draft.sections).not.toContain('skills');
  });

  let updateId: string;
  it('one Submit sends everything to HR as one request with every change old against new', async () => {
    expect((await as('hr').post('/profile/me/draft/submit').send({})).status).toBe(400);
    const sent = ok(await as('ravi').post('/profile/me/draft/submit').send({ note: 'Moved to Kolkata and added my degree' }));
    updateId = sent.id;
    expect(sent).toMatchObject({ status: 'pending', sections: ['photo', 'personal', 'address', 'education'], sectionLabel: 'Photo, Personal details, Address and Education', counts: { total: 8 } });
    expect(ok(await as('ravi').get('/profile/me')).draft).toBeNull();
    expect(await notes('hr', 'approval.requested')).toBe(1);
    const items = await inbox('hr');
    expect(items).toHaveLength(1);
    expect(items[0]!.summary).toMatch(/^Ravi Kumar \(.+, Engineering\): Photo, Personal details, Address and Education, 8 changes, submitted /);
    expect(items[0]!.details).toMatchObject({ total: 8, note: 'Moved to Kolkata and added my degree', photo: { requestId: updateId, hasOld: false }, reviewLink: `/profile/updates/${updateId}` });
    expect(items[0]!.details.profileChanges.find((c: { label: string }) => c.label === 'First name')).toMatchObject({ sectionLabel: 'Personal details', old: 'Ravi', new: 'Ravindra' });
    const review = ok(await as('hr').get(`/profile/updates/${updateId}`));
    expect(review.canDecide).toBe(true);
    const edu = review.changes.find((c: { id: string }) => c.id === 'education.records.0');
    expect(edu).toMatchObject({ kind: 'file', old: null, newFile: { id: certificate, fileName: 'btech.pdf', contentType: 'application/pdf' } });
    expect(review.documents).toEqual([expect.objectContaining({ id: certificate })]);
    // HR sees the new photo before deciding.
    const photo = await as('hr').get(`/profile/updates/${updateId}/photo`);
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');
    expect((await as('hr').get(`/profile/updates/${updateId}/photo?which=old`)).status).toBe(404);
  });

  it('a later Submit joins the request still waiting, so HR keeps one request', async () => {
    ok(await as('ravi').put('/profile/me/draft/sections/skills').send({ data: { skills: ['Python', 'SQL'], languages: ['Bengali'], certifications: [] } }));
    const sent = ok(await as('ravi').post('/profile/me/draft/submit').send({}));
    expect(sent).toMatchObject({ id: updateId, status: 'pending', counts: { total: 10 } });
    expect(sent.sections).toEqual(['photo', 'personal', 'address', 'education', 'skills']);
    expect(await inbox('hr')).toHaveLength(1);
  });

  it('HR approves some changes and rejects others; only the approved ones reach the record', async () => {
    // Every rejected change needs a reason, its own or the remarks.
    expect((await as('hr').post(`/profile/updates/${updateId}/decide`).send({ decision: 'approve', fields: { 'personal.firstName': { decision: 'reject' } } })).status).toBe(422);
    expect((await as('hr').post(`/profile/updates/${updateId}/decide`).send({ decision: 'approve', fields: { 'personal.nope': { decision: 'reject', reason: 'x' } } })).status).toBe(400);
    const decided = ok(await as('hr').post(`/profile/updates/${updateId}/decide`).send({
      decision: 'approve',
      fields: {
        'personal.firstName': { decision: 'reject', reason: 'Your first name must match your PAN card' },
        'skills.languages': { decision: 'reject', reason: 'Add languages you can work in' },
      },
    }));
    expect(decided).toMatchObject({ status: 'partly_approved', outcome: '8 of 10 changes approved', counts: { approved: 8, rejected: 2 } });
    expect(decided.changes.find((c: { id: string }) => c.id === 'personal.firstName')).toMatchObject({ decision: 'rejected', reason: 'Your first name must match your PAN card' });
    const p = ok(await as('ravi').get('/profile/me'));
    expect(p.sections.personal).toMatchObject({ firstName: 'Ravi', nationality: 'Indian', bloodGroup: 'B+' });
    expect(p.sections.address.current.city).toBe('Kolkata');
    expect(p.sections.education.records[0]).toMatchObject({ institution: 'Jadavpur University', documentId: certificate });
    expect(p.sections.skills).toMatchObject({ skills: ['Python', 'SQL'], languages: [] });
    expect(p.employee.photo).toBe(true);
    expect(p.employee.pendingPhoto).toBeNull();
    expect((await as('hr').get(`/employees/${people.ravi.employeeId}/photo`)).status).toBe(200);
    // The employee sees the outcome of each section and is told.
    expect(p.updates.personal).toMatchObject({ id: updateId, status: 'partly_approved' });
    expect(p.updates.address).toMatchObject({ status: 'approved' });
    expect(p.lastUpdate).toMatchObject({ id: updateId, status: 'partly_approved', outcome: '8 of 10 changes approved' });
    expect(await notes('ravi', 'profile_update.partly_approved')).toBe(1);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'profile_update.partly_approved' })).toBe(1);
    expect(await inbox('hr')).toHaveLength(0);
  });

  it('rejecting everything needs a reason; the record stays as it was', async () => {
    const before = ok(await as('ravi').get('/profile/me')).sections.personal;
    ok(await as('ravi').put('/profile/me/draft/sections/personal').send({ data: { ...before, maritalStatus: 'married' } }));
    const u = ok(await as('ravi').post('/profile/me/draft/submit').send({}));
    expect((await as('hr').post(`/profile/updates/${u.id}/decide`).send({ decision: 'reject' })).status).toBe(422);
    const r = ok(await as('hr').post(`/profile/updates/${u.id}/decide`).send({ decision: 'reject', remarks: 'Send your marriage certificate first' }));
    expect(r).toMatchObject({ status: 'rejected', outcome: 'Your change was rejected' });
    expect(r.changes[0]).toMatchObject({ decision: 'rejected', reason: 'Send your marriage certificate first' });
    expect(ok(await as('ravi').get('/profile/me')).sections.personal.maritalStatus).toBeNull();
    expect(await notes('ravi', 'profile_update.rejected')).toBe(1);
  });

  it('changes that only work together cannot be split, and the generic approval inbox approves everything', async () => {
    const bank = { accountHolderName: 'Ravi Kumar', bankName: 'HDFC Bank', accountNumber: '50100123456789', ifsc: 'HDFC0000123', branchName: null, accountType: 'savings' };
    ok(await as('ravi').put('/profile/me/draft/sections/bank').send({ data: bank }));
    const u = ok(await as('ravi').post('/profile/me/draft/submit').send({}));
    // No bank details on record yet: approving the bank name without the account number would leave it incomplete.
    const split = await as('hr').post(`/profile/updates/${u.id}/decide`).send({ decision: 'approve', fields: { 'bank.accountNumber': { decision: 'reject', reason: 'Wrong number' } } });
    expect(split.status).toBe(400);
    expect(split.body.code ?? split.body.error?.code).toBe('partial_not_possible');
    expect(ok(await as('hr').get(`/profile/updates/${u.id}`))).toMatchObject({ status: 'pending' });
    // Approve from My Approvals (no field decisions): every change is approved.
    const item = (await inbox('hr'))[0]!;
    const res = await as('hr').post(`/approvals/${item.id}/approve`).send({});
    expect([200, 201]).toContain(res.status);
    const done = ok(await as('ravi').get(`/profile/updates/${u.id}`));
    expect(done).toMatchObject({ status: 'approved', outcome: 'All 5 changes approved' });
    expect(ok(await as('ravi').get('/profile/me')).sections.bank).toMatchObject({ bankName: 'HDFC Bank', accountNumber: '••••••••6789' });
  });
});
