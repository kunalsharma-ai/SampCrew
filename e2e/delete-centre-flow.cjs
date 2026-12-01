/**
 * Delete centre and Recently deleted, end to end through a real browser (1 December 2026).
 *
 *   pnpm db:reset            # fresh demo workspace
 *   API on :4000, Web Portal on :3000, then: pnpm e2e:delete-centre
 *
 * 1. The Super Workspace opens Settings > Delete centre: every kind of record, with how many there are.
 * 2. Leave requests: it ticks two and deletes the ticked ones with one password; the count drops by two.
 * 3. Recently deleted lists that delete; Restore brings both back and the count is what it was.
 * 4. Employee fields: it finds Arjun, sees his department, clears it with its password, sees it empty, and
 *    restores it from Recently deleted.
 * 5. Admin Control Centre shows the Delete permissions card with a switch per delete area for each HR Workspace.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');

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

const countOf = async (page, kind) => {
  await page.goto(WEB + '/settings/delete-centre');
  const card = page.getByTestId(`dc-kind-${kind}`);
  await card.waitFor();
  return Number((await card.locator('span').last().textContent()).trim());
};

(async () => {
  const browser = await chromium.launch();
  try {
    const owner = await (await browser.newContext()).newPage();
    watch(owner);
    await signIn(owner, 'owner@demo.crew.local');

    // 1. Every kind of record, by area.
    const before = await countOf(owner, 'leave-request');
    expect(before >= 2, `the demo workspace should have at least two leave requests, has ${before}`);
    expect(await owner.getByTestId('dc-kind-employee').count() === 1, 'employees are listed');
    expect(await owner.getByTestId('dc-kind-hierarchy-node').count() === 1, 'Organization Hierarchy boxes are listed');
    expect(await owner.getByTestId('dc-kind-learning-module').count() === 1, 'learning modules are listed');
    await shot(owner, 'delete-centre-kinds');
    ok(`Delete centre lists every kind of record (${before} leave requests)`);

    // 2. Tick two and delete them with one password.
    await owner.getByTestId('dc-kind-leave-request').click();
    await owner.getByTestId('dc-list').waitFor();
    const ticks = owner.getByTestId('dc-tick');
    await ticks.nth(0).check();
    await ticks.nth(1).check();
    expect((await owner.getByTestId('dc-ticked').textContent()).startsWith('2'), 'two are ticked');
    await owner.getByTestId('dc-delete-ticked').click();
    await owner.getByTestId('dc-result').waitFor({ timeout: 30000 });
    const said = await owner.getByTestId('dc-result').textContent();
    expect(/^2 of 2 deleted/.test(said), `both deleted: ${said}`);
    expect(await countOf(owner, 'leave-request') === before - 2, 'the count dropped by two');
    ok('two ticked leave requests deleted with one password');

    // 3. Restore them from Recently deleted.
    await owner.goto(WEB + '/settings/recently-deleted');
    const row = owner.getByTestId('rd-row').first();
    await row.waitFor();
    expect(await row.getAttribute('data-status') === 'in_bin', 'the newest delete can be restored');
    await shot(owner, 'recently-deleted');
    await row.getByTestId('rd-restore').click();
    await owner.getByTestId('rd-message').waitFor({ timeout: 30000 });
    expect(/^Restored/.test(await owner.getByTestId('rd-message').textContent()), 'restored');
    expect(await countOf(owner, 'leave-request') === before, 'both leave requests are back');
    ok('Recently deleted restores the bulk delete');

    // 4. Clear one field on one employee, then restore it.
    await owner.goto(WEB + '/settings/delete-centre?tab=fields');
    await owner.getByTestId('dc-emp-search').fill('Arjun');
    await owner.getByTestId('dc-emp-search').press('Enter');
    await owner.getByTestId('dc-emp-pick').first().click();
    const dept = owner.getByTestId('dc-value-department');
    await dept.waitFor();
    const had = (await dept.textContent()).trim();
    expect(had && had !== 'Empty', `Arjun has a department (${had})`);
    await owner.getByTestId('dc-field-department').check();
    await owner.getByTestId('dc-clear').click();
    await owner.getByTestId('dc-clear-result').waitFor({ timeout: 30000 });
    await owner.waitForFunction(() => document.querySelector('[data-testid="dc-value-department"]')?.textContent?.trim() === 'Empty', null, { timeout: 15000 });
    ok('a single field cleared on one employee with the password');
    await owner.goto(WEB + '/settings/recently-deleted');
    await owner.getByTestId('rd-row').first().getByTestId('rd-restore').click();
    await owner.getByTestId('rd-message').waitFor({ timeout: 30000 });
    await owner.goto(WEB + '/settings/delete-centre?tab=fields');
    await owner.getByTestId('dc-emp-search').fill('Arjun');
    await owner.getByTestId('dc-emp-search').press('Enter');
    await owner.getByTestId('dc-emp-pick').first().click();
    await owner.waitForFunction((v) => document.querySelector('[data-testid="dc-value-department"]')?.textContent?.trim() === v, had, { timeout: 15000 });
    ok('the cleared department is back after Restore');

    // 5. The Control Centre hands delete areas to HR Workspaces part by part.
    await owner.goto(WEB + '/control-centre');
    const card = owner.getByTestId('cc-area-deletes');
    await card.waitFor();
    await card.getByTestId('cc-handover-deletes').locator('summary').click();
    expect(await card.locator('[data-testid^="cc-part-delete."]').count() >= 5, 'a switch per delete area');
    await shot(owner, 'control-centre-deletes');
    ok('Admin Control Centre lists a hand-over switch per delete area');

    expect(!errs.length, `browser errors:\n${errs.join('\n')}`);
    console.log('delete centre flow passed');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
