/**
 * Page access hides switched-off pages everywhere (31 December 2026, Kunal: "if any page is disabled for permission then
 * the employee should not see that option completely"), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/page-access-flow.cjs      # E2E_SHOTS=<dir> also saves screenshots
 *
 * The Super Workspace leaves Neha (Employee Workspace) only Attendance, Leave, Announcements, Email signature and
 * Communication on her record's Page access card. Then, for Neha:
 * 1. The menu has none of the unticked pages (Payslips and My Payslips, Expenses, Appraisal, Goals, Reviews, My learning,
 *    My assets, Recognition, Surveys) and keeps the ticked ones.
 * 2. Home shows no card, reminder or link to them (no My learning card, no "Start learning").
 * 3. Search offers no shortcut to them (Claim an expense, Set a goal).
 * 4. Typing their address shows "... is switched off" with a way home, never a blank page.
 * Ticking everything again brings them back. Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');

const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;
const NEHA = 'operator2@demo.crew.local';
const ALL = ['attendance', 'leave', 'announcements', 'signature', 'communication', 'payslips', 'expenses', 'appraisal', 'learning', 'assets', 'recognition'];
const LIMITED = ['attendance', 'leave', 'announcements', 'signature', 'communication'];
const OFF = ['/payslips', '/salary/payslips', '/expenses', '/appraisal', '/goals', '/reviews', '/learning', '/assets/mine', '/recognition', '/surveys'];
const ON = ['/attendance', '/leave', '/announcements', '/settings/signature', '/helpdesk', '/salary'];

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const shot = async (p, name) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });

async function token(email) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
    const body = await r.json().catch(() => ({}));
    if (body.accessToken) return body.accessToken;
    if (r.status !== 429) throw new Error(`sign-in for ${email} failed ${r.status} ${JSON.stringify(body)}`);
    await new Promise((res) => setTimeout(res, 20000));
  }
  throw new Error(`sign-in for ${email} stayed rate limited`);
}

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)|403 \(Forbidden\)/.test(m.text()) && errs.push(m.text()));
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.waitForLoadState('networkidle');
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

const menu = (p) => p.$$eval('nav a', (as) => [...new Set(as.map((a) => (a.getAttribute('href') ?? '').split('?')[0]))]);
const mainLinks = (p) => p.$$eval('main a', (as) => [...new Set(as.map((a) => (a.getAttribute('href') ?? '').split('?')[0]))]);

(async () => {
  const owner = { authorization: `Bearer ${await token('owner@demo.crew.local')}`, 'content-type': 'application/json' };
  const list = await (await fetch(`${API}/employees?limit=50&q=${encodeURIComponent('operator2')}`, { headers: owner })).json();
  const neha = (list.items ?? list.data ?? list).find((e) => e.workEmail === NEHA);
  assert(neha, 'Neha is in the demo company');
  const setPages = async (pages) => {
    const r = await fetch(`${API}/employees/${neha.id}/page-access`, { method: 'PUT', headers: owner, body: JSON.stringify({ pages }) });
    assert(r.ok, `saving page access failed ${r.status} ${await r.text()}`);
  };
  const before = (await (await fetch(`${API}/employees/${neha.id}/page-access`, { headers: owner })).json()).pages ?? ALL;

  const b = await chromium.launch();
  try {
    await setPages(LIMITED);
    const p = await signIn(b, NEHA);
    // The welcome splash first, then Home.
    await p.getByTestId('attendance-hero').waitFor({ timeout: 30000 });
    await p.waitForLoadState('networkidle');

    // 1. Menu.
    const m = await menu(p);
    for (const h of OFF) assert(!m.includes(h), `menu still shows ${h}: ${m.join(' ')}`);
    for (const h of ON) assert(m.includes(h), `menu lost ${h}: ${m.join(' ')}`);
    ok('the menu shows only the ticked pages (My Payslips goes with Payslips)');

    // 2. Home.
    await p.waitForTimeout(1500);
    const links = await mainLinks(p);
    for (const h of OFF) assert(!links.includes(h), `Home still links to ${h}`);
    assert(!(await p.getByText('Start learning').count()) && !(await p.getByText('Continue learning').count()), 'Home still has a learning reminder');
    await shot(p, '01-home-limited');
    ok('Home has no card, reminder or link to an unticked page');

    // 3. Search shortcuts.
    await p.keyboard.press('Control+k');
    await p.waitForTimeout(800);
    const dialog = p.getByRole('dialog');
    if (await dialog.count()) {
      const text = await dialog.innerText();
      assert(!/Claim an expense|Set a goal/.test(text), `search still offers a switched-off page: ${text.slice(0, 300)}`);
      await p.keyboard.press('Escape');
      ok('search offers no shortcut to an unticked page');
    }

    // 4. Typed addresses.
    for (const h of OFF) {
      await p.goto(BASE + h);
      await p.waitForLoadState('networkidle');
      const main = (await p.locator('main').innerText()).trim();
      assert(main.length > 20, `${h} is blank`);
      assert(/switched off|not in your Employee Workspace/.test(main), `${h} does not say it is switched off: ${main.slice(0, 160)}`);
      assert(await p.locator('main a[href="/"]').count(), `${h} has no way back home`);
    }
    await shot(p, '02-payslips-switched-off');
    ok('typing an unticked page\'s address says it is switched off, with Go to Home');

    // Ticking everything again brings the pages back.
    await setPages(ALL);
    await p.goto(BASE + '/');
    await p.waitForLoadState('networkidle');
    const back = await menu(p);
    for (const h of ['/salary/payslips', '/expenses', '/learning', '/recognition']) assert(back.includes(h), `ticking again did not bring back ${h}`);
    ok('ticking the pages again brings them back');
    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    console.log('page access flow passed');
  } finally {
    await setPages(before).catch(() => {});
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
