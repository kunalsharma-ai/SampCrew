/**
 * Work schedule & holiday management (issue #93) end to end in a real browser, against a fresh demo workspace (it
 * adds holidays and work from home days that change other flows' attendance and leave counts, so CI runs it in its
 * own step after `pnpm db:reset`).
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/work-schedule-flow.cjs        (SHOTS=<dir> saves a screenshot of each screen)
 *
 * 1. HR opens Work schedule & holidays from the menu and adds a company holiday for everyone (a Monday ahead).
 * 2. HR adds a weekly work from home day (every Friday) for one person, chosen by search.
 * 3. HR opens that person's month: the holiday and the WFH Fridays show in their colours with their labels.
 * 4. The employee sees the same days on their own Attendance calendar and the holiday on the leave calendar, and a
 *    leave request over the holiday week does not count the holiday.
 * 5. The employee cannot open the schedule page; HR changes the holiday's reason and then removes both entries, and
 *    the employee's calendar goes back to a working day.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const HR = 'hr.admin@demo.crew.local';
const EMPLOYEE = 'operator1@demo.crew.local';
const EMPLOYEE_NAME = 'Arjun Kulkarni';

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.SHOTS;
const save = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, caret: 'initial' });
};
const fail = async (p, e) => {
  const open = p.locator('dialog[open]');
  if (await open.count().catch(() => 0)) console.error(`open dialog: ${await open.first().innerText().catch(() => '')}`);
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/work-schedule-fail.png', fullPage: true }).catch(() => {});
  throw e;
};
const see = (p, text, timeout = 20000) => p.getByText(text).first().waitFor({ timeout }).catch((e) => fail(p, e));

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

const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Types a date into a DatePicker (the browser's own date entry). */
async function typeDate(input, date) {
  await input.fill(date);
}

