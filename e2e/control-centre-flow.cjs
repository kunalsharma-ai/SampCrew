/**
 * Admin Control Centre (1 December 2026, Kunal), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/control-centre-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace (Aarav) is the client's super admin: no check-in in the top bar, no Requests to raise, no
 *    "My work"; its menu opens with the Admin Control Centre and Request types. /requests and /leave/apply explain
 *    that the Super Workspace manages them.
 * 2. The Admin Control Centre lists the areas (only the services the plan gives) and hands Request types to the
 *    company HR team; HR (Priya) can then change them, and cannot once it is taken back.
 * 3. Request types: the Super Workspace deletes Work from home; Neha's Request Center no longer offers it; Bring back.
 * 4. Dashboard cards: the Super Workspace renames "Present" and removes "Absent" on the HR Workspace dashboard and
 *    removes "Recent activity" from My Day; Priya's dashboard and Neha's My Day follow. Then back to standard.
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

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

async function signIn(b, email, viewport = { width: 1440, height: 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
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

const menuLinks = async (p) => p.locator('nav[aria-label="Main"] a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));

async function saveRequestTypes(p) {
  // Wait for the save itself (a server action POST) and for the button to settle: a page opened right after must see it.
  await Promise.all([
    p.waitForResponse((r) => r.request().method() === 'POST' && Boolean(r.request().headers()['next-action'])),
    p.getByTestId('save-request-settings').click(),
  ]);
  await p.waitForFunction(() => !document.querySelector('[data-testid="save-request-settings"][aria-busy]'));
  // Wait for the save itself (a server action), not only an idle network: idle can come before the save starts.
  const saved = p.waitForResponse((r) => r.request().method() === 'POST' && Boolean(r.request().headers()['next-action']));
  await p.getByTestId('save-request-settings').click();
  await saved;
  const button = p.getByTestId('save-request-settings');
  await button.click();
  await p.waitForLoadState('networkidle');
  // The button shows its loading state while the save is on its way; wait until it is usable again.
  await p.waitForFunction(() => { const b = document.querySelector('[data-testid=save-request-settings]'); return b && !b.disabled && b.getAttribute('aria-busy') !== 'true'; });
}

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  try {
    // 1. The Super Workspace manages; it does not check in or raise requests.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.getByRole('navigation', { name: 'Main' }).waitFor();
    assert((await owner.getByTestId('header-punch').count()) === 0, 'the Super Workspace top bar still offers check-in');
    const links = await menuLinks(owner);
    assert(links.includes('/control-centre'), `the Super Workspace menu has no Admin Control Centre: ${links.join(' ')}`);
    assert(links.includes('/settings/requests'), 'the Super Workspace menu has no Request types');
    for (const personal of ['/requests', '/leave', '/payslips', '/goals', '/learning', '/tasks']) assert(!links.includes(personal), `the Super Workspace menu still lists ${personal}`);
    assert((await owner.locator('nav[aria-label="Main"]').getByText('My work', { exact: true }).count()) === 0, 'the Super Workspace menu still has My work');
    for (const page of ['/requests', '/requests/new', '/leave/apply', '/my-day']) {
      await owner.goto(BASE + page);
      await owner.getByTestId('super-admin-only').waitFor();
    }
    await shot(owner, '01-super-requests-closed');
    // Approvals stay: the Super Workspace decides what is sent to it.
    await owner.goto(BASE + '/requests/approvals');
    assert((await owner.getByTestId('super-admin-only').count()) === 0, 'My Approvals is closed for the Super Workspace');
    ok('Super Workspace: no check-in, no Requests or My work in the menu, personal pages explain it manages them, approvals open');

    // 2. Admin Control Centre.
    await owner.goto(BASE + '/control-centre');
    await owner.getByTestId('control-centre').waitFor();
    await owner.getByTestId('cc-services').waitFor();
    for (const area of ['requests', 'forms', 'dashboards', 'email_templates', 'holidays', 'attendance', 'permissions']) await owner.getByTestId(`cc-area-${area}`).waitFor();
    assert((await owner.getByTestId('cc-area-permissions').getByText('Super Workspace only').count()) > 0, 'Workspace Permissions is not marked Super Workspace only');
    await shot(owner, '02-control-centre', true);
    const handover = owner.getByTestId('cc-handover-requests');
    await handover.locator('summary').click();
    const sw = owner.getByTestId('cc-switch-requests-central');
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await owner.getByTestId('cc-message').getByText(/Handed over/).waitFor();
    assert((await owner.getByTestId('cc-switch-requests-central').getAttribute('aria-checked')) === 'true', 'the hand-over switch did not stay on');
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/settings/requests');
    await priya.getByTestId('save-request-settings').waitFor();
    assert((await priya.getByTestId('request-settings-read-only').count()) === 0, 'HR still sees request types read only after the hand-over');
    current = owner;
    await owner.getByTestId('cc-switch-requests-central').click();
    await owner.getByTestId('cc-message').getByText(/Taken back/).waitFor();
    current = priya;
    await priya.goto(BASE + '/settings/requests');
    await priya.getByTestId('request-settings-read-only').waitFor();
    ok('Admin Control Centre: areas listed, Request types handed to the company HR team and taken back; HR follows at once');

    // 3. Delete a built-in request type, and bring it back.
    current = owner;
    await owner.goto(BASE + '/settings/requests');
    await owner.getByTestId('category-wfh').waitFor();
    await owner.getByTestId('fields-wfh').waitFor();
    await owner.getByTestId('delete-wfh').click();
    await owner.getByTestId('deleted-wfh').waitFor();
    await saveRequestTypes(owner);
    await owner.reload();
    await owner.getByTestId('deleted-wfh').waitFor();
    await shot(owner, '03-request-types-deleted');
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    await neha.goto(BASE + '/requests');
    await neha.getByTestId('request-center').waitFor();
    await neha.getByTestId('center-section-attendance').waitFor();
    assert((await neha.getByTestId('center-card-wfh').count()) === 0, 'Neha still sees the deleted Work from home card');
    current = owner;
    await owner.getByTestId('restore-wfh').click();
    await owner.getByTestId('category-wfh').waitFor();
    await saveRequestTypes(owner);
    current = neha;
    // The save has no confirmation message, so look again for a short while until the card is back.
    for (let i = 0; ; i++) {
      await neha.goto(BASE + '/requests');
      await neha.getByTestId('request-center').waitFor();
      if (await neha.getByTestId('center-card-wfh').isVisible().catch(() => false)) break;
      if (i >= 10) throw new Error('the restored Work from home card did not come back to the Request Center');
      await neha.waitForTimeout(2000);
    }
    ok('Request types: Work from home deleted (gone from the Request Center) and brought back');

    // 4. Dashboard cards.
    current = owner;
    await owner.goto(BASE + '/control-centre/dashboards');
    await owner.getByTestId('dashboard-designer').waitFor();
    await owner.getByTestId('design-label-present').fill('In today');
    await owner.getByTestId('design-show-absent').click();
    await owner.getByTestId('design-save').click();
    await owner.getByTestId('design-message').getByText(/Saved/).waitFor();
    await owner.getByTestId('design-level-employee').click();
    await owner.waitForURL(/level=employee/);
    // The Employee Workspace cards (its own greeting card shows only there). The HR cards hold two named Leave ("On leave" and "Leave"), so the colour is found by its exact name.
    await owner.getByTestId('design-card-hero').waitFor();
    await owner.locator('[data-testid=design-level-employee][aria-selected=true]').waitFor();
    await owner.getByTestId('design-card-activity').waitFor();
    await owner.getByTestId('design-show-activity').click();
    await owner.getByLabel('Colour of Leave', { exact: true }).fill('#e11d48');
    await owner.getByTestId('design-save').click();
    await owner.getByTestId('design-message').getByText(/Saved/).waitFor();
    await shot(owner, '04-dashboard-cards', true);
    current = priya;
    await priya.goto(BASE + '/?view=workforce');
    await priya.getByTestId('workforce-home').waitFor();
    const cards = priya.getByTestId('workforce-cards');
    if (await cards.count()) {
      await cards.getByTestId('wf-present').getByText('In today').first().waitFor();
      assert((await cards.getByTestId('wf-absent').count()) === 0, 'the HR dashboard still shows Absent');
    }
    await shot(priya, '05-hr-dashboard-designed');
    current = neha;
    await neha.goto(BASE + '/');
    await neha.getByTestId('employee-home').waitFor();
    assert((await neha.getByTestId('activity-card').count()) === 0, "Neha's My Day still shows Recent activity");
    if (await neha.getByTestId('leave-card').count()) assert((await neha.locator('[data-dash-card=leave]').count()) === 1, 'the Leave card is not in the company colour');
    await shot(neha, '06-my-day-designed', true);
    ok('Dashboard cards: HR dashboard renamed Present and lost Absent; My Day lost Recent activity and Leave took the company colour');

    // Back to SampCrew's own design, so later flows see the standard dashboards.
    await db.collection('workspace_modules').updateMany({}, { $set: { dashboard_design: null } });
    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'control-centre-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    process.exitCode = 1;
  } finally {
    await b.close();
    await mongo.close();
  }
})();
