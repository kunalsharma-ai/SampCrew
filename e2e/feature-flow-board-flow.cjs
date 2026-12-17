/**
 * Feature flow (17 December 2026, Kunal's Word file), end to end on the demo company:
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API, the Web Portal (:3000) and the Console (:3001)
 *   node e2e/feature-flow-board-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace opens Workspaces > Feature flow: the Console > Super > HR > Employee ladder and the board.
 * 2. It switches Announcements off for the Employee Workspace from the board; the employee's page says it is off.
 * 3. "Turn on for Employee Workspace" brings it back in one click; the employee opens Announcements again.
 * 4. Menu management renames the Announcements tab; the employee's menu shows the new name; the name is put back.
 * 5. The Console's Master configuration shows the company's board, and locks and unlocks Announcements.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
const ADMIN_EMAIL = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;
if (!PASSWORD || !ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD, CREW_BOOTSTRAP_ADMIN_EMAIL and CREW_BOOTSTRAP_ADMIN_PASSWORD (source .env)');
const EMPLOYEE = process.env.FLOW_EMPLOYEE ?? 'uk.sales@demo.crew.local';
const SHOTS = process.env.E2E_SHOTS;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  // A switched-off page answers 403 on purpose; the browser logs the refused request.
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|status of 40[1234]|Failed to load resource|Download the React DevTools/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  watch(p, email);
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 20000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 20000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

/** Opens a board cell (module or page, level) and waits for its trace. */
async function openCell(p, key, levelLabel) {
  const row = p.getByTestId(`feature-flow-row-${key}`);
  if (!(await row.count())) {
    await p.getByTestId('feature-flow-search').fill('Announcements');
    await row.waitFor({ timeout: 15000 });
  }
  await row.getByRole('button', { name: new RegExp(`${levelLabel}: (on|off)`) }).click();
  await p.getByTestId('flow-trace').waitFor({ timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch();
  try {
    // 1. The board.
    const sup = await signIn(browser, 'owner@demo.crew.local');
    await sup.goto(BASE + '/workspaces/feature-flow');
    await sup.getByTestId('flow-ladder').waitFor({ timeout: 30000 });
    await sup.getByTestId('feature-flow').waitFor();
    await shot(sup, '01-super-feature-flow');
    ok('Feature flow shows the ladder and the board');

    // 2. Off for Employee Workspace, from the board.
    await sup.getByTestId('feature-flow-search').fill('Announcements');
    await openCell(sup, 'announcements.read', 'Employee Workspace');
    await shot(sup, '02-super-trace-on');
    if (await sup.getByTestId('flow-off').count()) {
      await sup.getByTestId('flow-off').click();
      await sup.getByTestId('flow-on').waitFor({ timeout: 15000 });
    }
    await shot(sup, '03-super-trace-off');
    const emp = await signIn(browser, EMPLOYEE);
    await emp.goto(BASE + '/announcements');
    await emp.getByTestId('feature-off').waitFor({ timeout: 20000 });
    await shot(emp, '04-employee-announcements-off');
    ok('switched off for the Employee Workspace: the employee is told it is off');

    // 3. One click back on.
    await sup.getByTestId('flow-on').click();
    await sup.getByTestId('flow-off').waitFor({ timeout: 15000 });
    await sup.getByTestId('flow-flash').waitFor();
    await shot(sup, '05-super-turned-on');
    await sup.keyboard.press('Escape');
    await emp.goto(BASE + '/announcements');
    await emp.getByRole('heading', { name: 'Announcements' }).first().waitFor({ timeout: 20000 });
    assert(!(await emp.getByTestId('feature-off').count()), 'Announcements still switched off for the employee');
    ok('Turn on for Employee Workspace: the employee opens Announcements again');

    // 4. Menu rename for the company.
    await sup.goto(BASE + '/workspaces/menu');
    await sup.getByTestId('menu-rename-/announcements').click();
    await sup.getByTestId('menu-name-/announcements').fill('Company news');
    await sup.keyboard.press('Enter');
    await sup.getByTestId('menu-save').click();
    await sup.locator('text=The new names show').waitFor({ timeout: 15000 });
    await shot(sup, '06-menu-rename');
    await emp.goto(BASE + '/');
    await emp.locator('nav a[href="/announcements"]').filter({ hasText: 'Company news' }).first().waitFor({ timeout: 20000 });
    await shot(emp, '07-employee-menu-renamed');
    ok('Menu management rename reaches the employee menu');
    await sup.goto(BASE + '/workspaces/menu');
    await sup.getByTestId('menu-rename-/announcements').click();
    await sup.getByTestId('menu-name-/announcements').fill('');
    await sup.keyboard.press('Enter');
    await sup.getByTestId('menu-save').click();
    await sup.locator('text=The new names show').waitFor({ timeout: 15000 });

    // 5. The Console.
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const admin = await ctx.newPage();
    watch(admin, 'console');
    await admin.goto(`${CONSOLE}/login`);
    await admin.fill('input[name=email]', ADMIN_EMAIL);
    await admin.fill('input[name=password]', ADMIN_PASSWORD);
    await admin.click('button[type=submit]');
    await admin.waitForURL(`${CONSOLE}/`);
    await admin.goto(`${CONSOLE}/configuration`);
    await admin.getByTestId('config-board').waitFor({ timeout: 30000 });
    const demo = await admin.getByTestId('config-tenant').locator('option', { hasText: /northwind/i }).first().getAttribute('value');
    if (demo) {
      await admin.getByTestId('config-tenant').selectOption(demo);
      await admin.waitForURL(new RegExp(`t=${demo}`));
      await admin.getByTestId('config-board').waitFor();
    }
    await shot(admin, '08-console-configuration');
    await admin.getByTestId('config-board-search').fill('Announcements');
    await admin.getByTestId('config-board-row-announcements').getByRole('button', { name: /Employee Workspace: (on|off)/ }).click();
    await admin.getByTestId('config-dialog').waitFor();
    await admin.getByTestId('flow-trace').waitFor({ timeout: 15000 });
    await admin.getByTestId('config-lock').click();
    await admin.getByTestId('config-flash').waitFor({ timeout: 15000 });
    await shot(admin, '09-console-locked');
    await admin.getByTestId('config-lock').click();
    await admin.locator('text=Unlocked').waitFor({ timeout: 15000 });
    ok('Console Master configuration locks and unlocks a module for the company');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
