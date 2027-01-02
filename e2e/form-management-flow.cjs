/**
 * Form management end to end in a real browser, against a fresh demo workspace (it changes forms and adds fields, so
 * CI runs it in its own step after `pnpm db:reset`). Issue #91 (27 Nov) and full control (Kunal, 1 December 2026).
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/form-management-flow.cjs        (SHOTS=<dir> saves a screenshot of each screen)
 *
 * 1. Super Workspace, Form management: every form of the app is listed, by area. Add Employee: the first name says
 *    why it stays, Grade is deleted (and listed under Deleted fields). Leave request: the reason is renamed, required,
 *    given a placeholder and "i" text, and a custom "Cover person" field is added. Work from home: the reason is
 *    deleted, the work location renamed and moved, and a required "Laptop tag" field is added with its "i" text.
 * 1b. Issue #161: Edit employment details has its own form; Department turned off and Designation renamed there show
 *    on an employee page's Employment Edit at once, and the new designation saves.
 * 1c. Confirmation after probation: the home pop-up, Confirm or extend from the reminder link, extend and approve.
 * 2. Super Workspace hands Form management to the central HR Workspace; HR then edits a form; the old links open
 *    Form management. Taken back at the end.
 *    HR then hides an added dropdown field that holds an answer (its options and access stay), deletes it (it moves
 *    to Deleted added fields with the answer kept) and brings it back (Kunal, 4 December 2026).
 * 3. HR Workspace, Add Employee: the custom employee field is on the form, Grade is not, and no leave days are asked.
 * 4. Employee Workspace, Leave: counts, My requests, calendar, My leave types; applying follows the form.
 * 5. Employee Workspace, Work from home request: the renamed field, no reason, the added field required and saved.
 * 6. Employee Workspace, Attendance: the report templates; the Monthly Attendance Report downloads as CSV.
 * 7. The clock on the home page is the server's.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { nextYearLeaveDay } = require('./leave-flow-day.cjs');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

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
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/form-management-fail.png', fullPage: true }).catch(() => {});
  throw e;
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const see = (p, text, timeout = 20000) => p.getByText(text).first().waitFor({ timeout }).catch((e) => fail(p, e));
const dialogOf = (p) => p.locator('dialog[open]');
const iso = (d) => d.toISOString().slice(0, 10);
/** A Tuesday to Thursday at least three days away in the current year. */
function leaveDay() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 3);
  while (![2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  // Last days of December: a Tuesday to Thursday next January instead of refusing to run.
  if (d.getUTCFullYear() !== new Date().getUTCFullYear()) return nextYearLeaveDay(2, [2, 3, 4]);
  return iso(d);
}

async function signIn(b, email, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true, ...opts });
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

/** Waits for the auto-save of the Form management page. */
async function saved(p) {
  await p.getByTestId('form-save-status').filter({ hasText: 'All changes saved' }).waitFor({ timeout: 15000 }).catch((e) => fail(p, e));
}

/** Adds a short text custom field (forms of a record type: employees, leave, assets...). */
async function addField(p, label) {
  await p.getByTestId('form-add-field').click();
  const fd = dialogOf(p);
  await fd.getByLabel('Label').fill(label);
  await fd.getByLabel('Field type').selectOption('short_text');
  await fd.getByRole('button', { name: 'Save field' }).click();
  await p.getByRole('list', { name: 'Custom fields' }).getByText(label).waitFor({ timeout: 15000 }).catch((e) => fail(p, e));
}

/** Opens a form from the picker. */
async function pick(p, key, title) {
  await p.getByTestId('form-picker').getByTestId(`form-pick-${key}`).click();
  await p.waitForURL(new RegExp(`form=${key}`));
  await p.getByTestId('form-current').getByText(title, { exact: false }).first().waitFor();
}

