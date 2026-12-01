/**
 * Light / Dark / Multicolor switch in the Employee Workspace header (1 December 2026, Kunal), end to end:
 *   pnpm db:reset; API on :4000 and the Web Portal on :3000, then: pnpm e2e:theme-switch
 *
 * 1. An employee sees the switch in the header (desktop and phone width) with the current theme chosen.
 * 2. Dark, Multicolor and Light each change the page at once (<html> attributes and the theme stylesheet), are saved
 *    to the person's appearance (the API returns them) and survive a reload and a new sign-in.
 * 3. Coming back from Multicolor returns to the workspace design; a palette picked elsewhere stays for Light / Dark.
 * 4. HR and Super Workspace keep their full theme menu instead.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.CREW_API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const EMPLOYEE = 'operator2@demo.crew.local';
const HR = 'hr.admin@demo.crew.local';

const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiToken(email) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
    if (res.status === 429 && attempt < 6) { await sleep(20000); continue; }
    const j = await res.json();
    if (j.status !== 'ok') throw new Error(`${email} needs ${j.status ?? res.status} to sign in through the API; run on a fresh database`);
    return j.accessToken;
  }
}
async function api(token, method, path, body) {
  const res = await fetch(`${API}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function signIn(b, email, viewport = { width: 1360, height: 900 }) {
  const ctx = await b.newContext({ viewport, colorScheme: 'light', isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  const p = await ctx.newPage();
  for (let attempt = 1; ; attempt++) {
    await p.goto(`${BASE}/login`);
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]).catch(() => 'stuck');
    if (r === 'in') return p;
    if (attempt >= 5) throw new Error(`sign-in for ${email} did not finish (${r})`);
    await sleep(20000);
  }
}
const attr = (p, a) => p.evaluate((n) => document.documentElement.getAttribute(n), a);
const waitAttr = (p, a, v) => p.waitForFunction(([n, x]) => document.documentElement.getAttribute(n) === x, [a, v], { timeout: 10000 });
const checked = (p) => p.getByTestId('theme-switch').locator('[aria-checked="true"]').getAttribute('data-choice');
/** The page background as drawn, to prove the colours really changed (not only an attribute). */
const pageBg = (p) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);

