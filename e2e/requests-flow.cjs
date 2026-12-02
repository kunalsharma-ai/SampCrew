/**
 * Kunal's six mandatory scenarios for Requests, leave, approvals, My Day and the chat, end to end in the Web Portal on
 * the demo company (28 November 2026 spec).
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/requests-flow.cjs         # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. Leave: Neha (Employee Workspace) opens Apply for leave for tomorrow. Her details are filled in; she picks the type,
 *    date and reason and submits. It gets a Leave Request ID, shows in her manager's (Sunita) and her HR's (Priya)
 *    My Approvals, both are notified; nothing is booked until both approve, then the leave is approved.
 * 2. Multiple approvers: one work from home request to two approvers and two CC participants. Each approver gets the
 *    same request once, each CC participant one notice, CC cannot decide, and there is one request only.
 * 3. Rejection: Priya cannot reject without a reason; Neha is notified, reads it, and the status is the same in My
 *    Requests and in every approver's list.
 * 4. Cross-workspace: Neha sends a request to the Super Workspace (Aarav) and an HR Workspace user (Priya); each
 *    decides on their own and sees the other's decision.
 * 5. My Day: Priya clicks My Day and sees only her own attendance, requests, leave and activity.
 * 6. Chat: Neha messages Priya from the corner chat; Priya gets a notice and opens the conversation without leaving
 *    the page she is on (online status, read ticks, minimize and maximize).
 * Plus the main menu and the Settings groups from the spec, and the forms at phone width. Fails on any browser error.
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

/** The next weekday after today (tomorrow, or Monday from a Friday), as YYYY-MM-DD. */
// The demo's fixed India holidays (packages/db/scripts/demo.ts): leave on them is refused as a holiday.
const DEMO_HOLIDAYS = ['01-26', '08-15', '10-02'];
function nextWeekday(after = 1) {
  const d = new Date(Date.now() + after * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6 || DEMO_HOLIDAYS.includes(d.toISOString().slice(5, 10))) d.setUTCDate(d.getUTCDate() + 1);
  // Fixed-date public holidays in the demo company's calendar (Republic Day, Labour Day, Independence Day, Gandhi
  // Jayanti, Christmas, New Year) are skipped too: leave on them is refused as "weekly offs or holidays".
  const fixed = new Set(['01-01', '01-26', '05-01', '08-15', '10-02', '12-25']);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6 || fixed.has(d.toISOString().slice(5, 10))) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Pick a role for a person in the people picker, finding them in the directory search first if needed. */
async function role(p, name, label) {
  const btn = p.getByRole('button', { name: `${label}: ${name}`, exact: true }).first();
  if (!(await btn.isVisible().catch(() => false))) {
    await p.getByTestId('people-search').fill(name.split(' ')[0]);
    await btn.waitFor();
  }
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
}

/** A request from the Create Request form: type, dates, reason; approvers and CC as given (the defaults otherwise). */
async function raise(p, { kind, start, end, reason, primary, additional = [], cc = [], dropDefaultsExcept }) {
  await p.goto(BASE + '/requests/new');
  await p.getByTestId(`pick-${kind}`).click();
  await p.getByLabel(/^(Start date|Date)\b/).first().fill(start);
  if (end) await p.getByLabel(/^End date/).fill(end);
  await p.getByLabel(/^Reason/).fill(reason);
  // Each type's own fields (30 November 2026): WFH asks where the person works from.
  if (kind === 'wfh') await p.getByTestId('work-location').fill('Home, Pune');
  await p.getByTestId('picked-approvers').waitFor();
  if (primary) await role(p, primary, 'Primary approver');
  for (const a of additional) await role(p, a, 'Additional approver');
  for (const c of cc) await role(p, c, 'CC (told, does not approve)');
  if (dropDefaultsExcept) {
    for (const n of ['Sunita Patil', 'Priya Nair']) {
      if (dropDefaultsExcept.includes(n)) continue;
      const on = p.getByRole('button', { name: `Additional approver: ${n}`, exact: true }).first();
      if ((await on.count()) && (await on.getAttribute('aria-pressed')) === 'true') await on.click();
    }
  }
  await p.getByTestId('send-request').click();
  await p.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
  return p.url().split('/requests/')[1].split('?')[0];
}

/** An approver decides from the request page: the confirmation dialog, a comment (required to reject or ask changes). */
async function decide(p, id, decision, comment) {
  await p.goto(`${BASE}/requests/${id}`);
  await p.getByTestId(`${decision === 'changes' ? 'changes' : decision}-request`).click();
  if (comment) await p.getByTestId('decision-comment').fill(comment);
  await p.getByTestId(`confirm-${decision}`).click();
  await p.getByTestId('decision-comment').waitFor({ state: 'detached' });
}

