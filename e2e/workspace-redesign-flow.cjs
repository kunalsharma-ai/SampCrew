/**
 * Kunal's 30 November 2026 workspace redesign, end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/workspace-redesign-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. Request: Neha raises Work From Home on its own form (work location required), Sunita approves it.
 * 2. My Approvals: Neha finds it in the one list of approvals (no tabs or sections), opens Email approved
 *    request, keeps HR in To and her manager in CC, edits the subject and sends. It is a record only: no new approval
 *    starts, the email is queued with CC and Reply-To, and it shows Sent only once the mail server accepts it.
 * 3. Leave Management: one page with totals, a card per leave type and the history in sentences.
 * 4. Team Status: Neha sees her own department; Priya (HR Workspace) sees department cards and opens one.
 * 5. My Day: the greeting, the live clock, the four punch cards and the summary; the Employee Workspace menu.
 * 6. Holidays. Fails on any browser error.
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

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  try {
    // 1. Work From Home on its own form.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    await neha.goto(BASE + '/requests/new?kind=wfh');
    await neha.getByTestId('form-title').getByText('Work From Home Form').waitFor();
    const start = nextWeekday(40);
    // The form fills today in by default: set the day and check it held (the form may still be hydrating).
    for (let i = 0; i < 5; i++) {
      await neha.getByLabel(/^Start date/).fill(start);
      await neha.getByLabel(/^End date/).fill(start);
      if ((await neha.getByLabel(/^Start date/).inputValue()) === start && (await neha.getByLabel(/^End date/).inputValue()) === start) break;
      await neha.waitForTimeout(500);
    }
    await neha.getByLabel(/^Reason/).fill('Broadband engineer installing the new line at home');
    await neha.getByTestId('picked-approvers').getByText('Sunita Patil').waitFor();
    // Priya is suggested as an additional approver: only Sunita decides this one.
    const priyaOn = neha.getByRole('button', { name: 'Additional approver: Priya Nair', exact: true }).first();
    if ((await priyaOn.count()) && (await priyaOn.getAttribute('aria-pressed')) === 'true') await priyaOn.click();
    assert(await neha.getByTestId('send-request').isDisabled(), 'WFH can be sent without a work location');
    await neha.getByTestId('work-location').fill('Home, Kothrud, Pune');
    await neha.getByTestId('remarks').fill('Reachable on phone all day');
    await shot(neha, '01-wfh-form', true);
    await neha.getByTestId('send-request').click();
    await neha.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/);
    const id = neha.url().split('/requests/')[1].split('?')[0];
    const row = await db.collection('staff_requests').findOne({ _id: id });
    assert(row && row.start_date === start && row.end_date === start, `the WFH dates were not kept: ${row?.start_date} to ${row?.end_date}`);
    assert(row && row.details?.workLocation === 'Home, Kothrud, Pune' && row.details?.remarks === 'Reachable on phone all day', `the WFH fields were not stored: ${JSON.stringify(row?.details)}`);
    ok('Work From Home has its own form; the work location is required and stored with the remarks');

    const sunita = await signIn(b, 'supervisor@demo.crew.local');
    await sunita.goto(`${BASE}/requests/${id}`);
    await sunita.getByTestId('approve-request').click();
    await sunita.getByTestId('confirm-approve').click();
    await sunita.getByTestId('decision-comment').waitFor({ state: 'detached' });
    for (let i = 0; i < 20 && (await db.collection('staff_requests').findOne({ _id: id })).status !== 'approved'; i++) await sunita.waitForTimeout(500);
    assert((await db.collection('staff_requests').findOne({ _id: id })).status === 'approved', 'the WFH request was not approved');
    ok('the manager approved it');

    // 2. My Approvals: the decision on her own request, and the formal email.
    await neha.goto(BASE + '/requests/approvals');
    await neha.getByTestId('approvals-list').waitFor();
    // One list, no sub-tabs or filter sections (1 December 2026, Kunal).
    for (const t of ['approvals-tabs', 'received-filters', 'approval-views']) assert((await neha.getByTestId(t).count()) === 0, `My Approvals still shows ${t}`);
    const approvalsNav = neha.getByRole('navigation', { name: 'Main' });
    assert((await approvalsNav.locator('a[href="/approvals"]').count()) === 0, 'the menu still has a second approvals entry');
    const card = neha.locator(`[data-testid=approval-row][data-request-id="${id}"]`);
    await card.waitFor();
    assert((await card.getAttribute('data-status')) === 'approved', 'the request is not shown as approved');
    assert((await card.getByTestId('approved-by').innerText()).includes('Sunita'), 'Approved by does not name the manager');
    await shot(neha, '02-my-approvals', true);

    const approvalsBefore = await db.collection('approval_requests').countDocuments({});
    await card.getByTestId('email-approved-request').click();
    const dialog = neha.getByTestId('confirmation-dialog');
    await dialog.waitFor();
    await dialog.getByTestId('confirmation-record').getByText('Home, Kothrud, Pune').waitFor();
    assert((await dialog.getByTestId('confirmation-to-chip').count()) >= 1, 'nobody is in To');
    assert((await dialog.getByTestId('confirmation-cc-chip').count()) >= 1, 'the reporting manager is not in CC');
    const subject = dialog.getByTestId('confirmation-subject');
    assert(/^Confirmation of Approved/.test(await subject.inputValue()), 'the subject is not the approved-request subject');
    await subject.fill('Approved WFH record: Neha Deshmukh');
    const body = dialog.getByTestId('confirmation-body');
    assert(/no further approval is needed/.test(await body.inputValue()), 'the message does not say it is a record only');
    await shot(neha, '03-email-dialog');
    await neha.getByTestId('send-confirmation').click();
    await neha.getByTestId('confirmation-sent').waitFor();
    const mail = await db.collection('email_messages').findOne({ template: 'request.confirmation.wfh', subject: 'Approved WFH record: Neha Deshmukh' });
    assert(mail && mail.cc_emails?.length >= 1 && mail.reply_to, `the email was not queued with CC and Reply-To: ${JSON.stringify(mail && { cc: mail.cc_emails, replyTo: mail.reply_to })}`);
    const record = await db.collection('request_emails').findOne({ request_id: id });
    assert(record && ['sending', 'sent', 'failed', 'not_sent'].includes(record.status), 'the email history row is missing');
    assert(record.status !== 'sent' || mail.status === 'sent', 'the email shows Sent before the mail server accepted it');
    assert((await db.collection('approval_requests').countDocuments({})) === approvalsBefore, 'sending the email started another approval');
    assert((await db.collection('staff_requests').findOne({ _id: id })).status === 'approved', 'the email changed the request');
    await dialog.getByTestId('confirmation-history').waitFor();
    ok(`the approved request was emailed as a record (To HR, CC the manager, edited subject), no new approval; delivery state ${record.status}`);
    await neha.keyboard.press('Escape');

    // 3. Leave Management: one page.
    await neha.goto(BASE + '/leave');
    await neha.getByRole('heading', { name: 'Leave Management', level: 1 }).waitFor();
    for (const t of ['allocated', 'used', 'remaining', 'pending']) await neha.getByTestId(`leave-total-${t}`).waitFor();
    assert((await neha.getByTestId('leave-type-card').count()) > 0, 'no leave type cards');
    await neha.getByTestId('my-requests').waitFor();
    const sentence = neha.getByTestId('leave-sentence').first();
    if (await sentence.count()) assert(/^Neha Deshmukh (has applied for|has been approved for|was not approved for|cancelled) /.test(await sentence.innerText()), 'the history line is not a sentence');
    await shot(neha, '04-leave-management', true);
    ok('Leave Management shows totals, a card per type and the history in sentences on one page');

    // 4. Team Status.
    await neha.goto(BASE + '/team-status');
    await neha.getByTestId('team-summary').waitFor();
    await neha.getByTestId('team-members').waitFor();
    assert((await neha.getByTestId('team-departments').count()) === 0, 'an Employee Workspace sees other departments');
    const mine = neha.locator('[data-testid=team-member]');
    assert((await mine.count()) > 0, 'Team Status lists nobody');
    await shot(neha, '05-team-status-employee', true);
    const priya = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/team-status');
    await priya.getByTestId('team-departments').waitFor();
    await shot(priya, '06-team-status-hr', true);
    // 3 December 2026: no department card with nobody in it, and no tile or chip with nobody under it.
    for (const card of await priya.getByTestId('team-department').all()) {
      assert(!/ · 0 people$/.test((await card.locator('h3 + p').innerText()).trim()), 'a department card has nobody in it');
      for (const tile of await card.locator('[data-testid=team-department-stats] > li').all()) {
        assert(Number((await tile.locator('div').first().innerText()).replace(/\D/g, '')) > 0, 'a department card shows a tile with nobody under it');
      }
    }
    for (const chip of await priya.locator('[data-testid=team-highlights] > li').all()) {
      assert(Number((await chip.locator('.tabular').innerText()).trim()) > 0, 'Team Status shows a highlight chip with nobody under it');
    }
    await priya.getByTestId('team-department').first().click();
    await priya.waitForURL(/department=/);
    await priya.getByTestId('team-members').waitFor();
    await priya.getByTestId('team-filter-not_checked_in').click();
    await priya.waitForURL(/status=not_checked_in/);
    ok('Team Status: own department for the Employee Workspace, department cards and filters for HR');

    // 5. My Day and the Employee Workspace menu.
    await neha.goto(BASE + '/');
    await neha.getByTestId('my-day-greeting').waitFor();
    await neha.getByTestId('live-clock').waitFor();
    const t1 = await neha.getByTestId('live-clock').innerText();
    await neha.waitForTimeout(1500);
    assert(t1 !== (await neha.getByTestId('live-clock').innerText()), 'the clock does not tick');
    for (const k of ['in', 'break-in', 'break-out', 'out']) await neha.getByTestId(`punch-card-${k}`).waitFor();
    await neha.getByTestId('daily-summary').waitFor();
    const nav = neha.getByRole('navigation', { name: 'Main' });
    for (const href of ['/team-status', '/holidays', '/profile', '/requests', '/requests/approvals', '/leave', '/attendance']) await nav.locator(`a[href="${href}"]`).first().waitFor({ state: 'attached' });
    for (const href of ['/leave/apply', '/integrations', '/recruitment', '/employees']) assert((await nav.locator(`a[href="${href}"]`).count()) === 0, `the Employee Workspace menu still has ${href}`);
    await shot(neha, '07-my-day', true);
    ok('My Day: greeting, live clock, four punch cards and the summary; the Employee Workspace menu is the spec’s');

    // 6. Holidays, and the HR dashboard hero.
    await neha.goto(BASE + '/holidays');
    await neha.getByRole('heading', { name: 'Holiday calendar', level: 1 }).waitFor();
    await priya.goto(BASE + '/?view=workforce');
    await priya.locator('[data-testid=home-header][data-variant=hero]').waitFor();
    await shot(priya, '08-hr-dashboard');
    ok('Holidays opens; the HR Workspace dashboard opens with the hero');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('workspace redesign flow passed');
  } catch (e) {
    if (current && SHOTS) await current.screenshot({ path: path.join(SHOTS, 'failure.png'), fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await b.close();
    await mongo.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
