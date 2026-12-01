/**
 * Career Enquiry, end to end in the Web Portal, against the demo workspace:
 *   pnpm db:reset; API on :4000, Web Portal on :3000, then: pnpm e2e:career-enquiry   (SHOTS=<dir> saves screenshots)
 *
 * 1. Super Workspace (Aarav Mehta) opens Settings > Career Integration, saves the company website and makes the keys
 *    (shown once). Status updates back to the website stay off here: CI has no website to receive them (the API tests
 *    cover the signed status webhook against a stand-in website).
 * 2. This script then sends an application exactly as the Frequent Research website's connector does:
 *    POST {SAMPCREW_API_URL}/candidates with the Bearer key, the candidate's details and the CV.
 * 3. The Career Enquiry dashboard shows it in the cards and recent applications; the profile shows only what the
 *    candidate gave, with the CV preview.
 * 4. Super Workspace logs a call, moves the application to Shortlisted with a comment (board and history show it),
 *    schedules a video interview, and moves the candidate to Candidate CRM, which opens the same candidate there.
 * 5. HR Workspaces have Career Enquiry by default (1 December 2026): when Super Workspace switches it off for the
 *    company-wide HR team, the recruiter loses it from the menu; switched back on, they see the application.
 */
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : Promise.resolve());
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const stamp = Date.now().toString().slice(-6);
const EMAIL = `priya.nair.${stamp}@example.com`;
// A small, valid one-page PDF, as a candidate's CV.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 58>>stream\nBT /F1 18 Tf 30 120 Td (Priya Nair - Survey Programmer) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, acceptDownloads: true });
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

async function setCentralAccess(p, on) {
  await p.goto(BASE + '/settings/career-integration?tab=access');
  const central = p.getByTestId('career-access-central');
  await central.waitFor();
  if ((await central.getAttribute('aria-checked')) === String(on)) return;
  await central.click();
  await p.getByTestId('career-access-save').click();
  await p.getByText('Access saved.').waitFor();
}

