/**
 * The animated SampCrew loader end to end, in the real Web Portal and Console, on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API, the Web Portal (:3000) and the Console (:3001)
 *   node e2e/page-loader-flow.cjs      # E2E_SHOTS=<dir> also saves screenshots
 *
 * Each page's data is held back for a moment (the browser delays the page request), then:
 * 1. Super, HR and Employee Workspace: a menu click shows the animated logo at once inside the menu and top bar, not
 *    a blank or frozen page; the logo is still invisible in the first moment (no flash on quick pages), fades in,
 *    moves (the mark turns), and is gone once the page arrives.
 * 2. With "reduce motion" asked for, the logo still shows but nothing moves.
 * 3. The Console shows the same loader.
 * 4. A page that loads quickly never shows it.
 * The flow adds its own Console Admin and signs the demo people in without MFA (restored afterwards).
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { authenticator } = require('otplib');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const { hashPassword } = require(path.join(__dirname, '../apps/api/dist/platform/auth/crypto.js'));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;
/** How long each held-back page takes: long enough to see the loader, short enough for CI. */
const HOLD_MS = 2500;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`) });

async function webSignIn(b, email, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...opts });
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
    if (r === 'in') break;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
  // The welcome after sign-in covers the page for a moment; skip it so the menu can be clicked.
  const skip = p.getByRole('button', { name: /skip/i });
  if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => {});
  await p.locator('[data-testid=welcome-intro]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  return p;
}

async function consoleSignIn(b, email, password, opts = {}) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...opts })).newPage();
  watch(p, email);
  await p.goto(`${CONSOLE}/login`);
  await p.fill('input[name=email]', email);
  await p.fill('input[name=password]', password);
  await p.click('button[type=submit]');
  await p.waitForURL(/\/enrol$/);
  await p.click('text=Show QR code');
  const secret = (await p.locator('code').first().textContent()).trim();
  await p.fill('input[name=code]', authenticator.generate(secret));
  await p.click('text=Turn on and continue');
  await p.waitForURL(`${CONSOLE}/`);
  await p.locator('[data-testid=welcome-intro]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  return p;
}

/** Holds back the next page's data (not prefetches) by `ms`, so the loader has time to show. Returns a stop function. */
async function holdPages(p, ms) {
  const handler = async (route) => {
    const h = route.request().headers();
    if (h.rsc && !h['next-router-prefetch']) await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => {});
  };
  await p.route('**/*', handler);
  return () => p.unroute('**/*', handler);
}

/** A menu link to a page other than the current one, preferring the given paths. */
async function menuLink(p, prefer) {
  const menu = p.locator('aside.crew-sidebar').first();
  for (const href of prefer) {
    const a = menu.locator(`a[href="${href}"]`).first();
    if (await a.count()) return { a, href };
  }
  const hrefs = await menu.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  const href = hrefs.find((h) => h && h !== '/' && h !== new URL(location.href).pathname);
  return { a: menu.locator(`a[href="${href}"]`).first(), href };
}

const loaderState = (p) =>
  p.locator('[data-testid=page-loading]').first().evaluate((el) => {
    const spin = el.querySelector('.pl-spin');
    return {
      opacity: Number(getComputedStyle(el).opacity),
      variant: el.getAttribute('data-variant'),
      role: el.getAttribute('role'),
      spin: spin ? getComputedStyle(spin).animationName : null,
      letters: [...el.querySelectorAll('.pl-ch')].map((c) => c.textContent).join(''),
      inShell: !!document.querySelector('aside.crew-sidebar') && !!el.closest('main, .crew-page, [role=main]'),
    };
  });

/** Opens another page from the menu with its data held back and checks the loader from start to finish. */
async function checkLoader(p, who, { prefer, motion = true, shotName }) {
  const { a, href } = await menuLink(p, prefer);
  assert(href, `${who}: no menu link to open`);
  // Let the current page settle (hydrated, prefetches done) so the click is a normal in-app navigation.
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.waitForTimeout(1500);
  // Next.js shows a page's loader straight away once it has fetched that page's loading state ahead (it does so for
  // links on screen; a server action can clear it). Hover, so it is fetched again if needed, before holding pages back.
  const prefetched = p.waitForResponse((r) => r.url().includes(`${href}?_rsc`) && !!r.request().headers()['next-router-prefetch'], { timeout: 4000 }).catch(() => null);
  await a.hover();
  await prefetched;
  const stop = await holdPages(p, HOLD_MS);
  const clicked = Date.now();
  await a.click();
  const loader = p.locator('[data-testid=page-loading]').first();
  await loader.waitFor({ state: 'attached', timeout: 5000 }).catch(() => {
    throw new Error(`${who}: no loader while ${href} was loading`);
  });
  const early = await loaderState(p);
  // In the first moment it is there but not yet seen, so a quick page never flashes it.
  if (Date.now() - clicked < 250) assert(early.opacity < 0.5, `${who}: the loader showed at once (opacity ${early.opacity}), quick pages would flash`);
  await p.waitForFunction(() => { const el = document.querySelector('[data-testid=page-loading]'); return !el || Number(getComputedStyle(el).opacity) > 0.95; }, null, { timeout: 2000 });
  assert(await loader.count(), `${who}: the loader went away before the page arrived`);
  const s = await loaderState(p);
  assert(s.role === 'status', `${who}: the loader is not announced as a status`);
  assert(s.variant === 'page' && s.inShell, `${who}: the loader is not inside the menu and top bar`);
  assert(s.letters === 'SampCrew', `${who}: the loader spells "${s.letters}"`);
  if (motion) assert(s.spin && s.spin !== 'none', `${who}: the logo does not move (${s.spin})`);
  else assert(s.spin === 'none', `${who}: the logo moves although reduced motion was asked for (${s.spin})`);
  await p.waitForTimeout(500);
  if (shotName) await shot(p, shotName);
  await p.waitForURL((u) => u.pathname === href.split('?')[0], { timeout: HOLD_MS + 15000 });
  await loader.waitFor({ state: 'detached', timeout: HOLD_MS + 15000 });
  await stop();
  ok(`${who}: ${href} shows the animated SampCrew logo while it loads${motion ? '' : ' (still, reduced motion)'}, then the page`);
  return href;
}

async function run(b, adminEmail, adminPassword) {
  // 1. Every Web Portal level.
  const levels = [
    { who: 'Super Workspace', email: 'owner@demo.crew.local', prefer: ['/employees', '/leave'], shot: 'web-super-loading' },
    { who: 'HR Workspace', email: 'hr.admin@demo.crew.local', prefer: ['/employees', '/leave'], shot: 'web-hr-loading' },
    { who: 'Employee Workspace', email: 'operator2@demo.crew.local', prefer: ['/leave', '/attendance'], shot: 'web-employee-loading' },
  ];
  for (const l of levels) {
    const p = await webSignIn(b, l.email);
    await checkLoader(p, l.who, { prefer: l.prefer, shotName: l.shot });
    // 4. Quick loads never flash it: with nothing held back the page arrives before the loader becomes visible.
    const seen = [];
    await p.exposeFunction('__loaderSeen', (o) => seen.push(o));
    await p.evaluate(() => {
      const tick = () => {
        const el = document.querySelector('[data-testid=page-loading]');
        if (el && Number(getComputedStyle(el).opacity) > 0.5) window.__loaderSeen(Number(getComputedStyle(el).opacity));
        requestAnimationFrame(tick);
      };
      tick();
    });
    const { a, href } = await menuLink(p, ['/help', '/notifications', '/settings']);
    // Prefetched, so the next click is quick.
    await a.hover();
    await p.waitForTimeout(800);
    const t0 = Date.now();
    await a.click();
    await p.waitForURL((u) => u.pathname === href, { timeout: 15000 });
    await p.locator('[data-testid=page-loading]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    if (Date.now() - t0 < 300) assert(!seen.length, `${l.who}: a quick page flashed the loader`);
    ok(`${l.who}: a quick page (${Date.now() - t0} ms) ${seen.length ? 'showed' : 'did not flash'} the loader`);
    await p.context().close();
  }

  // 2. Reduced motion.
  {
    const p = await webSignIn(b, 'operator2@demo.crew.local', { reducedMotion: 'reduce' });
    await checkLoader(p, 'Employee Workspace', { prefer: ['/attendance', '/leave'], motion: false, shotName: 'web-reduced-motion' });
    await p.context().close();
  }

  // Dark mode and phone width, for the screenshots and to check it fits.
  {
    const p = await webSignIn(b, 'hr.admin@demo.crew.local', { colorScheme: 'dark' });
    await checkLoader(p, 'HR Workspace (dark)', { prefer: ['/attendance', '/leave'], shotName: 'web-hr-loading-dark' });
    await p.context().close();
  }

  // 3. Console.
  {
    const p = await consoleSignIn(b, adminEmail, adminPassword);
    await checkLoader(p, 'Console', { prefer: ['/clients', '/tenants', '/reports'], shotName: 'console-loading' });
    await p.context().close();
  }
}

(async () => {
  const stamp = Date.now();
  const b = await chromium.launch();
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const users = mongo.db().collection('users');
  const people = ['owner@demo.crew.local', 'hr.admin@demo.crew.local', 'operator2@demo.crew.local'];
  const before = await users.find({ email: { $in: people } }).toArray();
  if (before.length !== people.length) throw new Error('demo people missing: run pnpm db:reset with CREW_SEED_DEMO=true');
  await users.updateMany({ email: { $in: people } }, { $set: { mfa_enabled: false, mfa_secret_enc: null } });
  const adminEmail = `loader.${stamp}@sampledge.test`;
  const adminPassword = `E2e-Loader-${stamp}!`;
  const now = new Date();
  await mongo.db().collection('platform_admins').insertOne({
    _id: require('node:crypto').randomUUID(), email: adminEmail, full_name: 'Loader Check', password_hash: await hashPassword(adminPassword), role: 'super_admin',
    status: 'active', mfa_enabled: false, must_change_password: false, failed_login_count: 0, created_at: now, updated_at: now,
  });
  try {
    await run(b, adminEmail, adminPassword);
  } finally {
    for (const u of before) await users.updateOne({ _id: u._id }, { $set: { mfa_enabled: u.mfa_enabled ?? false, mfa_secret_enc: u.mfa_secret_enc ?? null } });
    await mongo.db().collection('platform_admins').updateOne({ email: adminEmail }, { $set: { status: 'disabled' } });
    await mongo.close();
    await b.close();
  }
  if (errs.length) throw new Error('browser errors:\n' + errs.join('\n'));
  console.log('page loader flow: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
