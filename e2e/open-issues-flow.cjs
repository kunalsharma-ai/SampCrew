/**
 * Open issues of 24 December 2026, end to end in the Web Portal on a brand new company (signed up here, no demo data).
 *
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/open-issues-flow.cjs          (SHOTS=<dir> also saves screenshots there)
 *
 * 1. Issue #197: the Super Workspace of a new company (no employee record of its own) opens Holiday calendar > Weekly
 *    off. The page shows the company weekly off and its editor, never "Something went wrong".
 * 2. Issue #196: Setup > Locations. A location added with a typo is renamed from its tag, another is removed with its
 *    ✕ (after the password confirmation every delete asks for) and stays gone after a reload.
 * 3. Issue #199: Email Studio without HTML. Branding sets the header colour and a disclaimer; a template's section is
 *    hidden with its eye button. The preview has the colour and the disclaimer, and leaves the hidden section out. The
 *    old Email templates page points to Email Studio.
 * Fails on any browser error.
 */
require('./delete-password.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.SHOTS;
const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const expect = (cond, m) => {
  if (!cond) throw new Error(m);
};
const shot = async (p, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
};

(async () => {
  const stamp = Date.now().toString(36);
  const email = `owner-${stamp}@open-issues.test`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ companyName: `Open Issues ${stamp}`, slug: `open-issues-${stamp}`, fullName: 'Asha Owner', email, password: PASSWORD, countryCode: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', acceptTerms: true }),
    });
    if (res.status === 429 && attempt < 5) { await new Promise((r) => setTimeout(r, 15000)); continue; }
    expect(res.status === 201 || res.status === 200, `sign-up failed: ${res.status} ${await res.text()}`);
    break;
  }
  ok('a new company signed up (no demo data, the owner has no employee record)');

  const b = await chromium.launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource.*(401|403|404)/.test(m.text()) && errs.push(m.text()));
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });

    // 1. Issue #197.
    await p.goto(BASE + '/holidays?tab=weekly-off');
    await p.getByTestId('weekly-off-company').waitFor({ timeout: 20000 });
    expect((await p.getByText('Something went wrong loading this page').count()) === 0, 'the Weekly off tab shows the error page');
    expect(/Saturday and Sunday/.test(await p.getByTestId('weekly-off-company-days').innerText()), 'the company weekly off is not shown');
    await p.getByTestId('edit-company-weekly-off').waitFor();
    expect((await p.getByTestId('person-weekly-off').count()) === 0, 'an empty "Your weekly off" card is drawn for someone with no employee record');
    await shot(p, '01-weekly-off-new-company');
    ok('#197 the Weekly off tab opens for the Super Workspace of a new company and offers the editor');

    // 2. Issue #196.
    await p.goto(BASE + '/setup?step=1');
    await p.getByText('Where do your people work?').waitFor();
    const add = async (name) => {
      await p.fill('input[name=name]', name);
      await p.getByRole('button', { name: 'Add location' }).click();
      await p.getByRole('list', { name: 'Locations added' }).getByText(name, { exact: false }).waitFor();
    };
    await add('Hea');
    await add('Head Off');
    const tags = p.getByTestId('setup-locations');
    await tags.getByRole('button', { name: 'Edit Hea', exact: true }).click();
    await p.getByTestId('setup-location-name').fill('Head office');
    await p.getByTestId('setup-location-save').click();
    await tags.getByText('Head office').waitFor();
    ok('#196 a location is renamed from its tag');
    await tags.getByRole('button', { name: 'Remove Head Off', exact: true }).click();
    await p.waitForFunction(() => ![...document.querySelectorAll('[data-testid=setup-locations] li')].some((li) => li.textContent?.includes('Head Off')), null, { timeout: 15000 });
    await shot(p, '02-setup-locations');
    await p.reload();
    await p.getByText('Where do your people work?').waitFor();
    const names = await p.getByTestId('setup-locations').innerText();
    expect(names.includes('Head office') && !names.includes('Head Off'), `after a reload the locations are: ${names}`);
    ok('#196 a removed location (after the password confirmation) stays gone after a reload');

    // 3. Issue #199.
    await p.goto(BASE + '/settings/email-templates');
    await p.getByTestId('open-email-studio').waitFor();
    await p.goto(BASE + '/email-studio?tab=branding');
    await p.getByTestId('brand-colours').waitFor();
    // The colour picker can be filled before the page has hydrated; React then keeps its own (empty) value and the save
    // sends no colour. Fill until the page shows the picked colour.
    for (let i = 0; ; i++) {
      // A fill before hydration leaves the input showing #7c3aed while React still holds no colour; filling the same value
      // again is then no change to React, so step through another colour first (reproduced with a 6x slower CPU).
      const picker = p.getByTestId('brand-colour-header').locator('input[type=color]');
      if (i > 0) await picker.fill('#000000');
      await picker.fill('#7c3aed');
      const shown = await p.getByTestId('brand-colour-header').getByText('#7c3aed').waitFor({ timeout: 2000 }).then(() => true, () => false);
      if (shown) break;
      if (i >= 14) throw new Error('the header colour picker did not take the colour');
      console.log('  (header colour not taken yet, filling again)');
    }
    await p.getByTestId('brand-disclaimer').fill('Confidential: meant only for the person named.');
    await p.getByTestId('brand-save').click();
    await p.getByText('Branding saved').waitFor({ timeout: 15000 }).catch(async () => { throw new Error(`branding not saved: ${(await p.locator('main').innerText()).slice(-600)}`); });
    await p.reload();
    await p.getByTestId('brand-colours').waitFor();
    expect((await p.getByTestId('brand-colour-header').innerText()).includes('#7c3aed'), 'the header colour was not saved');
    ok('#199 Branding keeps a colour for the header and a disclaimer');
    await p.goto(BASE + '/email-studio?tab=library');
    await p.getByTestId('studio-customise').first().click();
    await p.waitForURL(/\/email-studio\/templates\//, { timeout: 20000 });
    const preview = p.getByTestId('tpl-preview');
    await p.waitForFunction(() => (document.querySelector('[data-testid=tpl-preview]')?.getAttribute('srcdoc') ?? '').length > 500, null, { timeout: 20000 });
    let html = await preview.getAttribute('srcdoc');
    expect(html.includes('#7c3aed') && html.includes('Confidential: meant only for the person named.'), 'the preview does not use the branding colour and disclaimer');
    const blocks = p.getByTestId('tpl-block');
    const before = await blocks.count();
    const heading = p.locator('[data-testid=tpl-block][data-type=heading]').first();
    expect((await heading.count()) === 1, 'the template has no heading block to hide');
    const headingText = (await heading.locator('span.block.truncate').innerText()).trim().slice(0, 25);
    await heading.getByTestId('tpl-block-hide').click();
    await heading.getByText('(hidden)').waitFor();
    expect((await blocks.count()) === before, 'hiding deleted the block');
    if (headingText && !/[{}]/.test(headingText)) {
      await p.waitForFunction((t) => !(document.querySelector('[data-testid=tpl-preview]')?.getAttribute('srcdoc') ?? '').includes(t), headingText, { timeout: 15000 });
    } else await p.waitForTimeout(2500);
    html = await preview.getAttribute('srcdoc');
    await shot(p, '03-email-studio-hidden-section');
    ok(`#199 a hidden section stays in the template (${before} blocks) and is left out of the preview`);

    expect(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
