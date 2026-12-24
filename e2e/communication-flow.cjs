/**
 * SampCrew's own Communication section was removed on 23 December 2026 (Kunal: all communication goes through Sam
 * Connect). This flow checks what is left and that nothing old is reachable, against the demo workspace.
 *
 *   pnpm db:reset            # fresh demo workspace (HR admin must not have MFA enrolled yet)
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/communication-flow.cjs
 *
 * 1. An operator has no Communication or SampCrew Chat in the menu and no chat in the corner; Help requests has its
 *    own menu item. Old chat and email addresses lead home (where SampConnect opens when it is set up).
 * 2. HR keeps audience groups for announcements, now under Announcements: the old groups address leads there, HR
 *    makes a group from the people picker, sees it, and removes it.
 * Fails on any browser error.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errs.push(`${who} ${m.text()}`));
};

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage();
  watch(p, email);
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

const dialogOf = (p) => p.locator('dialog[open]');

(async () => {
  const b = await chromium.launch();
  const stamp = Date.now();
  let current;
  try {
    // 1. The operator: no Communication, no corner chat, Help requests in the menu, old addresses lead home.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    const nav = neha.getByRole('navigation', { name: 'Main' });
    for (const name of [/^SampCrew Chat/, /^Communication/, /^Ask HR/]) if (await nav.getByRole('link', { name }).count()) throw new Error(`${name} is still in the menu`);
    await nav.getByRole('link', { name: /^Help requests/ }).waitFor();
    if (await neha.getByTestId('chat-launcher').count()) throw new Error('the old SampCrew chat is still in the corner');
    for (const old of ['/communication', '/communication/chat', '/communication/chat/00000000-0000-4000-8000-000000000000', '/communication/emails', '/mail']) {
      await neha.goto(BASE + old);
      await neha.waitForURL((u) => u.pathname === '/');
    }
    ok('the operator has no Communication or corner chat; Help requests is in the menu; old chat and email addresses lead home');

    // 2. HR: audience groups live under Announcements.
    const hr = current = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/communication/groups');
    await hr.waitForURL((u) => u.pathname === '/announcements/manage/groups');
    const name = `Night leads ${stamp}`;
    await hr.getByRole('button', { name: 'New group' }).click();
    const d = dialogOf(hr);
    await d.getByLabel('Name').fill(name);
    await d.getByLabel('Find people').fill('Neha');
    await d.getByTestId('people-picker').getByRole('button').filter({ hasText: 'Neha Deshmukh' }).first().click();
    await d.getByRole('button', { name: 'Save group' }).click();
    const card = hr.getByTestId('group-card').filter({ hasText: name });
    await card.waitFor();
    if (await card.getByTestId('group-chat').count()) throw new Error('the group still offers a SampCrew chat');
    await card.getByRole('button', { name: `Remove ${name}` }).click();
    await card.waitFor({ state: 'detached' });
    await hr.goto(BASE + '/announcements/manage');
    await hr.getByRole('link', { name: 'Audience groups' }).waitFor();
    ok('HR made and removed an audience group under Announcements; it has no chat');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('communication flow passed');
  } catch (e) {
    await current?.screenshot({ path: process.env.SHOT ?? '/tmp/communication-fail.png', fullPage: true }).catch(() => {});
    console.error(e);
    if (errs.length) console.error(errs.join('\n'));
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
