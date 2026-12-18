/**
 * Light / Dark / Multicolor switch in the header of every workspace and the Console (1 December 2026, Kunal):
 *   pnpm db:reset; API on :4000, the Web Portal on :3000 and the Console on :3001, then: pnpm e2e:theme-switch
 *
 * 1. An employee sees the switch in the header (desktop and phone width) with the current theme chosen.
 * 2. Dark, Multicolor and Light each change the page at once (<html> attributes and the theme stylesheet), are saved
 *    to the person's appearance (the API returns them) and survive a reload and a new sign-in.
 * 3. Coming back from Multicolor returns to the workspace design; a palette picked elsewhere stays for Light / Dark.
 * 4. The HR and Super Workspaces have the same switch, saved to the person, and keep their full theme menu too.
 * 5. The Super Admin Console has the switch; the choice is kept on that browser and Multicolor brings its palette.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.CREW_API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const EMPLOYEE = 'operator2@demo.crew.local';
const HR = 'hr.admin@demo.crew.local';
const OWNER = 'owner@demo.crew.local';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const ADMIN_EMAIL = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;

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
/** Waits until the switch shows a choice (it reads the page's theme once the page has started). */
const waitChecked = (p, v) => p.waitForFunction((x) => document.querySelector('[data-testid="theme-switch"] [aria-checked="true"]')?.getAttribute('data-choice') === x, v, { timeout: 10000 }).then(() => true, () => false);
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

    // 4. The HR and Super Workspaces have the same switch (saved to the person) and keep the full theme menu.
    for (const email of [HR, OWNER]) {
      const t = await apiToken(email);
      const before = (await api(t, 'GET', '/me/preferences')).body.appearance;
      try {
        await api(t, 'PUT', '/me/preferences/appearance', { mode: 'light', preset: 'workspace', backdrop: 'aurora', style: 'neon' });
        const w = await signIn(b, email);
        const ws = w.locator('header').getByTestId('theme-switch');
        await ws.waitFor();
        expect((await checked(w)) === 'light', `${email}: Light is chosen to start with`);
        expect(await w.getByRole('button', { name: /Change theme/ }).count() === 1, `${email}: the full theme menu stays`);
        await ws.getByRole('radio', { name: 'Multicolor' }).click();
        await waitAttr(w, 'data-preset', 'multicolor');
        let a = (await api(t, 'GET', '/me/preferences')).body.appearance;
        for (let i = 0; i < 20 && a.preset !== 'multicolor'; i++) { await sleep(250); a = (await api(t, 'GET', '/me/preferences')).body.appearance; }
        expect(a.preset === 'multicolor', `${email}: Multicolor is saved`);
        await ws.getByRole('radio', { name: 'Dark' }).click();
        await waitAttr(w, 'data-theme', 'dark');
        await waitAttr(w, 'data-preset', 'workspace');
        // Wait for Dark to be saved before reloading (as the Employee Workspace step does), or the reload can beat the save.
        for (let i = 0; i < 20 && (await api(t, 'GET', '/me/preferences')).body.appearance.mode !== 'dark'; i++) await sleep(250);
        expect((await api(t, 'GET', '/me/preferences')).body.appearance.mode === 'dark', `${email}: Dark is saved`);
        await w.reload();
        await waitAttr(w, 'data-theme', 'dark');
        expect((await checked(w)) === 'dark', `${email}: Dark is still chosen after a reload`);
        // At phone width, next to the workspace switcher, only the chosen theme shows; a tap moves to the next one.
        const phone = await signIn(b, email, { width: 390, height: 844 });
        const psw = phone.locator('header').getByTestId('theme-switch');
        await psw.waitFor();
        const pbox = await psw.boundingBox();
        expect(pbox && pbox.x >= 0 && pbox.x + pbox.width <= 390, `${email}: the switch fits a 390 px wide screen`);
        const wbox = await phone.getByTestId('workspace-switcher').boundingBox();
        expect(wbox && wbox.x + wbox.width <= pbox.x, `${email}: the theme switch does not overlap the workspace switcher`);
        const visible = await psw.getByRole('radio').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.dataset.choice));
        expect(visible.length === 1 && visible[0] === 'dark', `${email}: a phone shows only the chosen theme (got ${visible})`);
        await psw.getByRole('radio', { name: 'Dark' }).click();
        await waitAttr(phone, 'data-preset', 'multicolor');
        await psw.getByRole('radio', { name: 'Multicolor' }).click();
        await waitAttr(phone, 'data-preset', 'workspace');
        expect((await attr(phone, 'data-theme')) === 'light', `${email}: tapping cycles Dark, Multicolor, Light`);
        await phone.context().close();
        await w.context().close();
        ok(`${email === HR ? 'HR' : 'Super'} Workspace: the header switch applies, saves and survives a reload; the theme menu stays`);
      } finally {
        await api(t, 'PUT', '/me/preferences/appearance', before).catch(() => {});
      }
    }

    // 5. The Super Admin Console keeps the choice on this browser.
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set CREW_BOOTSTRAP_ADMIN_EMAIL and CREW_BOOTSTRAP_ADMIN_PASSWORD for the Console part');
    const cctx = await b.newContext({ viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
    const c = await cctx.newPage();
    await c.goto(`${CONSOLE}/login`);
    await c.fill('input[name=email]', ADMIN_EMAIL);
    await c.fill('input[name=password]', ADMIN_PASSWORD);
    await c.click('button[type=submit]');
    await c.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 });
    const csw = c.locator('header').getByTestId('theme-switch');
    await csw.waitFor();
    expect(await waitChecked(c, 'light'), 'Console: Light is chosen on a light computer');
    await csw.getByRole('radio', { name: 'Multicolor' }).click();
    await waitAttr(c, 'data-preset', 'multicolor');
    expect((await attr(c, 'data-theme')) === 'light' && (await attr(c, 'data-backdrop')) === 'gradient', 'Console: Multicolor is the bright base with the colour wash');
    const ccss = await c.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--chart-5').trim());
    expect(ccss === '#16a34a', `Console: the Multicolor palette applies (chart-5 ${ccss})`);
    await c.reload();
    await waitAttr(c, 'data-preset', 'multicolor');
    expect(await waitChecked(c, 'multicolor'), 'Console: Multicolor is kept after a reload');
    await c.locator('header').getByTestId('theme-switch').getByRole('radio', { name: 'Dark' }).click();
    await waitAttr(c, 'data-theme', 'dark');
    expect((await attr(c, 'data-preset')) === null, 'Console: Dark leaves the Multicolor palette');
    await c.reload();
    await waitAttr(c, 'data-theme', 'dark');
    expect(await waitChecked(c, 'dark'), 'Console: Dark is kept after a reload');
    ok('the Super Admin Console header switch applies Light / Dark / Multicolor and keeps it on this browser');
    await cctx.close();
  } finally {
    await api(token, 'PUT', '/me/preferences/appearance', original).catch(() => {});
    await b.close();
  }
  console.log('theme switch flow passed');
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