/** Renames a field in its row (saved when the box is left). */
async function rename(p, builtIn, name) {
  const box = p.getByLabel(`Label for ${builtIn}`, { exact: true });
  await box.fill(name);
  await box.press('Enter');
  await saved(p);
}

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  const asOwner = await apiAs('owner@demo.crew.local');
  const reason = `Why are you away ${stamp}`;
  const cover = `Cover person ${stamp}`;
  const blood = `Blood group ${stamp}`;
  const workplace = `HR Workplace ${stamp}`;
  const ok2 = (x) => { expect(x && x.id, `no field made: ${JSON.stringify(x)}`); return x; };
  try {
    // 1. Super Workspace: Form management.
    const owner = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/settings/forms');
    const picker = owner.getByTestId('form-picker');
    for (const key of ['add_employee', 'employee_profile', 'employee_employment', 'leave_request', 'request_wfh', 'request_leave_cl', 'expense_claim', 'helpdesk_case', 'goal', 'asset', 'bgv_case', 'candidate', 'client']) {
      await picker.getByTestId(`form-pick-${key}`).waitFor();
    }
    await owner.getByTestId('form-search').fill('home');
    await picker.getByTestId('form-pick-request_wfh').waitFor();
    expect(await picker.getByTestId('form-pick-asset').count() === 0, 'the search should narrow the list of forms');
    await owner.getByTestId('form-search').fill('');
    await owner.getByTestId('form-current').getByText('Add Employee').first().waitFor();
    // Only the first name stays, and the page says why.
    await owner.getByTestId('form-core-firstName').waitFor();
    expect(await owner.getByLabel('Delete Last name', { exact: true }).count() === 1, 'Last name should be deletable');
    expect(await owner.getByLabel('Delete First name', { exact: true }).count() === 0, 'First name must not be deletable');
    await owner.getByLabel('Delete Grade', { exact: true }).click();
    await owner.getByTestId('form-delete-confirm').click();
    await saved(owner);
    await owner.getByTestId('form-deleted').getByText('Grade').waitFor();
    await save(owner, '01-add-employee-form');

    await pick(owner, 'employee_profile', 'Employee profile');
    await addField(owner, blood);
    ok('Super Workspace: every form listed and searchable; Add Employee deletes Grade, keeps the first name with its reason; a custom employee field added');

    await pick(owner, 'leave_request', 'Leave request');
    await owner.getByLabel('Required: Reason', { exact: true }).check();
    await saved(owner);
    await rename(owner, 'Reason', reason);
    await owner.getByRole('button', { name: /^(Details|i text set) for Reason$/ }).click();
    let d = dialogOf(owner);
    await d.getByLabel('Placeholder for Reason').fill('For example: family function');
    await d.getByTestId('form-info-text').fill('Your approver reads this before deciding.');
    await d.getByTestId('form-details-save').click();
    await saved(owner);
    await addField(owner, cover);
    await save(owner, '02-leave-request-form');
    const rules = await asOwner('GET', '/forms/leave_request');
    const r0 = rules.resolved.find((f) => f.key === 'reason');
    expect(r0.required && r0.label === reason && r0.info === 'Your approver reads this before deciding.', `the reason rule did not save: ${JSON.stringify(rules.resolved)}`);
    ok('Super Workspace: the Leave request reason is renamed, required, with a placeholder and "i" text; a custom field added');

    await pick(owner, 'request_wfh', 'Work From Home');
    await owner.getByLabel('Delete Reason for WFH', { exact: true }).click();
    await owner.getByTestId('form-delete-confirm').click();
    await saved(owner);
    await rename(owner, 'Work location', 'Working from');
    await owner.getByTestId('form-add-extra').click();
    d = dialogOf(owner);
    await d.getByTestId('form-extra-label').fill('Laptop tag');
    await d.getByTestId('form-extra-info').fill('The asset tag on the laptop you take home.');
    await d.getByTestId('form-extra-required').check();
    await d.getByTestId('form-extra-save').click();
    await saved(owner);
    await owner.getByTestId('form-extras-card').getByText('Added field').first().waitFor();
    await owner.getByTestId('form-preview').click();
    const preview = owner.getByTestId('form-preview-body');
    await preview.getByText('Laptop tag').waitFor();
    expect(await preview.getByText('Reason for WFH').count() === 0, 'the deleted reason still shows in the preview');
    await save(owner, '03-wfh-preview');
    await owner.keyboard.press('Escape');
    const wfhRules = await asOwner('GET', '/forms/request_wfh');
    expect(wfhRules.resolved.find((f) => f.key === 'reason').deleted, 'the WFH reason is not deleted');
    expect(wfhRules.extras.some((x) => x.label === 'Laptop tag' && x.required && !x.deleted), 'the Laptop tag field did not save');
    ok('Super Workspace: the Work from home form drops its reason, renames the location and gets a required added field');

    // 1b. Issue #161: Edit employment details on an employee page follows its own form in Form management.
    await pick(owner, 'employee_employment', 'Edit employment details');
    await owner.getByRole('switch', { name: 'Show Department', exact: true }).click();
    await saved(owner);
    await rename(owner, 'Designation', 'Job title');
    const empRules = await asOwner('GET', '/forms/employee_employment');
    expect(!empRules.resolved.find((f) => f.key === 'departmentId').visible, 'Department is still shown on Edit employment details');
    const people = await asOwner('GET', '/employees?limit=50');
    const target = people.items.find((x) => x.status !== 'exited' && x.workEmail !== 'owner@demo.crew.local');
    const designations = await asOwner('GET', '/designations');
    const title = designations.find((x) => x.id !== target.designationId);
    await owner.goto(`${BASE}/employees/${target.id}`);
    await owner.getByTestId('overview-employment-edit').click();
    const empForm = owner.getByTestId('employment-form');
    await empForm.waitFor();
    // The form's rules arrive after the dialog opens: the renamed field shows, the turned-off one does not.
    await empForm.getByText('Job title', { exact: true }).waitFor();
    expect(await owner.getByTestId('employment-department').count() === 0, 'Department is offered although it is turned off');
    for (const id of ['employment-designation', 'employment-manager', 'employment-hr-manager', 'employment-location', 'employment-type', 'employment-grade']) await owner.getByTestId(id).waitFor();
    await owner.getByTestId('employment-designation').selectOption(title.id);
    await owner.getByTestId('employment-reason').fill(`New title ${stamp}`);
    await owner.getByTestId('employment-save').click();
    await empForm.waitFor({ state: 'hidden' });
    await owner.getByTestId('employment-card').getByText(title.name, { exact: true }).first().waitFor();
    const after = await asOwner('GET', `/employees/${target.id}`);
    expect(after.designationId === title.id, `the designation did not save: ${after.designationId}`);
    await save(owner, '03b-employment-edit');
    ok('Super Workspace: Edit employment details follows Form management (Department off, Designation renamed) and saves the new designation');

    // 1c. Confirmation after probation (10 December 2026): Confirmed on 20 days ahead puts them on probation; the
    // reminder link opens Confirm or extend on their page; extending moves the date; the home pop-up lists them.
    const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const longDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    await asOwner('PUT', `/employees/${target.id}/employment`, { confirmationDate: inDays(20), hrManagerEmployeeId: null, reason: `Probation review ${stamp}` });
    expect((await asOwner('GET', `/employees/${target.id}`)).status === 'probation', 'a future Confirmed on date should put them on probation');
    await owner.evaluate(() => localStorage.setItem('crew-reminders', 'on'));
    await owner.goto(BASE + '/');
    const popup = owner.getByTestId('confirmations-popup');
    await popup.getByTestId(`confirmation-due-${target.id}`).waitFor();
    await save(owner, '03c-confirmations-popup');
    await owner.getByTestId('confirmations-later').click();
    await owner.evaluate(() => localStorage.removeItem('crew-reminders'));
    await owner.goto(`${BASE}/employees/${target.id}?confirm=1`);
    const decision = owner.getByTestId('confirmation-dialog');
    await decision.waitFor();
    await owner.getByTestId('confirmation-extend').click();
    await owner.getByTestId('confirmation-new-date').fill(inDays(50));
    await owner.getByTestId('confirmation-extend-save').click();
    await decision.waitFor({ state: 'hidden' });
    await owner.getByTestId('confirmation-card').getByText(longDate(inDays(50)), { exact: false }).waitFor();
    const extended = await asOwner('GET', `/employees/${target.id}`);
    expect(extended.confirmationDate === inDays(50) && extended.status === 'probation', `probation not extended: ${extended.confirmationDate} ${extended.status}`);
    // Go ahead: approved, and they become permanent on the date by themselves.
    await owner.getByTestId('confirmation-open').click();
    await owner.getByTestId('confirmation-approve').click();
    await owner.getByTestId('confirmation-card').getByText('Approved', { exact: false }).waitFor();
    await asOwner('PUT', `/employees/${target.id}/employment`, { confirmationDate: inDays(0), reason: `Confirmed ${stamp}` });
    ok('Confirmation: the home pop-up lists the probation ending; the reminder link opens Confirm or extend; extended, then approved');

    await owner.goto(BASE + '/settings/forms?form=request_wfh');
    await owner.getByTestId('form-rules').waitFor();

    // 2. Hand Form management to the central HR Workspace.
    const hr = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/settings/forms?form=request_wfh');
    await hr.getByTestId('form-rules').waitFor();
    expect(await hr.getByTestId('form-add-extra').count() === 0, 'HR must not change forms before the hand-over');
    await owner.getByTestId('form-managers').locator('summary').click();
    const central = owner.getByTestId('form-manager-central');
    await central.getByRole('switch').click();
    await central.getByText('Manages forms').waitFor({ timeout: 15000 }).catch((e) => fail(owner, e));
    await save(owner, '04-who-manages-forms');
    await hr.reload();
    await hr.getByTestId('form-add-extra').waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    await rename(hr, 'Work location', 'Working from today');
    expect((await asOwner('GET', '/forms/request_wfh')).resolved.find((f) => f.key === 'workLocation').label === 'Working from today', 'HR could not change the form after the hand-over');
    await hr.goto(BASE + '/settings/custom-fields?entity=leave_request');
    await hr.waitForURL(/\/settings\/forms\?form=leave_request/, { timeout: 15000 }).catch((e) => fail(hr, e));
    await hr.getByRole('list', { name: 'Custom fields' }).getByText(cover).waitFor();
    ok('Super Workspace hands Form management to an HR Workspace, which then changes a form; old links open Form management');

    // 2b. HR hides, deletes and brings back an added dropdown field that holds an answer (4 December 2026).
    const wp = ok2(await asOwner('POST', '/custom-fields', { entity: 'employee', label: workplace, type: 'dropdown', viewRoles: ['hr_workspace'], options: [{ value: 'qwerty', label: 'qwerty' }, { value: 'asd', label: 'asd' }] }));
    const someone = await db.collection('employees').findOne({ first_name: 'Sunita', last_name: 'Patil' });
    await asOwner('PUT', `/custom-fields/values/employee/${someone._id}`, { values: { [wp.key]: 'qwerty' } });
    await hr.goto(BASE + '/settings/forms?form=add_employee');
    const wpRow = hr.getByTestId(`custom-field-${wp.key}`);
    await wpRow.getByText('1 in use').waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    await hr.getByTestId(`custom-show-${wp.key}`).click();
    await wpRow.getByText('Hidden', { exact: true }).waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    expect(await hr.getByText('Some fields need attention').count() === 0, 'hiding the added field was refused');
    const hiddenWp = (await asOwner('GET', '/custom-fields?entity=employee')).find((f) => f.id === wp.id);
    expect(!hiddenWp.enabled && hiddenWp.options.length === 2 && hiddenWp.viewRoles.includes('hr_workspace'), `hiding changed more than the switch: ${JSON.stringify(hiddenWp)}`);
    await save(hr, '04b-added-field-hidden');
    await hr.getByLabel(`Delete ${workplace}`, { exact: true }).click();
    await hr.getByText('The answers on 1 record are kept').waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    const deletedCard = hr.getByTestId('custom-fields-deleted');
    await deletedCard.getByText(workplace).waitFor();
    await deletedCard.getByText('1 answer kept').waitFor();
    expect(await wpRow.count() === 0, 'the deleted field is still on the form');
    await save(hr, '04c-added-field-deleted');
    await hr.getByLabel(`Bring back ${workplace}`, { exact: true }).click();
    await wpRow.getByText('1 in use').waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    ok('HR Workspace: an added field with an answer is hidden (options kept), deleted (answer kept) and brought back');

    // 3. HR Workspace: Add Employee follows the form.
    await hr.goto(BASE + '/employees');
    await hr.getByRole('button', { name: 'Add employee', exact: true }).click();
    const hire = dialogOf(hr);
    await hire.getByTestId('hire-custom-fields').getByText(blood).waitFor({ timeout: 15000 }).catch((e) => fail(hr, e));
    await hire.locator('input[name=firstName]').fill('Form');
    await hire.locator('input[name=lastName]').fill(`Check ${stamp}`);
    // Add Employee asks for the personal phone and both emails by default (1 December 2026).
    await hire.locator('input[name=phone]').fill(`+91 98222 ${String(Date.now()).slice(-5)}`);
    await hire.locator('input[name=workEmail]').fill(`form.${stamp}@demo.crew.local`);
    await hire.locator('input[name=personalEmail]').fill(`form.${stamp}@gmail.example`);
    await hire.getByRole('button', { name: 'Next: Employment' }).click();
    await hire.locator('h3', { hasText: 'Employment' }).waitFor().catch((e) => fail(hr, e));
    expect(await hire.locator('input[name=grade]').count() === 0, 'Grade is hidden on Add Employee but still shown');
    expect(await hire.getByTestId('hire-leave').count() === 0, 'the registration form still asks for leave days');
    await hire.locator('[data-testid=hire-leave-rules], [data-testid=hire-leave-later]').first().waitFor();
    await save(hr, '03-add-employee');
    await hr.keyboard.press('Escape');
    ok('HR Workspace: Add Employee shows the custom field, hides Grade and asks for no leave days');

    // 4. Employee Workspace: the Leave page.
    const day = leaveDay();
    const op = await signIn(b, 'operator2@demo.crew.local');
    await op.goto(BASE + `/leave?month=${day.slice(0, 7)}`);
    const top = async (id) => (await op.getByTestId(id).boundingBox()).y;
    await op.getByTestId('my-requests').waitFor();
    const [requestsY, calendarY, typesY] = [await top('my-requests'), await top('leave-calendar'), await top('my-leave-types')];
    expect(requestsY < calendarY && calendarY < typesY, `Leave page order is wrong: requests ${requestsY}, calendar ${calendarY}, types ${typesY}`);
    expect(await top('leave-balances') < requestsY, 'the leave count cards should come before My requests');
    ok('Employee Workspace: counts, My requests, calendar, then My leave types at the bottom');

    await op.getByTestId('leave-calendar').locator(`button[data-date="${day}"]`).click();
    d = dialogOf(op);
    const optionOf = (name) => d.locator('select[name=leaveTypeId]').evaluate((el, n) => [...el.options].find((o) => o.text.startsWith(n))?.value, name);
    await d.locator('select[name=leaveTypeId]').selectOption(await optionOf('Casual Leave'));
    await d.getByText(reason).waitFor();
    expect(await d.locator('textarea[name=reason]').getAttribute('placeholder') === 'For example: family function', 'the reason placeholder is not the one set');
    await d.getByLabel(cover).fill('Ravi Kumar');
    await d.getByRole('button', { name: 'Submit request' }).click();
    await d.getByText(`${reason} is required`).waitFor();
    await d.locator('textarea[name=reason]').fill('Family function');
    await d.getByRole('button', { name: 'Submit request' }).click();
    await op.getByTestId('leave-sent').waitFor();
    await save(op, '04-leave-sent');
    const req = await db.collection('leave_requests').findOne({ reason: 'Family function', start_date: day });
    expect(req, 'the leave request was not saved');
    const field = await db.collection('custom_fields').findOne({ label: cover });
    const value = await db.collection('custom_field_values').findOne({ field_id: field._id, record_id: req._id });
    expect(value?.value === 'Ravi Kumar', `the custom leave field was not saved: ${JSON.stringify(value)}`);
    ok('Employee Workspace: the leave form asks for the renamed reason, refuses it empty and saves the custom field');

    const requests = op.getByTestId('my-requests');
    await requests.getByText('Family function').first().waitFor();
    await op.getByTestId('my-requests-toggle').click();
    expect(await op.getByTestId('my-requests-toggle').getAttribute('aria-expanded') === 'false', 'My requests did not collapse');
    await requests.getByText('Family function').first().waitFor({ state: 'hidden' });
    await op.getByTestId('my-requests-toggle').click();
    await requests.getByText('Family function').first().waitFor();
    ok('Employee Workspace: My requests collapses and expands');

    // 5. Employee Workspace: the Work from home request follows its form.
    await op.goto(BASE + '/requests/new?kind=wfh');
    await op.getByText('Working from today').first().waitFor({ timeout: 15000 }).catch((e) => fail(op, e));
    expect(await op.getByTestId('reason').count() === 0, 'the deleted reason is still on the Work from home form');
    const laptop = op.locator('[data-extra=x_laptop_tag]');
    await laptop.waitFor();
    await op.getByTestId('work-location').fill('Home, Sector 62 Noida');
    // The added field is required: Submit waits for it.
    expect(await op.getByTestId('send-request').isDisabled(), 'Submit should wait for the required Laptop tag');
    await laptop.fill(`LT-${stamp}`);
    expect(await op.getByTestId('send-request').isEnabled(), 'Submit should be on once the Laptop tag is filled in');
    await save(op, '05-wfh-request');
    await op.getByTestId('send-request').click();
    await op.waitForURL(/\/requests\/[0-9a-f-]{36}\?sent=1/, { timeout: 20000 }).catch((e) => fail(op, e));
    await op.getByText(`LT-${stamp}`).first().waitFor();
    const laptopValue = await db.collection('form_values').findOne({ form_key: 'request_wfh', 'values.x_laptop_tag': `LT-${stamp}` });
    expect(laptopValue, 'the Laptop tag was not saved with the request');
    ok('Employee Workspace: the Work from home form has the renamed field, no reason, and the required added field saved with the request');

    // 6. Employee Workspace: report templates in the export dialog.
    await op.goto(BASE + '/attendance');
    await op.getByRole('button', { name: 'Export my attendance' }).click();
    const ed = op.getByTestId('attendance-export-dialog');
    await ed.waitFor();
    const kinds = await ed.getByTestId('export-report').evaluate((el) => [...el.options].map((o) => o.value));
    for (const k of ['standard', 'leave_details', 'monthly_present', 'monthly_performance', 'datewise_performance', 'monthly_attendance', 'monthly_summary', 'in_out']) expect(kinds.includes(k), `the export dialog has no ${k} report`);
    await ed.getByTestId('export-report').selectOption('monthly_attendance');
    await ed.getByTestId('export-format').selectOption('csv');
    await save(op, '05-export-report');
    const href = await ed.getByTestId('export-download').getAttribute('href');
    expect(/report=monthly_attendance/.test(href) && /format=csv/.test(href), `the download link misses the report: ${href}`);
    const res = await op.request.get(new URL(href, BASE).toString());
    expect(res.ok(), `report download failed: ${res.status()} ${await res.text()}`);
    const lines = (await res.text()).replace(/^﻿/, '').trim().split('\r\n');
    expect(/^Emp Code,Name,Department,D01,/.test(lines[1]), `not the Monthly Attendance Report: ${lines[1]}`);
    expect(lines.slice(2, -1).length === 1, `an Employee Workspace export should hold only their own row: ${lines.length}`);
    ok('Employee Workspace: the export dialog offers the report templates; the Monthly Attendance Report downloads with their own row');

    // 7. The server clock: the browser's clock is four hours off, the home page still shows the server's time.
    const skewed = await signIn(b, 'operator2@demo.crew.local');
    await skewed.clock.install({ time: new Date(Date.now() - 4 * 3600_000) });
    await skewed.goto(BASE + '/');
    await skewed.waitForTimeout(1500);
    const shown = (await skewed.getByTestId('home-header').innerText()).replace(/\s+/g, ' ');
    // Since PR #214 the header shows the time in the device's own zone (the browser's), not the workspace's.
    const tz = await skewed.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    // The header's own format: 12-hour with minutes.
    const fmt = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(t).replace(/\s+/g, ' ');
    const near = [-1, 0, 1].map((m) => fmt(new Date(Date.now() + m * 60_000)));
    expect(near.some((t) => shown.includes(t)), `the home page does not show the server time (${near.join(' / ')}); it shows: ${shown}`);
    ok('The home page clock follows the server, not the laptop');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('form management flow passed');
  } finally {
    // Leave the demo workspace as it was for anyone running flows after this one.
    await asOwner('PUT', '/forms/managers', { groupId: 'central', on: false }).catch((e) => console.log(`cleanup: ${e.message}`));
    for (const key of ['leave_request', 'request_wfh', 'employee_employment']) await asOwner('PUT', `/forms/${key}`, { fields: {}, extras: [] }).catch((e) => console.log(`cleanup: ${e.message}`));
    await asOwner('PUT', '/forms/add_employee', { workEmailDomains: [], enforceWorkEmailDomain: false, fields: {} }).catch(() => {});
    for (const label of [cover, blood, workplace]) {
      const f = await db.collection('custom_fields').findOne({ label });
      // Archiving counts as a delete: confirmed with the password first, like the person would.
      if (f) await asOwner('POST', '/me/delete-confirmation', { password: PASSWORD }).then(() => asOwner('POST', `/custom-fields/${f._id}/archive`, { archived: true })).catch((e) => console.log(`cleanup: ${e.message}`));
    }
    await b.close();
    await mongo.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
