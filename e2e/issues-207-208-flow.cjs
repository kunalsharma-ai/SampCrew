/**
 * Issues #207 and #208 (25 December 2026), in the Web Portal against the demo workspace:
 *   #208 Edit details saves someone with no last name (single name); only the first name is mandatory.
 *   #207 a field with an error is scrolled to, focused and ringed; Edit employment details writes the reason from the
 *        changes until HR types their own.
 * The person's last name is put back at the end, so later flows see the demo data unchanged.
 *   pnpm e2e:issues-207-208
 */
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  try {
    for (let attempt = 1; ; attempt++) {
      await p.goto(BASE + '/login');
      await p.fill('input[name=email]', 'hr.admin@demo.crew.local');
      await p.fill('input[name=password]', PASSWORD);
      await p.click('button[type=submit]');
      const r = await Promise.race([
        p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
        p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
      ]);
      if (r === 'in') break;
      if (attempt >= 4) throw new Error('sign-in stayed rate limited');
      await p.waitForTimeout(20000);
    }
    await p.goto(BASE + '/employees');
    const links = p.getByRole('table', { name: 'Employees' }).locator('tbody tr a[href^="/employees/"]');
    await links.first().waitFor();
    await p.goto(BASE + (await links.nth(3).getAttribute('href')));

    // #208 and #207 on Edit details.
    await p.getByRole('button', { name: 'Edit', exact: true }).first().click();
    const dlg = p.getByRole('dialog');
    const lastName = await dlg.locator('input[name=lastName]').inputValue();
    const phone = await dlg.locator('input[name=phone]').inputValue();
    const firstName = await dlg.locator('input[name=firstName]').inputValue();
    await dlg.locator('input[name=lastName]').fill('');
    await dlg.locator('input[name=phone]').fill('12345');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await dlg.locator('[data-attention=true] input[name=phone]').waitFor();
    expect(await p.evaluate(() => document.activeElement?.getAttribute('name')) === 'phone', 'the phone field with the error is not focused');
    expect(await dlg.getByText('The field marked below needs attention.').count() === 1, 'the message does not point to the field below');
    ok('#207 Edit details: the field with the error is scrolled to, focused and ringed, with its message under it');
    await dlg.locator('input[name=phone]').fill(phone || '+91 98201 23456');
    await dlg.getByRole('button', { name: 'Save' }).click();
    await dlg.waitFor({ state: 'hidden', timeout: 15000 });
    await p.locator('dt:text-is("Legal name") + dd', { hasText: new RegExp(`^${firstName}$`) }).first().waitFor();
    ok('#208 Edit details saves a single name: no last name, no error');

    // #207 Edit employment details: the reason is written from the changes; typed words are kept.
    await p.getByTestId('overview-employment-edit').click();
    await p.getByTestId('employment-form').waitFor();
    await p.getByTestId('employment-grade').fill('G7-e2e');
    const reason = await p.getByTestId('employment-reason').inputValue();
    expect(/Grade (set to|changed from .* to) G7-e2e\.$/.test(reason), `reason not written from the change: ${reason}`);
    await p.getByTestId('employment-code').fill('');
    await p.getByTestId('employment-save').click();
    await p.locator('[data-attention=true] [data-testid=employment-code]').waitFor();
    expect(await p.evaluate(() => document.activeElement?.getAttribute('data-testid')) === 'employment-code', 'the empty employee ID is not focused');
    await p.getByTestId('employment-reason').fill('Corrected after the audit');
    await p.getByTestId('employment-grade').fill('G8-e2e');
    expect(await p.getByTestId('employment-reason').inputValue() === 'Corrected after the audit', 'typed reason was replaced');
    await p.getByTestId('employment-reason').fill('');
    await p.getByTestId('employment-grade').fill('G9-e2e');
    expect((await p.getByTestId('employment-reason').inputValue()).includes('G9-e2e'), 'clearing the reason did not write it again');
    await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    ok('#207 Edit employment details: reason written from the changes, editable, the missing field focused');

    // Put the last name back.
    await p.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await dlg.locator('input[name=lastName]').fill(lastName);
    await dlg.getByRole('button', { name: 'Save' }).click();
    await dlg.waitFor({ state: 'hidden', timeout: 15000 });
    expect(!errs.length, `page errors: ${errs.join(' | ')}`);
    console.log('issues 207-208 flow: all checks passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
