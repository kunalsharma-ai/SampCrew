/**
 * Profile changes sent to HR as one request (1 December 2026, Kunal), in the Web Portal on the demo workspace
 * (pnpm db:reset first; API on 4000, web on 3000):
 *
 * 1. Farhan (Employee Workspace) changes his personal details, address and education (with a certificate) and picks
 *    a new photo. Each section is kept on his profile as "not sent yet"; nothing reaches HR or his record.
 * 2. He presses Submit to HR once, with a note. HR gets one request; his profile shows it waiting.
 * 3. HR Workspace sees every change inline in My Approvals, then opens the request: old against new for each field,
 *    the certificate and the new photo previewed. HR rejects the blood group with a reason and approves the rest.
 * 4. Farhan sees the outcome: what was approved is on his profile (with his new photo), the blood group is not, and he
 *    reads HR's reason. The Super Workspace sees the request in Profile updates.
 * SHOTS=<folder> saves a screenshot of every step. Fails on any browser error.
 */
const { pickGeo } = require('./geo-helper.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.CREW_WEB_URL ?? 'http://localhost:3000';
const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.SHOTS;
const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const assert = (c, m) => {
  if (!c) throw new Error(`assertion failed: ${m}`);
};
const PHOTO = fs.readFileSync(path.join(__dirname, 'fixtures/profile-photo.png'));
const CERT = fs.readFileSync(path.join(__dirname, 'fixtures/degree-certificate.png'));
let shot = 0;
async function snap(p, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(SHOTS, `${String(++shot).padStart(2, '0')}-${name}.png`), fullPage: true });
}

async function api(token, method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 15000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}

async function signIn(b, email, mobile = false) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${email} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(`${email} ${m.text()}`));
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname !== '/login', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

