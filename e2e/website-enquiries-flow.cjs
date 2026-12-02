/**
 * Website Enquiries, end to end in the Web Portal, against the demo workspace and a stand-in company website:
 *   pnpm db:reset; API on :4000 with INTEGRATIONS_ALLOW_PRIVATE_URLS=true, Web Portal on :3000, then:
 *   pnpm e2e:website-enquiries   (SHOTS=<dir> saves screenshots)
 *
 * The stand-in website (port 4061) answers like the Frequent Research website's read API: GET
 * /api/v1/sampforce/leads?type=careers with a careers:read key, and the signed CV links. Nothing is sent to any real
 * website, and the stand-in refuses anything but GET, so the flow also proves SampCrew never writes to the website.
 *
 * 1. Super Workspace opens Settings > Career Integration, saves the website, pastes the website read key and presses
 *    Fetch now: every application the website ever received comes in (the website had never pushed them).
 * 2. Website Enquiries shows them in one inbox; opening one shows the CV, every detail and the message.
 * 3. Add to Candidate CRM: the candidate opens in the CRM with experience, notice period and the CV.
 * 4. The recruiter (HR Workspace, company-wide) sees Website Enquiries in the menu without anyone switching it on.
 */
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const SITE_PORT = Number(process.env.WEBSITE_STUB_PORT ?? 4061);
const SITE = `http://localhost:${SITE_PORT}`;
const READ_KEY = `sfk_${'e2e'.repeat(12)}`;

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : Promise.resolve());
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const stamp = Date.now().toString().slice(-6);

// A one-page PDF CV with the candidate's name on it.
const pdf = (name) => {
  const text = `BT /F1 20 Tf 40 250 Td (${name}) Tj 0 -30 Td /F1 12 Tf (Curriculum Vitae - Market Research) Tj ET`;
  return Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
};

const PEOPLE = [
  ['Ananya Iyer', 'Senior Research Analyst', 'Market Research', '6 years', '30 days', 'Mumbai', 'Nielsen'],
  ['Rohan Kapoor', 'Survey Programmer', 'Data Processing', '3 years', '15 days', 'Pune', 'Ipsos'],
  ['Sara Thomas', 'Project Manager', 'Project Management', '8 years', '60 days', 'Gurugram', 'Kantar'],
  ['Vikram Singh', 'Data Analyst', 'Analytics', '2 years', 'Immediate', 'Noida', 'Dunnhumby'],
  ['Meher Ali', 'Qualitative Researcher', 'Market Research', '4 years', '30 days', 'Bengaluru', 'GfK'],
];
const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const LEADS = PEOPLE.map(([name, position, department, experience, notice, city, company], n) => {
  const id = `l_e2e_${stamp}_${n}`;
  const [first, ...rest] = name.split(' ');
  return {
    id, object: 'lead', type: 'careers', category: 'careers', status: 'new', createdAt: days(40 - n * 7), updatedAt: days(40 - n * 7), form: { key: 'careers', name: 'Careers application' },
    contact: { name, firstName: first, lastName: rest.join(' '), email: `${first.toLowerCase()}.${stamp}@example.com`, phone: `98${stamp}${n}0`.slice(0, 10), countryCode: '+91', country: 'India', company, designation: position },
    enquiry: { service: '', timeline: '', message: `I would love to join Frequent Research. ${experience} in ${department.toLowerCase()} at ${company}.`, resource: '', title: '', interest: '' },
    page: '/careers', consent: true, extraFields: { notice }, otherFields: { position, location: city, linkedin: `https://linkedin.com/in/${first.toLowerCase()}-${stamp}`, expectedCtc: `${8 + n * 2} LPA` },
    careers: { department, experience, hr: null },
    cv: { name: `${name} CV.pdf`, size: 900, url: `${SITE}/api/v1/integrations/sampcrew/cv/${id}?exp=${Date.now() + 7 * 86_400_000}&sig=stub`, urlExpires: days(-7) },
    sampforce: null,
  };
});
const writes = [];

const site = http.createServer((req, res) => {
  if (req.method !== 'GET') { writes.push(`${req.method} ${req.url}`); res.writeHead(405); return res.end(); }
  const u = new URL(req.url, SITE);
  if (u.pathname.startsWith('/api/v1/integrations/sampcrew/cv/')) {
    const lead = LEADS.find((l) => u.pathname.endsWith(`/${l.id}`));
    if (!lead) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${lead.cv.name}"` });
    return res.end(pdf(lead.contact.name));
  }
  if (u.pathname === '/api/v1/sampforce/leads') {
    if (req.headers.authorization !== `Bearer ${READ_KEY}`) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'Missing or wrong API key.' })); }
    const since = u.searchParams.get('since') ? Date.parse(u.searchParams.get('since')) : 0;
    const data = LEADS.filter((l) => Date.parse(l.createdAt) >= since);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, count: data.length, hasMore: false, nextCursor: null, data }));
  }
  res.writeHead(404);
  res.end();
});

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  for (let attempt = 1; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error('sign-in stayed rate limited');
    await p.waitForTimeout(20000);
  }
}

