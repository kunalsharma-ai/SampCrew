/**
 * Phone app redesign end-to-end flow (1 December 2026). Runs the Expo web build of the app (apps/mobile/dist-web) at a
 * small phone size (360 x 740) against the real API and the demo workspace.
 *
 *   pnpm db:reset && node apps/api/dist/main.js &
 *   pnpm --filter @crew/mobile export:web   # with EXPO_PUBLIC_CREW_API_URL=http://localhost:4000
 *   node e2e/mobile-redesign-flow.cjs
 *
 * 1. Check in, breaks and check out on the new card: an Employee Workspace person checks in, starts a break (the card
 *    turns to "On a break" with a running timer), ends it, and checks out after confirming; the card says "1 break"
 *    and the timeline lists each punch.
 * 2. Form management reaches the phone live: with the phone's Work From Home form open, the Super Workspace hides
 *    "Work location", renames the reason, writes its "i" text and adds a required field. Without any reload the phone
 *    shows the new form within seconds; the request is sent with the added field and the server keeps it.
 * 3. Dashboard cards reach the phone live: with Home open, the Super Workspace removes the Leave card and renames and
 *    recolours the Learning card for the Employee Workspace; the phone's Home follows within seconds.
 * The Super Workspace's changes are put back at the end, so the flow can run again. Fails on any browser error.
 * MOBILE_SHOTS=<dir> saves screenshots.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PORT = Number(process.env.MOBILE_PORT ?? 8081);
const APP = process.env.MOBILE_URL ?? `http://localhost:${PORT}`;
const DIST = process.env.MOBILE_DIST ?? path.join(__dirname, '..', 'apps', 'mobile', 'dist-web');
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.MOBILE_SHOTS;
const EMPLOYEE = 'operator2@demo.crew.local';
/** How long a Super Workspace change may take to show on an open phone (the phone checks about every 10 s). */
const LIVE_MS = 35_000;

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const assert = (cond, msg) => {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
};

function serve() {
  if (process.env.MOBILE_URL) return null;
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`Build the app first: pnpm --filter @crew/mobile export:web (missing ${DIST})`);
  const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.normalize(path.join(DIST, url));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(PORT, () => r(server)));
}

async function apiAs(email) {
  for (let i = 0; ; i++) {
    const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
    if (res.status === 429 && i < 5) {
      await new Promise((r) => setTimeout(r, 15000));
      continue;
    }
    const r = await res.json();
    if (r.status !== 'ok') throw new Error(`${email} API sign-in needs ${r.status}; run on a fresh database (pnpm db:reset)`);
    return async (method, url, body) => {
      const out = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const text = await out.text();
      if (!out.ok) throw new Error(`${method} ${url}: ${out.status} ${text}`);
      return text ? JSON.parse(text) : null;
    };
  }
}

