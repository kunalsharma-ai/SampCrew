/**
 * Issue #102 and the 30 November 2026 HR feedback, end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/feedback-102-flow.cjs     # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. Employee Workspace menu: Sunita (a team lead in the Employee Workspace) sees only her own pages. Employee
 *    Management, Leave balances and Team attendance are not in her menu, and typing their
 *    address shows that the tab is switched off.
 * 2. Menu management: the Super Workspace opens Team attendance to every Employee Workspace and switches Automation off
 *    for the HR Workspace. Both menus follow at once; switching back restores them.
 * 3. Neha raises a request: she is not notified of her own action, Sunita (the approver) is.
 * 4. Requests & leave: HR sees every request, also when opening the page on its default view.
 * 5. Master data explains itself; the signature designs fit a phone. Fails on any browser error.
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

function nextWeekday(after = 1) {
  const d = new Date(Date.now() + after * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const menuLinks = async (p) => p.getByRole('navigation', { name: 'Main' }).locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));

async function setSwitch(owner, level, href, on) {
  await owner.getByTestId(`menu-level-${level}`).click();
  const row = owner.getByTestId(`menu-tab-${level}-${href}`);
  await row.waitFor();
  if ((await row.getAttribute('data-on')) !== String(on)) await owner.getByTestId(`menu-switch-${level}-${href}`).click();
  assert((await row.getAttribute('data-on')) === String(on), `${level} ${href} did not switch ${on ? 'on' : 'off'}`);
}
async function saveMenu(owner) {
  await owner.getByTestId('menu-save').click();
  await owner.getByText(/saved/i).first().waitFor();
}

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  let owner;
  try {
    // 1. Sunita's Employee Workspace menu.
    const sunita = current = await signIn(b, 'supervisor@demo.crew.local');
    await sunita.getByRole('navigation', { name: 'Main' }).locator('a[href="/requests"]').first().waitFor({ state: 'attached' });
    const links = await menuLinks(sunita);
    for (const href of ['/requests', '/leave', '/attendance', '/payslips', '/announcements', '/notifications']) assert(links.includes(href), `the Employee Workspace menu misses ${href}: ${links.join(' ')}`);
    for (const href of ['/employees', '/people', '/leave/balances', '/leave/apply', '/attendance/team', '/automation']) assert(!links.includes(href), `the Employee Workspace menu still has ${href}`);
    await shot(sunita, '01-employee-menu');
    for (const href of ['/employees', '/leave/balances', '/attendance/team']) {
      await sunita.goto(BASE + href);
      await sunita.getByTestId('menu-closed').waitFor();
    }
    await shot(sunita, '02-tab-switched-off');
    ok('the Employee Workspace menu has only the person’s own pages; other tabs say they are switched off');

    // 2. Menu management by the Super Workspace.
    owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/workspaces/menu');
    await owner.getByTestId('menu-editor').waitFor();
    await owner.getByTestId('menu-employee-sections').waitFor();
    await owner.getByTestId('menu-employee-more').waitFor();
    assert((await owner.getByTestId('menu-tab-employee-/documents').getAttribute('data-on')) === 'true', 'Documents is hidden by default');
    await setSwitch(owner, 'employee', '/attendance/team', true);
    await shot(owner, '03-menu-management-employee', true);
    await setSwitch(owner, 'hr', '/automation', false);
    await shot(owner, '04-menu-management-hr', true);
    await saveMenu(owner);
    const stored = await db.collection('workspace_modules').findOne({ employee_menu_extra: '/attendance/team' });
    assert(stored && (stored.hr_menu_off ?? []).includes('/automation') && stored.menu_by_membership_id, 'the menu was not stored with who changed it');
    ok('Menu management stores the Employee and HR Workspace menus with who changed them');

    await sunita.goto(BASE + '/');
    assert((await menuLinks(sunita)).includes('/attendance/team'), 'the opened tab is not in the Employee Workspace menu');
    await sunita.goto(BASE + '/attendance/team');
    assert((await sunita.getByTestId('menu-closed').count()) === 0, 'the opened tab still says it is switched off');
    const priya = await signIn(b, 'hr.admin@demo.crew.local');
    assert(!(await menuLinks(priya)).includes('/automation'), 'the HR Workspace menu still has Automation');
    await priya.goto(BASE + '/automation');
    await priya.getByTestId('menu-closed').waitFor();
    ok('both menus follow at once: Team attendance opens to Employee Workspaces, Automation leaves the HR Workspace');

    await owner.goto(BASE + '/workspaces/menu');
    await setSwitch(owner, 'employee', '/attendance/team', false);
    await setSwitch(owner, 'hr', '/automation', true);
    await saveMenu(owner);
    await priya.goto(BASE + '/');
    assert((await menuLinks(priya)).includes('/automation'), 'Automation did not come back to the HR Workspace menu');
    ok('switching back restores both menus');

    // 3. Neha raises a request: nobody tells her what she did herself.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    await neha.goto(BASE + '/requests/new?kind=wfh');
    await neha.getByTestId('form-title').waitFor();
    const start = nextWeekday(45 + Math.floor(Math.random() * 200)); // a free day, also on a re-run
    for (let i = 0; i < 5; i++) {
      await neha.getByLabel(/^Start date/).fill(start);
      await neha.getByLabel(/^End date/).fill(start);
      if ((await neha.getByLabel(/^Start date/).inputValue()) === start && (await neha.getByLabel(/^End date/).inputValue()) === start) break;
      await neha.waitForTimeout(500);
    }
    await neha.getByLabel(/^Reason/).fill('Plumber fixing a leak at home');
    await neha.getByTestId('picked-approvers').getByText('Sunita Patil').waitFor();
    await neha.getByTestId('work-location').fill('Home, Kothrud, Pune');
    const since = new Date(Date.now() - 1000);
    await neha.getByTestId('send-request').click();
    await neha.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
    const id = neha.url().split('/requests/')[1].split('?')[0];
    const req = await db.collection('staff_requests').findOne({ _id: id });
    assert(req, 'the request was not stored');
    let notices = [];
    for (let i = 0; i < 10; i++) {
      notices = await db.collection('notifications').find({ created_at: { $gte: since } }).toArray();
      if (notices.length) break;
      await neha.waitForTimeout(500);
    }
    assert(notices.length > 0, 'nobody was told about the request');
    assert(!notices.some((n) => n.membership_id === req.requester_membership_id), `Neha was notified of her own request: ${notices.filter((n) => n.membership_id === req.requester_membership_id).map((n) => n.kind).join(', ')}`);
    assert(notices.some((n) => (req.approver_membership_ids ?? []).includes(n.membership_id)), 'the approver was not notified');
    ok('raising a request notifies the approver, not the person who raised it');

    // 4. Requests & leave for HR, opened on its default view.
    await priya.goto(BASE + '/requests/approvals');
    await priya.locator(`[data-testid=approval-row][data-request-id="${id}"]`).waitFor();
    await shot(priya, '05-hr-requests-and-leave');
    ok('HR’s Requests & leave lists the request from the default view');

    // 5. Master data and the signature designs on a phone.
    await priya.goto(BASE + '/settings/master-data');
    await priya.getByTestId('master-data-explainer').waitFor();
    assert((await priya.getByTestId('master-data-used-in').locator('li').count()) > 0, 'Master data does not say where each list is used');
    await shot(priya, '06-master-data');
    const phone = await signIn(b, 'operator1@demo.crew.local', { width: 390, height: 844 });
    await phone.goto(BASE + '/settings/signature');
    await phone.waitForLoadState('networkidle');
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!wide, 'the signature page is wider than a phone screen');
    await shot(phone, '07-signature-phone', true);
    ok('Master data explains itself; the signature page fits a phone');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('feedback 102 flow passed');
  } catch (e) {
    if (current && SHOTS) await current.screenshot({ path: path.join(SHOTS, 'failure.png'), fullPage: true }).catch(() => {});
    // Leave SampCrew's menus for the next flow on the same database.
    await db.collection('workspace_modules').updateMany({ employee_menu_extra: { $exists: true } }, { $set: { employee_menu_extra: [], hr_menu_off: [] } }).catch(() => {});
    throw e;
  } finally {
    await b.close();
    await mongo.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