async function tab(p, name) {
  await p.getByRole('navigation', { name: /sections/ }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

(async () => {
  const b = await chromium.launch();
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const users = mongo.db().collection('users');
  // The demo owner is the Super Workspace; an earlier flow (e2e:web) turned on their MFA. Off for this run, restored after.
  const ownerBefore = await users.findOne({ email: 'owner@demo.crew.local' });
  await users.updateOne({ _id: ownerBefore._id }, { $set: { mfa_enabled: false, mfa_secret_enc: null } });
  let page;
  try {
    // 1. Super Workspace connects the website.
    const owner = await signIn(b, 'owner@demo.crew.local');
    page = owner;
    await owner.goto(BASE + '/settings/career-integration');
    await owner.getByRole('heading', { name: 'Career Integration' }).waitFor();
    await owner.getByTestId('career-website-name').fill('Frequent Research');
    await owner.getByTestId('career-website-url').fill('https://www.frequentresearch.example');
    const statusSwitch = owner.getByRole('switch', { name: /Send every status change back/ });
    if ((await statusSwitch.getAttribute('aria-checked')) === 'true') await statusSwitch.click();
    await owner.getByTestId('career-save-website').click();
    await owner.getByText('Website details saved.').waitFor();
    await owner.getByTestId('career-make-keys').click();
    const confirm = owner.getByRole('button', { name: 'Make new keys' });
    if (await confirm.count()) await confirm.last().click();
    await owner.getByTestId('career-key-SAMPCREW_API_KEY').waitFor();
    const apiUrl = await owner.getByTestId('career-key-SAMPCREW_API_URL').inputValue();
    const apiKey = await owner.getByTestId('career-key-SAMPCREW_API_KEY').inputValue();
    const secret = await owner.getByTestId('career-key-SAMPCREW_WEBHOOK_SECRET').inputValue();
    expect(/^scce_/.test(apiKey) && /^scwh_/.test(secret), 'the keys were not shown');
    expect(/\/api\/v1\/public\/career-intake\/[0-9a-f-]{36}$/.test(apiUrl), `unexpected SAMPCREW_API_URL ${apiUrl}`);
    await shot(owner, 'career-integration-keys');
    await owner.reload();
    expect(!(await owner.content()).includes(apiKey), 'the API key is shown again after a reload');
    ok('Super Workspace saved the website and made the keys; they are shown once and never again');

    // 2. The website sends an application, as its SampCrew connector does.
    const send = (body, key = apiKey) => fetch(`${apiUrl}/candidates`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    const application = {
      source: 'frequentresearch.com', externalId: `web-${stamp}`, appliedAt: new Date().toISOString(), name: 'Priya Nair', email: EMAIL, phone: `98${stamp}01`.slice(0, 10), countryCode: '+91',
      department: 'Data Processing', position: 'Survey Programmer', experience: '3-5', location: 'Pune', message: 'Four years of Decipher and Confirmit programming.',
      linkedin: 'https://linkedin.com/in/priya-nair', extra: {}, cv: { name: 'Priya Nair CV.pdf', size: PDF.length, content: PDF.toString('base64') },
    };
    expect((await send(application, 'scce_wrong')).status === 401, 'a wrong key was accepted');
    const res = await send(application);
    const body = await res.json();
    expect(res.status === 201 && /^CE-\d{6}$/.test(body.id), `the intake answered ${res.status} ${JSON.stringify(body)}`);
    const again = await (await send(application)).json();
    expect(again.duplicate === true && again.applicationId === body.applicationId, 'sending the same application twice made a second one');
    const code = body.id;
    ok(`the website's application arrived as ${code}; sending it again did not duplicate it`);

    // 3. Dashboard and profile.
    await owner.goto(BASE + '/career-enquiry');
    await owner.getByRole('heading', { name: 'Career Enquiry', exact: true }).waitFor();
    await owner.getByTestId('career-hero').waitFor();
    await owner.getByTestId('career-recent').getByText('Priya Nair').first().waitFor();
    await owner.waitForTimeout(800);
    await shot(owner, 'career-dashboard');
    await owner.getByTestId('career-recent').getByText('Priya Nair').first().click();
    await owner.waitForURL(/\/career-enquiry\/applications\/[0-9a-f-]{36}$/);
    const appUrl = owner.url();
    await owner.getByRole('heading', { name: 'Priya Nair' }).waitFor();
    await owner.getByText(code).first().waitFor();
    await owner.getByTestId('career-cv-preview').waitFor();
    for (const t of ['Survey Programmer', 'Pune', EMAIL]) await owner.getByText(t).first().waitFor();
    expect(await owner.getByText('Portfolio or Personal Website').count() === 0, 'the profile shows a field the candidate did not give');
    await owner.waitForTimeout(800);
    await shot(owner, 'career-profile');
    ok('the dashboard and the profile show the application, its CV and only what the candidate gave');

    // 4. Work the application.
    await owner.getByRole('button', { name: 'Log a call' }).first().click();
    await owner.getByRole('radio', { name: 'Interested', exact: true }).click();
    await owner.getByLabel('Duration (minutes)').fill('6');
    await owner.getByLabel('Notes').fill('Keen on the role, available in 30 days.');
    await shot(owner, 'career-call-dialog');
    await owner.getByTestId('career-call-save').click();
    await owner.getByText('Call logged.').waitFor();

    await owner.getByRole('group', { name: 'Change status' }).getByRole('button', { name: 'Shortlisted' }).click();
    await owner.getByLabel('Comment (optional)').fill('Strong survey programming');
    await owner.getByTestId('career-status-save').click();
    await owner.getByText(/Status changed/).waitFor();

    await owner.goto(BASE + '/career-enquiry/applications?view=board');
    await owner.getByTestId('career-board').locator('[data-stage="shortlisted"]').getByText(code).waitFor();
    await shot(owner, 'career-board');
    await owner.goto(BASE + '/career-enquiry/applications');
    await owner.getByTestId('career-search').fill('Priya');
    await owner.getByRole('button', { name: 'Apply' }).click();
    await owner.getByTestId('career-row').filter({ hasText: code }).waitFor();
    await shot(owner, 'career-applications');
    ok('a call was logged and the application moved to Shortlisted; the board and the list show it');

    await owner.goto(appUrl);
    await owner.getByRole('button', { name: 'Schedule interview' }).first().click();
    await owner.getByLabel('Meeting link').fill('https://meet.example.com/priya');
    await owner.getByTestId('career-interview-save').click();
    await owner.getByText('Interview scheduled.').waitFor();
    await tab(owner, 'History');
    const history = owner.getByTestId('career-history');
    for (const t of ['Interview scheduled', 'Status changed', 'Call logged', 'Application received from the website']) await history.getByText(t).first().waitFor();
    await history.getByText('“Strong survey programming”').waitFor();
    await shot(owner, 'career-history');
    ok('the interview was scheduled; the history keeps the call, the status change with its comment and the interview');

    await owner.getByTestId('career-move-crm').click();
    await owner.getByTestId('career-move-crm-confirm').click();
    await owner.getByText(/Moved to Candidate CRM/).waitFor();
    await owner.getByRole('link', { name: 'Open in CRM' }).click();
    await owner.waitForURL(/\/recruitment\/crm\/candidates\/[0-9a-f-]{36}/);
    await owner.getByRole('heading', { name: 'Priya Nair' }).waitFor();
    const candidates = await mongo.db().collection('candidates').countDocuments({ email: EMAIL });
    expect(candidates === 1, `expected one candidate record, found ${candidates}`);
    ok('Move to Candidate CRM opened the same candidate in the CRM, with no second record');

    // 5. HR Workspace access.
    await setCentralAccess(owner, false);
    const rec = await signIn(b, 'recruiter@demo.crew.local');
    page = rec;
    // The menu folds Recruitment's pages under one entry, so look for the links themselves (folded ones stay in the page, hidden).
    await rec.locator('nav[aria-label="Main"] a[href="/recruitment/candidates"]').first().waitFor({ state: 'attached' });
    expect(await rec.locator('nav[aria-label="Main"] a[href="/career-enquiry"]').count() === 0, 'the recruiter still sees Career Enquiry after it was switched off');
    page = owner;
    await setCentralAccess(owner, true);
    await shot(owner, 'career-integration-access');
    page = rec;
    await rec.goto(BASE + '/');
    await rec.getByRole('navigation').getByRole('link', { name: 'Applications' }).click();
    await rec.waitForURL(/\/career-enquiry\/applications/);
    await rec.getByTestId('career-row').filter({ hasText: code }).waitFor();
    ok('switching Career Enquiry off for the company-wide HR team hides it from the recruiter; on again, they see the application');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('career enquiry flow passed');
  } catch (err) {
    if (page && process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/career-failure.png`, fullPage: true }).catch(() => undefined);
    console.error(err);
    process.exitCode = 1;
  } finally {
    await users.updateOne({ _id: ownerBefore._id }, { $set: { mfa_enabled: ownerBefore.mfa_enabled, mfa_secret_enc: ownerBefore.mfa_secret_enc ?? null } });
    await mongo.close();
    await b.close();
  }
})();
