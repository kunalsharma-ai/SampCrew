/**
 * Core HR end-to-end flow in a real browser: hire, onboard, apply for leave, approve.
 *
 *   pnpm db:reset            # fresh demo workspace
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/hr-flow.cjs
 *
 * 1. The demo HR admin adds an employee reporting to the assembly supervisor and invites them to SampCrew.
 * 2. The new joiner accepts the invitation, sees their onboarding tasks and completes one.
 * 3. They apply for a day of casual leave, with a live preview of the days and balance.
 * 4. The supervisor approves it from the Approvals inbox.
 * 5. The joiner sees the approved request and a notification.
 * Also opens every new Core HR screen as HR and fails on any browser error.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { nextYearLeaveDay } = require('./leave-flow-day.cjs');
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errs.push(`${who} ${m.text()}`));
};

async function signIn(b, email, password = PASSWORD) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage();
  watch(p, email);
  await p.goto(BASE + '/login');
  await p.fill('input[name=email]', email);
  await p.fill('input[name=password]', password);
  await p.click('button[type=submit]');
  await p.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
  return p;
}

/** Next working day at least a week away, in the current year (so the leave balance applies). */
function leaveDay() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCFullYear() === new Date().getUTCFullYear()) return d.toISOString().slice(0, 10);
  // Late December: a working day near the end of this year instead (the next year has no balance yet). This flow takes
  // the second last one, so the flows that apply leave never pick the same day.
  const end = new Date(Date.UTC(new Date().getUTCFullYear(), 11, 31));
  for (let left = 1; ; end.setUTCDate(end.getUTCDate() - 1)) {
    if ([0, 6].includes(end.getUTCDay())) continue;
    if (left-- === 0) break;
  }
  // 31 December (or a weekend just before it): no working day is left this year, so take one next January.
  if (end.getTime() <= Date.now()) return nextYearLeaveDay(0);
  return end.toISOString().slice(0, 10);
}