(async () => {
  const b = await chromium.launch();
  let current;
  try {
    const hrToken = (await api(null, 'POST', '/auth/login', { email: 'hr.admin@demo.crew.local', password: PASSWORD })).accessToken;
    const e = (current = await signIn(b, 'qa.lead@demo.crew.local'));
    const suffix = String(Date.now()).slice(-4);

    // 1. Several sections and a photo, kept as "not sent yet".
    await e.goto(`${BASE}/profile?tab=personal`);
    await e.getByRole('button', { name: 'Update' }).click();
    await e.getByLabel('Nationality').fill('Indian');
    await e.getByLabel('Blood group').selectOption('O+');
    await e.getByLabel('Marital status').selectOption('married');
    await e.getByRole('button', { name: 'Add to my changes' }).click();
    await e.getByTestId('draft-personal').waitFor();
    await e.getByTestId('draft-title').getByText('3 changes ready to send to HR').waitFor();

    await e.goto(`${BASE}/profile?tab=address`);
    await e.getByRole('button', { name: 'Update' }).click();
    await e.getByLabel('Address line 1').first().fill(`Flat ${suffix}, Lotus Residency, Baner Road`);
    await pickGeo(e, 'address-current-country', 'India');
    await pickGeo(e, 'address-current-state', 'Maharashtra');
    await pickGeo(e, 'address-current-city', 'Pune');
    await e.getByTestId('address-current-postal').fill('411045');
    // Address proof goes with the address change (10 December 2026).
    await e.getByTestId('address-proof-input').setInputFiles({ name: 'electricity-bill.png', mimeType: 'image/png', buffer: CERT });
    await e.getByTestId('address-proof').getByText('electricity-bill.png').waitFor();
    await e.getByRole('button', { name: 'Add to my changes' }).click();
    await e.getByTestId('draft-address').waitFor();

    await e.goto(`${BASE}/profile?tab=education`);
    await e.getByRole('button', { name: 'Update' }).click();
    await e.getByLabel('Highest qualification').fill('B.E. Production Engineering');
    await e.getByLabel('Degree / course').first().fill('B.E. Production');
    await e.getByLabel('School / university').first().fill('Savitribai Phule Pune University');
    await e.getByLabel('Year').first().fill('2016');
    await e.locator('input[type=file][accept*=".pdf"]').first().setInputFiles({ name: 'degree-certificate.png', mimeType: 'image/png', buffer: CERT });
    await e.getByText('degree-certificate.png').first().waitFor();
    await e.getByRole('button', { name: 'Add to my changes' }).click();
    await e.getByTestId('draft-education').waitFor();

    await e.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PHOTO });
    await e.getByTestId('photo-pending').waitFor();
    await e.getByTestId('draft-title').getByText(/^\d+ changes ready to send to HR$/).waitFor();
    const draftCount = Number((await e.getByTestId('draft-title').innerText()).match(/^(\d+)/)[1]);
    assert(draftCount >= 7, `the draft holds every change (${draftCount})`);
    const waitingBefore = (await api(hrToken, 'GET', '/profile/updates')).filter((u) => u.employee.name.startsWith('Farhan'));
    assert(waitingBefore.length === 0, 'nothing reaches HR before Submit');
    await e.goto(`${BASE}/profile?tab=education`);
    await e.getByTestId('profile-draft').waitFor();
    await snap(e, 'employee-changes-not-sent-yet');
    ok(`changes personal details, address with its proof, education with a certificate and the photo; ${draftCount} changes wait unsent`);

    // 2. One Submit.
    await e.getByLabel('Note for HR (optional)').fill('Got married and moved to Baner. Degree certificate attached.');
    await e.getByTestId('submit-profile-changes').click();
    await e.getByTestId('open-update').waitFor();
    await e.getByText(`${draftCount} changes are waiting for HR approval`).waitFor();
    await snap(e, 'employee-waiting-for-hr');
    const waiting = (await api(hrToken, 'GET', '/profile/updates')).filter((u) => u.employee.name.startsWith('Farhan'));
    assert(waiting.length === 1 && waiting[0].counts.total === draftCount, 'HR has one request with every change');
    const id = waiting[0].id;
    ok('one Submit sends everything to HR as one request');

    // 3. HR reviews.
    const hr = (current = await signIn(b, 'hr.admin@demo.crew.local'));
    await hr.goto(`${BASE}/requests/approvals`);
    const card = hr.getByTestId('inbox-profile-changes').first();
    await card.waitFor();
    await card.getByText('Savitribai Phule Pune University', { exact: false }).first().waitFor();
    await snap(hr, 'hr-my-approvals-inline');
    await card.getByTestId('review-each-change').click();
    await hr.waitForURL(`**/profile/updates/${id}`);
    await hr.getByTestId('photo-new').waitFor();
    await hr.getByRole('heading', { name: 'Review every change' }).waitFor();
    await hr.locator('[data-change-id="address.proofDocumentIds.0"]').waitFor();
    await snap(hr, 'hr-review-every-change');
    // The certificate opens in a preview.
    await hr.getByTestId('change-file').first().click();
    await hr.getByTestId('file-preview-image').waitFor();
    await snap(hr, 'hr-certificate-preview');
    await hr.keyboard.press('Escape');
    const blood = hr.locator('[data-change-id="personal.bloodGroup"]');
    await blood.getByRole('button', { name: 'Reject' }).click();
    await blood.getByLabel('Reason for rejecting Blood group').fill('Attach a blood group report from a lab');
    await hr.getByTestId('decision-summary').getByText('1 to reject').waitFor();
    await snap(hr, 'hr-one-change-rejected');
    await hr.getByTestId('decide-submit').click();
    await hr.getByText('Partly approved').first().waitFor();
    await snap(hr, 'hr-decided');
    ok('HR sees every change inline and in full, previews the certificate and photo, rejects one change with a reason and approves the rest');

    // 4. The employee sees the outcome.
    current = e;
    await e.goto(`${BASE}/profile?tab=personal`);
    await e.getByTestId('last-update').getByText('Attach a blood group report from a lab').waitFor();
    await e.getByText(`HR decided: ${draftCount - 1} of ${draftCount} changes approved`).waitFor();
    const profile = await api((await api(null, 'POST', '/auth/login', { email: 'qa.lead@demo.crew.local', password: PASSWORD })).accessToken, 'GET', '/profile/me');
    assert(profile.sections.personal.nationality === 'Indian' && profile.sections.personal.maritalStatus === 'married', 'approved personal details are on the record');
    assert(profile.sections.personal.bloodGroup !== 'O+', 'the rejected blood group is not');
    assert(profile.sections.address.current.city === 'Pune' && profile.employee.photo, 'the address and the new photo are on the record');
    await snap(e, 'employee-outcome');
    await e.goto(`${BASE}/profile/updates/${id}`);
    await e.locator('[data-change-id="personal.bloodGroup"]').getByTestId('change-reason').waitFor();
    await snap(e, 'employee-outcome-each-change');
    ok('Farhan sees what HR approved and the reason for what it rejected; his profile and photo are updated');

    const owner = (current = await signIn(b, 'owner@demo.crew.local'));
    await owner.goto(`${BASE}/profile/updates?status=all`);
    await owner.getByRole('link', { name: /Farhan/ }).first().waitFor();
    ok('the Super Workspace sees the request in Profile updates');

    assert(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    console.log('profile changes flow passed');
  } catch (err) {
    console.error(err);
    if (current) await current.screenshot({ path: 'profile-changes-failure.png', fullPage: true }).catch(() => undefined);
    if (errs.length) console.error(errs.join('\n'));
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
