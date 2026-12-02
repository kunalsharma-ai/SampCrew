/**
 * Organization Hierarchy, role tags and job details on the profile (1 December 2026, Kunal), end to end in the Web
 * Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/org-hierarchy-flow.cjs    # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. The Super Workspace (Aarav) opens Organization Hierarchy from the menu, starts it from the reporting lines and
 *    adds a founder box typed by name ("Manish Arora, CEO & Founder") that heads the whole tree.
 * 2. It gives Sunita Patil the role tag "Assembly Manager" from her box; the tag shows on the tree and in Employees.
 * 3. On Neha's profile it changes her HR manager to Priya; Neha's profile then shows her reporting manager and HR
 *    manager as cards with their role tags.
 * 4. Neha (Employee Workspace) sees the hierarchy read only, finds herself, and sees the tag next to Sunita's name.
 * 5. HR (Priya) cannot change the hierarchy until the Super Workspace hands it over in the Admin Control Centre.
 * Fails on any browser error.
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

// The hand-over switch is stored under the literal key "admin.hierarchy", so it is removed with $unsetField.
const takeBack = (db) => db.collection('level_permissions').updateMany({}, [{ $set: { permissions: { $unsetField: { field: 'admin.hierarchy', input: '$permissions' } } } }]);
const menuLinks = async (p) => p.locator('nav[aria-label="Main"] a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
const node = (p, name) => p.locator(`[data-testid=oh-node][data-name="${name}"]`);

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  let current;
  try {
    await db.collection('org_chart_nodes').deleteMany({});
    // Re-runnable: no role tags and no hand-over left from an earlier run.
    await db.collection('employees').updateMany({}, { $unset: { role_tags: '' } });
    await db.collection('org_charts').updateMany({}, { $unset: { role_tag_catalogue: '', role_tag_settings: '' } });
    await takeBack(db);
    // 1. The Super Workspace builds the hierarchy.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.getByRole('navigation', { name: 'Main' }).waitFor();
    assert((await menuLinks(owner)).includes('/organization-hierarchy'), 'the Super Workspace menu has no Organization Hierarchy');
    await owner.goto(BASE + '/organization-hierarchy');
    await owner.getByTestId('org-hierarchy').waitFor();
    await shot(owner, '01-empty');
    await owner.getByTestId('oh-generate').click();
    await owner.getByTestId('oh-generate-go').click();
    await node(owner, 'Sunita Patil').waitFor();
    const people = Number(await owner.getByTestId('oh-stat-people').textContent());
    assert(people >= 10, `the generated hierarchy has only ${people} people`);
    // Neha sits under Sunita, her reporting manager.
    assert(await owner.locator('li', { has: node(owner, 'Sunita Patil') }).locator(`[data-testid=oh-node][data-name="Neha Deshmukh"]`).count() > 0, 'Neha is not under Sunita');
    await owner.getByTestId('oh-add-top').first().click();
    await owner.getByTestId('oh-kind-founder').click();
    await owner.getByRole('tab', { name: 'Someone not on SampCrew' }).click();
    await owner.getByTestId('oh-name').fill('Manish Arora');
    await owner.getByRole('dialog').getByTestId('oh-title').fill('CEO & Founder');
    await owner.getByTestId('oh-save').click();
    await node(owner, 'Manish Arora').waitFor();
    // The founder heads the tree: the Managing Director now sits under Manish.
    assert(await owner.locator('li', { has: node(owner, 'Manish Arora') }).locator('[data-testid=oh-node][data-name="Aarav Mehta"]').count() > 0, 'the founder box does not head the tree');
    await owner.waitForTimeout(900);
    await shot(owner, '02-tree-super', true);
    ok(`Super Workspace started the hierarchy from reporting lines (${people} people) and added the founder box`);

    // 2. A role tag from the hierarchy.
    await node(owner, 'Sunita Patil').locator('button').first().click();
    await owner.getByTestId('oh-details').waitFor();
    await owner.getByTestId('oh-details').getByTestId('edit-role-tags').click();
    await owner.getByTestId('role-tag-label').fill('Assembly Manager');
    await owner.getByTestId('role-kind-manager').click();
    await owner.getByTestId('add-role-tag').click();
    await shot(owner, '03-role-tags-editor');
    await owner.getByTestId('save-role-tags').click();
    await owner.getByTestId('save-role-tags').waitFor({ state: 'hidden' });
    await owner.keyboard.press('Escape');
    await owner.goto(BASE + '/organization-hierarchy');
    await node(owner, 'Sunita Patil').getByText('Assembly Manager').waitFor();
    await owner.goto(BASE + '/employees');
    await owner.getByText('Assembly Manager').first().waitFor();
    await shot(owner, '04-employees-tags');
    ok('Role tag "Assembly Manager" shows on the hierarchy and in the Employees list');

    // 2b. The Super Workspace's list of leadership designations: add one, then give it from the list.
    await owner.goto(BASE + '/organization-hierarchy');
    await owner.getByTestId('oh-tag-setup').click();
    await owner.getByTestId('oh-catalogue').getByText('Founder').first().waitFor();
    await owner.getByTestId('oh-catalogue-label').fill('Quality Head');
    await owner.getByTestId('oh-catalogue-add').click();
    await shot(owner, '04b-leadership-designations');
    await owner.getByTestId('oh-tag-setup-save').click();
    await owner.getByRole('dialog').getByText('Saved.', { exact: false }).waitFor();
    await owner.keyboard.press('Escape');
    const chart = await db.collection('org_charts').findOne({});
    assert((chart.role_tag_catalogue ?? []).some((i) => i.label === 'Quality Head'), 'the new designation was not saved');
    await node(owner, 'Farhan Qureshi').locator('button').first().click();
    await owner.getByTestId('oh-details').getByTestId('edit-role-tags').click();
    await owner.getByTestId('role-tag-catalogue').getByText('Quality Head').click();
    await owner.getByTestId('save-role-tags').click();
    await owner.getByTestId('save-role-tags').waitFor({ state: 'hidden' });
    await owner.keyboard.press('Escape');
    const farhan = await db.collection('employees').findOne({ work_email: 'qa.lead@demo.crew.local' });
    assert((farhan.role_tags ?? []).some((t) => t.label === 'Quality Head'), 'the tag from the list was not saved');
    const history = await db.collection('audit_events').countDocuments({ action: 'employee.role_tags_changed' });
    assert(history >= 2, 'tag changes are not in the audit history');
    ok('Super Workspace added "Quality Head" to the leadership designations and gave it from the list; both changes are in the history');

    // 3. Job and reporting details on Neha's profile.
    const neha = await db.collection('employees').findOne({ work_email: 'operator2@demo.crew.local' });
    const priyaId = (await db.collection('employees').findOne({ work_email: 'hr.admin@demo.crew.local' }))._id;
    await owner.goto(`${BASE}/profile/${neha._id}?tab=professional`);
    await owner.getByTestId('manager-card-manager').getByText('Sunita Patil').waitFor();
    await owner.getByTestId('edit-professional').click();
    await owner.getByTestId('pro-hr-manager').selectOption(String(priyaId));
    await owner.getByTestId('save-professional').click();
    await owner.getByTestId('manager-card-hr').getByText('Priya Nair').waitFor();
    await shot(owner, '05-profile-professional-super', true);
    ok("Super Workspace changed Neha's HR manager from her profile");

    // 4. Neha sees it all, read only.
    const nehaPage = current = await signIn(b, 'operator2@demo.crew.local');
    assert((await menuLinks(nehaPage)).includes('/organization-hierarchy'), 'the Employee Workspace menu has no Organization Hierarchy');
    await nehaPage.goto(BASE + '/organization-hierarchy');
    await node(nehaPage, 'Sunita Patil').getByText('Assembly Manager').waitFor();
    assert((await nehaPage.getByTestId('oh-add-top').count()) === 0, 'the Employee Workspace may change the hierarchy');
    await nehaPage.getByTestId('oh-find-me').click();
    await nehaPage.locator('[data-testid=oh-node].oh-found').waitFor();
    await nehaPage.waitForTimeout(600);
    await shot(nehaPage, '06-tree-employee-find-me');
    await nehaPage.goto(BASE + '/profile?tab=professional');
    await nehaPage.getByTestId('manager-card-manager').getByText('Assembly Manager').waitFor();
    await nehaPage.getByTestId('manager-card-hr').getByText('Priya Nair').waitFor();
    assert((await nehaPage.getByTestId('edit-professional').count()) === 0, 'Neha may edit her own job details');
    await shot(nehaPage, '07-my-profile-managers');
    ok('Employee Workspace sees the hierarchy read only, finds herself, and sees her managers with their tags');

    // Phone width: the list view.
    const phone = await signIn(b, 'operator1@demo.crew.local', { width: 390, height: 844 });
    await phone.goto(BASE + '/organization-hierarchy');
    await phone.getByTestId('oh-list-node').first().waitFor();
    await phone.waitForTimeout(600);
    await shot(phone, '08-phone-list', true);
    ok('Phone width opens the list view');

    // 5. HR changes it only once handed over.
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/organization-hierarchy');
    await node(priya, 'Manish Arora').waitFor();
    assert((await priya.getByTestId('oh-add-top').count()) === 0, 'HR may change the hierarchy before the hand-over');
    current = owner;
    await owner.goto(BASE + '/control-centre');
    await owner.getByTestId('cc-area-hierarchy').waitFor();
    await owner.getByTestId('cc-handover-hierarchy').locator('summary').click();
    await owner.getByTestId('cc-switch-hierarchy-central').click();
    await owner.getByTestId('cc-message').getByText(/Handed over/).waitFor();
    current = priya;
    await priya.goto(BASE + '/organization-hierarchy');
    await priya.getByTestId('oh-add-top').first().waitFor();
    ok('HR changes the hierarchy only after the Super Workspace hands it over');
    await takeBack(db);

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'org-hierarchy-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(e);
    process.exitCode = 1;
  } finally {
    await b.close();
    await mongo.close();
  }
})();