async function signIn(p, email) {
  for (let attempt = 0; ; attempt++) {
    await p.goto(`${APP}/login`);
    await p.getByLabel('Work email').fill(email);
    await p.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await p.getByRole('button', { name: /^Sign in$/ }).click();
    const r = await Promise.race([
      p.getByTestId('home-hero').waitFor({ timeout: 30000 }).then(() => 'in'),
      p.getByTestId('login-error').getByText(/Too many/).waitFor({ timeout: 30000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

const shot = async (p, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const owner = await apiAs('owner@demo.crew.local');
  const cleanup = async () => {
    await owner('PUT', '/forms/request_wfh', { fields: {}, extras: [] }).catch((e) => console.log(`cleanup: ${e.message}`));
    await owner('PUT', '/admin-centre/dashboard-design', { level: 'employee', cards: {} }).catch((e) => console.log(`cleanup: ${e.message}`));
  };
  await cleanup();
  try {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true, geolocation: { latitude: 12.9716, longitude: 77.5946 }, permissions: ['geolocation'] });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`PAGEERROR ${e.message}`));
    p.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 300));
    });
    await signIn(p, EMPLOYEE);

    // --- 1. Check in, break, check out ---------------------------------------------------------------------------
    await p.goto(`${APP}/attendance`);
    const card = p.getByTestId('punch-card');
    await card.waitFor();
    await card.getByTestId('punch-clock').waitFor();
    await shot(p, 'redesign-01-ready-to-check-in');
    // A person who already punched today (a re-run) checks out first.
    if (await card.getByTestId('punch-state').getByText('On a break').isVisible().catch(() => false)) {
      await card.getByTestId('punch-button').click();
      await card.getByTestId('punch-result').getByText(/Break ended at/).waitFor({ timeout: 20000 });
    }
    if (await card.getByTestId('punch-state').getByText('Working').isVisible().catch(() => false)) {
      await card.getByTestId('punch-button').click();
      await card.getByTestId('punch-confirm').click();
      await card.getByTestId('punch-result').getByText(/Checked out at/).waitFor({ timeout: 20000 });
    }
    await card.getByTestId('punch-button').getByText(/^Check in/).waitFor();
    await card.getByTestId('punch-button').click();
    await card.getByTestId('punch-result').getByText(/Checked in at/).waitFor({ timeout: 20000 });
    await card.getByTestId('punch-state').getByText('Working').waitFor();
    await card.getByTestId('working-timer').waitFor();
    const t1 = await card.getByTestId('working-timer').textContent();
    await p.waitForTimeout(2100);
    assert((await card.getByTestId('working-timer').textContent()) !== t1, 'the working timer does not run');
    ok('checked in on the new card; the working timer runs');
    await shot(p, 'redesign-02-working');

    await card.getByTestId('break-button').click();
    await card.getByTestId('punch-result').getByText(/Break started at/).waitFor({ timeout: 20000 });
    await card.getByTestId('punch-state').getByText('On a break').waitFor();
    await card.getByTestId('break-timer').waitFor();
    await card.getByTestId('punch-button').getByText('End break').waitFor();
    await shot(p, 'redesign-03-on-break');
    await card.getByTestId('punch-button').click();
    await card.getByTestId('punch-result').getByText(/Break ended at/).waitFor({ timeout: 20000 });
    await card.getByTestId('breaks-sentence').getByText(/^1 break of/).waitFor();
    ok('started and ended a break; the card counts it');

    // Checking out asks once more, and Not yet keeps the day running. Wait for the card to be back on Working first:
    // until the day reloads after the break, the big button is still End break and the confirmation never opens.
    await card.getByTestId('punch-state').getByText('Working').waitFor({ timeout: 20000 });
    await card.getByTestId('punch-button').getByText('Check out').waitFor({ timeout: 20000 });
    await card.getByTestId('punch-button').click();
    await card.getByTestId('punch-confirm-box').waitFor();
    await shot(p, 'redesign-04-confirm-check-out');
    await card.getByTestId('punch-cancel').click();
    await card.getByTestId('punch-confirm-box').waitFor({ state: 'detached' });
    await card.getByTestId('punch-state').getByText('Working').waitFor();
    await card.getByTestId('punch-button').click();
    await card.getByTestId('punch-confirm').click();
    await card.getByTestId('punch-result').getByText(/Checked out at/).waitFor({ timeout: 20000 });
    await card.getByTestId('punch-state').getByText('Checked out').waitFor();
    await p.getByTestId('punches-card').getByText(/Break started at/).first().waitFor();
    await p.getByTestId('punches-card').getByText(/Break ended at/).first().waitFor();
    await shot(p, 'redesign-05-checked-out');
    ok('checking out asks to confirm; the timeline lists every punch');

    // --- 2. Form management, live ----------------------------------------------------------------------------------
    const options = await (await apiAs(EMPLOYEE))('GET', '/requests/options');
    const wfh = options.categories.find((c) => c.kind === 'wfh');
    assert(wfh, 'the demo workspace has no Work From Home request type');
    await p.goto(`${APP}/requests/new?kind=${encodeURIComponent(wfh.key)}`);
    await p.getByTestId('form-title').getByText('Work From Home Form').waitFor();
    await p.getByTestId('work-location').waitFor();
    await shot(p, 'redesign-06-wfh-form-before');
    await owner('PUT', '/forms/request_wfh', {
      fields: {
        workLocation: { visible: false, required: false },
        reason: { visible: true, required: true, label: 'Why from home today?', info: 'Say what you will work on, so your approver can plan.' },
      },
      extras: [{ key: 'x_laptop_tag', label: 'Laptop asset tag', type: 'short_text', options: [], required: true, visible: true, deleted: false, hint: null, info: null, placeholder: 'For example: LT-0042' }],
    });
    // No reload: the open phone notices the change by itself.
    await p.getByTestId('work-location').waitFor({ state: 'detached', timeout: LIVE_MS });
    await p.getByText('Why from home today? *').waitFor({ timeout: LIVE_MS });
    await p.getByTestId('extra-x_laptop_tag').waitFor({ timeout: LIVE_MS });
    await shot(p, 'redesign-07-wfh-form-after-super-change');
    ok('the phone form followed Form management within seconds, without a reload');
    await p.getByTestId('request-reason').fill('Waiting at home for the internet engineer all day.');
    assert(await p.getByTestId('send-request').isDisabled(), 'the request could be sent without the required added field');
    await p.getByTestId('extra-x_laptop_tag').fill('LT-0042');
    await p.getByTestId('send-request').click();
    await p.getByTestId('request-sent').waitFor({ timeout: 20000 });
    const mine = await (await apiAs(EMPLOYEE))('GET', '/requests?limit=5');
    const sent = mine.items.find((r) => r.kind === 'wfh');
    assert(sent?.formExtras?.some((x) => x.key === 'x_laptop_tag' && x.value === 'LT-0042'), `the added field was not stored: ${JSON.stringify(sent?.formExtras)}`);
    ok('the request went with the added field, and the server kept it');

    // --- 3. Dashboard cards, live ----------------------------------------------------------------------------------
    await p.goto(`${APP}/`);
    await p.getByTestId('home-hero').waitFor();
    await p.getByTestId('tile-leave').waitFor({ timeout: 20000 });
    await p.getByTestId('home-punch-card').waitFor();
    await shot(p, 'redesign-08-home-before');
    await owner('PUT', '/admin-centre/dashboard-design', { level: 'employee', cards: { leave: { hidden: true }, learning: { label: 'My courses', color: '#0f766e' } } });
    await p.getByTestId('tile-leave').waitFor({ state: 'detached', timeout: LIVE_MS });
    await p.getByTestId('tile-learning').getByText('My courses').waitFor({ timeout: LIVE_MS });
    await shot(p, 'redesign-09-home-after-super-change');
    ok('Home followed the dashboard design within seconds: the Leave card is gone, Learning is renamed');

    // Removing the check-in card from the dashboard takes it off Home too.
    await owner('PUT', '/admin-centre/dashboard-design', { level: 'employee', cards: { hero: { hidden: true } } });
    await p.getByTestId('home-punch-card').waitFor({ state: 'detached', timeout: LIVE_MS });
    await p.getByTestId('tile-leave').waitFor({ timeout: LIVE_MS });
    ok('the check-in card follows the dashboard design too');
    await ctx.close();
  } finally {
    await cleanup();
    await browser.close();
    server?.close();
  }
  if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
  console.log('ok - mobile redesign flow');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
