/**
 * Employees list filters (1 December 2026, Kunal), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/employee-filters-flow.cjs # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace (Aarav) opens Employees: three filters (staff status, department, workspace), each option with
 *    the number of people it matches. Probation, interns, people who left during probation, every department and the
 *    HR Workspace people are each one click away, and the counts follow the other filters.
 * 2. In Settings > Employees list filters it renames "Interns" to "Trainees", hides "Joining soon", adds "Terminated"
 *    (people who left as terminated) and saves; the Employees list shows the change at once.
 * 3. HR (Priya) sees the editor read only until the Super Workspace hands it over in the Admin Control Centre.
 * Re-runnable: arranges its own people and puts them (and the filters) back afterwards. Fails on any browser error.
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

const takeBack = (db) => db.collection('level_permissions').updateMany({}, [{ $set: { permissions: { $unsetField: { field: 'admin.employee_filters', input: '$permissions' } } } }]);
/** Opens a filter's menu, picks an option and waits for the list to follow. */
/** Scrolls the filters near the top of the window, so a menu opened below them is in view (and in screenshots). */
const toFilters = (p) => p.getByTestId('filter-staff').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 100));
async function pick(p, dropdown, optionId, inUrl = optionId) {
  await toFilters(p);
  await p.getByTestId(`filter-${dropdown}`).locator('button[aria-haspopup]').click();
  const menu = p.getByTestId(`filter-${dropdown}-menu`);
  await menu.waitFor();
  const param = { staff: 'staff', department: 'dept', workspace: 'level' }[dropdown];
  await Promise.all([
    p.waitForURL((u) => (u.searchParams.get(param) ?? '') === inUrl),
    menu.locator(`[data-option="${optionId}"]`).click(),
  ]);
  await p.getByTestId(`filter-${dropdown}`).waitFor();
}
const count = async (p, dropdown, optionId) => {
  await p.getByTestId(`filter-${dropdown}`).locator('button[aria-haspopup]').click();
  const n = Number(await p.getByTestId(`filter-${dropdown}-menu`).locator(`[data-count="${optionId}"]`).textContent());
  await p.keyboard.press('Escape');
  return n;
};
const rowNames = (p) => p.locator('table tbody tr a[href^="/employees/"] span.font-medium').allTextContents();
const has = async (p, name) => (await rowNames(p)).some((t) => t.startsWith(name));

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  // Two demo people arranged for the flow, put back at the end.
  const keep = [];
  const arrange = async (who, set) => {
    const e = await db.collection('employees').findOne(who);
    assert(e, `demo employee ${JSON.stringify(who)} is missing`);
    keep.push({ _id: e._id, before: Object.fromEntries(Object.keys(set).map((k) => [k, e[k] ?? null])) });
    await db.collection('employees').updateOne({ _id: e._id }, { $set: set });
    return `${e.first_name} ${e.last_name}`;
  };
  try {
    await db.collection('employee_list_filters').deleteMany({});
    await takeBack(db);
    const tenantId = (await db.collection('employees').findOne({ work_email: 'operator2@demo.crew.local' })).tenant_id;
    const joined = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
    const lastDay = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    const probationEnd = new Date(Date.now() + 140 * 86_400_000).toISOString().slice(0, 10);
    // Left suddenly during probation (terminated, no resignation on record), and an intern.
    const leaver = await arrange({ first_name: 'Ganesh', last_name: 'Pawar' }, { status: 'exited', exit_type: 'termination', date_of_joining: joined, probation_end_date: probationEnd, confirmation_date: null, resignation_date: null, last_working_day: lastDay });
    const intern = await arrange({ work_email: 'operator1@demo.crew.local' }, { employment_type: 'intern' });
    const departments = await db.collection('departments').countDocuments({ tenant_id: tenantId, archived_at: null });

    // 1. The Super Workspace filters the list.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/employees');
    for (const d of ['staff', 'department', 'workspace']) await owner.getByTestId(`filter-${d}`).waitFor();
    assert((await owner.getByTestId('filter-staff').textContent()).includes('Current staff'), 'the list does not open on current staff');
    assert(!(await has(owner, leaver)), 'someone who left shows among current staff');
    await toFilters(owner);
    await shot(owner, '01-employees-filters');
    await owner.getByTestId('filter-staff').locator('button[aria-haspopup]').click();
    await owner.getByTestId('filter-staff-menu').waitFor();
    for (const label of ['On probation', 'Permanent', 'Interns', 'Left the company', 'Left during probation', 'Left without notice']) {
      await owner.getByTestId('filter-staff-menu').getByText(label, { exact: true }).waitFor();
    }
    await shot(owner, '02-staff-status-menu');
    await owner.keyboard.press('Escape');

    await pick(owner, 'staff', 'left_probation');
    assert(await has(owner, leaver), `${leaver} is not under Left during probation`);
    await pick(owner, 'staff', 'left_sudden');
    assert(await has(owner, leaver), `${leaver} is not under Left without notice`);
    await pick(owner, 'staff', 'intern');
    assert((await rowNames(owner)).length === 1 && (await has(owner, intern)), `Interns shows ${await rowNames(owner)}`);
    assert(await count(owner, 'staff', 'intern') === 1, 'the Interns count is not 1');
    ok(`Staff status: ${leaver} under Left during probation and Left without notice, ${intern} under Interns`);

    await pick(owner, 'staff', 'current', ''); // the default stays out of the address bar
    await toFilters(owner);
    await owner.getByTestId('filter-department').locator('button[aria-haspopup]').click();
    const deptMenu = owner.getByTestId('filter-department-menu');
    await deptMenu.waitFor();
    const deptOptions = await deptMenu.locator('[data-option^="dept:"]').count();
    assert(deptOptions === departments, `the department filter lists ${deptOptions} of ${departments} departments`);
    await shot(owner, '03-department-menu');
    const firstDept = deptMenu.locator('[data-option^="dept:"]').first();
    const deptId = (await firstDept.getAttribute('data-option'));
    const deptCount = Number(await deptMenu.locator(`[data-count="${deptId}"]`).textContent());
    await owner.keyboard.press('Escape');
    await pick(owner, 'department', deptId);
    const shown = Number(await owner.getByTestId('filter-department-count').textContent());
    assert(shown === deptCount, `department count ${deptCount} but ${shown} shown`);
    // The staff counts now follow the department.
    const allStaff = await count(owner, 'staff', 'current');
    assert(allStaff === deptCount, `staff counts do not follow the department (${allStaff} vs ${deptCount})`);
    await owner.getByTestId('active-filters').waitFor();
    await toFilters(owner);
    await shot(owner, '04-filtered-by-department');
    ok(`Department filter lists all ${departments} departments; counts follow the other filters`);

    await owner.getByTestId('active-filters').getByText('Clear filters').click();
    await owner.waitForURL((u) => !u.searchParams.get('dept'));
    await pick(owner, 'workspace', 'hr');
    assert(await has(owner, 'Priya Nair'), 'Priya (HR Workspace) is not under HR Workspace');
    await toFilters(owner);
    await owner.getByTestId('filter-workspace').locator('button[aria-haspopup]').click();
    await shot(owner, '05-workspace-menu');
    await owner.keyboard.press('Escape');
    ok('Workspace filter: Super, HR and Employee Workspace, no login, and each HR Workspace');

    // 2. The Super Workspace changes the filters.
    await owner.goto(BASE + '/employees?view=all');
    await owner.getByTestId('customize-filters').click();
    await owner.getByTestId('employee-filters-editor').waitFor();
    const staffCard = owner.getByTestId('filters-card-staff');
    await staffCard.locator('[data-option="intern"] input[aria-label="Option name"]').fill('Trainees');
    await staffCard.locator('[data-option="joining"]').getByRole('button', { name: 'Hide Joining soon' }).click();
    await owner.getByTestId('filters-add-staff').click();
    const added = staffCard.locator('li[data-option^="custom_"]').last();
    await added.locator('input[aria-label="Option name"]').fill('Terminated');
    await added.getByTestId('rule-editor').getByLabel('Terminated').check();
    await shot(owner, '06-editor', true);
    await owner.getByTestId('filters-save').click();
    await owner.getByTestId('filters-message').getByText('Saved').waitFor();
    await owner.goto(BASE + '/employees');
    await toFilters(owner);
    await owner.getByTestId('filter-staff').locator('button[aria-haspopup]').click();
    const menu = owner.getByTestId('filter-staff-menu');
    await menu.getByText('Trainees', { exact: true }).waitFor();
    await menu.getByText('Terminated', { exact: true }).waitFor();
    assert(await menu.getByText('Joining soon', { exact: true }).count() === 0, 'a hidden option is still offered');
    await shot(owner, '07-staff-menu-customised');
    await owner.keyboard.press('Escape');
    const terminated = (await db.collection('employee_list_filters').findOne({})).settings.staff.options.find((o) => o.label === 'Terminated').id;
    await pick(owner, 'staff', terminated);
    assert(await has(owner, leaver), `${leaver} is not under Terminated`);
    ok('Super Workspace renamed, hid and added staff status options; the list follows at once');

    // 3. HR edits only once handed over.
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/settings/employee-filters');
    await priya.getByTestId('employee-filters-editor').waitFor();
    assert(await priya.getByTestId('filters-save').count() === 0, 'HR may change the filters before the hand-over');
    current = owner;
    await owner.goto(BASE + '/control-centre');
    await owner.getByTestId('cc-area-employee_filters').waitFor();
    await owner.getByTestId('cc-handover-employee_filters').locator('summary').click();
    await owner.getByTestId('cc-switch-employee_filters-central').click();
    await owner.getByTestId('cc-message').getByText(/Handed over/).waitFor();
    current = priya;
    await priya.goto(BASE + '/settings/employee-filters');
    await priya.getByTestId('filters-save').waitFor();
    ok('HR changes the filters only after the Super Workspace hands them over');

    // Phone width.
    const phone = current = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    await phone.goto(BASE + '/employees');
    await toFilters(phone);
    await phone.getByTestId('filter-staff').locator('button[aria-haspopup]').click();
    await phone.getByTestId('filter-staff-menu').waitFor();
    const box = await phone.getByTestId('filter-staff-menu').boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 390, 'the filter menu runs off a phone screen');
    await shot(phone, '08-phone-staff-menu');
    ok('Filter menus fit a phone screen');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'employee-filters-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    process.exitCode = 1;
  } finally {
    for (const k of keep) await db.collection('employees').updateOne({ _id: k._id }, { $set: k.before }).catch(() => undefined);
    await db.collection('employee_list_filters').deleteMany({}).catch(() => undefined);
    await takeBack(db).catch(() => undefined);
    await b.close();
    await mongo.close();
  }
})();
