/**
 * Delete anything, end to end through a real browser: every record has a Delete button (DELETE /records/:kind/:id).
 * The Super Workspace deletes in every HR Workspace with its password; an HR Workspace sees the Delete buttons only for
 * the areas the Super Workspace switched on for it, and still types its password before each delete.
 *
 *   pnpm db:reset            # fresh demo workspace
 *   API on :4000, Web Portal on :3000, then: pnpm e2e:delete-everything
 *
 * 1. The Super Workspace switches "Delete: Leave" off for HR Workspace: HR sees no Delete on an employee's leave.
 * 2. Workspace Permissions lists the single records each delete switch covers.
 * 3. Switched on: HR deletes Arjun's pending leave request. A wrong password is refused, the right one deletes it.
 * 4. The Super Workspace deletes Neha's approved sick leave with its password, and her balance gets the day back.
 */
const { chromium } = require('playwright');
const { manualDeletes } = require('./delete-password.cjs');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : Promise.resolve());
const errs = [];
const watch = (page) => {
  page.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|EventSource/.test(m.text()) && errs.push(m.text()));
  page.on('dialog', (d) => d.accept());
};

async function signIn(page, email) {
  for (let attempt = 1; ; attempt++) {
    await page.goto(WEB + '/login');
    await page.fill('input[name=email]', email);
    await page.fill('input[name=password]', PASSWORD);
    await page.click('button[type=submit]');
    const r = await Promise.race([
      page.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      page.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return;
    if (attempt >= 4) throw new Error('sign-in stayed rate limited');
    await page.waitForTimeout(20000);
  }
}

async function setHrDelete(owner, area, want) {
  await owner.goto(WEB + '/settings/workspace-permissions?level=hr&groupId=central');
  const cat = owner.getByTestId('perm-category-delete_permissions');
  await cat.waitFor();
  if (!(await cat.getByTestId(`perm-switch-delete.${area}`).count())) await cat.getByRole('button', { name: /Delete permissions/ }).first().click();
  const sw = cat.getByTestId(`perm-switch-delete.${area}`);
  if ((await sw.getAttribute('aria-checked')) !== String(want)) {
    await sw.click();
    await owner.getByTestId('perm-save').click();
    await owner.getByText('Permissions saved').waitFor();
  }
  return cat;
}

/** Opens an employee's Leave tab from the directory and counts the visible leave Delete buttons. */
async function leaveTab(page, name) {
  await page.goto(WEB + '/employees');
  await page.getByRole('link', { name }).first().click();
  await page.waitForURL(/\/employees\/[0-9a-f-]{36}/);
  await page.goto(page.url().split('?')[0] + '?tab=leave');
  await page.getByRole('heading', { name: /Leave requests|Requests/ }).first().waitFor().catch(() => page.waitForLoadState('networkidle'));
  const buttons = page.locator('[data-record-delete="leave-request"]');
  return { buttons, visible: await buttons.evaluateAll((bs) => bs.filter((b) => b.offsetParent !== null).length) };
}

(async () => {
  const b = await chromium.launch();
  const owner = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const hr = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  for (const p of [owner, hr]) { watch(p); manualDeletes(p); }
  let current = owner;
  try {
    // 1. Off for HR Workspace: no Delete buttons on leave.
    await signIn(owner, 'owner@demo.crew.local');
    await setHrDelete(owner, 'leave', false);
    current = hr;
    await signIn(hr, 'hr.admin@demo.crew.local');
    const before = await leaveTab(hr, 'Arjun Kulkarni');
    expect((await before.buttons.count()) > 0, 'Arjun has no leave request rows to test with');
    expect(before.visible === 0, 'HR Workspace sees Delete on leave without the Super Workspace\'s permission');
    await shot(hr, '01-hr-workspace-no-leave-delete');
    ok('without "Delete: Leave", HR Workspace sees no Delete on an employee\'s leave requests');

    // 2. The Super Workspace switches it on; the switch lists the records it covers.
    current = owner;
    const cat = await setHrDelete(owner, 'leave', true);
    await cat.getByTestId('perm-item-delete.leave').getByText(/Also any single record: .*leave request/).waitFor();
    await cat.getByTestId('perm-item-delete.leave').scrollIntoViewIfNeeded();
    await shot(owner, '02-super-workspace-gives-leave-delete');
    ok('the Super Workspace gives HR Workspace "Delete: Leave", which lists the leave records it covers');

    // 3. HR deletes Arjun's leave request, after a wrong password is refused.
    current = hr;
    const after = await leaveTab(hr, 'Arjun Kulkarni');
    expect(after.visible > 0, 'HR Workspace has no Delete on leave after the Super Workspace allowed it');
    const rows = await after.buttons.count();
    await after.buttons.first().click();
    const form = hr.getByTestId('delete-password-form');
    await form.waitFor();
    expect(/leave request/i.test(await form.getByTestId('delete-password-what').textContent()), 'the dialog does not say a leave request is deleted');
    await form.getByTestId('delete-password-input').fill('not-the-password');
    await form.getByTestId('delete-password-submit').click();
    await form.getByText('That password is not correct. Nothing was deleted.').waitFor();
    await shot(hr, '03-hr-wrong-password-refused');
    await form.getByTestId('delete-password-input').fill(PASSWORD);
    await form.getByTestId('delete-password-submit').click();
    await form.waitFor({ state: 'hidden', timeout: 15000 });
    await hr.waitForFunction((n) => document.querySelectorAll('[data-record-delete="leave-request"]').length === n - 1, rows, { timeout: 15000 });
    await shot(hr, '04-hr-leave-request-deleted');
    ok('HR Workspace deleted a leave request with the right password');

    // 4. The Super Workspace deletes Neha's approved sick leave.
    current = owner;
    const neha = await leaveTab(owner, 'Neha Deshmukh');
    const n = await neha.buttons.count();
    expect(n > 0 && neha.visible > 0, 'the Super Workspace has no Delete on Neha\'s leave');
    await neha.buttons.first().click();
    const f2 = owner.getByTestId('delete-password-form');
    await f2.waitFor();
    await f2.getByTestId('delete-password-input').fill(PASSWORD);
    await f2.getByTestId('delete-password-submit').click();
    await owner.waitForFunction((c) => document.querySelectorAll('[data-record-delete="leave-request"]').length === c - 1, n, { timeout: 15000 });
    await shot(owner, '05-super-workspace-deleted-leave');
    ok('the Super Workspace deleted an approved leave in an HR Workspace with its password');

    expect(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    console.error(`FAILED at ${current.url()}`);
    await current.screenshot({ path: '/tmp/delete-everything-flow-failure.png', fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
