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

    expect(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