const statusOf = async (p, id) => {
  await p.goto(`${BASE}/requests/${id}`);
  return (await p.getByTestId('request-status').first().textContent()).trim();
};

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current = null;
  try {
    const member = async (email) => {
      const u = await db.collection('users').findOne({ email });
      return (await db.collection('memberships').findOne({ user_id: u._id }))._id;
    };
    const ids = {
      neha: await member('operator2@demo.crew.local'), sunita: await member('supervisor@demo.crew.local'), priya: await member('hr.admin@demo.crew.local'),
      aarav: await member('owner@demo.crew.local'), farhan: await member('qa.lead@demo.crew.local'), arjun: await member('operator1@demo.crew.local'),
    };
    const notices = (who, filter = {}) => db.collection('notifications').find({ membership_id: ids[who], ...filter }).toArray();
    const row = async (id) => {
      for (let i = 0; i < 20; i++) {
        const r = await db.collection('staff_requests').findOne({ _id: id });
        if (r?.approval_request_id) return r;
        await new Promise((res) => setTimeout(res, 250));
      }
      throw new Error(`request ${id} has no approval`);
    };
    // My Approvals is one list (1 December 2026): a request waiting for the person is marked data-waiting, a decided
    // one carries its status.
    const inApprovals = async (p, id, view = 'pending') => {
      // Before the one list, the page filtered by ?view= and rows carried neither mark; both pages are accepted.
      await p.goto(`${BASE}/requests/approvals?view=${view}`);
      await p.locator('h1').filter({ hasText: 'My Approvals' }).first().waitFor();
      const mark = view === 'pending' ? ':not([data-waiting="0"])' : `:is([data-status="${view}"], :not([data-status]))`;
      return p.locator(`[data-testid=approval-row][data-request-id="${id}"]${mark}:visible`).first();
    };

    // The main menu from the spec, and the Settings groups.
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    const nav = priya.getByRole('navigation', { name: 'Main' });
    for (const label of ['Dashboard', 'Attendance', 'Requests', 'Leave Management', 'My Approvals', 'Employees', 'Reports', 'SampCrew Chat', 'Settings']) {
      assert((await nav.getByText(label, { exact: true }).count()) > 0, `the main menu has no ${label}`);
    }
    assert((await nav.getByText('My Day', { exact: true }).count()) === 0, 'My Day is in the menu');
    assert((await nav.getByText('My Requests', { exact: true }).count()) === 0, 'My Requests is still a separate menu item (it is part of Requests)');
    await shot(priya, 'menu-main');
    await priya.goto(BASE + '/settings');
    for (const k of ['organization', 'employee', 'attendance_leave', 'requests', 'access', 'communication']) await priya.getByTestId(`settings-category-${k}`).waitFor();
    await priya.getByTestId('settings-category-requests').getByText('Requests & approvals').waitFor();
    await shot(priya, 'settings-groups', true);
    ok('the main menu and the Settings groups match the spec');

    // Scenario 1: leave for tomorrow.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    const tomorrow = nextWeekday();
    await neha.goto(BASE + '/leave/apply');
    const details = neha.getByTestId('requester-details');
    await details.waitFor();
    for (const v of ['Neha Deshmukh', 'Machine Operator', 'Sunita Patil', 'Employee Workspace']) await details.getByText(v).first().waitFor();
    assert(!(await details.locator('dd').first().textContent()).includes('—'), 'the employee code is not filled in');
    const cl = await neha.$eval('[data-testid=leave-type]', (s) => [...s.options].find((o) => o.text.startsWith('Casual Leave'))?.value ?? s.options[0].value);
    await neha.selectOption('[data-testid=leave-type]', cl);
    await neha.getByLabel(/^Start date/).fill(tomorrow);
    await neha.getByLabel(/^End date/).fill(tomorrow);
    await neha.getByLabel(/^Reason/).fill('Family function out of town');
    await neha.getByTestId('picked-approvers').getByText('Sunita Patil').waitFor();
    await neha.getByTestId('picked-approvers').getByText('Priya Nair').waitFor();
    await shot(neha, 'leave-apply', true);
    await neha.getByTestId('apply-leave').click();
    await neha.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
    const leaveId = neha.url().split('/requests/')[1].split('?')[0];
    const refs = [(await neha.getByTestId('request-ref').first().textContent()).trim()];
    assert(/^LV-/.test(refs[0]), `the leave has no Leave Request ID (${refs[0]})`);
    await shot(neha, 'leave-sent');
    const lr = await row(leaveId);
    let leave = await db.collection('leave_requests').findOne({ _id: lr.leave_request_id });
    assert(leave && leave.status === 'pending', `the leave should wait for approval, it is ${leave?.status}`);
    for (const who of ['sunita', 'priya']) {
      const n = await notices(who, { kind: 'approval.requested', link: { $regex: lr.approval_request_id } });
      assert(n.length === 1, `${who} got ${n.length} notices for the leave`);
    }
    const sunita = await signIn(b, 'supervisor@demo.crew.local');
    current = sunita;
    const sRow = await inApprovals(sunita, leaveId);
    await sRow.waitFor();
    await shot(sunita, 'my-approvals');
    current = priya;
    await (await inApprovals(priya, leaveId)).waitFor();
    current = neha;
    // One Requests page: raise from it and track the request there, with its approvers and activity.
    await neha.goto(BASE + '/requests');
    await neha.getByTestId('raise-request').waitFor();
    const mine = neha.locator(`[data-testid=my-requests] [data-testid=request-card][data-request-id="${leaveId}"]`);
    await mine.getByText('Pending').first().waitFor();
    await mine.getByTestId('request-activity').locator('summary').click();
    await mine.getByTestId('activity-submitted').waitFor();
    await mine.getByTestId('request-activity').getByText('Sunita', { exact: false }).first().waitFor();
    await shot(neha, 'requests-one-page', true);
    // The old My Requests address opens Requests, with its filter.
    await neha.goto(BASE + '/requests/mine?status=pending');
    await neha.waitForURL((u) => u.pathname === '/requests' && u.searchParams.get('status') === 'pending');
    await neha.locator(`[data-testid=my-requests] [data-request-id="${leaveId}"]`).waitFor();
    // The manager approves from the row (confirmation, optional comment); still waiting for HR, nothing booked.
    current = sunita;
    await sRow.getByTestId('row-approve').click();
    await sunita.getByTestId('decision-comment').fill('Enjoy the function.');
    await sunita.getByTestId('confirm-approve').click();
    await sunita.getByTestId('decision-comment').waitFor({ state: 'detached' });
    leave = await db.collection('leave_requests').findOne({ _id: lr.leave_request_id });
    assert(leave.status === 'pending', 'the leave was booked after one of two approvals');
    current = priya;
    await decide(priya, leaveId, 'approve');
    current = neha;
    assert((await statusOf(neha, leaveId)) === 'Approved', 'the leave is not approved after both approvals');
    await neha.getByTestId('approver-comment').getByText('Enjoy the function.').first().waitFor();
    await shot(neha, 'leave-approved', true);
    leave = await db.collection('leave_requests').findOne({ _id: lr.leave_request_id });
    assert(leave.status === 'approved', `the leave is ${leave.status} after both approvals`);
    const done = await notices('neha', { kind: 'request.approved', link: `/requests/${leaveId}` });
    assert(done.length === 1 && /balance and attendance/.test(done[0].body ?? ''), 'Neha was not told the leave was approved and booked');
    ok(`scenario 1: leave for ${tomorrow} reached Sunita and Priya, was booked only after both approved`);

    // Scenario 2: two approvers, two CC participants, one request.
    current = neha;
    const wfhStart = nextWeekday(20);
    const wfhEnd = nextWeekday(22);
    const wfhId = await raise(neha, { kind: 'wfh', start: wfhStart, end: wfhEnd, reason: 'Internet engineer visiting home to install the new line', cc: ['Farhan Qureshi', 'Arjun Kulkarni'] });
    await neha.getByTestId('request-cc').getByText('Farhan Qureshi').waitFor();
    refs.push((await neha.getByTestId('request-ref').first().textContent()).trim());
    await shot(neha, 'request-sent', true);
    const wr = await row(wfhId);
    assert((await db.collection('staff_requests').countDocuments({ requester_membership_id: ids.neha, kind: 'wfh', start_date: wfhStart })) === 1, 'the request was duplicated');
    for (const who of ['sunita', 'priya']) assert((await notices(who, { kind: 'approval.requested', link: { $regex: wr.approval_request_id } })).length === 1, `${who} did not get the request once`);
    for (const who of ['farhan', 'arjun']) {
      const n = await notices(who, { link: `/requests/${wfhId}` });
      assert(n.length === 1 && /CC/.test(n[0].title), `${who} (CC) got ${n.length} notices`);
    }
    const farhan = current = await signIn(b, 'qa.lead@demo.crew.local');
    await farhan.goto(`${BASE}/requests/${wfhId}`);
    await farhan.getByTestId('request-ref').first().waitFor();
    assert((await farhan.getByTestId('approve-request').count()) === 0, 'a CC participant can decide');
    ok('scenario 2: one request reached both approvers once and both CC participants once; CC cannot decide');

    // Scenario 3: rejection needs a reason.
    current = priya;
    await priya.goto(`${BASE}/requests/${wfhId}`);
    await priya.getByTestId('reject-request').click();
    assert(await priya.getByTestId('confirm-reject').isDisabled(), 'reject is possible without a reason');
    await priya.getByTestId('decision-comment').fill('Month-end audit that week, please pick other days.');
    await shot(priya, 'reject-dialog');
    await priya.getByTestId('confirm-reject').click();
    await priya.getByTestId('decision-comment').waitFor({ state: 'detached' });
    current = neha;
    assert((await statusOf(neha, wfhId)) === 'Rejected', 'the request is not rejected');
    await neha.getByTestId('approver-comment').getByText(/Month-end audit/).first().waitFor();
    const rej = await notices('neha', { kind: 'request.rejected', link: `/requests/${wfhId}` });
    assert(rej.length === 1 && /Month-end audit/.test(rej[0].body ?? ''), 'Neha was not told the reason');
    await neha.goto(BASE + '/requests?status=rejected');
    const rejCard = neha.locator(`[data-testid=my-requests] [data-request-id="${wfhId}"]`);
    await rejCard.getByText('Rejected').first().waitFor();
    // The reason is in the request's activity on the Requests page.
    await rejCard.getByTestId('request-activity').locator('summary').click();
    await rejCard.getByTestId('activity-rejected').getByText(/Month-end audit/).waitFor();
    // Filter by type: a work from home request shows, leave does not.
    await neha.getByTestId('request-kind-filter').selectOption('wfh');
    await neha.waitForURL((u) => u.searchParams.get('kind') === 'wfh' && u.searchParams.get('status') === 'rejected');
    await neha.locator(`[data-testid=my-requests] [data-request-id="${wfhId}"]`).waitFor();
    assert((await neha.locator(`[data-testid=my-requests] [data-request-id="${leaveId}"]`).count()) === 0, 'the type filter kept a leave request');
    current = sunita;
    await (await inApprovals(sunita, wfhId, 'rejected')).waitFor();
    assert((await (await inApprovals(sunita, wfhId, 'pending')).count()) === 0, 'the rejected request still waits for Sunita');
    ok('scenario 3: the reason was required, Neha was notified and read it, and the status is Rejected everywhere');

    // Scenario 4: an Employee Workspace member to the Super Workspace and an HR Workspace user.
    current = neha;
    const crossId = await raise(neha, { kind: 'wfh', start: nextWeekday(30), reason: 'Waiting at home for the gas connection', primary: 'Aarav Mehta', additional: ['Priya Nair'], dropDefaultsExcept: ['Priya Nair'] });
    refs.push((await neha.getByTestId('request-ref').first().textContent()).trim());
    const cr = await row(crossId);
    assert(cr.approver_membership_ids.includes(ids.aarav) && cr.approver_membership_ids.includes(ids.priya) && !cr.approver_membership_ids.includes(ids.sunita), 'the approvers are not Aarav and Priya');
    const aarav = current = await signIn(b, 'owner@demo.crew.local');
    await (await inApprovals(aarav, crossId)).waitFor();
    await decide(aarav, crossId, 'approve', 'Fine by me.');
    current = priya;
    await priya.goto(`${BASE}/requests/${crossId}`);
    await priya.getByTestId('request-approvers').getByText(/Approved/).first().waitFor();
    await priya.getByTestId('approver-comment').getByText('Fine by me.').first().waitFor();
    await decide(priya, crossId, 'approve');
    current = aarav;
    assert((await statusOf(aarav, crossId)) === 'Approved', 'the Super Workspace does not see the request approved');
    current = neha;
    assert((await statusOf(neha, crossId)) === 'Approved', 'Neha does not see the request approved');
    ok('scenario 4: the Super Workspace and an HR Workspace user each decided, and both see the same status');

    // Scenario 5: My Day, only for the HR and Super Workspaces, switched in the header.
    current = priya;
    await priya.goto(BASE + '/');
    const switcher = priya.getByTestId('workspace-switcher');
    await switcher.waitFor();
    const modesOf = async (p) => p.getByTestId('workspace-switcher').locator('[role=radio]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace('workspace-mode-', '')));
    assert(JSON.stringify(await modesOf(priya)) === JSON.stringify(['hr-myday', 'hr']), `the HR switcher offers ${await modesOf(priya)}`);
    assert((await switcher.getByTestId('workspace-mode-hr').getAttribute('aria-checked')) === 'true', 'HR Workspace is not the current mode');
    await shot(priya, 'switcher-hr');
    await switcher.getByTestId('workspace-mode-hr-myday').click();
    await priya.waitForURL(/\/my-day$/);
    const myDay = priya.getByTestId('my-day-page');
    await myDay.waitFor();
    await priya.getByTestId('my-day-banner').getByText(/HR Workspace/).first().waitFor();
    assert((await switcher.getByTestId('workspace-mode-hr-myday').getAttribute('aria-checked')) === 'true', 'HR My Day is not highlighted');
    assert(await priya.evaluate(() => document.documentElement.dataset.view === 'myday' && document.documentElement.dataset.level === 'employee'), 'My Day does not wear the personal design');
    assert((await myDay.getAttribute('data-context')) === 'hr', 'My Day lost the HR Workspace context');
    await priya.getByRole('heading', { name: /^My Day, Priya/ }).waitFor();
    const own = await priya.getByTestId('my-day-requests').textContent();
    for (const ref of refs) assert(!own.includes(ref), `My Day lists someone else's request ${ref}`);
    for (const t of ['attendance-dashboard', 'overview-attendance', 'approvals-table']) assert((await priya.getByTestId(t).count()) === 0, `My Day shows ${t}`);
    assert((await priya.locator('nav[aria-label="Main"] a[href="/employees"]').count()) === 0, 'My Day still lists Employees in the menu');
    // Issue #102 (myDayNav): in My Day the Dashboard entry is named My Day and opens the person's own day.
    for (const a of await nav.locator('a').filter({ hasText: /^\s*My Day\s*$/ }).all()) assert((await a.getAttribute('href')) === '/my-day', 'the My Day menu entry does not open /my-day');
    // In My Day the first menu link (Home, which opens /my-day) is called "My Day" (Workspace redesign); no other menu entry may be.
    assert((await nav.locator('a:not([href="/"]):not([href="/my-day"]), button').getByText('My Day', { exact: true }).count()) === 0, 'My Day is named in the menu as another page');
    // The Dashboard opens My Day while in it; nothing reloads into the organization view.
    await priya.goto(BASE + '/');
    await priya.waitForURL(/\/my-day$/);
    await shot(priya, 'my-day', true);
    // Back to the HR Workspace: its dashboard, the same access as before.
    await priya.getByTestId('my-day-return').click();
    await priya.waitForURL((u) => u.pathname === '/');
    await priya.getByTestId('my-day-banner').waitFor({ state: 'detached' });
    assert((await switcher.getByTestId('workspace-mode-hr').getAttribute('aria-checked')) === 'true', 'HR Workspace is not highlighted after returning');
    await priya.locator('nav[aria-label="Main"] a[href="/employees"]').first().waitFor({ state: 'attached' });
    await priya.goto(BASE + '/my-day');
    await priya.waitForURL((u) => u.pathname === '/');
    ok('scenario 5: HR switched to HR My Day in the header (own data only, not in the menu) and back to the HR Workspace dashboard with the same access');

    // The Super Workspace switches between Organization and Workspaces (30 November 2026); it has no My Day.
    const aaravP = current = aarav;
    await aaravP.goto(BASE + '/');
    const supModes = await modesOf(aaravP);
    assert(supModes[0] === 'super' && supModes[1] === 'super-workspaces' && !supModes.includes('super-myday'), `the Super Workspace switcher offers ${supModes}`);
    await aaravP.getByTestId('workspace-mode-super-workspaces').click();
    await aaravP.waitForURL((u) => u.pathname === '/workspaces');
    await aaravP.getByTestId('workspaces-overview').waitFor();
    assert((await aaravP.getByTestId('workspace-mode-super-workspaces').getAttribute('aria-checked')) === 'true', 'Workspaces is not highlighted');
    // Every Workspaces tab renders (the server pages once called a helper from the client module and failed).
    for (const tab of ['/workspaces/hr', '/workspaces/employees', '/workspaces/basics', '/workspaces/fields']) {
      await aaravP.goto(BASE + tab);
      await aaravP.getByTestId('workspaces-tabs').waitFor();
    }
    // An HR Workspace's own page too, when the workspace has one (a fresh demo workspace has none yet).
    await aaravP.goto(BASE + '/workspaces/hr');
    await aaravP.getByTestId('workspaces-tabs').waitFor();
    const hrCard = aaravP.locator('main a[data-testid^="hr-card-"]').first();
    if (await hrCard.count()) {
      await hrCard.click();
      await aaravP.waitForURL(/\/workspaces\/hr\/[0-9a-f-]{36}/);
      await aaravP.getByTestId('workspaces-tabs').waitFor();
    }
    await aaravP.getByTestId('workspace-mode-super').click();
    await aaravP.waitForURL((u) => u.pathname === '/');
    assert(await aaravP.evaluate(() => document.documentElement.dataset.level === 'super'), 'the Super Workspace design did not come back');
    await shot(aaravP, 'switcher-super');
    // An Employee Workspace has no My Day and no switcher.
    current = neha;
    await neha.goto(BASE + '/');
    assert((await neha.getByTestId('workspace-switcher').count()) === 0, 'the Employee Workspace has a workspace switcher');
    await neha.goto(BASE + '/my-day');
    await neha.waitForURL((u) => u.pathname === '/');
    ok('the Super Workspace switched to Workspaces and back to Organization; the Employee Workspace has no My Day');

    // Scenario 6: the corner chat.
    current = neha;
    await neha.goto(BASE + '/requests');
    await neha.getByTestId('chat-launcher').click();
    await neha.getByTestId('chat-panel').waitFor();
    await neha.getByTestId('chat-new').click();
    await neha.getByLabel('Find a person').fill('HR');
    await neha.getByTestId('chat-people').getByText('Priya Nair').first().waitFor();
    // Priya has SampCrew open, so she shows online.
    await neha.getByTestId('chat-person').filter({ hasText: 'Priya Nair' }).first().getByTestId('presence-online').waitFor({ timeout: 30000 });
    await neha.getByTestId('chat-person').filter({ hasText: 'Priya Nair' }).first().click();
    await neha.getByLabel('Write a message').fill('Hi Priya, thank you for approving my leave!');
    await neha.getByTestId('chat-send').click();
    await neha.getByTestId('chat-messages').getByText('thank you for approving my leave').waitFor();
    await neha.getByTestId('chat-messages').getByTestId('delivery-sent').or(neha.getByTestId('chat-messages').getByTestId('delivery-delivered')).first().waitFor();
    await shot(neha, 'chat-widget');
    current = priya;
    await priya.goto(BASE + '/leave');
    const before = priya.url();
    await Promise.race([priya.getByTestId('chat-unread').waitFor({ timeout: 20000 }), priya.getByTestId('chat-toast').waitFor({ timeout: 20000 })]);
    assert((await db.collection('notifications').countDocuments({ membership_id: ids.priya, kind: { $regex: '^chat\\.' } })) >= 1, 'Priya got no chat notification');
    await priya.getByTestId('chat-launcher').click();
    await priya.getByTestId('chat-filter-unread').click();
    await priya.getByTestId('chat-conversations').getByText('Neha Deshmukh').first().click();
    await priya.getByTestId('chat-messages').getByText('thank you for approving my leave').waitFor();
    assert(priya.url() === before, 'opening the conversation left the page');
    await priya.getByTestId('chat-maximize').click();
    assert((await priya.getByTestId('chat-panel').getAttribute('data-size')) === 'max', 'the chat did not maximize');
    await shot(priya, 'chat-maximized');
    await priya.getByLabel('Write a message').fill('You are welcome, Neha.');
    await priya.getByTestId('chat-send').click();
    await priya.getByTestId('chat-minimize').click();
    await priya.getByTestId('chat-restore').waitFor();
    await shot(priya, 'chat-minimized');
    current = neha;
    await neha.getByTestId('chat-messages').getByText('You are welcome, Neha.').waitFor({ timeout: 20000 });
    await neha.getByTestId('chat-messages').getByTestId('delivery-read').first().waitFor({ timeout: 20000 });
    await neha.goto(BASE + '/communication/chat');
    assert((await neha.getByTestId('chat-launcher').count()) === 0, 'the chat button sits on the chat page');
    ok('scenario 6: Neha messaged Priya; Priya was notified and replied from the corner without leaving the page; read ticks, online, minimize and maximize work');

    // Phone width: the forms and the chat stay on screen.
    const phone = current = await signIn(b, 'operator2@demo.crew.local', { width: 390, height: 844 });
    for (const path of ['/requests/new', '/leave/apply', '/requests']) {
      await phone.goto(BASE + path);
      await phone.waitForLoadState('networkidle');
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 1, `${path} scrolls sideways on a phone (${overflow}px)`);
    }
    await shot(phone, 'leave-apply-phone', true);
    await phone.goto(BASE + '/requests');
    await phone.getByTestId('my-requests').waitFor();
    await shot(phone, 'requests-phone', true);
    // The switcher on a phone: icons, the chosen option named, nothing off screen.
    const hrPhone = current = await signIn(b, 'hr.admin@demo.crew.local', { width: 390, height: 844 });
    await hrPhone.getByTestId('workspace-switcher').waitFor();
    await hrPhone.getByTestId('workspace-mode-hr-myday').click();
    await hrPhone.waitForURL(/\/my-day$/);
    await hrPhone.getByTestId('my-day-banner').waitFor();
    await hrPhone.getByTestId('my-day-page').waitFor();
    await hrPhone.waitForLoadState('networkidle');
    const phoneOverflow = await hrPhone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(phoneOverflow <= 1, `My Day scrolls sideways on a phone (${phoneOverflow}px)`);
    await shot(hrPhone, 'my-day-phone');
    await hrPhone.getByTestId('my-day-return').click();
    await hrPhone.waitForURL((u) => u.pathname === '/');
    ok('the request and leave forms fit a phone');

    // The Request Center: a card for each category, in three sections, at every level; each card opens its own form.
    current = neha;
    await neha.goto(BASE + '/requests');
    await neha.getByTestId('request-center').waitFor();
    const sections = { attendance: ['wfh', 'early_leave', 'late_coming', 'comp_off', 'attendance_regularization'], leave: ['leave-cl', 'leave-pl', 'leave-sl', 'leave-eml', 'leave-half-day', 'leave-lwp', 'leave-ml', 'leave-ptl', 'leave-other'], general: ['other'] };
    for (const [sec, keys] of Object.entries(sections)) {
      const box = neha.getByTestId(`center-section-${sec}`);
      await box.waitFor();
      for (const k of keys) await box.getByTestId(`center-card-${k}`).waitFor();
    }
    // Each leave type card shows the person's balance.
    assert(/days? left/.test(await neha.getByTestId('center-card-leave-cl').getByTestId('card-chip').textContent()), 'the Casual Leave card shows no balance');
    await shot(neha, 'request-center', true);
    const sunitaPending = async (id) => (await inApprovals(sunita, id)).waitFor();
    const fromCard = async (key, fill) => {
      await neha.goto(BASE + '/requests');
      await neha.getByTestId(`center-card-${key}`).click();
      await neha.waitForURL((u) => u.pathname === '/requests/new' && u.searchParams.get('kind') === key);
      await neha.getByTestId('chosen-type').waitFor();
      assert((await neha.getByTestId(`pick-${key}`).count()) === 0, `the ${key} form still lists every request type`);
      await fill();
      await neha.getByLabel(/^Reason/).fill(`Request Center test for ${key.replace(/_/g, ' ')}`);
      await neha.getByTestId('picked-approvers').getByText('Sunita Patil').waitFor();
      await neha.getByTestId('send-request').click();
      await neha.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
      const id = neha.url().split('/requests/')[1].split('?')[0];
      assert(/^REQ-/.test((await neha.getByTestId('request-ref').first().textContent()).trim()), `${key} has no Request ID`);
      const r = await db.collection('staff_requests').findOne({ _id: id });
      assert(r && r.kind === key && r.status === 'pending', `${key} was stored as ${r?.kind} ${r?.status}`);
      await sunitaPending(id);
      return id;
    };
    const lastWeekday = (() => { const d = new Date(Date.now() - 2 * 86_400_000); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
    await fromCard('wfh', async () => { await neha.getByLabel(/^Start date/).fill(nextWeekday(50)); await neha.getByLabel(/^End date/).fill(nextWeekday(51)); await neha.getByTestId('work-location').fill('Home, Pune'); });
    await fromCard('early_leave', async () => {
      await neha.getByLabel(/^Date/).first().fill(nextWeekday(52));
      assert((await neha.getByLabel(/^End date/).count()) === 0, 'early leave asks for an end date');
      await neha.getByLabel(/^Leaving at/).fill('16:30');
    });
    await fromCard('late_coming', async () => { await neha.getByLabel(/^Date/).first().fill(nextWeekday(53)); await neha.getByLabel(/^Arriving at/).fill('10:45'); });
    await fromCard('comp_off', async () => { await neha.getByLabel(/^Start date/).fill(nextWeekday(54)); await neha.getByLabel(/^Weekly off or holiday you worked on/).fill(lastWeekday); await neha.getByTestId('extra-hours').fill('6'); });
    await fromCard('attendance_regularization', async () => { await neha.getByLabel(/^Date/).first().fill(lastWeekday); await neha.getByLabel(/^Check-in/).fill('09:40'); await neha.getByLabel(/^Check-out/).fill('18:20'); await neha.selectOption('[data-testid=correction]', 'wrong_times'); });
    await fromCard('other', async () => { await neha.getByLabel(/^Title/).fill('New safety shoes'); await neha.getByLabel(/^Start date/).fill(nextWeekday(55)); });
    // Leave cards open the leave form with that type chosen; Half-Day Leave opens it on half day.
    const leaveCard = async (key, date, check) => {
      await neha.goto(BASE + '/requests');
      await neha.getByTestId(`center-card-${key}`).click();
      await neha.waitForURL((u) => u.pathname === '/leave/apply', { waitUntil: 'commit' });
      await neha.getByTestId('leave-type').waitFor();
      await check();
      await neha.getByLabel(/^Start date/).fill(date);
      await neha.getByLabel(/^End date/).fill(date);
      await neha.getByLabel(/^Reason/).fill(`Request Center test for ${key}`);
      await neha.getByTestId('apply-leave').click();
      await neha.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
      const id = neha.url().split('/requests/')[1].split('?')[0];
      await sunitaPending(id);
      return db.collection('leave_requests').findOne({ _id: (await row(id)).leave_request_id });
    };
    const emergency = await leaveCard('leave-eml', nextWeekday(56), async () => {
      await neha.getByRole('heading', { name: 'Apply for Emergency Leave' }).waitFor();
      const label = await neha.$eval('[data-testid=leave-type]', (sel) => sel.options[sel.selectedIndex].text);
      assert(label.startsWith('Emergency Leave'), `the Emergency Leave card chose ${label}`);
    });
    assert(emergency && emergency.status === 'pending', 'the emergency leave was not booked as pending');
    const halfDay = await leaveCard('leave-half-day', nextWeekday(62), async () => {
      await neha.getByRole('heading', { name: 'Apply for half-day leave' }).waitFor();
      assert((await neha.getByTestId('duration-half').getAttribute('aria-checked')) === 'true', 'the Half-Day Leave card did not choose half day');
      await neha.getByTestId('half-second_half').click();
    });
    assert(halfDay && Number(halfDay.days) === 0.5, `the half-day leave is ${halfDay?.days} days`);
    // My recent requests lists them, newest first, with the Request ID and status.
    await neha.goto(BASE + '/requests');
    const recent = neha.getByTestId('my-requests').getByTestId('request-card');
    assert((await recent.count()) >= 11, `My recent requests shows ${await recent.count()} requests`);
    await recent.first().getByText('Pending').first().waitFor();
    // The HR Workspace has the Request Center; the Super Workspace manages requests and does not raise them.
    {
      const p = current = await signIn(b, 'hr.admin@demo.crew.local');
      await p.goto(BASE + '/requests');
      await p.getByTestId('center-section-attendance').getByTestId('center-card-wfh').waitFor();
      await p.getByTestId('center-section-general').getByTestId('center-card-other').waitFor();
      await p.context().close();
      const o = current = await signIn(b, 'owner@demo.crew.local');
      await o.goto(BASE + '/requests');
      await o.getByTestId('super-admin-only').waitFor();
      await o.context().close();
    }
    // Tablet and phone: the cards wrap, nothing scrolls sideways.
    for (const width of [820, 390]) {
      const p = current = await signIn(b, 'operator2@demo.crew.local', { width, height: 1000 });
      await p.goto(BASE + '/requests');
      await p.getByTestId('request-center').waitFor();
      await p.waitForLoadState('networkidle');
      const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(over <= 1, `the Request Center scrolls sideways at ${width}px (${over}px)`);
      await shot(p, `request-center-${width}`, true);
      await p.context().close();
    }
    ok('Request Center: every card in its section at every level; each attendance, general and leave card raised its request with only its own fields, reached the approver, and is listed in My recent requests');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    ok('requests flow passed');
  } catch (e) {
    if (current && SHOTS) await current.screenshot({ path: path.join(SHOTS, 'requests-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    if (errs.length) console.error(errs.join('\n'));
    process.exitCode = 1;
  } finally {
    await b.close();
    await mongo.close();
  }
})();