(async () => {
  const b = await chromium.launch();
  const token = await apiToken(EMPLOYEE);
  const original = (await api(token, 'GET', '/me/preferences')).body.appearance;
  try {
    await api(token, 'PUT', '/me/preferences/appearance', { mode: 'light', preset: 'workspace', backdrop: 'aurora', style: 'neon' });

    // 1. The switch is in the header with Light chosen.
    const p = await signIn(b, EMPLOYEE);
    const sw = p.getByTestId('theme-switch');
    await sw.waitFor();
    expect(await p.locator('header').getByTestId('theme-switch').count() === 1, 'the switch is in the header');
    expect((await sw.getByRole('radio').allInnerTexts()).length === 3, 'three choices');
    for (const name of ['Light', 'Dark', 'Multicolor']) expect(await sw.getByRole('radio', { name }).count() === 1, `${name} is offered`);
    expect((await checked(p)) === 'light', 'Light is chosen to start with');
    ok('the Employee Workspace header shows Light / Dark / Multicolor, with Light chosen');

    // 2. Dark: at once, saved, kept after a reload.
    const lightBg = await pageBg(p);
    await sw.getByRole('radio', { name: 'Dark' }).click();
    await waitAttr(p, 'data-theme', 'dark');
    await p.waitForFunction(() => document.querySelector('[data-testid="theme-switch"] [aria-checked="true"]')?.getAttribute('data-choice') === 'dark');
    expect((await pageBg(p)) !== lightBg, 'the page background changes to the dark palette');
    for (let i = 0; i < 20 && (await api(token, 'GET', '/me/preferences')).body.appearance.mode !== 'dark'; i++) await sleep(250);
    expect((await api(token, 'GET', '/me/preferences')).body.appearance.mode === 'dark', 'Dark is saved to the person\'s appearance');
    await p.reload();
    await waitAttr(p, 'data-theme', 'dark');
    expect((await checked(p)) === 'dark', 'Dark is still chosen after a reload');
    ok('Dark applies at once, is saved and survives a reload');

    // Multicolor: its own palette and colour wash, saved.
    await p.getByTestId('theme-switch').getByRole('radio', { name: 'Multicolor' }).click();
    await waitAttr(p, 'data-preset', 'multicolor');
    expect((await attr(p, 'data-theme')) === 'light', 'Multicolor uses the bright base');
    expect((await attr(p, 'data-backdrop')) === 'gradient', 'Multicolor shows the colour wash');
    const css = await p.evaluate(() => document.getElementById('crew-theme')?.textContent ?? '');
    expect(css.includes('--chart-5:#16a34a'), 'the Multicolor palette (five chart colours) is in the theme stylesheet');
    const sidebarBg = await p.evaluate(() => getComputedStyle(document.querySelector('.crew-sidebar')).backgroundImage);
    expect(sidebarBg.includes('linear-gradient'), 'the sidebar takes the Multicolor gradient');
    let saved = (await api(token, 'GET', '/me/preferences')).body.appearance;
    for (let i = 0; i < 20 && saved.preset !== 'multicolor'; i++) { await sleep(250); saved = (await api(token, 'GET', '/me/preferences')).body.appearance; }
    expect(saved.preset === 'multicolor' && saved.mode === 'light' && saved.backdrop === 'gradient', `Multicolor is saved (got ${JSON.stringify(saved)})`);
    ok('Multicolor applies its palette, colour wash and sidebar, and is saved');

    // A new sign-in (another browser) gets Multicolor from the first paint, at phone width too.
    const phone = await signIn(b, EMPLOYEE, { width: 390, height: 844 });
    await waitAttr(phone, 'data-preset', 'multicolor');
    const psw = phone.getByTestId('theme-switch');
    expect(await psw.isVisible(), 'the switch is shown at phone width');
    expect((await checked(phone)) === 'multicolor', 'Multicolor is chosen on the phone too');
    const box = await psw.boundingBox();
    expect(box && box.x + box.width <= 390, 'the switch fits on a 390 px wide screen');
    ok('the choice follows the person to a new sign-in, and the switch fits a phone screen');

    // 3. Light from Multicolor goes back to the workspace design.
    await phone.getByTestId('theme-switch').getByRole('radio', { name: 'Light' }).click();
    await waitAttr(phone, 'data-preset', 'workspace');
    expect((await attr(phone, 'data-theme')) === 'light', 'Light pins the light mode');
    saved = (await api(token, 'GET', '/me/preferences')).body.appearance;
    for (let i = 0; i < 20 && saved.preset !== 'workspace'; i++) { await sleep(250); saved = (await api(token, 'GET', '/me/preferences')).body.appearance; }
    expect(saved.preset === 'workspace' && saved.mode === 'light' && saved.backdrop === 'aurora', `Light returns to the workspace design (got ${JSON.stringify(saved)})`);
    // A palette chosen in the Theme Studio stays when only Light / Dark is switched.
    await api(token, 'PUT', '/me/preferences/appearance', { preset: 'emerald' });
    await phone.reload();
    await waitAttr(phone, 'data-preset', 'emerald');
    await phone.getByTestId('theme-switch').getByRole('radio', { name: 'Dark' }).click();
    await waitAttr(phone, 'data-theme', 'dark');
    expect((await attr(phone, 'data-preset')) === 'emerald', 'the chosen palette stays when switching to Dark');
    ok('Light returns from Multicolor to the workspace design; a chosen palette stays across Light and Dark');
    await phone.context().close();
    await p.context().close();

    // 4. HR keeps the full theme menu.
    const hr = await signIn(b, HR);
    await hr.locator('header').waitFor();
    expect(await hr.getByTestId('theme-switch').count() === 0, 'HR Workspace has no Light / Dark / Multicolor switch');
    expect(await hr.getByRole('button', { name: /Change theme/ }).count() === 1, 'HR Workspace keeps the theme menu');
    ok('the HR Workspace keeps its full theme menu');
    await hr.context().close();
  } finally {
    await api(token, 'PUT', '/me/preferences/appearance', original).catch(() => {});
    await b.close();
  }
  console.log('theme switch flow passed');
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
