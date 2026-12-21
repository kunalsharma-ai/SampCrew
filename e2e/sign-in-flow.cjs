/**
 * Sign-in (Kunal, 30 November 2026), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset && start the API and the Web Portal (:3000)
 *   node e2e/sign-in-flow.cjs
 *
 * 1. The sign-in page has "Remember me", ticked by default; there is no authenticator step for anyone.
 * 2. Remembered: both session cookies last about one day, so closing the browser keeps the person signed in.
 * 3. Not remembered: the cookies are browser-session cookies (gone when the browser closes).
 * 4. Every sign-in page has "Forgot password?". Two-step sign-in is optional (Kunal, 21 December 2026): off by
 *    default, turned on in Settings > Security with a QR code and one code, then sign-in asks for the code; turned off
 *    again with the password. Fails on any browser error.
 */
const { chromium } = require('playwright');
const { authenticator } = require('otplib');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const DAY = 24 * 3600;

async function signIn(b, email, remember, secret) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${email} PAGEERROR ${e.message}`));
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    const box = p.getByTestId('remember-me-box');
    assert(await box.isChecked(), 'Remember me is not ticked by default');
    assert(await p.getByTestId('forgot-password-link').isVisible(), 'the sign-in page has no Forgot password link');
    if (!remember) await box.uncheck();
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('input[name=code]').waitFor({ timeout: 15000 }).then(() => 'code'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (secret) {
      assert(r === 'code', `${email} turned on two-step sign-in but was not asked for a code`);
      await p.fill('input[name=code]', authenticator.generate(secret));
      await p.click('button[type=submit]');
      await p.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
      return { ctx, p };
    }
    assert(r !== 'code', `${email} was asked for an authenticator code`);
    if (r === 'in') return { ctx, p };
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

(async () => {
  const b = await chromium.launch();
  try {
    const kept = await signIn(b, 'owner@demo.crew.local', true);
    const now = Date.now() / 1000;
    const cookies = (await kept.ctx.cookies()).filter((c) => c.name === 'crew_at' || c.name === 'crew_rt');
    assert(cookies.length === 2, 'the session cookies are missing');
    for (const c of cookies) assert(c.expires > now + DAY - 600 && c.expires < now + DAY + 600, `${c.name} does not last one day (expires ${new Date(c.expires * 1000).toISOString()})`);
    ok('Remember me ticked: the Super Workspace signs in with a password only and stays signed in for one day');
    await kept.p.goto(BASE + '/settings/security');
    await kept.p.getByRole('heading', { name: 'Security', level: 1 }).waitFor();
    const card = kept.p.getByTestId('two-step-card');
    await card.waitFor();
    assert((await kept.p.getByTestId('two-step-switch').getAttribute('aria-checked')) === 'false', 'two-step sign-in should be off by default');
    ok('Security offers two-step sign-in as an option, off by default');
    await kept.p.getByTestId('two-step-switch').click();
    const secret = (await kept.p.getByTestId('two-step-secret').innerText()).trim();
    await kept.p.getByTestId('two-step-code').fill(authenticator.generate(secret));
    await kept.p.getByTestId('two-step-confirm').click();
    await kept.p.getByText('Two-step sign-in is on.').waitFor();
    const coded = await signIn(b, 'owner@demo.crew.local', true, secret);
    ok('turned on in Settings > Security: the next sign-in asks for the authenticator code and lets the right one in');
    await coded.p.goto(BASE + '/settings/security');
    await coded.p.getByTestId('two-step-switch').click();
    await coded.p.getByTestId('two-step-password').fill(PASSWORD);
    await coded.p.getByTestId('two-step-off').click();
    await coded.p.getByText('Two-step sign-in is off.').waitFor();
    await coded.ctx.close();
    ok('turned off again with the password');
    const plain = await signIn(b, 'owner@demo.crew.local', true);
    await plain.ctx.close();
    ok('after turning it off, sign-in is email and password only again');

    const once = await signIn(b, 'operator2@demo.crew.local', false);
    const session = (await once.ctx.cookies()).filter((c) => c.name === 'crew_at' || c.name === 'crew_rt');
    assert(session.length === 2 && session.every((c) => c.expires === -1), `without Remember me the cookies should end with the browser: ${JSON.stringify(session.map((c) => c.expires))}`);
    await once.p.goto(BASE + '/leave');
    await once.p.getByRole('heading', { name: 'Leave Management', level: 1 }).waitFor();
    ok('Remember me unticked: browser-session cookies; the Employee Workspace works as usual');

    const hr = await signIn(b, 'hr.admin@demo.crew.local', true);
    await hr.p.goto(BASE + '/payroll');
    assert((await hr.p.getByTestId('mfa-step-up-dialog').count()) === 0, 'payroll still asks to verify with a code');
    ok('the HR Workspace signs in without a code and nothing asks for one');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('sign-in flow passed');
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
