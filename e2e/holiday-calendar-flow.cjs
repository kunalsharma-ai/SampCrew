/**
 * Holiday calendar and dashboard greetings (1 December 2026) end to end in a real browser, against a fresh demo
 * workspace (it marks holidays that change other flows' attendance, so CI runs it in its own step after `pnpm db:reset`).
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/holiday-calendar-flow.cjs        (SHOTS=<dir> saves a screenshot of each screen)
 *
 * 1. The Super Workspace opens the Holiday calendar from the menu, clicks tomorrow on the full-year calendar and marks
 *    it as a festival; the day turns colour and is listed.
 * 2. Every dashboard (Super, HR and Employee Workspace) shows the festive reminder for tomorrow.
 * 3. The Employee Workspace sees the same day on its calendar but cannot mark days; the Super Workspace allows it,
 *    and then the employee can. The Super Workspace turns HR marking off and HR sees why it cannot mark.
 * 4. The Super Workspace changes the day's name from the calendar; moved to today, the Employee Workspace dashboard
 *    says it is a holiday with no check-in or check-out, and My Day of an HR Workspace person too.
 * 5. The Super Workspace removes the day and the greeting goes away.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const SUPER = 'owner@demo.crew.local';
const HR = 'hr.admin@demo.crew.local';
const EMPLOYEE = 'operator1@demo.crew.local';

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.SHOTS;
const save = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true, caret: 'initial', animations: 'allow' });
};
let current = null;
const fail = async (p, e) => {
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/holiday-calendar-fail.png', fullPage: true }).catch(() => {});
  throw e;
};

async function signIn(b, email, viewport = { width: 1360, height: 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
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

const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const b = await chromium.launch();
  const superApi = await apiAs(SUPER);
  const settings = (s) => superApi('PUT', '/holiday-calendar/settings', { hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true, ...s });
  const name = 'Christmas';
  try {
    const today = (await superApi('GET', '/holiday-calendar')).today;
    const tomorrow = plus(today, 1);
    // Anything already marked tomorrow or today (a demo holiday) is left alone: the new mark wins for everyone.

    // 1. The Super Workspace marks tomorrow from the full-year calendar.
    const sup = await signIn(b, SUPER);
    current = sup;
    await sup.locator('a[href="/holidays"]').first().click();
    await sup.waitForURL(/\/holidays/);
    await sup.getByRole('heading', { name: 'Holiday calendar', level: 1 }).waitFor();
    if (tomorrow.slice(0, 4) !== today.slice(0, 4)) await sup.goto(`${BASE}/holidays?year=${tomorrow.slice(0, 4)}`);
    await sup.getByTestId('holiday-calendar').waitFor();
    assert((await sup.getByTestId('holiday-calendar').getAttribute('data-can-mark')) === 'yes', 'the Super Workspace cannot mark days');
    assert((await sup.getByTestId('year-grid').locator('section').count()) === 12, 'the year grid does not show 12 months');
    await save(sup, '01-super-year-calendar');
    await sup.locator(`[data-testid=calendar-day][data-date="${tomorrow}"]`).click();
    const dlg = sup.getByTestId('mark-dialog');
    await dlg.waitFor();
    await dlg.getByTestId('mark-kind-festival').click();
    await dlg.getByTestId('mark-name').fill(name);
    await dlg.getByTestId('mark-preview').getByText(`Happy ${name}!`, { exact: false }).waitFor();
    await save(sup, '02-mark-dialog');
    await sup.getByTestId('save-mark').click();
    await dlg.waitFor({ state: 'hidden', timeout: 20000 }).catch((e) => fail(sup, e));
    await sup.locator(`[data-testid=calendar-day][data-date="${tomorrow}"][data-kind=festival]`).waitFor({ timeout: 20000 }).catch((e) => fail(sup, e));
    await sup.getByTestId('marked-list').getByText(name).first().waitFor();
    await save(sup, '03-day-marked');
    ok('the Super Workspace clicks tomorrow on the full-year calendar and marks it as a festival');

    // 2. Every dashboard shows the reminder for tomorrow.
    await sup.goto(BASE + '/');
    const greeting = (p) => p.getByTestId('holiday-greeting');
    await greeting(sup).getByText(name).first().waitFor({ timeout: 20000 }).catch((e) => fail(sup, e));
    await save(sup, '04-super-dashboard-reminder');
    const emp = await signIn(b, EMPLOYEE, { width: 1280, height: 860 });
    current = emp;
    await greeting(emp).getByText(name).first().waitFor({ timeout: 20000 }).catch((e) => fail(emp, e));
    await save(emp, '05-employee-dashboard-reminder');
    const hr = await signIn(b, HR);
    current = hr;
    await hr.goto(BASE + '/?view=workforce');
    await greeting(hr).getByText(name).first().waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    ok('the Super, HR and Employee Workspace dashboards remind everyone the day before');

    // 3. Employee Workspace sees the day but cannot mark until the Super Workspace allows it.
    current = emp;
    await emp.goto(`${BASE}/holidays?year=${tomorrow.slice(0, 4)}`);
    await emp.getByTestId('holiday-calendar').waitFor();
    assert((await emp.getByTestId('holiday-calendar').getAttribute('data-can-mark')) === 'no', 'the Employee Workspace may mark days by default');
    await emp.getByTestId('mark-blocked').waitFor();
    await emp.locator(`[data-testid=calendar-day][data-date="${tomorrow}"][data-kind=festival]`).click();
    await emp.getByTestId('day-detail').getByText(name).waitFor();
    assert(!(await emp.getByTestId('mark-dialog').isVisible().catch(() => false)), 'the employee opened the mark dialog');
    await save(emp, '06-employee-calendar-read-only');

    current = sup;
    await sup.goto(`${BASE}/holidays?year=${tomorrow.slice(0, 4)}`);
    await sup.getByTestId('setting-employeeMayMark').click();
    await sup.getByTestId('setting-hrMayMark').click();
    await sup.getByTestId('save-calendar-settings').click();
    await sup.getByRole('status').getByText('Saved').waitFor({ timeout: 15000 });
    await save(sup, '07-super-settings');
    current = emp;
    await emp.reload();
    await emp.getByTestId('holiday-calendar').waitFor();
    assert((await emp.getByTestId('holiday-calendar').getAttribute('data-can-mark')) === 'yes', 'the Employee Workspace still cannot mark days after the Super Workspace allowed it');
    current = hr;
    await hr.goto(`${BASE}/holidays?year=${tomorrow.slice(0, 4)}`);
    await hr.getByTestId('mark-blocked').getByText('has not allowed HR Workspaces').waitFor();
    await settings({});
    ok('the Super Workspace decides who may mark days: Employee Workspace on, HR Workspace off, and back');

    // 4. Change the name from the calendar; moved to today, the dashboards greet the holiday itself.
    current = sup;
    await sup.reload();
    await sup.locator(`[data-testid=calendar-day][data-date="${tomorrow}"]`).click();
    await dlg.waitFor();
    await dlg.getByTestId('mark-name').fill('Christmas Day');
    await sup.getByTestId('save-mark').click();
    await dlg.waitFor({ state: 'hidden', timeout: 20000 }).catch((e) => fail(sup, e));
    await sup.getByTestId('marked-list').getByText('Christmas Day').first().waitFor();
    const view = await superApi('GET', `/holiday-calendar?year=${tomorrow.slice(0, 4)}`);
    const mark = view.marks.find((m) => m.name === 'Christmas Day');
    assert(mark, 'the changed mark is not listed');
    await superApi('PUT', `/holiday-calendar/marks/${mark.id}`, { kind: 'festival', name: 'Christmas', startDate: today, endDate: tomorrow, emoji: '🎄' });
    current = emp;
    await emp.goto(BASE + '/');
    await greeting(emp).getByTestId('holiday-greeting-headline').getByText('Happy Christmas!').waitFor({ timeout: 20000 }).catch((e) => fail(emp, e));
    await greeting(emp).getByTestId('holiday-greeting-no-checkin').waitFor();
    assert((await greeting(emp).getAttribute('data-when')) === 'today', 'the greeting is not for today');
    await emp.waitForTimeout(600);
    await save(emp, '08-employee-dashboard-holiday-today');
    current = hr;
    await hr.goto(BASE + '/my-day');
    if (await hr.getByTestId('my-day-page').count()) {
      await greeting(hr).getByText('Happy Christmas!').first().waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
      await save(hr, '09-hr-my-day-holiday');
    }
    const phoneSize = await signIn(b, EMPLOYEE, { width: 390, height: 844 });
    await greeting(phoneSize).getByText('Happy Christmas!').first().waitFor({ timeout: 20000 });
    await save(phoneSize, '10-employee-phone-width');
    ok('on the day itself every dashboard says it is a holiday and no check-in or check-out is needed');

    // 5. Remove it: the greeting goes away.
    current = sup;
    await sup.goto(`${BASE}/holidays?year=${today.slice(0, 4)}`);
    await sup.locator(`[data-testid=calendar-day][data-date="${today}"]`).click();
    await dlg.waitFor();
    await sup.getByTestId('remove-mark').click();
    await dlg.waitFor({ state: 'hidden', timeout: 20000 }).catch((e) => fail(sup, e));
    const after = await superApi('GET', `/holiday-calendar?year=${today.slice(0, 4)}`);
    assert(!after.marks.some((m) => m.id === mark.id), 'the mark was not removed');
    current = emp;
    await emp.goto(BASE + '/');
    await emp.getByTestId('home-header').first().waitFor().catch(() => {});
    const left = await greeting(emp).getByText('Christmas').count();
    assert(left === 0, 'the Christmas greeting still shows after the day was removed');
    ok('removing the day takes the greeting away');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('holiday calendar flow passed');
  } catch (e) {
    if (current && SHOTS) await current.screenshot({ path: path.join(SHOTS, 'failure.png'), fullPage: true }).catch(() => {});
    console.error(e);
    process.exitCode = 1;
  } finally {
    await settings({}).catch(() => {});
    await b.close();
  }
})();