(async () => {
  const b = await chromium.launch();
  const stamp = Date.now().toString().slice(-6);
  const hrApi = await apiAs(HR);
  const empApi = await apiAs(EMPLOYEE);
  // A Monday at least three weeks ahead, so leave can be asked for around it, whose Friday is in the same month (the
  // month views below show both).
  let holiday = plus(new Date().toISOString().slice(0, 10), 21);
  while (new Date(`${holiday}T00:00:00Z`).getUTCDay() !== 1 || plus(holiday, 4).slice(0, 7) !== holiday.slice(0, 7)) holiday = plus(holiday, 1);
  // A Monday at least three weeks ahead, so leave can be asked for around it. Its Friday must fall in
  // the same month (the month view shows one month) and not on a fixed public holiday such as 1 January.
  const FIXED_HOLIDAYS = ['01-01', '01-26', '05-01', '08-15', '10-02', '12-25'];
  let holiday = plus(new Date().toISOString().slice(0, 10), 21);
  while (
    new Date(`${holiday}T00:00:00Z`).getUTCDay() !== 1 ||
    plus(holiday, 4).slice(0, 7) !== holiday.slice(0, 7) ||
    [0, 1, 2, 3, 4].some((k) => FIXED_HOLIDAYS.includes(plus(holiday, k).slice(5)))
  ) holiday = plus(holiday, 1);
  const month = holiday.slice(0, 7);
  const friday = plus(holiday, 4);
  const reason = `Founders Day ${stamp}`;
  const wfhReason = `Remote Fridays ${stamp}`;
  const created = [];
  try {
    // 1. HR adds a company holiday for everyone.
    const hr = await signIn(b, HR);
    await hr.goto(BASE + '/attendance');
    await hr.getByRole('link', { name: 'Work schedule & holidays' }).first().click();
    await hr.waitForURL(/\/attendance\/schedule/);
    await see(hr, 'Schedule entries');
    await hr.getByTestId('add-schedule').click();
    const dlg = hr.getByTestId('schedule-dialog');
    await dlg.waitFor();
    await dlg.getByTestId('type-holiday').click();
    await dlg.getByTestId('holiday-kind').selectOption('company');
    await typeDate(dlg.getByTestId('schedule-start'), holiday);
    await typeDate(dlg.getByTestId('schedule-end'), holiday);
    await dlg.getByTestId('schedule-reason').fill(reason);
    await save(hr, '01-add-holiday');
    await hr.getByTestId('save-schedule').click();
    await hr.locator('tr[data-type=holiday]', { hasText: reason }).waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    ok('HR adds a company holiday for everyone from Work schedule & holidays');

    // 2. A weekly WFH day for one person, chosen by search.
    await hr.getByTestId('add-schedule').click();
    await dlg.waitFor();
    await dlg.getByTestId('type-wfh').click();
    await dlg.getByTestId('wfh-attendance').selectOption('check_in');
    await dlg.getByTestId('schedule-pattern').selectOption('weekly');
    await dlg.getByTestId('weekday-5').click();
    await typeDate(dlg.getByTestId('schedule-start'), holiday);
    await dlg.getByTestId('schedule-reason').fill(wfhReason);
    await dlg.getByTestId('applies-selected').check();
    await dlg.getByTestId('schedule-people-search').fill('Arjun');
    await dlg.getByTestId('schedule-person').filter({ hasText: EMPLOYEE_NAME }).first().click();
    await dlg.getByTestId('chosen-people').getByText(EMPLOYEE_NAME).waitFor();
    await save(hr, '02-add-wfh-for-one-person');
    await hr.getByTestId('save-schedule').click();
    const wfhRow = hr.locator('tr[data-type=wfh]', { hasText: wfhReason });
    await wfhRow.waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    if (!(await wfhRow.getByText(EMPLOYEE_NAME).count())) throw new Error('the WFH entry does not name the person');
    const entries = await hrApi('GET', '/attendance/schedules');
    for (const e of entries) if (e.reason === reason || e.reason === wfhReason) created.push(e.id);
    if (created.length !== 2) throw new Error(`expected both entries stored, got ${created.length}`);
    await hr.getByTestId('schedule-filter-holiday').click();
    await hr.waitForURL(/type=holiday/);
    if (await hr.locator('[data-type=wfh]').count()) throw new Error('the holiday filter still shows WFH entries');
    await hr.getByTestId('schedule-filter-all').click();
    await hr.waitForURL((u) => !u.searchParams.get('type'));
    ok('HR gives one person WFH every Friday and filters the list by type');

    // 3. HR opens that person's month.
    await hr.getByTestId('preview-month').fill(month);
    await hr.getByTestId('preview-search').fill('Arjun');
    await hr.getByTestId('preview-person').filter({ hasText: EMPLOYEE_NAME }).first().click();
    const preview = hr.getByTestId('schedule-preview');
    await preview.waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    await preview.locator(`[data-date="${holiday}"][data-kind=holiday]`).waitFor().catch((e) => fail(hr, e));
    await preview.locator(`[data-date="${friday}"][data-kind=wfh]`).waitFor().catch((e) => fail(hr, e));
    await save(hr, '03-person-month');
    ok("HR sees the person's month with the holiday and the WFH Friday in their colours");

    // 4. The employee sees the same days.
    const emp = await signIn(b, EMPLOYEE);
    await emp.goto(`${BASE}/attendance?month=${month}`);
    const mine = emp.locator('[data-testid=my-schedule-calendar]:visible');
    await mine.waitFor({ timeout: 20000 }).catch((e) => fail(emp, e));
    await mine.locator(`[data-date="${holiday}"][data-kind=holiday]`).waitFor().catch((e) => fail(emp, e));
    await mine.locator(`[data-date="${friday}"][data-kind=wfh]`).waitFor().catch((e) => fail(emp, e));
    if (!(await mine.locator(`[data-date="${holiday}"]`).getByText(reason).count())) throw new Error('the holiday has no label on the employee calendar');
    await save(emp, '04-employee-attendance-calendar');
    await emp.goto(`${BASE}/leave?month=${month}`);
    await emp.locator('[data-testid=leave-calendar]:visible').locator(`[data-date="${holiday}"]`).getByText(reason).first().waitFor({ timeout: 20000 }).catch((e) => fail(emp, e));
    await save(emp, '05-employee-leave-calendar');
    const types = await empApi('GET', '/leave/types');
    const cl = (Array.isArray(types) ? types : types.items ?? []).find((t) => t.code === 'CL');
    if (!cl) throw new Error('demo casual leave (CL) missing');
    const prev = await empApi('POST', '/leave/requests/preview', { leaveTypeId: cl.id, startDate: holiday, endDate: plus(holiday, 2) });
    if (Number(prev.days) !== 2) throw new Error(`leave from Monday (the holiday) to Wednesday counts ${prev.days} days, expected 2`);
    ok('the employee sees the same holiday and WFH days on Attendance and Leave, and leave skips the holiday');

    // 5. Only HR manages it; changing and removing.
    await emp.goto(BASE + '/attendance/schedule');
    // Kept out either way: the page says HR manages it, or (issue #102) that it is not in the Employee Workspace.
    await Promise.any([emp.getByText('managed by HR Workspace and the Super Workspace').first().waitFor({ timeout: 20000 }), emp.getByTestId('menu-closed').waitFor({ timeout: 20000 })]).catch((e) => fail(emp, e));
    // Either the page explains who manages it, or the page-access guard keeps it out of the Employee Workspace.
    await Promise.race([
      emp.getByText('managed by HR Workspace and the Super Workspace').first().waitFor({ timeout: 20000 }),
      emp.getByText('This page is not in your Employee Workspace').waitFor({ timeout: 20000 }),
    ]).catch((e) => fail(emp, e));
    if (await emp.getByTestId('add-schedule').count()) throw new Error('the employee can add schedule entries');
    await hr.goto(BASE + '/attendance/schedule');
    const holidayRow = hr.locator('[data-type=holiday]', { hasText: reason });
    await holidayRow.getByTestId('edit-schedule').click();
    await dlg.waitFor();
    await dlg.getByTestId('schedule-reason').fill(`${reason} (moved)`);
    await hr.getByTestId('save-schedule').click();
    await hr.locator('[data-type=holiday]', { hasText: `${reason} (moved)` }).waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    for (const r of [`${reason} (moved)`, wfhReason]) {
      await hr.locator('tr[data-type]', { hasText: r }).getByTestId('edit-schedule').click();
      await dlg.waitFor();
      await hr.getByTestId('remove-schedule').click();
      await hr.locator('tr[data-type]', { hasText: r }).waitFor({ state: 'detached', timeout: 20000 }).catch((e) => fail(hr, e));
    }
    created.length = 0;
    await emp.goto(`${BASE}/attendance?month=${month}`);
    await emp.locator('[data-testid=my-schedule-calendar]:visible').locator(`[data-date="${holiday}"]`).waitFor({ timeout: 20000 }).catch((e) => fail(emp, e));
    const kind = await emp.locator('[data-testid=my-schedule-calendar]:visible').locator(`[data-date="${holiday}"]`).getAttribute('data-kind');
    if (kind === 'holiday') throw new Error('the removed holiday is still on the employee calendar');
    ok('the employee cannot manage the schedule; HR changes and removes entries and the calendar follows');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('work schedule flow passed');
  } finally {
    // Entries left by a failed run are retired directly (deleting through the API needs the password dialog).
    if (created.length) {
      const client = await MongoClient.connect(MONGODB_URL);
      await client.db().collection('work_schedule_rules').updateMany({ _id: { $in: created } }, { $set: { removed_at: new Date() } });
      await client.close();
    }
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