(async () => {
  await new Promise((r) => site.listen(SITE_PORT, r));
  const b = await chromium.launch();
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const users = mongo.db().collection('users');
  const ownerBefore = await users.findOne({ email: 'owner@demo.crew.local' });
  await users.updateOne({ _id: ownerBefore._id }, { $set: { mfa_enabled: false, mfa_secret_enc: null } });
  let page;
  try {
    // 1. Super Workspace connects the website and pastes the read key.
    const owner = await signIn(b, 'owner@demo.crew.local');
    page = owner;
    await owner.goto(BASE + '/settings/career-integration');
    await owner.getByRole('heading', { name: 'Career Integration' }).waitFor();
    await owner.getByTestId('career-website-name').fill('Frequent Research');
    await owner.getByTestId('career-website-url').fill(SITE);
    const statusSwitch = owner.getByRole('switch', { name: /Send every status change back/ });
    if ((await statusSwitch.getAttribute('aria-checked')) === 'true') await statusSwitch.click();
    await owner.getByTestId('career-save-website').click();
    await owner.getByText('Website details saved.').waitFor();
    await owner.getByTestId('career-read-key').fill(`sfk_${'x'.repeat(36)}`);
    await owner.getByTestId('career-read-key-save').click();
    await owner.getByText(/Website read key saved/).waitFor();
    await owner.getByTestId('career-fetch-now').click();
    await owner.getByText(/did not accept the read key \(401\)/).first().waitFor();
    ok('a wrong website key is explained in plain words');
    await owner.getByTestId('career-read-key').fill(READ_KEY);
    await owner.getByTestId('career-read-key-save').click();
    await owner.getByText(/Website read key saved/).waitFor();
    await owner.getByTestId('career-fetch-now').click();
    await owner.getByText(`${PEOPLE.length} new applications fetched from the website.`).first().waitFor({ timeout: 30000 });
    expect(!(await owner.content()).includes(READ_KEY), 'the read key is shown on the page');
    await owner.waitForTimeout(500);
    await shot(owner, '01-career-integration-read-key');
    ok(`Fetch now brought in all ${PEOPLE.length} applications the website had received`);

    // 2. Website Enquiries inbox.
    await owner.goto(BASE + '/');
    await owner.locator('nav[aria-label="Main"] a[href="/website-enquiries"]').first().waitFor({ state: 'attached' });
    await owner.goto(BASE + '/website-enquiries');
    await owner.getByRole('heading', { name: 'Website Enquiries', exact: true }).waitFor();
    for (const [name] of PEOPLE) await owner.getByTestId('we-list').getByText(name).waitFor();
    await owner.getByTestId('we-connection').getByText(/Fetched from the website/).waitFor();
    await shot(owner, '02-website-enquiries-inbox');
    await owner.getByTestId('we-list').getByText('Ananya Iyer').click();
    await owner.waitForURL(/[?&]id=[0-9a-f-]{36}/);
    const card = owner.getByTestId('we-applicant');
    await card.getByRole('heading', { name: 'Ananya Iyer' }).waitFor();
    for (const t of ['Senior Research Analyst', '6 years', 'Mumbai', '30 days', 'Expected Ctc', '8 LPA', 'I would love to join Frequent Research']) await card.getByText(t).first().waitFor();
    await card.getByTestId('we-cv').waitFor({ timeout: 20000 });
    await owner.waitForTimeout(1200);
    await shot(owner, '03-website-enquiries-applicant');
    ok('the inbox lists every application; an applicant shows the CV, every detail and the message');

    // 3. Add to Candidate CRM.
    await card.getByTestId('we-add-crm').click();
    await owner.getByText(/Moved to Candidate CRM/).waitFor();
    await card.getByTestId('we-open-crm').waitFor();
    await shot(owner, '04-website-enquiries-added');
    await card.getByTestId('we-open-crm').click();
    await owner.waitForURL(/\/recruitment\/crm\/candidates\/[0-9a-f-]{36}/);
    await owner.getByRole('heading', { name: 'Ananya Iyer' }).waitFor();
    await owner.getByText('6 years').first().waitFor();
    await owner.waitForTimeout(800);
    await shot(owner, '05-candidate-crm');
    const c = await mongo.db().collection('candidates').findOne({ email: `ananya.${stamp}@example.com` });
    expect(c && c.career_only === false && c.total_experience_months === 72 && c.notice_days === 30 && c.current_company === 'Nielsen', `the CRM record is missing details: ${JSON.stringify(c && { e: c.total_experience_months, n: c.notice_days, co: c.current_company })}`);
    ok('Add to Candidate CRM carried experience, notice period, company and the CV into the CRM');

    // 4. HR Workspace sees it without anyone switching it on.
    const rec = await signIn(b, 'recruiter@demo.crew.local');
    page = rec;
    await rec.goto(BASE + '/website-enquiries');
    await rec.getByRole('heading', { name: 'Website Enquiries', exact: true }).waitFor();
    await rec.getByTestId('we-list').getByText('Rohan Kapoor').waitFor();
    expect(await rec.getByTestId('we-fetch-now').count() === 0, 'the HR Workspace sees Fetch now');
    await rec.getByTestId('we-list').getByText('Rohan Kapoor').click();
    await rec.getByTestId('we-applicant').getByTestId('we-add-crm').waitFor();
    await rec.setViewportSize({ width: 390, height: 844 });
    await rec.waitForTimeout(600);
    await shot(rec, '06-website-enquiries-hr-phone');
    ok('the HR Workspace sees Website Enquiries by default, with Add to Candidate CRM');

    expect(writes.length === 0, `SampCrew tried to change the website: ${writes.join(', ')}`);
    ok('nothing was ever sent to the website but reads');
    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('website enquiries flow passed');
  } catch (err) {
    if (page && process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/website-enquiries-failure.png`, fullPage: true }).catch(() => undefined);
    console.error(err);
    process.exitCode = 1;
  } finally {
    await users.updateOne({ _id: ownerBefore._id }, { $set: { mfa_enabled: ownerBefore.mfa_enabled, mfa_secret_enc: ownerBefore.mfa_secret_enc ?? null } });
    await mongo.close();
    await b.close();
    site.close();
  }
})();
