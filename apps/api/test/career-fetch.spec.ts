import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CareerPullService, leadToPayload } from '../src/modules/career-enquiry/career-pull.service';
import { CareerSyncService } from '../src/modules/career-enquiry/career-sync.service';
import { addMember, adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const READ_KEY = `sfk_${'r'.repeat(40)}`;
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

/**
 * Website Enquiries, fetched (1 December 2026): the Frequent Research website only pushes an application at the
 * moment it is submitted, so everything it received before SampCrew was connected never arrived. SampCrew now reads
 * every application itself from the website's read API (GET /api/v1/sampforce/leads?type=careers, a careers:read
 * key), against a stand-in website here. Also: older applications come in quietly, nothing is fetched twice, a
 * resubmission is not counted again, and Add to Candidate CRM carries every field across.
 */
describe('Website Enquiries: fetching from the website', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let site: Server;
  let siteUrl: string;
  let keyStatus = 200;
  const writes: string[] = [];
  const seen: { url: string; auth: string }[] = [];
  const lead = (id: string, over: Record<string, unknown> = {}) => ({
    id, object: 'lead', type: 'careers', category: 'careers', status: 'new', createdAt: day(30), updatedAt: day(30),
    form: { key: 'careers', name: 'Careers application' },
    contact: { name: 'Priya Nair', firstName: 'Priya', lastName: 'Nair', email: `${id}@example.com`, phone: '98450 12345', countryCode: '+91', country: 'India', company: 'Insight Labs', designation: 'Research Analyst' },
    enquiry: { service: '', timeline: '', message: 'Five years of quantitative research. Happy to relocate.', resource: '', title: '', interest: '' },
    page: '/careers', consent: true, extraFields: { notice: '30 days', portfolio: 'https://priya.example.com' }, otherFields: { location: 'Bengaluru', linkedin: 'https://linkedin.com/in/priya-nair', expectedCtc: '9 LPA' },
    careers: { department: 'Market Research', experience: '5 years', hr: null },
    cv: { name: 'Priya Nair CV.pdf', size: PDF.length, url: `${siteUrl}/api/v1/integrations/sampcrew/cv/${id}?exp=1&sig=x`, urlExpires: day(-7) },
    ...over,
  });
  let leads: Record<string, unknown>[] = [];

  beforeAll(async () => {
    site = createServer((req, res) => {
      if (req.method !== 'GET') { writes.push(`${req.method} ${req.url}`); res.writeHead(405); return res.end(); }
      if (req.url?.startsWith('/api/v1/integrations/sampcrew/cv/')) {
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="cv.pdf"' });
        return res.end(PDF);
      }
      if (req.url?.startsWith('/api/v1/sampforce/leads')) {
        seen.push({ url: req.url, auth: String(req.headers.authorization ?? '') });
        if (req.headers.authorization !== `Bearer ${READ_KEY}`) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'Missing or wrong API key.' })); }
        if (keyStatus !== 200) { res.writeHead(keyStatus, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'This API key does not have the careers:read right.' })); }
        const q = new URL(req.url, 'http://x').searchParams;
        if (q.get('type') !== 'careers') { res.writeHead(400); return res.end(); }
        const since = q.get('since') ? Date.parse(q.get('since')!) : 0;
        const limit = Number(q.get('limit') ?? 100);
        const start = q.get('cursor') ? Number(q.get('cursor')) : 0;
        const list = leads.filter((l) => Date.parse(String(l.createdAt)) >= since).sort((a, b) => Date.parse(String(a.createdAt)) - Date.parse(String(b.createdAt)));
        const page = list.slice(start, start + limit);
        const more = start + limit < list.length;
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, count: page.length, hasMore: more, nextCursor: more ? String(start + limit) : null, data: page }));
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
    siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const a = await addMember(pool, t, { name: 'Neha Recruiter' });
    const w = await api(app, owner).post('/hr-workspaces').send({ name: 'Bengaluru Hiring', features: ['recruitment'], adminMembershipIds: [a.membershipId] });
    expect(w.status, JSON.stringify(w.body)).toBe(201);
    hr = (await loginWithMfa(app, pool, a.email)).accessToken;
    const save = await api(app, owner).put('/career-enquiry/settings/integration').send({ websiteName: 'Frequent Research', websiteUrl: siteUrl, enabled: true, sendStatusUpdates: false });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
    await new Promise<void>((r) => site.close(() => r()));
  });

  it('turns a website lead into the connector payload, keeping every extra field', () => {
    const p = leadToPayload(lead('l_x'));
    expect(p).toMatchObject({
      externalId: 'l_x', name: 'Priya Nair', email: 'l_x@example.com', phone: '98450 12345', countryCode: '+91', department: 'Market Research', position: 'Market Research',
      experience: '5 years', location: 'Bengaluru', linkedin: 'https://linkedin.com/in/priya-nair', message: 'Five years of quantitative research. Happy to relocate.',
    });
    expect(p.extra).toMatchObject({ notice: '30 days', portfolio: 'https://priya.example.com', expectedCtc: '9 LPA', currentCompany: 'Insight Labs', currentDesignation: 'Research Analyst' });
    expect((p.cv as { url: string }).url).toContain('/cv/l_x');
  });

  it('explains when SampCrew’s own address cannot be reached by the website', async () => {
    const s = await api(app, owner).get('/career-enquiry/settings');
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    // The test server runs on http://localhost: exactly the case where the website can never send anything.
    expect(s.body.integration.intakeProblem).toMatch(/cannot reach|only accepts an https/);
    expect(s.body.integration.pull).toMatchObject({ hasKey: false, baseUrl: `${siteUrl}/api/v1/sampforce` });
  });

  it('needs the read key; a wrong key is explained in plain words', async () => {
    expect((await api(app, owner).post('/career-enquiry/fetch')).status).toBe(409);
    const bad = await api(app, owner).put('/career-enquiry/settings/fetch').send({ apiKey: 'scce_not-a-read-key', enabled: true });
    expect(bad.status).toBe(422);
    const wrong = await api(app, owner).put('/career-enquiry/settings/fetch').send({ apiKey: `sfk_${'w'.repeat(40)}`, enabled: true });
    expect(wrong.status, JSON.stringify(wrong.body)).toBe(200);
    const r = await api(app, owner).post('/career-enquiry/fetch');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ ok: false, imported: 0 });
    expect(r.body.message).toMatch(/did not accept the read key \(401\)/);
    const s = await api(app, owner).get('/career-enquiry/settings');
    expect(s.body.integration.status).toBe('error');
    expect(JSON.stringify(s.body)).not.toContain('w'.repeat(40));
  });

  it('the first fetch brings in every application the website ever received, quietly, with CVs; HR Workspace sees them', async () => {
    leads = Array.from({ length: 130 }, (_, n) => lead(`l_${String(n).padStart(3, '0')}`, { createdAt: day(60 - n * 0.3), contact: { name: `Applicant ${n}`, email: `applicant${n}@example.com`, phone: `98450${String(10000 + n)}` } }));
    expect((await api(app, owner).put('/career-enquiry/settings/fetch').send({ apiKey: READ_KEY, enabled: true })).status).toBe(200);
    const r = await api(app, owner).post('/career-enquiry/fetch');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ ok: true, read: 130, imported: 130, alreadyHere: 0, failed: 0 });
    expect(seen.at(-1)!.url).toContain('cursor=100');
    expect(await pool.count('career_applications', { tenant_id: t.id })).toBe(130);
    // Old applications come in quietly: no "new application" flood, no acknowledgement emails.
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'career.application_received' })).toBe(0);
    expect(await pool.count('email_outbox', { tenant_id: t.id, kind: 'career.received' }).catch(() => 0)).toBe(0);
    // CVs: some straight away, the rest from the queue.
    await app.get(CareerSyncService).runDue(200);
    expect(await pool.count('career_applications', { tenant_id: t.id, cv_state: 'stored' })).toBe(130);

    const ctx = await api(app, hr).get('/career-enquiry/context');
    expect(ctx.status, JSON.stringify(ctx.body)).toBe(200);
    expect(ctx.body.counts).toMatchObject({ total: 130, notInCrm: 130 });
    const list = await api(app, hr).get('/career-enquiry/applications?limit=500');
    expect(list.body.total).toBe(130);
    expect(writes).toEqual([]);
  });

  it('later fetches read only what is new, never twice; a fresh one notifies and a resubmission is not counted again', async () => {
    const again = await api(app, owner).post('/career-enquiry/fetch');
    expect(again.body).toMatchObject({ ok: true, imported: 0 });
    expect(seen.at(-1)!.url).toContain('since=');

    leads.push(lead('l_new', { createdAt: new Date().toISOString(), contact: { name: 'Kabir Mehta', email: 'kabir.mehta@example.com', phone: '99000 11122' } }));
    // The same person applies again for the same position: one application, the second submission kept on it.
    leads.push(lead('l_new_again', { createdAt: new Date(Date.now() + 1000).toISOString(), contact: { name: 'Kabir Mehta', email: 'kabir.mehta@example.com', phone: '99000 11122' } }));
    const n = await app.get(CareerPullService).pull(t.id, { manual: false });
    // (The newest application of the last fetch is read again at the edge and recognised.)
    expect(n).toMatchObject({ ok: true, imported: 1, failed: 0 });
    expect(n.alreadyHere).toBeGreaterThanOrEqual(1);
    const k = (await pool.one('career_applications', { tenant_id: t.id, external_id: 'l_new' }))!;
    expect(k.resubmissions).toBe(1);
    expect(k.other_external_ids).toEqual(['l_new_again']);
    expect(await pool.count('notifications', { tenant_id: t.id, kind: 'career.application_received' })).toBeGreaterThan(0);

    // Fetching the same window again changes nothing.
    await pool.update('career_integrations', { tenant_id: t.id }, { $set: { pull_since: null } });
    const all = await app.get(CareerPullService).pull(t.id, { manual: false });
    expect(all).toMatchObject({ ok: true, imported: 0 });
    expect((await pool.one('career_applications', { id: k.id }))!.resubmissions).toBe(1);
    expect(await pool.count('career_applications', { tenant_id: t.id })).toBe(131);
  });

  it('runs on its own every few minutes for companies with a read key', async () => {
    leads.push(lead('l_auto', { createdAt: new Date(Date.now() + 2000).toISOString(), contact: { name: 'Auto Fetch', email: 'auto@example.com', phone: '99000 22233' } }));
    await pool.update('career_integrations', { tenant_id: t.id }, { $set: { last_pull_at: new Date(Date.now() - 10 * 60_000) } });
    expect(await app.get(CareerPullService).runDue()).toBeGreaterThanOrEqual(1);
    expect(await pool.count('career_applications', { tenant_id: t.id, external_id: 'l_auto' })).toBe(1);
    expect(await app.get(CareerPullService).runDue()).toBe(0);
  });

  it('Add to Candidate CRM carries every detail across: experience, notice, company, position, links and the whole application', async () => {
    leads.push(lead('l_full', { createdAt: new Date(Date.now() + 3000).toISOString() }));
    expect((await api(app, owner).post('/career-enquiry/fetch')).body).toMatchObject({ ok: true, imported: 1 });
    const a = (await pool.one('career_applications', { tenant_id: t.id, external_id: 'l_full' }))!;
    expect(a.cv_state).toBe('stored');
    const m = await api(app, hr).post(`/career-enquiry/applications/${a.id}/move-to-crm`);
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    const c = (await pool.one('candidates', { id: a.candidate_id }))!;
    expect(c).toMatchObject({
      career_only: false, total_experience_months: 60, notice_days: 30, current_company: 'Insight Labs', current_title: 'Research Analyst',
      job_role: 'Market Research', department_name: 'Market Research', location_text: 'Bengaluru',
    });
    expect(c.links).toMatchObject({ linkedin: 'https://linkedin.com/in/priya-nair', portfolio: 'https://priya.example.com' });
    const note = (await pool.one('candidate_notes', { candidate_id: c.id, body: { $regex: '^Website application' } }))!;
    expect(note.body).toContain('Expected Ctc: 9 LPA');
    expect(note.body).toContain('Happy to relocate');
    const crm = await api(app, owner).get(`/recruitment/crm/candidates/${c.id}`);
    expect(crm.status, JSON.stringify(crm.body)).toBe(200);
    expect(JSON.stringify(crm.body.documents ?? crm.body)).toContain('Priya Nair CV.pdf');
  });

  it('a website key without the careers right is explained', async () => {
    keyStatus = 403;
    const r = await api(app, owner).post('/career-enquiry/fetch');
    expect(r.body.ok).toBe(false);
    expect(r.body.message).toMatch(/careers:read/);
    keyStatus = 200;
    expect(writes).toEqual([]);
  });
});