(async () => {
  const b = await chromium.launch();
  const stamp = Date.now();
  const email = `riya.${stamp}@demo.crew.local`;

  // 1. HR hires and invites.
  const hr = await signIn(b, 'hr.admin@demo.crew.local');
  for (const path of ['/employees', '/approvals', '/leave', '/leave/manage', '/tasks', '/settings/leave', '/settings/onboarding']) {
    await hr.goto(BASE + path);
    if (hr.url().includes('/no-access') || hr.url().includes('/login')) throw new Error(`HR admin could not open ${path}`);
  }
  ok('HR admin opens every Core HR screen');
  await hr.goto(BASE + '/employees');
  await hr.click('text=Add employee');
  await hr.fill('dialog input[name=firstName]', 'Riya');
  await hr.fill('dialog input[name=lastName]', `Tester ${stamp % 10000}`);
  await hr.fill('dialog input[name=workEmail]', email);
  // Add Employee asks for the personal phone and personal email by default (1 December 2026).
  await hr.fill('dialog input[name=personalEmail]', `riya.${stamp}@gmail.example`);
  await hr.fill('dialog input[name=phone]', `+91 98111 ${String(stamp).slice(-5)}`);
  // The guided hire: personal details, employment, then department and reporting.
  const next = async (label) => { await hr.click(`dialog button:has-text("Next: ${label}")`); await hr.waitForSelector(`dialog h3:has-text("${label}")`); };
  await next('Employment');
  await next('Department & reporting');
  // The reporting manager is typed by name and linked to the person with that name.
  await hr.fill('dialog input[name=manager]', 'Sunita Patil');
  await hr.waitForSelector('dialog >> text=/Linked to Sunita Patil/');
  await hr.fill('dialog input[name=department]', 'Assembly Line');
  await hr.locator('dialog select[name=locationId]').selectOption({ label: 'Pune Plant' });
  await next('Compensation');
  await next('Documentation');
  await next('Attendance & access');
  if (!(await hr.isChecked('dialog input[name=loginMode][value=welcome]'))) throw new Error('the invitation is not the default');
  await next('Review');
  await hr.click('dialog button[type=submit]');
  const temp = (await hr.getByTestId('temporary-password').textContent({ timeout: 15000 }).catch(async (e) => { await hr.screenshot({ path: process.env.SHOT ?? '/tmp/hr-fail.png' }); throw e; })).trim();
  await hr.getByRole('button', { name: 'Done' }).click();
  ok('employee added and the welcome email with a temporary password queued');
  await hr.fill('input[name=q]', 'Riya');
  await hr.press('input[name=q]', 'Enter');
  // The row's link, not the "… was added" notice above the list, which has the same name in it.
  await hr.locator('a[href^="/employees/"]', { hasText: `Riya Tester ${stamp % 10000}` }).first().click();
  await hr.waitForURL(/\/employees\/[0-9a-f-]{36}/);
  const profileUrl = hr.url().split('?')[0];
  await hr.goto(profileUrl + '?tab=onboarding');
  await hr.waitForSelector('main >> text=Onboarding checklist');
  const taskCount = await hr.locator('li >> text=/HR|Manager|Employee|IT/').count();
  if (taskCount < 5) throw new Error(`expected an onboarding checklist, saw ${taskCount} tasks`);
  await hr.goto(profileUrl + '?tab=job');
  await hr.waitForSelector('text=Job history');
  await hr.waitForSelector('td >> text=Hire');
  ok(`profile shows the job record and ${taskCount} onboarding tasks`);

  // 2. The joiner accepts the invitation and completes an onboarding task.
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const joiner = await ctx.newPage();
  watch(joiner, 'joiner');
  // The joiner signs in with the work email and the temporary password, and chooses their own password first.
  await joiner.goto(BASE + '/login');
  await joiner.fill('input[name=email]', email);
  await joiner.fill('input[name=password]', temp);
  await joiner.click('button[type=submit]');
  await joiner.getByText('Choose your password').first().waitFor({ timeout: 15000 });
  await joiner.fill('input[name=newPassword]', 'Riya-Tester-2026!');
  await joiner.fill('input[name=confirmPassword]', 'Riya-Tester-2026!');
  await joiner.click('button[type=submit]');
  await joiner.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
  // The onboarding checklist has its own tab (a joiner may also have HR tasks, such as documents to upload, which open first).
  await joiner.goto(BASE + '/tasks?tab=onboarding');
  const first = joiner.locator('button[aria-label^="Mark"][aria-label$=" done"]').first();
  const label = await first.getAttribute('aria-label');
  await first.click();
  await joiner.locator(`button[aria-label='${label.replace(/'/g, "\\'")}']`).waitFor({ state: 'detached', timeout: 10000 });
  ok(`joiner signed in and completed "${label.replace(/^Mark "|" done$/g, '')}"`);

  // 3. Apply for leave with a live preview.
  const day = leaveDay();
  // Started from the day on the leave calendar.
  await joiner.goto(BASE + `/leave?month=${day.slice(0, 7)}`);
  await joiner.getByTestId('leave-calendar').locator(`button[data-date="${day}"]`).click();
  await joiner.waitForSelector('dialog[open]');
  if ((await joiner.inputValue('dialog input[name=startDate]')) !== day) throw new Error('the calendar day did not start the request on that day');
  const cl = await joiner.$eval('dialog select[name=leaveTypeId]', (s) => [...s.options].find((o) => o.text.startsWith('Casual Leave'))?.value);
  await joiner.selectOption('dialog select[name=leaveTypeId]', cl);
  await joiner.fill('dialog input[name=endDate]', day);
  await joiner.fill('dialog textarea[name=reason]', 'Browser test');
  await joiner.waitForSelector('dialog >> text=/1\\.00 working day/', { timeout: 10000 });
  await joiner.click('dialog >> text=Submit request');
  await joiner.waitForSelector('td >> text=Pending', { timeout: 10000 });
  // The page says who it went to, the request row too, and the calendar marks the day as waiting.
  await joiner.getByTestId('leave-sent').getByText(/waiting for approval from \S/).waitFor();
  await joiner.getByTestId('leave-waiting-on').first().waitFor();
  await joiner.getByTestId('leave-calendar').locator(`[data-date="${day}"] [data-day-text]`, { hasText: 'Casual Leave pending' }).waitFor({ state: 'attached' });
  ok(`leave requested for ${day} from the leave calendar with preview; told who approves it`);

  // 4. The supervisor approves it.
  const sup = await signIn(b, 'supervisor@demo.crew.local');
  await sup.goto(BASE + '/approvals');
  // The inbox itself; the page's notices strip above it repeats the same words.
  const inbox = sup.getByRole('region', { name: 'Requests' });
  const card = inbox.locator('div', { hasText: `Riya Tester ${stamp % 10000}: Casual Leave` }).last();
  await card.locator('button', { hasText: 'Approve' }).click();
  // The decision shows briefly, then the item leaves the inbox.
  await inbox.locator(`text=Riya Tester ${stamp % 10000}: Casual Leave`).waitFor({ state: 'detached', timeout: 10000 });
  ok('supervisor approved from the inbox');

  // 4b. After the reporting manager, the application goes to HR, who approves it on Leave management.
  await hr.goto(BASE + '/leave/manage?tab=approvals');
  await hr.getByTestId('leave-review-row').filter({ hasText: `Riya Tester ${stamp % 10000}` }).getByTestId('leave-approve').click();
  await hr.getByText(/application is approved/).waitFor({ timeout: 10000 });
  ok('HR approved it on Leave management');

  // 5. The joiner sees the result.
  await joiner.goto(BASE + '/leave');
  await joiner.waitForSelector('td >> text=Approved', { timeout: 10000 });
  const bell = await joiner.getAttribute('button[aria-label^="Notifications"]', 'aria-label');
  if (!/unread/.test(bell ?? '')) throw new Error(`expected an unread notification, bell says: ${bell}`);
  ok(`joiner sees the approved leave and the bell shows "${bell}"`);

  await b.close();
  if (errs.length) throw new Error('browser errors:\n' + errs.join('\n'));
  console.log('hr flow: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
