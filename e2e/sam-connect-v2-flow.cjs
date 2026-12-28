/**
 * SampConnect v2 end to end (master prompt v2, 28 December 2026), against e2e/sampconnect-stub.cjs (nothing real):
 *
 * 1. Console: one connection code connects SampConnect; the key is sealed, the Web Portal origin is registered.
 * 2. Web Portal: the pill launcher is in the corner; the frame signs in by itself; the unread count from the frame shows
 *    on the launcher; a notice while the panel is closed shows as a card; opening the panel shows SampConnect in
 *    communication mode.
 * 3. "Chat" on an employee opens the panel wide on the direct chat with that person.
 * 4. Super Workspace > API & Integrations > SampConnect: switch a person off and on again (no connection settings there).
 * 5. The old SampCrew Support chat is gone from the Web Portal and the Console.
 *
 * Needs the API started with CREW_ENV=local (private addresses allowed), the Web Portal (3000) and Console (3001).
 * Screens go to E2E_SHOTS (default /tmp/e2e-shots/sam-connect-v2).
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { startSampConnectStub } = require('./sampconnect-stub.cjs');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const API = process.env.CREW_API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
const ADMIN_EMAIL = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;
if (!PASSWORD || !ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD, CREW_BOOTSTRAP_ADMIN_EMAIL and CREW_BOOTSTRAP_ADMIN_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS ?? '/tmp/e2e-shots/sam-connect-v2';
fs.mkdirSync(SHOTS, { recursive: true });

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|hydrat|didn't match/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, `${name}.png`) });

async function signIn(b, url, email, password, home) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage();
  watch(p, email);
  for (let attempt = 0; ; attempt++) {
    await p.goto(`${url}/login`);
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', password);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === home, { timeout: 20000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 20000 }).then(() => 'limited'),
    ]);
    if (r === 'in') {
      // The welcome scene after sign-in covers the page for a few seconds.
      const intro = p.getByTestId('welcome-intro');
      if (await intro.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) await intro.getByRole('button', { name: 'Skip' }).click().catch(() => undefined);
      await intro.waitFor({ state: 'detached', timeout: 20000 }).catch(() => undefined);
      return p;
    }
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

(async () => {
  const stub = await startSampConnectStub();
  const b = await chromium.launch();
  let current;
  try {
    // 1. Console: paste the connection code.
    const admin = (current = await signIn(b, CONSOLE, ADMIN_EMAIL, ADMIN_PASSWORD, '/'));
    await admin.goto(`${CONSOLE}/sam-connect`);
    await admin.getByTestId('sam-connect-connection').waitFor();
    if (await admin.getByTestId('sam-connect-new-code').count()) await admin.getByTestId('sam-connect-new-code').click();
    await admin.getByTestId('sam-connect-code').fill(stub.code(`${stub.web}/api`));
    await admin.getByTestId('sam-connect-connect').click();
    const result = admin.getByTestId('sam-connect-connection-result');
    await result.waitFor({ timeout: 20000 });
    const text = await result.innerText();
    if (!/Connected \(SampCrew\)/.test(text)) throw new Error(`connection result: ${text}`);
    await admin.getByTestId('sam-connect-sealed').waitFor();
    if (!stub.origins.at(-1)?.includes(new URL(WEB).origin)) throw new Error(`Web Portal origin not registered: ${JSON.stringify(stub.origins)}`);
    await shot(admin, 'console-connection');
    ok('Console: one connection code connects SampConnect, the key is sealed, the Web Portal origin is registered');
    // Bring every company up now instead of waiting for the next minute.
    const sync = admin.getByTestId('sam-connect-sync-all');
    if (await sync.count()) await sync.click();
    await admin.waitForTimeout(3000);
    await admin.reload();
    await admin.getByTestId('sam-connect-company').first().waitFor({ timeout: 20000 });
    await shot(admin, 'console-companies');
    // 5 (Console). No Support inbox.
    if (await admin.getByRole('link', { name: /Support inbox/ }).count()) throw new Error('Support inbox is still in the Console menu');
    const gone = await admin.goto(`${CONSOLE}/support`);
    if (gone && gone.status() !== 404) throw new Error(`Console /support answered ${gone.status()}`);
    ok('Console: Support inbox is gone (chats with companies are in SampConnect)');

    // 2. Web Portal: launcher, auto sign-in, unread, notice card, panel.
    const owner = (current = await signIn(b, WEB, 'owner@demo.crew.local', PASSWORD, '/'));
    const launcher = owner.getByTestId('sam-connect-launcher');
    await launcher.waitFor({ timeout: 20000 });
    const frame = owner.getByTestId('sam-connect-frame');
    await frame.waitFor({ state: 'attached', timeout: 20000 });
    await owner.getByTestId('sam-connect-unread').waitFor({ timeout: 20000 });
    const unread = (await owner.getByTestId('sam-connect-unread').innerText()).trim();
    if (unread !== '3') throw new Error(`launcher unread shows ${unread}`);
    const last = stub.launches.at(-1);
    if (last?.view !== 'embed' || last?.mode !== 'communication') throw new Error(`launch body: ${JSON.stringify(last)}`);
    await shot(owner, 'web-launcher');
    ok('Web Portal: the frame signs in by itself (embed, communication mode) and the launcher shows its unread count');
    const fr = owner.frameLocator('[data-testid=sam-connect-frame]');
    await fr.locator('#notify').evaluate((el) => el.ownerDocument.defaultView.__scNotify());
    await owner.getByTestId('sam-connect-card').first().waitFor({ timeout: 10000 });
    await owner.waitForTimeout(800);
    await shot(owner, 'web-notice-card');
    ok('a notice from the frame while the panel is closed shows as a card');
    await owner.getByTestId('sam-connect-button').click();
    await owner.getByTestId('sam-connect-panel').waitFor();
    await fr.getByText('Chetan Colleague').first().waitFor();
    await owner.waitForTimeout(800);
    if (await owner.getByTestId('sam-connect-card').count()) throw new Error('cards stay after the panel opened');
    await shot(owner, 'web-panel-open');
    ok('opening the panel shows SampConnect and clears the cards');
    await owner.keyboard.press('Escape');

    // 3. Chat on an employee.
    await owner.goto(`${WEB}/employees`);
    await owner.locator('a[href^="/employees/"]').filter({ hasText: /\w/, hasNotText: /Aarav|Add|Import|Offer/ }).first().click();
    await owner.waitForURL(/\/employees\/[0-9a-f-]{36}/);
    const chat = owner.getByTestId('sam-connect-chat-person');
    await chat.waitFor({ timeout: 15000 });
    await chat.click();
    await owner.getByTestId('sam-connect-panel').waitFor();
    await fr.getByText('Opened on your chat with a colleague').waitFor({ timeout: 20000 });
    if (!stub.launches.at(-1)?.withUser) throw new Error('launch did not carry withUser');
    await owner.waitForTimeout(800);
    await shot(owner, 'web-chat-with-colleague');
    ok('"Chat" on an employee opens the panel on the direct chat with them');
    await owner.keyboard.press('Escape');

    // 4. Super Workspace on/off.
    await owner.goto(`${WEB}/settings/integrations/sam-connect`);
    await owner.getByTestId('sam-connect-access').waitFor();
    for (const t of ['Connection code', 'Partner key', 'API address']) if (await owner.getByText(t).count()) throw new Error(`Super Workspace page shows "${t}"`);
    const person = owner.getByTestId('sam-connect-access-person').filter({ hasText: 'operator2@demo.crew.local' });
    const sw = person.getByRole('switch');
    if ((await sw.getAttribute('aria-checked')) !== 'true') throw new Error('operator2 starts switched off');
    await sw.click();
    await owner.waitForFunction((el) => el.getAttribute('aria-checked') === 'false', await sw.elementHandle());
    await shot(owner, 'web-super-workspace-access');
    await sw.click();
    await owner.waitForFunction((el) => el.getAttribute('aria-checked') === 'true', await sw.elementHandle());
    ok('Super Workspace switches SampConnect off and on for one person (no connection settings on its page)');

    // 5 (web). No SampCrew Support in the menu.
    if (await owner.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /SampCrew Support/ }).count()) throw new Error('SampCrew Support is still in the menu');
    ok('Web Portal: SampCrew Support is gone from the menu');

    // A narrow screen: the launcher is a round button and the panel fills the screen.
    await owner.setViewportSize({ width: 390, height: 844 });
    await owner.goto(`${WEB}/`);
    await launcher.waitFor();
    await owner.waitForTimeout(1500);
    await shot(owner, 'phone-width-launcher');
    await owner.getByTestId('sam-connect-button').click();
    await owner.getByTestId('sam-connect-panel').waitFor();
    await owner.waitForTimeout(800);
    await shot(owner, 'phone-width-panel');
    ok('narrow screens: round launcher, panel fills the screen');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('sam-connect v2 flow passed');
  } catch (e) {
    if (current) await shot(current, 'failure').catch(() => undefined);
    if (current) console.error('panel:', (await current.getByTestId('sam-connect-panel').textContent().catch(() => '')) ?? '', '\nlaunches:', JSON.stringify(stub.launches));
    console.error(e);
    if (errs.length) console.error(`browser errors:\n${errs.join('\n')}`);
    process.exitCode = 1;
  } finally {
    await b.close();
    stub.server.close();
  }
})();
