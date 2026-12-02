/**
 * First-login company setup and the first hire, in a real browser.
 *
 *   pnpm db:reset            # fresh demo workspace
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/setup-flow.cjs
 *
 * 1. A new company signs up and is taken to company setup before anything else.
 * 2. The admin fills in the company profile, adds a location, and keeps the ready-made departments and designations.
 * 3. Finishing setup opens the guided hire. The admin adds a designation and a shift without leaving it, uploads a
 *    photo, and creates the SampCrew login with a temporary password, which is shown once.
 * 4. The new employee signs in with the temporary password and has to choose their own before going on.
 * 5. The employee changes, removes and re-uploads their own photo; the admin changes and removes it from the profile.
 * 6. The admin sees the login ID and status on the profile, resets the password (shown once), and locks and unlocks it.
 * Fails on any browser error.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { deletePassword } = require('./delete-password.cjs');
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';

const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource.*40[134]/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
// A real 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const b = await chromium.launch();
  const stamp = Date.now();
  const slug = `setup-${stamp}`;
  const adminEmail = `admin@${slug}.test`;
  const adminPassword = 'Setup-Admin-Pass-2026!';
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const admin = await ctx.newPage();
  deletePassword(admin, adminPassword);
  watch(admin, 'admin');
  try {
    // 1. Sign up.
    await admin.goto(BASE + '/signup');
    await admin.getByLabel('Company name').fill(`Setup Works ${stamp % 10000}`);
    await admin.getByLabel('Workspace address').fill(slug);
    await admin.fill('input[name=fullName]', 'Asha Admin');
    await admin.fill('input[name=email]', adminEmail);
    await admin.fill('input[name=password]', adminPassword);
    await admin.getByText('I agree to the SAMPLEDGE terms').click();
    await admin.getByRole('button', { name: 'Create workspace' }).click();
    await admin.waitForURL((u) => u.pathname === '/setup', { timeout: 20000 });
    ok('a new workspace opens company setup first');

    // 2. Company, location, departments, designations.
    await admin.locator('select[name=industry]').selectOption('manufacturing');
    await admin.locator('select[name=companySize]').selectOption('51-200');
    await admin.fill('input[name=legalName]', 'Setup Works Private Limited');
    await admin.fill('input[name=contactEmail]', `hr@${slug}.test`);
    await admin.getByRole('button', { name: 'Save and continue' }).click();
    await admin.getByLabel('Location name').waitFor();
    await admin.getByLabel('Location name').fill('Pune plant');
    await admin.getByLabel('City').fill('Pune');
    await admin.getByRole('button', { name: 'Add location' }).click();
    await admin.locator('[aria-label="Locations added"]').getByText('Pune plant').waitFor();
    await admin.getByRole('button', { name: 'Continue' }).click();
    await admin.locator('[aria-label="Suggested departments"]').getByText('Production').waitFor();
    await admin.getByRole('button', { name: /^Add \d+ and continue$/ }).click();
    await admin.locator('[aria-label="Suggested designations"]').getByText('Machine Operator').waitFor();
    await admin.getByRole('button', { name: /^Add \d+ and continue$/ }).click();
    // The summary shows what was added once the page has refreshed.
    await admin.getByText('You are ready to add employees').waitFor();
    for (const label of ['Locations', 'Departments', 'Designations']) await admin.locator('li', { hasText: new RegExp(`^${label}[1-9]\\d* added`) }).waitFor();
    await admin.waitForLoadState('networkidle');
    ok('company profile saved, a location added and the ready-made manufacturing departments and designations kept');

    await admin.getByRole('button', { name: 'Finish setup and add the first employee' }).click();
    await admin.waitForURL(/\/employees\?create=employee/, { timeout: 15000 });
    const dialog = admin.locator('dialog[open]');
    await dialog.locator('input[name=firstName]').waitFor();
    ok('finishing setup opens the guided hire');

    // 3. The first hire.
    const email = `ravi.${stamp}@${slug}.test`;
    const shot = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crew-')), 'ravi.png');
    fs.writeFileSync(shot, PNG);
    await dialog.locator('input[name=firstName]').fill('Ravi');
    await dialog.locator('input[name=lastName]').fill('Kale');
    await dialog.locator('input[name=workEmail]').fill(email);
    // Add Employee asks for the personal phone and personal email by default (1 December 2026).
    await dialog.locator('input[name=personalEmail]').fill(`ravi.${stamp}@gmail.example`);
    await dialog.locator('input[name=phone]').fill(`+91 98200 ${String(stamp).slice(-5).padStart(5, '0')}`);
    await dialog.locator('input[type=file][accept*="image"]').setInputFiles(shot);
    await dialog.getByRole('button', { name: 'Next: Employment' }).click();
    await dialog.locator('h3', { hasText: 'Employment' }).waitFor();
    // The designation field suggests the workspace's own titles first, then the ready-made library; any title can be typed.
    const designations = await dialog.locator('#hire-designations option').evaluateAll((os) => os.map((o) => `${o.value}|${o.label}`));
    expect(designations.includes('Machine Operator|In use'), `designations missing: ${designations.slice(0, 20).join(', ')}`);
    // Typing a name that is already on the list (in any case) uses it instead of adding it twice.
    await dialog.locator('input[name=designation]').fill('machine operator');
    expect((await dialog.getByText('is new: it is added to your designations').count()) === 0, 'an existing designation was treated as new');
    await dialog.locator('input[name=designation]').fill('Line Auditor');
    await dialog.getByText('"Line Auditor" is new: it is added to your designations with this hire').waitFor();
    await dialog.getByRole('button', { name: 'Next: Department & reporting' }).click();
    await dialog.locator('input[name=department]').fill('Production');
    await dialog.locator('select[name=locationId]').selectOption({ label: 'Pune plant' });
    await dialog.getByRole('button', { name: 'Next: Compensation' }).click();
    await dialog.getByRole('button', { name: 'Next: Documentation' }).click();
    await dialog.getByRole('button', { name: 'Next: Attendance & access' }).click();
    await dialog.getByRole('button', { name: /^New (timing|shift)$/ }).click();
    await dialog.getByRole('button', { name: /^New shift/ }).click();
    await dialog.getByRole('button', { name: /^New (timing|shift)/ }).click();
    await dialog.getByLabel('New shift name').fill('Early shift');
    await dialog.getByLabel('Shift starts').fill('06:00');
    await dialog.getByLabel('Shift ends').fill('14:00');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await admin.waitForFunction(() => document.querySelector('dialog[open] select[name=defaultShiftId] option:checked')?.textContent?.startsWith('Early shift'));
    // The invitation (welcome email with a temporary password) is the default.
    expect(await dialog.locator('input[name=loginMode][value=welcome]').isChecked(), 'the invitation is not the default');
    await dialog.getByRole('button', { name: 'Next: Review' }).click();
    await dialog.getByTestId('hire-review').getByText('Production', { exact: true }).waitFor();
    await dialog.locator('button[type=submit]').click();
    const temp = (await admin.getByTestId('temporary-password').textContent({ timeout: 15000 })).trim();
    expect(temp.length === 16, `temporary password looks wrong: ${temp}`);
    await admin.getByRole('button', { name: 'Done' }).click();
    ok('hired with a photo, a designation and a shift added on the spot, and a login with a one-time temporary password');

    await admin.getByRole('link', { name: /Ravi Kale/ }).first().click();
    await admin.waitForURL(/\/employees\/[0-9a-f-]{36}/);
    const profileUrl = admin.url().split('?')[0];
    await admin.getByRole('heading', { name: 'Ravi Kale' }).waitFor();
    await admin.locator(`img[src*="/employee-photos/"]`).first().waitFor();
    await admin.getByText('Early shift').first().waitFor();
    ok('the profile shows the photo and the usual shift');

    // 4. The employee's first sign-in.
    const ectx = await b.newContext({ viewport: { width: 1360, height: 900 } });
    const emp = await ectx.newPage();
    watch(emp, 'employee');
    const signIn = async (password) => {
      await emp.goto(BASE + '/login');
      await emp.fill('input[name=email]', email);
      await emp.fill('input[name=password]', password);
      await emp.click('button[type=submit]');
    };
    const chooseOwn = async (password, next) => {
      await signIn(password);
      await emp.getByText('Choose your password').first().waitFor({ timeout: 15000 });
      await emp.fill('input[name=newPassword]', next);
      await emp.fill('input[name=confirmPassword]', next);
      await emp.click('button[type=submit]');
      await emp.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
    };
    await chooseOwn(temp, 'Ravi-Own-Password-2026');
    deletePassword(emp, 'Ravi-Own-Password-2026');
    ok('the employee signed in with the temporary password and had to choose their own first');

    // A regular employee's menu leaves out the organization pages; their own record and sign-in sit behind their avatar.
    const empNav = emp.getByRole('navigation', { name: 'Main' });
    await empNav.getByRole('link', { name: /^Leave Management/ }).first().waitFor();
    for (const href of ['/holidays', '/profile', '/requests/approvals', '/leave']) await empNav.locator(`a[href="${href}"]`).first().waitFor({ state: 'attached' });
    expect((await empNav.locator('a[href="/leave/apply"]').count()) === 0, 'Apply for leave is still a separate menu item (it is part of Requests)');
    expect((await empNav.getByRole('link', { name: 'Employees', exact: true }).count()) === 0, 'a regular employee still sees Employees in the menu');
    expect((await empNav.getByRole('link', { name: 'Logins & access', exact: true }).count()) === 0, 'a regular employee still sees Logins & access in the menu');
    const adminNav = admin.getByRole('navigation', { name: 'Main' });
    await adminNav.getByRole('link', { name: 'Employees', exact: true }).waitFor();
    await adminNav.getByRole('link', { name: 'Logins & access', exact: true }).waitFor();
    for (const trigger of ['account-menu-header']) {
      await emp.getByTestId(trigger).click();
      await emp.getByRole('menu', { name: 'Your account' }).getByRole('menuitem', { name: 'My profile' }).click();
      await emp.waitForURL((u) => u.pathname === '/profile');
      await emp.getByRole('heading', { name: 'Ravi Kale', level: 1 }).waitFor();
    }
    await emp.getByTestId('account-menu-header').click();
    await emp.getByRole('menu', { name: 'Your account' }).getByRole('menuitem', { name: 'Password & sign-in' }).click();
    await emp.waitForURL((u) => u.pathname === '/settings/security');
    ok('the employee menu hides Employees and Logins & access, and the avatar menu opens their own profile and sign-in settings');

    // The employee manages their own photo from their settings; the top bar follows.
    const shot2 = path.join(path.dirname(shot), 'ravi-new.png');
    fs.writeFileSync(shot2, PNG);
    await emp.goto(BASE + '/settings/appearance');
    const mine = emp.locator('[aria-label="Your photo"]');
    await mine.getByRole('button', { name: 'Change photo' }).waitFor();
    const topBefore = await emp.locator('header img[src*="/employee-photos/"], [data-testid="account-menu-header"] img').first().getAttribute('src');
    await mine.getByLabel('Choose your photo').setInputFiles(shot2);
    await mine.getByText('Your photo is saved').waitFor({ timeout: 15000 });
    await emp.waitForFunction((before) => [...document.querySelectorAll('[data-testid="account-menu-header"] img')].some((i) => i.getAttribute('src') !== before), topBefore, { timeout: 15000 });
    // A new workspace gives Employee Workspace no delete permission: no Remove until the Super Workspace allows it.
    expect((await mine.getByRole('button', { name: 'Remove' }).isVisible()) === false, 'Employee Workspace can remove its photo before the Super Workspace allowed deletes');
    await admin.goto(BASE + '/settings/workspace-permissions?level=employee');
    const delCat = admin.getByTestId('perm-category-delete_permissions');
    if (!(await delCat.getByTestId('perm-switch-delete.people').count())) await delCat.getByRole('button', { name: /Delete permissions/ }).first().click();
    await delCat.getByTestId('perm-switch-delete.people').click();
    await admin.getByTestId('perm-save').click();
    await admin.getByText('Permissions saved').waitFor();
    await emp.reload();
    await mine.getByRole('button', { name: 'Remove' }).click();
    await mine.getByText('Your photo is removed').waitFor();
    ok('the employee could remove their photo only after the Super Workspace switched on the delete permission, and confirmed with their password');
    await mine.getByRole('button', { name: 'Upload photo' }).waitFor();
    expect((await emp.locator('[data-testid="account-menu-header"] img').count()) === 0, 'the top bar still shows a removed photo');
    await mine.getByLabel('Choose your photo').setInputFiles(shot2);
    await mine.getByText('Your photo is saved').waitFor({ timeout: 15000 });
    ok('the employee changed, removed and re-uploaded their own photo, and the top bar followed');

    // The admin changes and removes it from the profile.
    await admin.goto(profileUrl);
    await admin.getByRole('button', { name: 'Change', exact: true }).waitFor();
    await admin.getByLabel('Choose a photo').setInputFiles(shot);
    await admin.waitForLoadState('networkidle');
    admin.once('dialog', (d) => d.accept());
    await admin.getByRole('button', { name: 'Remove', exact: true }).click();
    await admin.getByRole('button', { name: 'Add photo', exact: true }).waitFor({ timeout: 15000 });
    ok('the admin changed and removed the employee\'s photo from the profile');

    // 5. Login control on the profile.
    await admin.goto(profileUrl);
    const card = admin.locator('[aria-label="SampCrew login"]');
    await card.getByTestId('login-id').filter({ hasText: email }).waitFor();
    await card.getByText('Active', { exact: true }).waitFor();
    await card.getByRole('button', { name: 'Reset password' }).click();
    await admin.locator('dialog[open]').getByRole('button', { name: 'Reset password' }).click();
    const reset = (await admin.getByTestId('temporary-password').textContent({ timeout: 15000 })).trim();
    expect(reset.length === 16 && reset !== temp, 'no new temporary password after the reset');
    await admin.getByRole('button', { name: 'Done' }).click();
    await card.getByText('Must choose a new password').waitFor();
    await chooseOwn(reset, 'Ravi-Own-Password-2027');
    ok('the admin sees the login ID and status, reset the password once, and the employee chose a new one');

    await admin.reload();
    admin.once('dialog', (d) => d.accept());
    await card.getByRole('button', { name: 'Lock' }).click();
    await card.getByText('Locked by an admin').waitFor();
    await signIn('Ravi-Own-Password-2027');
    await emp.waitForTimeout(1500);
    expect(new URL(emp.url()).pathname === '/login', 'a locked login could still sign in');
    await card.getByRole('button', { name: 'Unlock' }).click();
    await card.getByText('Active', { exact: true }).waitFor();
    await signIn('Ravi-Own-Password-2027');
    await emp.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
    ok('locking stops sign-in and unlocking restores it');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    await admin.screenshot({ path: process.env.SHOT ?? '/tmp/setup-fail.png' }).catch(() => {});
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
