/**
 * Access sync (1 December 2026, Kunal), end to end in the Web Portal on the demo company: a change at one level reaches
 * the open screens below it WITHOUT anyone reloading, and the Super Workspace sees the change on Sync status.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/access-sync-flow.cjs      # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. An Employee Workspace person keeps their home page open (the page is marked, so a full reload would be noticed).
 * 2. Company HR (HR Workspace) switches Announcements off for Employee Workspace. The open employee menu loses
 *    Announcements on its own; the page was never reloaded.
 * 3. The Super Workspace opens Settings > Sync status: the change is there, made at HR Workspace level, Delivered, with
 *    the workspaces it reached. The page lists new changes as they happen.
 * 4. HR switches it back on; the employee menu gets Announcements back, again without a reload, and Sync status shows it.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const EMPLOYEE = process.env.SYNC_EMPLOYEE ?? 'uk.sales@demo.crew.local';
const SHOTS = process.env.E2E_SHOTS;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  // A switched-off page answers 403 on purpose; the browser logs the refused request.
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|status of 40[234]|Failed to load resource/.test(m.text()) && errs.push(`${who} ${m.text()}`));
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
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

const navLinks = (p) => p.locator('nav[aria-label] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));

/** Flips a feature switch to `want`, confirming a switch-off, and waits until the board shows it. */
async function flip(p, testId, want) {
  const sw = p.getByTestId(testId);
  await sw.waitFor({ timeout: 15000 });
  if ((await sw.getAttribute('aria-checked')) === String(want)) return;
  await sw.click();
  if (!want) await p.getByTestId('confirm-switch-off').click();
  await p.waitForFunction(([id, v]) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-checked') === v, [testId, String(want)], { timeout: 20000 });
}

/** Waits until the open page's menu does (or does not) list `href`, without navigating. */
async function menuFollows(p, href, present) {
  await p.waitForFunction(([h, want]) => [...document.querySelectorAll('nav[aria-label] a')].some((a) => a.getAttribute('href') === h) === want, [href, present], { timeout: 20000 });
}

(async () => {
  const b = await chromium.launch();
  let current;
  try {
    // 1. The employee's page stays open; a marker proves it is never reloaded.
    const emp = current = await signIn(b, EMPLOYEE);
    await emp.getByRole('navigation').first().waitFor();
    // The live stream must be connected before the change, as it is for anyone who has the page open.
    await emp.waitForTimeout(2000);
    assert((await navLinks(emp)).includes('/announcements'), 'the employee starts without Announcements in the menu');
    await emp.evaluate(() => { window.__accessSyncMarker = 'still-here'; });

    // 2. Company HR switches Announcements off for Employee Workspace.
    const hr = current = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/employee-features');
    await flip(hr, 'switch-announcements-employee', false);
    current = emp;
    await menuFollows(emp, '/announcements', false);
    assert((await emp.evaluate(() => window.__accessSyncMarker)) === 'still-here', 'the employee page was reloaded instead of updating in place');
    await shot(emp, 'access-sync-01-employee-menu-updated');
    ok('HR switches Announcements off for Employee Workspace: the open employee menu loses it without a reload');

    // 3. The Super Workspace sees the change on Sync status, delivered, with the level and what it reached.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/settings/sync-status');
    await owner.getByTestId('sync-status').waitFor();
    const first = owner.getByTestId('sync-row').first();
    await first.waitFor();
    await owner.waitForFunction(() => document.querySelector('[data-testid="sync-row"]')?.getAttribute('data-status') === 'delivered', null, { timeout: 20000 });
    const text = await first.textContent();
    assert(/HR Workspace/.test(text), `the newest change is not shown as made at HR Workspace level: ${text}`);
    assert(/Delivered/.test(text), `the newest change is not delivered: ${text}`);
    assert(/people/.test(await first.getByTestId('sync-reached').textContent()), 'Sync status does not say how many people the change reached');
    await shot(owner, 'access-sync-02-sync-status');
    ok('Sync status shows the change: HR Workspace level, Delivered, and who it reached');

    // 4. HR switches it back on; the employee gets it back in place, and Sync status lists the new change by itself.
    const rowsBefore = await owner.getByTestId('sync-row').count();
    const firstBefore = await owner.getByTestId('sync-row').first().textContent();
    current = hr;
    await flip(hr, 'switch-announcements-employee', true);
    current = emp;
    await menuFollows(emp, '/announcements', true);
    assert((await emp.evaluate(() => window.__accessSyncMarker)) === 'still-here', 'the employee page was reloaded instead of updating in place');
    current = owner;
    await owner.waitForFunction(([n, t]) => {
      const rows = document.querySelectorAll('[data-testid="sync-row"]');
      return rows.length > n || (rows.length === n && rows[0]?.textContent !== t);
    }, [rowsBefore, firstBefore], { timeout: 20000 });
    ok('HR switches it back on: the employee menu and the Super Workspace Sync status both follow without a reload');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current && SHOTS) await current.screenshot({ path: path.join(SHOTS, 'access-sync-failure.png'), fullPage: true }).catch(() => undefined);
    throw e;
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
