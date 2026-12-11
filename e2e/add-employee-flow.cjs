/**
 * The Add Employee redesign (1 December 2026), end to end in a real browser against the demo workspace.
 *
 *   pnpm db:reset
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/add-employee-flow.cjs
 *
 * 1. Super Workspace (the owner): Settings > Salary components adds a component, which then shows on Add employee.
 * 2. Add employee, all seven sections: personal details with both emails and phones and the address, employment,
 *    a new department typed in, the reporting manager and HR manager typed by name and linked, a salary breakup from
 *    a yearly fixed pay, onboarding documents ticked, a hybrid week, then the review and an invitation to both emails.
 *    The person is a real record: compensation, department, managers, invitation and two welcome emails in the queue.
 * 3. The profile shows the salary breakup and the welcome email history.
 * 4. Import employees: a file with salary and manager columns is checked (missing mandatory fields, invalid emails,
 *    columns not imported), imported, and the people it added are invited together.
 * Fails on any browser error. SHOTS=<dir> saves a screenshot of each screen, and the welcome email as the person sees it.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pickGeo, geoValue } = require('./geo-helper.cjs');
const { chromium } = require('playwright');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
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
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/add-employee-fail.png', fullPage: true }).catch(() => {});
  throw e;
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const stamp = Date.now().toString(36).slice(-5).toUpperCase();
const phone = (n) => `98${String(Date.now()).slice(-6)}${n}${n}`;

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: SHOTS ? 1100 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  watch(p, email);
  // Sign-in is rate limited (10 a minute). After the other flows in CI, wait for the window instead of failing.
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

(async () => {
  const mongo = await MongoClient.connect(MONGODB_URL);
  const db = mongo.db();
  const b = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-add-employee-'));
  try {
    const tenant = await db.collection('tenants').findOne({ slug: 'demo-northwind' });
    const t = { tenant_id: tenant._id };
    const owner = await signIn(b, 'owner@demo.crew.local');

    // The Super Workspace dashboard greets by the legal first and last name, never the preferred name.
    const me = await db.collection('employees').findOne({ ...t, work_email: 'owner@demo.crew.local' });
    if (me) await owner.getByText(`${me.first_name} ${me.last_name}`).first().waitFor({ timeout: 15000 }).catch((e) => fail(owner, e));

    // 1. Salary components.
    const shift = `Shift Allowance ${stamp}`;
    await owner.goto(BASE + '/settings/compensation');
    await owner.getByTestId('compensation-settings').waitFor({ timeout: 15000 }).catch((e) => fail(owner, e));
    await owner.getByTestId('component-basic').waitFor();
    await owner.getByTestId('new-component').fill(shift);
    await owner.getByRole('button', { name: 'Add', exact: true }).click();
    await owner.getByTestId('save-components').click();
    await owner.getByText('Saved. Add Employee').first().waitFor({ timeout: 15000 }).catch((e) => fail(owner, e));
    await save(owner, '01-salary-components');
    // Every rule is the company's: the example follows the rules as they are changed, before saving.
    await owner.getByTestId('rule-preview').getByText('50% of Fixed Pay').waitFor();
    await owner.getByLabel('Basic Pay percentage').fill('40');
    await owner.getByTestId('rule-preview').getByText('40% of Fixed Pay').waitFor();
    await owner.getByLabel('Basic Pay percentage').fill('50');
    ok('the Super Workspace adds a salary component and sets the rules');

    // 2. Add employee, every section.
    const first = 'Ananya';
    const last = `Sharma ${stamp}`;
    const work = `ananya.${stamp.toLowerCase()}@northwind.example`;
    const personal = `ananya.${stamp.toLowerCase()}@gmail.example`;
    const dept = `Market Research ${stamp}`;
    // The HR Workspace adds the person (the Super Workspace's button opens company setup while it is pending).
    const hr = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.getByText(/Priya Nair/).first().waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    // The HR Workspace sets up the salary components and the Add Employee form too, unless the Super Workspace switches
    // it off.
    await hr.goto(BASE + '/settings/compensation');
    await hr.getByTestId('save-components').waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    await save(hr, '01b-salary-components-hr');
    ok('the HR Workspace may change the salary components');
    await hr.goto(BASE + '/employees');
    const d = hr.locator('dialog[open]');
    // The toolbar button opens the guided form (tried again while the page is still hydrating).
    for (let i = 0; i < 5 && !(await d.locator('input[name=firstName]').isVisible()); i++) {
      await hr.getByRole('button', { name: 'Add employee' }).last().click();
      await d.locator('input[name=firstName]').waitFor({ timeout: 6000 }).catch(() => {});
    }
    await d.locator('input[name=firstName]').waitFor().catch((e) => fail(hr, e));
    const next = async (label) => {
      await d.getByRole('button', { name: `Next: ${label}` }).click();
      await d.locator('h3', { hasText: label }).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    };
    await d.locator('input[name=firstName]').fill(first);
    await d.locator('input[name=lastName]').fill(last);
    await d.locator('input[name=phone]').fill(`+91 98200 ${String(Date.now()).slice(-5)}`);
    await d.locator('input[name=officePhone]').fill(`+91 22 4000 ${String(Date.now()).slice(-4)}`);
    await d.locator('input[name=workEmail]').fill(work);
    await d.locator('input[name=personalEmail]').fill(personal);
    await d.locator('select[name=gender]').selectOption({ label: 'Female' });
    // Country > State > City from the list: the city searched first fills its state and country; the PIN code is checked against the state.
    await pickGeo(d, 'hire-geo-city', 'Mumbai', 'Maharashtra');
    expect((await geoValue(d, 'hire-geo-state')) === 'Maharashtra' && (await geoValue(d, 'hire-geo-country')) === 'India', 'picking Mumbai fills Maharashtra and India');
    await d.getByTestId('hire-geo-postal').fill('110001');
    await d.getByText(/PIN code 110001 is not in Maharashtra/).waitFor();
    await d.getByTestId('hire-geo-postal').fill('400020');
    await d.locator('input[name=address]').fill('12 Marine Drive, Churchgate');
    await save(hr, '02-personal-details', { el: d });
    await next('Employment');
    await d.locator('input[name=designation]').fill('Research Analyst');
    await next('Department & reporting');
    await d.locator('input[name=department]').fill(dept);
    await d.locator('input[name=manager]').fill('Sunita Patil');
    await d.getByText(/Linked to Sunita Patil/).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    await d.locator('input[name=hrManager]').fill('Priya Nair');
    await d.getByText(/Linked to Priya Nair/).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    // A special tag from the Super Workspace's list (2 December 2026): it shows on the record and in the hierarchy.
    await d.getByTestId('hire-tag-input').fill('Director');
    await d.getByTestId('hire-tag-add').click();
    await d.getByTestId('hire-tags').getByText('Director').first().waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    await save(hr, '03-department-reporting', { el: d });
    await next('Compensation');
    // The new component is on the form, and a yearly fixed pay splits into Basic, HRA and Special Allowance.
    await d.getByText(shift).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    // Fixed pay is agreed a year, as on the company's annexure: 7,20,000 a year is 60,000 a month.
    await d.getByTestId('salary-gross-input').fill('720000');
    await d.getByRole('button', { name: 'Suggest breakup' }).click();
    expect(Number((await d.getByTestId('pay-basic').inputValue()).replace(/,/g, '')) === 30000, 'Basic should be half of the gross');
    await d.getByTestId('pay-internet').fill('1000');
    await d.getByTestId('pay-kra').fill('5000');
    await d.getByTestId('salary-gross').getByText(/60,000/).waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    await save(hr, '04-compensation', { el: d });
    await next('Documentation');
    const docs = await d.getByTestId('onboarding-picked-count').count();
    await next('Attendance & access');
    await d.getByTestId('work-week').locator('label', { hasText: 'Hybrid' }).click();
    expect(await d.locator('input[name=arrangement][value=hybrid]').isChecked(), 'hybrid was not chosen');
    await d.getByTestId('home-days').getByRole('button', { name: 'Wed' }).click();
    // Issue #145: weekly offs are not set on Add Employee any more (Holiday calendar > Weekly off, and the profile).
    expect((await d.getByTestId('weekly-off-switches').count()) === 0, 'Add Employee still has the weekly off switches');
    await d.getByTestId('hire-weekly-off-note').getByRole('link', { name: 'Holiday calendar' }).waitFor();
    // Issue #147: workspace access is not asked either; it is given later from the profile.
    expect((await d.getByTestId('hire-access').count()) === 0, 'Add Employee still asks for workspace access');
    expect(await d.locator('input[name=loginMode][value=welcome]').isChecked(), 'the invitation is not the default');
    await save(hr, '05-attendance-access', { el: d });
    await next('Review');
    await d.getByTestId('hire-review').getByText(dept).first().waitFor();
    await d.getByTestId('review-compensation').getByText(/7,92,000/).first().waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    await d.locator('input[name=deliverTo][value=both]').check();
    await save(hr, '06-review', { el: d });
    const submit = d.getByTestId('hire-submit');
    expect(/Send invitation/.test(await submit.textContent()), 'the last step should send the invitation');
    await submit.click();
    await hr.getByTestId('temporary-password').waitFor({ timeout: 20000 }).catch((e) => fail(hr, e));
    await save(hr, '07-invitation-sent');
    await hr.getByRole('button', { name: 'Done' }).click();

    const e = await db.collection('employees').findOne({ ...t, work_email: work });
    expect(e, 'the employee was not created');
    const profile = await db.collection('employee_profiles').findOne({ ...t, employee_id: e._id });
    expect(e.personal_email === personal && e.office_phone && e.gender === 'female', `personal details: ${JSON.stringify({ p: e.personal_email, o: e.office_phone, g: e.gender })}`);
    expect(profile?.address?.current?.city === 'Mumbai', `the address was not saved: ${JSON.stringify(profile?.address)}`);
    const sunita = await db.collection('employees').findOne({ ...t, first_name: 'Sunita', last_name: 'Patil' });
    const priya = await db.collection('employees').findOne({ ...t, work_email: 'hr.admin@demo.crew.local' });
    expect(e.current_manager_employee_id === sunita._id, 'the reporting manager was not linked');
    expect(e.hr_manager_employee_id === priya._id, 'the HR manager was not linked');
    const department = await db.collection('departments').findOne({ ...t, name: dept });
    expect(department && e.current_department_id === department._id, 'the typed department was not created and set');
    const pay = await db.collection('employee_compensations').findOne({ ...t, employee_id: e._id });
    expect(pay && pay.lines.some((l) => l.key === 'basic') && pay.lines.some((l) => l.key === 'kra'), `the salary breakup was not saved: ${JSON.stringify(pay?.lines)}`);
    const inv = await db.collection('employee_invitations').findOne({ ...t, employee_id: e._id });
    expect(inv && inv.deliver_to === 'both' && inv.emails.length === 2 && inv.username === work, `the invitation: ${JSON.stringify(inv)}`);
    const mails = await db.collection('email_messages').find({ tenant_id: tenant._id, template: 'employee.welcome', to_email: { $in: [work, personal] } }).toArray();
    expect(mails.length === 2, `expected two welcome emails, saw ${mails.length}`);
    // The body carries the temporary password, so the queue blanks it once the email is handed over.
    expect(mails.every((m) => (m.html_body ? m.html_body.includes(work) && /temporary password/i.test(m.text_body) : /^\[Removed after sending/.test(m.text_body))), 'the welcome email must give the sign-in name and the temporary password');
    ok(`added with all seven sections${docs ? ' and documents ticked' : ''}; the welcome email went to the work and personal email`);
    const rules = await db.collection('work_schedule_rules').find({ ...t, employee_ids: e._id, removed_at: null }).toArray();
    // Issue #145: no weekly off is set at hire (only the hybrid home days); the person follows the default weekly off.
    expect(!rules.some((r) => r.day_type === 'weekly_off' || r.day_type === 'working'), `a weekly off was set at hire: ${JSON.stringify(rules.map((r) => [r.day_type, r.weekdays]))}`);
    expect(rules.some((r) => r.day_type === 'wfh' && r.weekdays.includes(3)), 'the Wednesday work from home day was not saved');
    ok('no weekly off set at hire (it follows the Holiday calendar); the hybrid home day is saved');

    expect((e.role_tags ?? []).some((x) => x.label === 'Director'), `special tag not saved: ${JSON.stringify(e.role_tags)}`);
    // Once the company has started its hierarchy, a new person gets a box in it by themselves.
    if (await db.collection('org_chart_nodes').countDocuments({ ...t, employee_id: { $ne: e._id } })) {
      expect(await db.collection('org_chart_nodes').findOne({ ...t, employee_id: e._id }), 'the new person has no box in the Organization Hierarchy');
    }
    expect(!e.hr_workspace_id, 'Add Employee put the person in an HR Workspace');
    ok('the special tag was saved, and the person is in the Organization Hierarchy when it is started');

    const html = mails.find((m) => m.to_email === work)?.html_body;
    if (SHOTS && html) {
      const mailPage = await (await b.newContext({ viewport: { width: 760, height: 900 }, deviceScaleFactor: 2 })).newPage();
      await mailPage.setContent(html, { waitUntil: 'load' });
      await save(mailPage, '08-welcome-email');
      await mailPage.context().close();
    }

    // 3. The profile.
    await hr.goto(BASE + `/employees/${e._id}`);
    const annexure = hr.getByTestId('compensation-card').getByTestId('compensation-annexure');
    await annexure.getByText('Total Fixed Cost to Company').waitFor({ timeout: 15000 }).catch((err) => fail(hr, err));
    await annexure.getByText('50% of Fixed Pay').waitFor();
    await annexure.getByText(/7,92,000/).first().waitFor();
    await hr.getByTestId('invitation-card').getByText(personal).waitFor({ timeout: 10000 }).catch((err) => fail(hr, err));
    await save(hr, '09-profile-cards', { el: hr.getByTestId('compensation-card') });
    ok('the profile shows the salary breakup and both welcome emails');

    // 4. Import employees, then invite them together.
    const code = (n) => `AE-${stamp}-${n}`;
    const mail = (n) => `ae.${stamp.toLowerCase()}.${n}@northwind.example`;
    const csv = path.join(tmp, 'employees.csv');
    fs.writeFileSync(csv, [
      'Employee ID,Company,First Name,Last Name,Work Email,Personal Email,Personal Phone,Department,Designation,Date of Joining,Reporting Manager,Basic Pay (monthly),House Rent Allowance (HRA) (monthly),T-shirt Size',
      `${code(1)},Northwind Manufacturing (Demo),Kabir,Mehta ${stamp},${mail(1)},kabir.${stamp.toLowerCase()}@gmail.example,${phone(1)},${dept},Research Lead,2025-04-01,Sunita Patil,40000,16000,L`,
      `${code(2)},Northwind Manufacturing (Demo),Zoya,Khan ${stamp},${mail(2)},zoya.${stamp.toLowerCase()}@gmail.example,${phone(2)},${dept},Research Analyst,2025-05-02,${code(1)},25000,10000,M`,
      `${code(3)},Northwind Manufacturing (Demo),Rahul,Iyer ${stamp},${mail(3)},,${phone(3)},${dept},Research Analyst,2025-06-03,Kabir Mehta ${stamp},25000,10000,S`,
      `${code(4)},Northwind Manufacturing (Demo),Meera,Das ${stamp},not-an-email,meera@gmail.example,${phone(4)},${dept},Research Analyst,2025-06-03,,,,S`,
    ].join('\n'));
    // Import from Excel sits beside Add employee: the file is attached right there, with the template one click away.
    await owner.goto(BASE + '/employees');
    await save(owner, '00-employees-import-button');
    await owner.getByTestId('import-employees').click();
    const imp = owner.getByTestId('import-employees-dialog');
    await imp.waitFor({ timeout: 10000 }).catch((err) => fail(owner, err));
    const tpl = await owner.request.get(BASE + (await imp.getByTestId('import-employees-template').getAttribute('href')));
    expect(tpl.status() === 200 && /spreadsheetml/.test(tpl.headers()['content-type'] ?? ''), `the template did not download: ${tpl.status()}`);
    // Upload stays off until a file is attached; once attached, a "File attached" card names it (Kunal, 10 Dec 2026).
    expect(await owner.getByTestId('import-employees-upload').isDisabled(), 'Upload was on before a file was attached');
    await owner.getByTestId('upload-waiting').waitFor(); // beside Upload, in the dialog footer
    await imp.getByTestId('import-employees-file').setInputFiles(csv);
    await imp.getByTestId('attached-file').waitFor({ timeout: 10000 }).catch((err) => fail(owner, err));
    expect((await imp.getByTestId('attached-file-name').textContent()) === 'employees.csv', 'the attached file name is not shown');
    expect(/\d+(\.\d)? (B|KB) · CSV file/.test(await imp.getByTestId('attached-file-meta').textContent()), 'the attached file size and type are not shown');
    await owner.getByTestId('upload-ready').waitFor();
    expect(await owner.getByTestId('import-employees-upload').isEnabled(), 'Upload stayed off after a file was attached');
    // Remove takes it out and turns Upload off again; the same file can then be attached again.
    await imp.getByTestId('attached-file-remove').click();
    await imp.getByTestId('import-employees-dropzone').waitFor();
    expect(await owner.getByTestId('import-employees-upload').isDisabled(), 'Upload stayed on after the file was removed');
    await imp.getByTestId('import-employees-file').setInputFiles(csv);
    await imp.getByTestId('attached-file').waitFor();
    await save(owner, '00-import-attach', { el: owner.locator('dialog[open]') });
    await owner.getByTestId('import-employees-upload').click();
    // The file has only some of the template's columns: the popup lists the missing ones; go on with what it has.
    await owner.getByTestId('missing-columns-continue').click({ timeout: 20000 }).catch((err) => fail(owner, err));
    await owner.waitForURL(/\/imports\/[0-9a-f-]{36}$/, { timeout: 20000 }).catch((err) => fail(owner, err));
    await owner.getByText('Match your columns').first().waitFor({ timeout: 15000 });
    for (const btn of await owner.locator('[data-testid^="confirm-"]').all()) await btn.click().catch(() => {});
    // An unknown column (T-shirt Size) becomes a new field by itself; here it is left out, so the check counts it as a
    // column not imported.
    await owner.getByTestId('map-13').selectOption('__ignore__');
    await save(owner, '10-import-mapping');
    await owner.getByTestId('check-rows').click();
    await owner.getByTestId('import-summary').waitFor({ timeout: 30000 }).catch((err) => fail(owner, err));
    const checks = owner.getByTestId('import-checks');
    await checks.waitFor({ timeout: 10000 }).catch((err) => fail(owner, err));
    // A tile with nothing to look at shows a tick ("None") instead of 0.
    const tile = async (label) => (await checks.locator('div', { hasText: label }).last().locator('p').nth(1).textContent()).trim() || '0';
    // Imports follow only the fields the Super Workspace made required, not the Add Employee form's own defaults.
    expect((await tile('Missing mandatory fields')) === '0', `missing mandatory: ${await tile('Missing mandatory fields')}`);
    expect((await tile('Invalid emails')) === '1', `invalid emails: ${await tile('Invalid emails')}`);
    expect((await tile('Columns not imported')) === '1', `columns not imported: ${await tile('Columns not imported')}`);
    await save(owner, '11-import-checks');
    await owner.getByTestId('run-import').click();
    await owner.getByText('Import finished').first().waitFor({ timeout: 60000 }).catch((err) => fail(owner, err));
    const kabir = await db.collection('employees').findOne({ ...t, employee_code: code(1) });
    const zoya = await db.collection('employees').findOne({ ...t, employee_code: code(2) });
    expect(kabir && zoya, 'imported employees not found');
    expect(kabir.current_manager_employee_id === sunita._id, 'the manager typed by name was not linked');
    expect(zoya.current_manager_employee_id === kabir._id, 'the manager ID from the same file was not linked');
    const rahul = await db.collection('employees').findOne({ ...t, employee_code: code(3) });
    expect(rahul?.current_manager_employee_id === kabir._id, 'the manager named from the same file was not linked');
    expect(await db.collection('employee_compensations').findOne({ ...t, employee_id: kabir._id }), 'the imported salary was not saved');
    // An invalid email no longer stops the row (2 December 2026): Meera is imported and the email is left out.
    const meera = await db.collection('employees').findOne({ ...t, employee_code: code(4) });
    expect(meera && !meera.work_email, `the row with an invalid email: ${JSON.stringify(meera && { work_email: meera.work_email })}`);
    ok('the import checked the file, linked managers by name and saved the salary columns');

    // Export all details: every stored field, salary included, in the Import employees columns (2 December 2026).
    const full = await owner.request.get(BASE + `/employees-export?q=${encodeURIComponent(code(1))}&full=1`);
    const fullCsv = await full.text();
    expect(full.status() === 200, `full export: ${full.status()} ${fullCsv.slice(0, 200)}`);
    const [head, kabirRow] = fullCsv.replace(/^\ufeff/, '').split('\r\n');
    expect(/Employee ID/.test(head) && /Basic Pay \(monthly\)/.test(head) && /CTC \(yearly\)/.test(head) && /Personal email/.test(head), `full export headings: ${head.slice(0, 300)}`);
    expect(kabirRow && kabirRow.includes(code(1)) && kabirRow.includes('40000.00') && kabirRow.includes('Sunita Patil'), `full export row: ${kabirRow}`);
    const fullX = await owner.request.get(BASE + `/employees-export?format=xlsx&full=1`);
    expect(fullX.status() === 200 && /spreadsheetml/.test(fullX.headers()['content-type'] ?? ''), `full Excel export: ${fullX.status()}`);
    ok('Export all details carries the salary, managers and personal details');

    const invite = owner.getByTestId('invite-imported');
    await invite.getByTestId('invite-people').waitFor({ timeout: 15000 }).catch((err) => fail(owner, err));
    await invite.locator('input[name=deliverTo][value=both]').check();
    await save(owner, '12-invite-imported', { el: invite });
    // Issue #132: the button turns off on the first click and a second click sends nothing more.
    const sendBtn = invite.getByTestId('send-invitations');
    await sendBtn.click();
    await sendBtn.click({ timeout: 1500, force: true }).catch(() => {});
    await invite.getByTestId('invite-result').waitFor({ timeout: 30000 }).catch((err) => fail(owner, err));
    const result = await invite.getByTestId('invite-result').textContent();
    // Meera has no work email, so she is not picked to sign in; Rahul has no personal email, so "both" cannot reach
    // him: two sent, one not, and he is named.
    expect(/2 invitations sent, 1 not sent/.test(result) && /Rahul Iyer/.test(result), `invite result: ${result}`);
    const invited = await db.collection('employee_invitations').countDocuments({ ...t, employee_id: { $in: [kabir._id, zoya._id] } });
    expect(invited === 2, `expected 2 invitations, saw ${invited}`);
    expect(/completed/i.test(result), `invite result says it is finished: ${result}`);
    // The people just invited are unticked: only Rahul (not sent) remains, so the same batch cannot go out twice.
    const label = (await sendBtn.textContent()) ?? '';
    expect(/Send 1 invitation\b/.test(label), `send button after sending: ${label}`);
    await save(owner, '13-invitations-sent', { el: invite });
    ok('the imported people were invited together; the one without a personal email was named');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    ok('add employee flow passed');
  } finally {
    await b.close();
    await mongo.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
