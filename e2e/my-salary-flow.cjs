/**
 * My Salary, My Payslips and Salary Management (1 December 2026), end to end in a real browser against the demo workspace.
 *
 *   pnpm db:reset
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/my-salary-flow.cjs
 *
 * Sample employees: Arjun (operator1) and Neha (operator2) get the salary of the October 2026 slip on Add Employee
 * (Basic 15,000 + HRA 6,000 + Special 9,000 with PF), Neha also two days of leave without pay last month.
 * 1. Arjun opens My Salary: his own salary only, last month as an estimate with every line explained. Salary
 *    Management is closed to him.
 * 2. The Super Workspace opens Salary Management, calculates last month, sends it through HR review, Accounts review
 *    and Approval and finalises it: payslip numbers, notices and payslip emails with the PDF attached.
 * 3. Arjun sees his payslip in My Payslips, emailed to his registered personal email, and downloads the PDF.
 * 4. The Super Workspace records the payment, edits and previews the payslip email, restores it, and exports the report.
 * 5. An HR Workspace loses Salary Management when the Super Workspace switches "View salary structure" off.
 * Fails on any browser error. SHOTS=<dir> saves a screenshot of each screen and the payslip email as HTML.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const { Decimal128, MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.SHOTS;
const save = async (p, name, opts = {}) => {
  if (SHOTS) await (opts.el ?? p).screenshot({ path: `${SHOTS}/${name}.png`, ...(opts.el || !opts.full ? {} : { fullPage: true }), caret: 'initial' });
};
const fail = async (p, e) => {
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/my-salary-fail.png', fullPage: true }).catch(() => {});
  throw e;
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

const lastMonth = (() => { const d = new Date(); const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)); return m.toISOString().slice(0, 7); })();
const monthName = new Date(`${lastMonth}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

async function signIn(b, email, viewport = { width: 1440, height: SHOTS ? 1100 : 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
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

(async () => {
  const mongo = await MongoClient.connect(MONGODB_URL);
  const db = mongo.db();
  const b = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-my-salary-'));
  try {
    const tenant = await db.collection('tenants').findOne({ slug: 'demo-northwind' });
    const t = { tenant_id: tenant._id };
    const sup = await apiAs('owner@demo.crew.local');

    // Sample salaries on Add Employee, as on the October 2026 slip.
    const slip = { currency: 'INR', effectiveFrom: '2024-01-01', payDayFrom: 1, payDayTo: 7, note: 'Sample salary (e2e)', lines: [
      { key: 'basic', label: 'Basic Pay', kind: 'earning', monthly: '15000' }, { key: 'hra', label: 'HRA', kind: 'earning', monthly: '6000' },
      { key: 'special', label: 'Special Allowance', kind: 'earning', monthly: '9000' }, { key: 'internet', label: 'Internet Allowance', kind: 'variable', monthly: '500' },
      { key: 'kra', label: 'KRA', kind: 'variable', monthly: '3000' },
      { key: 'employee_pf', label: 'PF Employee', kind: 'deduction', monthly: '1800' }, { key: 'employer_pf', label: 'PF Employer', kind: 'deduction', monthly: '1800' },
    ] };
    const arjun = await db.collection('employees').findOne({ ...t, work_email: 'operator1@demo.crew.local' });
    const neha = await db.collection('employees').findOne({ ...t, work_email: 'operator2@demo.crew.local' });
    for (const e of [arjun, neha]) await sup('POST', `/employees/${e._id}/compensation`, slip);
    await db.collection('employees').updateOne({ _id: arjun._id }, { $set: { personal_email: 'arjun.kulkarni@gmail.test' } });
    const lwp = await db.collection('leave_types').findOne({ ...t, code: 'LWP' });
    await db.collection('leave_requests').insertOne({
      _id: randomUUID(), ...t, employee_id: neha._id, leave_type_id: lwp._id, start_date: `${lastMonth}-10`, end_date: `${lastMonth}-11`, days: Decimal128.fromString('2.00'), status: 'approved',
      start_half: 'full', end_half: 'full', reason: 'Family function (e2e)', document_ids: [], modifications: [], created_at: new Date(), updated_at: new Date(),
    });
    ok('sample salaries on Add Employee for Arjun and Neha, two days of leave without pay for Neha');

    // 1. Arjun: My Salary, his own only.
    const a = await signIn(b, 'operator1@demo.crew.local');
    await a.goto(`${BASE}/salary?month=${lastMonth}`);
    await a.getByTestId('salary-hero').waitFor({ timeout: 20000 }).catch((e) => fail(a, e));
    expect((await a.getByTestId('salary-hero').innerText()).toLowerCase().includes(monthName.toLowerCase()), 'My Salary shows last month');
    const breakdown = await a.getByTestId('salary-breakdown').innerText();
    for (const l of ['Basic Pay', 'HRA', 'Special Allowance', 'PF Employee', 'PF Employer']) expect(breakdown.includes(l), `My Salary breakdown misses ${l}`);
    expect(/12% of/.test(breakdown), 'each line says how it was worked out');
    await a.getByTestId('salary-days').waitFor();
    await save(a, '01-my-salary', { full: true });
    const menu = await a.locator('nav').first().innerText().catch(() => '');
    expect(/My Salary/.test(menu) && /My Payslips/.test(menu), `the menu offers My Salary and My Payslips: ${menu.slice(0, 200)}`);
    await a.goto(`${BASE}/salary/manage`);
    await a.getByText(/not in your Employee Workspace|do not have access|no access/i).first().waitFor({ timeout: 15000 }).catch((e) => fail(a, e));
    expect(!(await a.getByTestId('salary-filters').count()), 'Salary Management is not shown to an employee');
    const other = await a.request.get(`${API}/salary/employees/${neha._id}`);
    expect(other.status() === 401 || other.status() === 404, 'Arjun cannot read Neha\'s salary');
    ok('Arjun sees his own salary with every line explained; Salary Management and other people\'s salaries are closed to him');

    // 2. Super Workspace: Salary Management, calculate, review stages, finalise.
    const o = await signIn(b, 'owner@demo.crew.local');
    await o.goto(`${BASE}/salary/manage?month=${lastMonth}`);
    await o.getByTestId('salary-row-NW0008').waitFor({ timeout: 20000 }).catch((e) => fail(o, e));
    await save(o, '02-salary-management', { full: true });
    await o.goto(`${BASE}/salary/manage/cycle?month=${lastMonth}`);
    const calc = o.getByTestId('cycle-generate');
    // The hourly job may already have calculated the month before the sample salaries were added: recalculate it.
    const recalc = o.getByTestId('cycle-recalculate');
    await calc.or(recalc).first().waitFor({ timeout: 20000 }).catch((e) => fail(o, e));
    await ((await calc.count()) ? calc : recalc).click();
    await o.getByTestId('cycle-row-NW0009').waitFor({ timeout: 30000 }).catch((e) => fail(o, e));
    const nehaRow = await o.getByTestId('cycle-row-NW0009').innerText();
    expect(/₹/.test(nehaRow), 'Neha is in the month');
    await save(o, '03-monthly-payroll-calculated', { full: true });
    for (const stage of ['Send for HR review', 'Complete HR review', 'Complete Accounts review', 'Approve and finalise']) {
      const btn = o.getByTestId('cycle-advance');
      await btn.waitFor();
      expect((await btn.innerText()).includes(stage), `the next step is "${stage}", not "${await btn.innerText()}"`);
      await btn.click();
      await o.waitForFunction((s) => !document.querySelector('[data-testid="cycle-advance"]') || !document.querySelector('[data-testid="cycle-advance"]').textContent.includes(s), stage, { timeout: 30000 });
    }
    await o.getByText(/is finalised: \d+ payslips generated/).waitFor({ timeout: 30000 }).catch((e) => fail(o, e));
    const arjunSlip = await db.collection('salary_statements').findOne({ ...t, employee_id: arjun._id, month: lastMonth });
    expect(arjunSlip.payslip_number === `PS-${lastMonth.replace('-', '')}-NW0008`, `payslip number ${arjunSlip.payslip_number}`);
    const mail = await db.collection('email_messages').findOne({ ...t, template: 'salary.payslip', to_email: 'arjun.kulkarni@gmail.test' });
    expect(mail && mail.subject.includes(monthName) && mail.attachments?.some((x) => x.contentType === 'application/pdf'), 'Arjun\'s payslip email with the PDF is queued to his personal email');
    if (SHOTS) fs.writeFileSync(`${SHOTS}/payslip-email.html`, mail.html_body);
    await save(o, '04-monthly-payroll-finalised', { full: true });
    ok('the month went through HR review, Accounts review and Approval; finalising numbered the payslips and queued the emails');

    // 3. Arjun: My Payslips and the PDF.
    await a.goto(`${BASE}/salary/payslips`);
    await a.getByTestId(`payslip-${lastMonth}`).waitFor({ timeout: 20000 }).catch((e) => fail(a, e));
    await save(a, '05-my-payslips', { full: true });
    const [dl] = await Promise.all([a.waitForEvent('download'), a.getByTestId('latest-payslip').getByText('Download PDF').click()]);
    const file = path.join(tmp, dl.suggestedFilename());
    await dl.saveAs(file);
    expect(fs.readFileSync(file).subarray(0, 4).toString() === '%PDF', 'the payslip downloads as a PDF');
    if (SHOTS) fs.copyFileSync(file, `${SHOTS}/payslip-${lastMonth}.pdf`);
    const notes = await db.collection('notifications').find({ ...t, membership_id: arjun.membership_id, title: { $regex: 'payslip' } }).toArray();
    expect(notes.some((n) => /has been generated/.test(n.title)) && notes.some((n) => /sent to your registered personal email/.test(n.title)), 'Arjun is told his payslip was generated and emailed');
    ok('Arjun downloads his payslip PDF and is told it went to his registered personal email');

    // 4. Payment, payslip email, reports.
    await o.goto(`${BASE}/salary/manage/cycle?month=${lastMonth}`);
    await o.getByTestId('cycle-record-payment').click();
    await o.getByTestId('payment-save').click();
    await o.getByText('Payment recorded').waitFor({ timeout: 20000 }).catch((e) => fail(o, e));
    expect((await db.collection('salary_cycles').findOne({ ...t, month: lastMonth })).status === 'paid', 'the month is paid');
    await o.goto(`${BASE}/salary/manage/email`);
    await o.getByTestId('email-preview').waitFor({ timeout: 20000 }).catch((e) => fail(o, e));
    const subject = o.getByRole('textbox', { name: 'Subject', exact: true });
    await subject.fill('Payslip for {{month}} from {{company_name}}');
    await o.getByText(/Subject: Payslip for /).waitFor({ timeout: 10000 }).catch((e) => fail(o, e));
    await save(o, '06-payslip-email-editor', { full: true });
    await o.getByTestId('email-save').click();
    await o.getByText('Saved. Payslips from now on use this email.').waitFor();
    await o.getByText('Restore default').click();
    await o.getByText('The default payslip email is back.').waitFor();
    await o.goto(`${BASE}/salary/manage/policy`);
    await o.getByTestId('salary-policy').waitFor();
    await save(o, '07-salary-policy', { full: true });
    await o.goto(`${BASE}/salary/manage/reports?from=${lastMonth}&to=${lastMonth}`);
    await o.getByTestId('report-xlsx').waitFor();
    const [x] = await Promise.all([o.waitForEvent('download'), o.getByTestId('report-xlsx').click()]);
    expect(/\.xlsx$/.test(x.suggestedFilename()), 'the report exports to Excel');
    await save(o, '08-salary-reports', { full: true });
    await o.goto(`${BASE}/salary/manage/employees/${neha._id}?month=${lastMonth}`);
    const nb = await o.getByTestId('salary-breakdown').innerText();
    expect(/Leave without pay|Leave Without Pay|unpaid/i.test(nb), 'Neha\'s leave without pay is deducted');
    await save(o, '09-employee-salary', { full: true });
    ok('payment recorded, payslip email edited, previewed and restored, the report exported, Neha\'s unpaid leave deducted');

    // 5. HR Workspace switches.
    const hr = await apiAs('hr.admin@demo.crew.local');
    const access = await hr('GET', '/salary/access');
    expect(access.level === 'hr' || access.level === 'super', `hr.admin is ${access.level}`);
    if (access.level === 'hr') {
      await sup('PUT', '/workspace-permissions', { level: 'hr', groupId: 'central', permissions: { 'salary.view': false } });
      const login = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'hr.admin@demo.crew.local', password: PASSWORD }) })).json();
      const r = await fetch(`${API}/salary/employees`, { headers: { authorization: `Bearer ${login.accessToken}` } });
      expect(r.status === 403, `HR Workspace without "View salary structure" gets ${r.status}`);
      await sup('PUT', '/workspace-permissions', { level: 'hr', groupId: 'central', permissions: { 'salary.view': true } });
      ok('an HR Workspace loses Salary Management when the Super Workspace switches it off');
    }

    // Phone width: My Salary fits.
    const m = await signIn(b, 'operator1@demo.crew.local', { width: 390, height: 844 });
    await m.goto(`${BASE}/salary?month=${lastMonth}`);
    await m.getByTestId('salary-hero').waitFor();
    const wide = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(!wide, 'My Salary has no sideways scroll on a phone');
    await save(m, '10-my-salary-phone', { full: true });
    ok('My Salary fits a phone screen');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } finally {
    await b.close();
    await mongo.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
