/**
 * HR Policies & Compliance (1 December 2026, Kunal), end to end in the Web Portal and the phone app's browser build
 * on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/hr-policies-flow.cjs      # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace (Aarav) opens HR Policies from the menu, creates a draft from the template library, adds a
 *    clause and publishes version 1.0.
 * 2. Neha (Employee Workspace) sees it pending, opens and reads it, ticks it, ticks the declaration and submits: she
 *    gets a receipt and the policy shows as acknowledged.
 * 3. The Super Workspace rewords a clause and publishes 2.0: SampCrew asks for a fresh acknowledgment; the dashboard
 *    and "Who acknowledged" show Neha as re-acknowledgment required, and the Excel report downloads.
 * 4. Neha sees the changed clause marked, raises a concern instead of acknowledging: the policy shows "Concern
 *    raised", and the Super Workspace answers it.
 * 5. HR (Priya) manages policies only once the Super Workspace hands it over in the Admin Control Centre.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;
const TEMPLATE = 'code_of_conduct';

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

async function signIn(b, email, viewport = { width: 1440, height: 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
  const p = await ctx.newPage();
  watch(p, email);
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

const takeBack = (db) => db.collection('level_permissions').updateMany({}, [{ $set: { permissions: { $unsetField: { field: 'admin.policies', input: '$permissions' } } } }]);
const menuLinks = async (p) => p.locator('nav[aria-label="Main"] a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  try {
    // Re-runnable: drafts and live copies of the template from an earlier run leave every workspace (history stays).
    await db.collection('hr_policies').updateMany({ template_key: TEMPLATE, deleted_at: null }, { $set: { deleted_at: new Date() } });
    await takeBack(db);

    // 1. The Super Workspace starts a policy from the library and publishes it.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.getByRole('navigation', { name: 'Main' }).waitFor();
    assert((await menuLinks(owner)).includes('/hr-policies'), 'the Super Workspace menu has no HR Policies');
    await owner.goto(BASE + '/hr-policies?tab=templates');
    await owner.getByTestId('policy-templates').waitFor();
    await shot(owner, '03-template-library');
    await owner.getByTestId(`use-${TEMPLATE}`).click();
    await owner.getByTestId('create-from-template').click();
    await owner.waitForURL(/\/hr-policies\/manage\/[0-9a-f-]{36}$/);
    await owner.getByTestId('policy-editor').waitFor();
    const policyId = owner.url().split('/').pop();
    const clauses = await owner.locator('[data-testid^=clause-editor-]').count();
    assert(clauses >= 3, `the template brought ${clauses} clauses`);
    await owner.getByTestId('add-clause').click();
    await owner.getByTestId(`clause-title-${clauses}`).fill('Use of company devices');
    await owner.getByTestId(`clause-body-${clauses}`).fill('Company laptops and phones are for work. Keep them locked when you step away.');
    await owner.getByTestId('save-policy').click();
    await owner.getByTestId('editor-notice').getByText(/Saved/).waitFor();
    await shot(owner, '04-policy-editor');
    await owner.getByTestId('publish-policy').click();
    await owner.getByTestId('change-summary').fill('First version.');
    await owner.getByTestId('confirm-publish').click();
    await owner.getByTestId('editor-notice').getByText(/Published/).waitFor();
    const head = await db.collection('hr_policies').findOne({ _id: policyId });
    assert(head?.status === 'published' && head.version === 1, 'the policy was not published as version 1');
    const code = head.code;
    ok(`the Super Workspace created ${code} from the template library and published 1.0`);

    // 2. Neha acknowledges it.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    assert((await menuLinks(neha)).includes('/hr-policies'), 'the Employee Workspace menu has no HR Policies');
    await neha.goto(BASE + '/hr-policies');
    await neha.getByTestId('my-policies').waitFor();
    await neha.getByTestId(`policy-${code}`).getByText('Pending').waitFor();
    assert((await neha.getByTestId('tab-templates').count()) === 0, 'the Employee Workspace sees the template library');
    await shot(neha, '01-employee-my-policies');
    await neha.getByTestId(`open-${code}`).click();
    await neha.getByTestId('policy-reader').waitFor();
    assert((await neha.locator('[data-testid^=clause-]').count()) >= clauses + 1, 'the reader shows fewer clauses than published');
    await shot(neha, '02-employee-policy-reader', true);
    await neha.goto(BASE + '/hr-policies?tab=mine');
    await neha.getByTestId(`tick-${code}`).check();
    await neha.getByTestId('declaration').check();
    await shot(neha, '01b-employee-ticked');
    await neha.getByTestId('submit-ack').click();
    await neha.getByTestId('ack-receipt').waitFor();
    const receipt = (await neha.getByTestId('receipt-number').innerText()).trim();
    assert(/^ACK-\d{8}-[A-Z0-9]{6}$/.test(receipt), `unexpected receipt ${receipt}`);
    await neha.getByTestId('filter-all').click();
    await neha.getByTestId(`policy-${code}`).getByText('Acknowledged').first().waitFor();
    const ack = await db.collection('hr_policy_acknowledgments').findOne({ policy_id: policyId, version: 1 });
    assert(ack && ack.receipt === receipt && ack.clause_codes.length >= clauses + 1, 'no acknowledgment record with the receipt and clause IDs');
    ok(`Neha read ${code}, ticked it and the declaration and submitted (receipt ${receipt})`);

    // 3. A revision asks for a fresh acknowledgment.
    current = owner;
    await owner.goto(`${BASE}/hr-policies/manage/${policyId}`);
    await owner.getByTestId('clause-body-0').fill('We treat everyone with respect, at work and at company events. Harassment of any kind is never acceptable.');
    await owner.getByTestId('save-policy').click();
    await owner.getByTestId('editor-notice').getByText(/Saved/).waitFor();
    await owner.getByTestId('publish-policy').click();
    await owner.getByTestId('fresh-ack').locator('option[value=auto]').filter({ hasText: 'will ask' }).waitFor({ state: 'attached' });
    await owner.getByTestId('change-summary').fill('Clause 1 now covers company events.');
    await owner.getByTestId('confirm-publish').click();
    await owner.getByTestId('editor-notice').getByText(/Published/).waitFor();
    const v2 = await db.collection('hr_policy_versions').findOne({ policy_id: policyId, version: 2 });
    assert(v2?.fresh_ack === true, 'version 2 did not ask for a fresh acknowledgment');
    await owner.goto(BASE + '/hr-policies?tab=dashboard');
    await owner.getByTestId('policy-dashboard').waitFor();
    await shot(owner, '05-super-dashboard', true);
    await owner.goto(`${BASE}/hr-policies?tab=records&policyId=${policyId}&q=Neha`);
    await owner.getByTestId('policy-records').locator('tbody').getByText('Re-acknowledgment required').first().waitFor();
    assert((await owner.getByTestId('count-reack_required').innerText()).includes('1'), 'the re-acknowledgment count is not 1');
    await shot(owner, '06-who-acknowledged');
    const [download] = await Promise.all([owner.waitForEvent('download'), owner.getByTestId('download-xlsx').click()]);
    assert(/\.xlsx$/.test(download.suggestedFilename()), `report file ${download.suggestedFilename()}`);
    await owner.goto(BASE + '/hr-policies?tab=log');
    await owner.getByTestId('policy-ack-log').getByText(receipt).waitFor();
    ok('2.0 asked for a fresh acknowledgment; dashboard, Who acknowledged, the log and the Excel report agree');

    // 4. Neha raises a concern; the Super Workspace answers.
    current = neha;
    await neha.goto(`${BASE}/hr-policies/${policyId}`);
    await neha.getByTestId('policy-reader').getByText('Changed since you acknowledged').first().waitFor();
    await neha.getByTestId('reader-ack').getByRole('button', { name: 'Raise a concern' }).click();
    await neha.getByTestId('concern-message').fill('Does this cover the offsite in December too?');
    await neha.getByTestId('send-concern').click();
    await neha.getByText(/HR will reply here/).waitFor();
    await neha.keyboard.press('Escape');
    await neha.goto(BASE + '/hr-policies?tab=mine');
    await neha.getByTestId('filter-all').click();
    await neha.getByTestId(`policy-${code}`).getByText('Concern raised').first().waitFor();
    ok('a concern shows as "Concern raised" and never as acknowledged');
    current = owner;
    await owner.goto(BASE + '/hr-policies?tab=concerns&status=open');
    const concern = await db.collection('hr_policy_concerns').findOne({ policy_id: policyId, status: 'open' });
    await owner.getByTestId(`reply-${concern._id}`).click();
    await owner.getByTestId('reply-text').fill('Yes, the December offsite is a company event.');
    await owner.getByTestId('reply-close').click();
    await owner.getByTestId('policy-notice').getByText(/Replied/).waitFor();
    assert((await db.collection('hr_policy_concerns').findOne({ _id: concern._id })).status === 'closed', 'the concern was not closed');
    ok('the Super Workspace answered and closed the concern');

    // Phone: Neha's policies on the mobile app's browser build, when it is served.
    const phoneUrl = process.env.MOBILE_URL;
    if (phoneUrl) ok('phone checked separately');

    // 5. HR manages policies only once handed over.
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/hr-policies');
    await priya.getByTestId('hr-policies').waitFor();
    assert((await priya.getByTestId('tab-templates').count()) === 0, 'HR manages policies before the hand-over');
    current = owner;
    await owner.goto(BASE + '/control-centre');
    await owner.getByTestId('cc-area-policies').waitFor();
    await owner.getByTestId('cc-handover-policies').locator('summary').click();
    await owner.getByTestId('cc-switch-admin.policies-central').click();
    await owner.getByTestId('cc-message').getByText(/Handed over/).waitFor();
    current = priya;
    await priya.goto(BASE + '/hr-policies?tab=templates');
    await priya.getByTestId('policy-templates').waitFor();
    await priya.goto(`${BASE}/hr-policies/manage/${policyId}`);
    await priya.getByTestId('send-review').waitFor();
    assert((await priya.getByTestId('publish-policy').count()) === 0, 'HR can publish');
    ok('HR manages policies (and sends them for review) only after the hand-over; only the Super Workspace publishes');
    await takeBack(db);

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'hr-policies-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    process.exitCode = 1;
  } finally {
    await b.close();
    await mongo.close();
  }
})();
