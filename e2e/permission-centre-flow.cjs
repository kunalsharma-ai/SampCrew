/**
 * Permission centre (2 December 2026, Kunal), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/permission-centre-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace (Aarav) opens Workspaces: how access flows (Console > Super > HR > Employee) and its HR
 *    Workspaces. It opens one: what it gets, its menu exactly as its admin sees it, and each tab explained.
 * 2. "Not given yet": Give opens the module on the Modules tab. Two modules switched on quickly in a row both save
 *    (the second click used to be refused as a clash). The HR Workspace admin (Ulla), already on her HR Workspace
 *    view, gets the new tabs in her menu by herself within seconds (no reload).
 * 3. Permissions: "Approve leave" off for that HR Workspace takes Leave balances out of the HR admin's menu at once; her My
 *    Day keeps their own leave (My Day follows the Employee Workspace rules, not the HR Workspace's switches).
 * 4. Employee Workspace rules: the employee menu with each tab explained, predefined and special sections, the
 *    permission switches and the forms with predefined and special fields.
 * 5. Phone width: no page of the permission centre scrolls sideways.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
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

async function apiAs(email) {
  const r = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })).json();
  if (r.status !== 'ok') throw new Error(`${email} API sign-in needs ${r.status}`);
  return async (method, url, body) => {
    const res = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
}

const menuLinks = async (p) => p.locator('nav[aria-label="Main"] a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
/** Waits (without reloading the page) until the person's menu passes a check: live updates only. */
async function menuUntil(p, check, what, ms = 15000) {
  const start = Date.now();
  for (;;) {
    const links = await menuLinks(p);
    if (check(links)) return Date.now() - start;
    if (Date.now() - start > ms) throw new Error(`${what} did not happen within ${ms / 1000}s without a reload; menu: ${links.join(' ')}`);
    await p.waitForTimeout(250);
  }
}
const noSideScroll = async (p, where) => {
  const over = await p.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
  assert(over <= 1, `${where} scrolls sideways by ${over}px at phone width`);
};

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  let current;
  let desk;
  const asOwner = await apiAs('owner@demo.crew.local');
  try {
    // Setup: an HR Workspace with Leave and Attendance, run by Ulla (UK sales, an employee made its admin), looking after Arjun.
    const membership = async (email) => {
      const u = await db.collection('users').findOne({ email });
      return (await db.collection('memberships').findOne({ user_id: u._id }))._id;
    };
    const employee = async (email) => (await db.collection('employees').findOne({ work_email: email }))._id;
    desk = (await asOwner('POST', '/hr-workspaces', { name: `North Desk ${stamp}`, code: `ND${stamp}`, kind: 'department', features: ['attendance_basic', 'leave'], adminMembershipIds: [await membership('uk.sales@demo.crew.local')] })).id;
    await asOwner('POST', `/hr-workspaces/${desk}/members`, { employeeIds: [await employee('operator1@demo.crew.local')], reason: 'Permission centre e2e' });
    const adminApi = await apiAs('uk.sales@demo.crew.local');
    await adminApi('PUT', '/me/preferences/experience', { workView: 'workforce' });

    // the HR admin sits on her HR Workspace view while the Super Workspace changes things.
    const hrAdmin = current = await signIn(b, 'uk.sales@demo.crew.local');
    await hrAdmin.getByRole('navigation', { name: 'Main' }).waitFor();
    const before = await menuLinks(hrAdmin);

    // 1. Workspaces overview and one HR Workspace.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/workspaces');
    await owner.getByTestId('access-flow').waitFor();
    for (const s of ['console', 'super', 'hr', 'employee']) await owner.getByTestId(`flow-${s}`).waitFor();
    await owner.getByTestId('sync-badge').waitFor();
    await shot(owner, 'overview', true);
    await owner.getByTestId(`overview-hr-${desk}`).click();
    await owner.waitForURL(new RegExp(`/workspaces/hr/${desk}`));
    await owner.getByTestId('centre-summary').waitFor();
    const explorer = owner.getByTestId('menu-explorer');
    await explorer.waitFor();
    const firstTab = explorer.locator('button[data-testid^="explore-"]').first();
    const tabHref = (await firstTab.getAttribute('data-testid')).replace('explore-', '');
    await firstTab.click();
    const detail = owner.getByTestId('menu-explorer-detail');
    assert((await detail.innerText()).includes('this screen opens'), 'the explorer does not say which screen the tab opens');
    assert((await detail.innerText()).includes(tabHref), 'the explorer does not name the screen address');
    const explorerTabs = await explorer.locator('button[data-testid^="explore-"]').evaluateAll((bs) => bs.map((x) => x.dataset.testid.replace('explore-', '')));
    const adminHr = before.filter((h) => h !== '/' && !h.startsWith('/settings'));
    const missing = explorerTabs.filter((h) => !before.includes(h) && !h.startsWith('/settings'));
    assert(missing.length === 0, `the preview shows tabs the HR admin does not have: ${missing.join(' ')}`);
    assert(adminHr.length > 0, 'the HR admin has an empty menu');
    await shot(owner, 'hr-workspace', true);
    ok(`the Super Workspace opens an HR Workspace: summary, its menu as its admin sees it (${explorerTabs.length} tabs) and each tab explained`);

    // 2. Not given yet: give two modules quickly in a row; both save, and the HR admin's menu follows live.
    const pending = await owner.locator('[data-testid^="not-given-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace('not-given-', '')));
    assert(pending.length >= 2, `fewer than two modules are not given yet: ${pending.join(' ')}`);
    await owner.getByTestId(`not-given-${pending[0]}`).getByRole('link', { name: 'Give' }).click();
    await owner.waitForURL(/tab=modules/);
    await owner.getByTestId('feature-board').waitFor();
    const two = pending.slice(0, 2);
    // Open every closed module group (a closed group shows no switches); Give already opened the first one.
    await owner.getByTestId(`feature-switch-${two[0]}`).waitFor();
    await owner.locator('[data-testid="feature-board"] button[aria-expanded="false"]').evaluateAll((bs) => bs.forEach((x) => x.click()));
    await owner.getByTestId(`feature-switch-${two[1]}`).waitFor();
    await owner.getByTestId(`feature-switch-${two[0]}`).click();
    await owner.getByTestId(`feature-switch-${two[1]}`).click();
    for (let i = 0; i < 60; i++) {
      const w = await db.collection('hr_workspaces').findOne({ _id: desk });
      if (two.every((k) => (w.features ?? []).includes(k))) break;
      if (i === 59) throw new Error(`quick clicks were lost: ${two.join(', ')} not both saved (${(w.features ?? []).join(', ')})`);
      await owner.waitForTimeout(250);
    }
    assert((await owner.locator('[role=alert]:has-text("Someone else changed")').count()) === 0, 'a quick second click was refused as a clash');
    ok(`two modules given in a row both saved: ${two.join(', ')}`);
    const took = await menuUntil(hrAdmin, (links) => links.length > before.length || links.some((h) => !before.includes(h)), 'the HR admin getting the new tabs');
    ok(`the HR admin's open HR Workspace menu got the new tabs by itself in ${(took / 1000).toFixed(1)}s`);
    // Back as it was.
    await asOwner('PUT', `/workspace-control/hr-workspaces/${desk}/features`, { features: ['attendance_basic', 'leave'], version: (await db.collection('hr_workspaces').findOne({ _id: desk })).version });

    // 3. Permissions: Approve leave off for this HR Workspace; the HR admin loses Leave balances, her My Day keeps her leave.
    await owner.goto(`${BASE}/workspaces/hr/${desk}?tab=permissions`);
    await owner.getByTestId('permissions-editor').waitFor();
    await owner.getByTestId('perm-opens-leave.approve').waitFor();
    await menuUntil(hrAdmin, (links) => links.includes('/leave/balances'), 'the HR admin having Leave balances');
    await owner.getByTestId('perm-switch-leave.approve').click();
    await Promise.all([
      owner.waitForResponse((r) => r.request().method() === 'POST' && Boolean(r.request().headers()['next-action'])),
      owner.getByTestId('perm-save').click(),
    ]);
    await shot(owner, 'hr-permissions');
    const lost = await menuUntil(hrAdmin, (links) => !links.includes('/leave/balances'), 'Leave balances leaving the HR admin\'s menu');
    ok(`"Approve leave" off for the HR Workspace: Leave balances left the HR admin's open menu in ${(lost / 1000).toFixed(1)}s`);
    await hrAdmin.getByTestId('workspace-mode-hr-myday').click();
    await menuUntil(hrAdmin, (links) => links.includes('/leave'), 'My Day showing their own leave');
    ok('the HR admin\'s My Day keeps their own leave: HR Workspace switches never reach My Day');
    const perms = await asOwner('GET', `/workspace-permissions?level=hr&groupId=${desk}`);
    await asOwner('PUT', '/workspace-permissions', { level: 'hr', groupId: desk, permissions: { 'leave.approve': true }, rev: perms.rev });
    await adminApi('PUT', '/me/preferences/experience', { workView: 'workforce' });

    // 4. Employee Workspace rules.
    await owner.goto(`${BASE}/workspaces/employee-workspace`);
    await owner.getByTestId('employee-explorer').waitFor();
    await owner.getByTestId('emp-hr-select').selectOption(desk);
    await owner.getByRole('button', { name: 'Show' }).click();
    await owner.waitForURL(new RegExp(`hr=${desk}`));
    await owner.getByTestId('employee-explorer').waitFor();
    await shot(owner, 'employee-rules', true);
    await owner.getByTestId('emp-tab-sections').click();
    await owner.getByTestId('defaults-editor').waitFor();
    await owner.getByTestId('special-sections').waitFor();
    await owner.getByTestId('emp-tab-permissions').click();
    await owner.getByTestId('permissions-editor').waitFor();
    await owner.getByTestId('emp-tab-fields').click();
    await owner.getByTestId('forms-table').waitFor();
    ok('Employee Workspace rules: menu explained, predefined and special sections, permissions and fields');
    await owner.goto(`${BASE}/workspaces/hr/${desk}?tab=fields`);
    await owner.getByTestId('forms-table').waitFor();
    await owner.getByTestId('field-rules').waitFor();
    ok('HR Workspace fields: forms with predefined and special fields, and its Add Employee field rules');

    // 5. Phone width.
    const phone = current = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    for (const url of ['/workspaces', '/workspaces/hr', `/workspaces/hr/${desk}`, `/workspaces/hr/${desk}?tab=modules`, `/workspaces/hr/${desk}?tab=permissions`, '/workspaces/employee-workspace', '/workspaces/employee-workspace?tab=sections', '/workspaces/employees', '/workspaces/menu', '/workspaces/fields']) {
      await phone.goto(BASE + url);
      await phone.getByTestId('workspaces-tabs').waitFor();
      await noSideScroll(phone, url);
    }
    await shot(phone, 'phone-hr-workspace', true);
    ok('no permission centre page scrolls sideways at phone width');

    assert(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    console.log('PERMISSION CENTRE FLOW PASSED');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'permission-centre-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    if (errs.length) console.error(errs.join('\n'));
    process.exitCode = 1;
  } finally {
    // Archiving is a delete: it needs the password confirmed just before. A desk left active would keep its admin's
    // HR Workspace access in the next run.
    if (desk) await asOwner('POST', '/me/delete-confirmation', { password: PASSWORD })
      .then(() => asOwner('POST', `/hr-workspaces/${desk}/status`, { status: 'archived', reason: 'Permission centre e2e finished' }))
      .catch((e) => console.log(`cleanup: ${e.message}`));
    await b.close();
    await mongo.close();
  }
})();
