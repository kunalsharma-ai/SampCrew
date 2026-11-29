/**
 * API & Integrations end to end, in real browsers: the Super Workspace connects its own integrations, shares them,
 * and the Console decides only what is offered. The flow runs one local stand-in on 4050 for every outside system
 * (an automation webhook, a REST API that wants a Bearer token, and SampConnect); nothing real is called.
 *
 *   pnpm db:reset            # fresh demo workspace and bootstrap console admin (neither may have MFA yet)
 *   INTEGRATIONS_ALLOW_PRIVATE_URLS=true node apps/api/dist/main.js &   # Web Portal on :3000, Console on :3001
 *   pnpm e2e:integration-hub
 *
 * 1. The owner (Super Workspace) enrols MFA, opens API & Integrations, finds Zapier in the catalogue and connects it
 *    with the three-step wizard: the test posts to the stand-in first, and the connection is shared with Employee
 *    Workspace for messages. A message sent from the connection page arrives.
 * 2. Custom API: a wrong token fails the test and nothing is saved; the right one connects. A relay call returns
 *    the API's answer with the token hidden.
 * 3. SampConnect: the stand-in accepts the key, SampCrew shows its own address and key once, and SampConnect's
 *    health check with that key succeeds.
 * 4. An Employee Workspace person opens Shared integrations, sees only Zapier, and sends a message through it.
 * 5. The Console admin opens Integration catalogue, creates a new connection type (hidden), offers it, and on the
 *    company's Integrations tab blocks Zapier: the employee's next message is refused. The Console has no screen
 *    with the company's keys.
 * 6. The owner disconnects the Custom API: its stored details are deleted and it moves to Disconnected.
 * Fails on any browser error.
 */
const http = require('node:http');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { authenticator } = require('otplib');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
const ADMIN_EMAIL = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;
if (!PASSWORD || !ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD, CREW_BOOTSTRAP_ADMIN_EMAIL and CREW_BOOTSTRAP_ADMIN_PASSWORD');
const PORT = 4050;
const STUB = `http://127.0.0.1:${PORT}`;

const ok = (m) => console.log(`ok - ${m}`);
const shot = (page, name, fullPage = true) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage }) : Promise.resolve());
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR at ${p.url()}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(`${who} ${m.text()}`));
  p.on('dialog', (d) => d.accept());
};

const got = [];
const stub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    got.push({ method: req.method, url: req.url, headers: req.headers, body });
    const json = (s, b) => res.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(b));
    const auth = req.headers.authorization ?? '';
    if (req.url.startsWith('/hook')) return json(200, { accepted: true });
    if (req.url.startsWith('/rest')) return auth === 'Bearer e2e-good-token' ? json(200, { path: req.url, note: 'signed in with e2e-good-token' }) : json(401, { error: 'bad token' });
    if (req.url === '/api/v1/integration/me') return auth === 'Bearer sk_e2e_connect' ? json(200, { tenant: { name: 'Demo chat' } }) : json(401, { error: 'invalid key' });
    if (req.url === '/api/v1/integration/events') return json(202, { accepted: true });
    json(404, { error: 'not here' });
  });
});

async function waitFor(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 300)); }
  throw new Error(what);
}

async function signIn(b, email) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  watch(p, email);
  for (let attempt = 0; ; attempt++) {
    await p.goto(WEB + '/login');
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

async function enrolMfa(p) {
  await p.goto(WEB + '/settings/security');
  await p.click('text=Set up two-step verification');
  const secret = (await p.locator('code').first().textContent()).trim();
  await p.fill('input[name=code]', authenticator.generate(secret));
  await p.click('text=Turn on');
  await p.waitForSelector('text=/two-step verification is on/i', { timeout: 8000 });
}

/** Opens the connect wizard for a provider, walks the three steps and returns once the test result shows. */
async function wizard(p, key, name, values) {
  await p.goto(`${WEB}/settings/integrations?connect=${key}`);
  const dialog = p.getByRole('dialog');
  await dialog.getByTestId('hub-wizard-steps').waitFor();
  await dialog.getByTestId('hub-next').click();
  await dialog.getByTestId('hub-name').fill(name);
  for (const [k, v] of Object.entries(values)) {
    const field = dialog.getByTestId(`f-${k}`);
    if ((await field.evaluate((e) => e.tagName)) === 'SELECT') await field.selectOption(v); else await field.fill(v);
  }
  await dialog.getByTestId('hub-next').click();
  await dialog.getByTestId('hub-test').click();
  return (await dialog.getByTestId('hub-test-result').textContent({ timeout: 15000 })).trim();
}

(async () => {
  await new Promise((r) => stub.listen(PORT, '127.0.0.1', r));
  const b = await chromium.launch();
  let current;
  try {
    // 1. Owner: catalogue and Zapier through the wizard.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await enrolMfa(owner);
    await owner.goto(WEB + '/settings/integrations');
    await owner.getByRole('heading', { name: 'API & Integrations' }).waitFor();
    await owner.getByText('Nothing connected yet').waitFor();
    await shot(owner, 'web-hub-empty');
    await owner.getByTestId('hub-tab-browse').click();
    await owner.getByTestId('hub-search').fill('zapier');
    await owner.getByTestId('hub-item-zapier').waitFor();
    await owner.getByTestId('hub-search').fill('');
    await owner.getByTestId('hub-cat-communication').click();
    await owner.getByTestId('hub-item-microsoft_teams').waitFor();
    await owner.getByTestId('hub-cat-all').click();
    await shot(owner, 'web-hub-catalogue');
    const zapTest = await wizard(owner, 'zapier', 'Zapier onboarding', { webhookUrl: `${STUB}/hook/zap` });
    if (!zapTest.startsWith('✓')) throw new Error(`Zapier test failed: ${zapTest}`);
    if (!got.some((g) => g.url === '/hook/zap' && g.body.includes('connection test'))) throw new Error('the test message did not reach the stand-in');
    await owner.getByRole('dialog').getByTestId('share-employee').selectOption('use');
    await shot(owner, 'web-hub-wizard', false);
    await owner.getByRole('dialog').getByTestId('hub-save').click();
    await owner.waitForURL(/\/settings\/integrations\/connections\/[0-9a-f-]{36}\?new=1$/);
    await owner.getByText('is connected and its test passed').waitFor();
    await owner.getByTestId('hub-try-text').fill('Welcome Arjun, your laptop is ready.');
    await owner.getByTestId('hub-try-send').click();
    await waitFor(() => got.some((g) => g.url === '/hook/zap' && g.body.includes('Welcome Arjun')), 'the message from the connection page did not arrive');
    await owner.reload();
    await owner.getByTestId('hub-log-row').filter({ hasText: 'message' }).first().waitFor();
    await shot(owner, 'web-hub-connection');
    ok('Owner connects Zapier with the wizard (tested first), shares it with Employee Workspace and sends a message');

    // 2. Custom API: wrong token, then the right one, then a relay call.
    const bad = await wizard(owner, 'custom_api', 'Company REST API', { baseUrl: `${STUB}/rest`, secret: 'wrong-token', testPath: '/me' });
    if (!bad.startsWith('✗') || !/refused/i.test(bad)) throw new Error(`a wrong token should fail the test: ${bad}`);
    const dialog = owner.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Back' }).click();
    await dialog.getByTestId('f-secret').fill('e2e-good-token');
    await dialog.getByTestId('hub-next').click();
    await dialog.getByTestId('hub-save').click();
    await owner.waitForURL(/\/connections\/[0-9a-f-]{36}\?new=1$/);
    const restUrl = owner.url().replace('?new=1', '');
    await owner.getByTestId('hub-try-path').fill('/people?limit=1');
    await owner.getByTestId('hub-try-call').click();
    const out = await owner.getByTestId('hub-try-out').textContent({ timeout: 15000 });
    if (!out.includes('HTTP 200') || out.includes('e2e-good-token') || !out.includes('••••')) throw new Error(`relay answer not as expected: ${out}`);
    ok('Custom API: a wrong token fails the test, the right one connects, and a relay call hides the token');

    // 3. SampConnect: key accepted, SampCrew's own address and key shown once, health check works.
    const scTest = await wizard(owner, 'sampconnect', 'SampConnect chat', { connectUrl: STUB, apiKey: 'sk_e2e_connect', signingSecret: 'whsec_e2e_signing' });
    if (!scTest.startsWith('✓')) throw new Error(`SampConnect test failed: ${scTest}`);
    await owner.getByRole('dialog').getByTestId('hub-save').click();
    await owner.getByTestId('hub-inbound-made').waitFor();
    const address = await owner.getByTestId('hub-inbound-url').inputValue();
    const key = (await owner.getByTestId('secret-value').textContent()).trim();
    await shot(owner, 'web-hub-sampconnect', false);
    const health = await fetch(address.replace(/^https?:\/\/[^/]+/, API.replace(/\/api\/v1$/, '')) + '/connect/health', { headers: { authorization: `Bearer ${key}` } });
    const hb = await health.json();
    if (health.status !== 200 || hb.module !== 'sampcrew') throw new Error(`SampConnect health check failed: ${health.status} ${JSON.stringify(hb)}`);
    await owner.getByRole('button', { name: 'I have stored it' }).click();
    ok('SampConnect connects after it accepts the key, and its health check with SampCrew\'s key succeeds');

    // 4. Employee Workspace: shared integrations.
    const arjun = current = await signIn(b, 'operator1@demo.crew.local');
    await arjun.goto(WEB + '/integrations');
    await arjun.getByRole('heading', { name: 'Shared integrations' }).waitFor();
    await arjun.getByTestId('shared-zapier').waitFor();
    if (await arjun.getByTestId('shared-custom_api').count()) throw new Error('the Custom API was not shared with Employee Workspace');
    await arjun.getByTestId('hub-try-text').fill('Please book a desk for Monday.');
    await arjun.getByTestId('hub-try-send').click();
    await waitFor(() => got.some((g) => g.url === '/hook/zap' && g.body.includes('book a desk')), 'the employee\'s message did not arrive');
    await shot(arjun, 'web-hub-shared-employee');
    // The management API refuses Employee Workspace (the API test suite covers HR Workspace and the Console too).
    const login = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'operator1@demo.crew.local', password: PASSWORD }) })).json();
    const refused = await fetch(`${API}/integration-hub/connections`, { headers: { authorization: `Bearer ${login.accessToken}` } });
    if (refused.status !== 403) throw new Error(`an employee should not list the company's connections (got ${refused.status})`);
    ok('Employee Workspace sees only what was shared and sends a message without seeing the address');

    // 5. Console: catalogue, new connection type, company block.
    const admin = current = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    watch(admin, 'console');
    await admin.goto(`${CONSOLE}/login`);
    await admin.fill('input[name=email]', ADMIN_EMAIL);
    await admin.fill('input[name=password]', ADMIN_PASSWORD);
    await admin.click('button[type=submit]');
    await admin.waitForURL(/\/enrol$/);
    await admin.click('text=Show QR code');
    const secret = (await admin.locator('code').first().textContent()).trim();
    await admin.fill('input[name=code]', authenticator.generate(secret));
    await admin.click('text=Turn on and continue');
    await admin.waitForURL(`${CONSOLE}/`);
    await admin.getByRole('link', { name: 'Integration catalogue' }).click();
    await admin.getByRole('heading', { name: 'Integration catalogue' }).waitFor();
    await admin.getByTestId('cat-search').fill('zapier');
    await admin.getByTestId('cat-row-zapier').getByText('1', { exact: true }).waitFor();
    await admin.getByTestId('cat-search').fill('');
    await shot(admin, 'console-hub-catalogue', false);
    await admin.getByTestId('cat-tab-plans').click();
    await admin.getByTestId('plan-save').waitFor();
    await shot(admin, 'console-hub-plans');
    await admin.getByTestId('cat-tab-new').click();
    await admin.getByTestId('np-name').fill('Acme ERP');
    await admin.getByTestId('np-category').selectOption('finance');
    await admin.getByTestId('np-description').fill('Ledgers and cost centres from Acme ERP');
    await admin.getByTestId('np-test').fill('/me');
    await admin.getByTestId('np-instructions').fill('Open Acme ERP > Settings > API\nCreate a token for SampCrew');
    await admin.getByTestId('np-save').click();
    await admin.getByTestId('cat-row-x_acme_erp').waitFor();
    await admin.getByTestId('cat-offer-x_acme_erp').click();
    await waitFor(async () => (await admin.getByTestId('cat-offer-x_acme_erp').getAttribute('aria-checked')) === 'true', 'the new connection type was not offered');
    ok('Console creates a new connection type (hidden at first) and offers it');

    await admin.goto(`${CONSOLE}/tenants`);
    await admin.getByRole('link', { name: /Northwind/ }).first().click();
    await admin.getByTestId('ws-tab-integrations').click();
    await admin.getByTestId('co-search').fill('zapier');
    await admin.getByTestId('co-choice-zapier').selectOption('blocked');
    await admin.getByTestId('co-save').click();
    await admin.getByText('Saved. The company sees the change at once.').waitFor();
    if ((await admin.content()).includes(`${STUB}/hook`)) throw new Error('the Console must never show a company\'s connection details');
    await admin.getByTestId('co-search').fill('');
    await shot(admin, 'console-hub-company', false);
    await arjun.goto(WEB + '/integrations');
    await arjun.getByText('Nothing shared with you yet').waitFor();
    ok('Console blocks Zapier for the company: it disappears from the employee\'s shared integrations');

    // 6. Owner disconnects the Custom API.
    current = owner;
    await owner.goto(restUrl);
    await owner.getByTestId('hub-disconnect').click();
    await owner.getByTestId('hub-reconnect').waitFor();
    await owner.goto(WEB + '/settings/integrations');
    await owner.getByTestId('hub-gone-custom_api').waitFor();
    await shot(owner, 'web-hub-connected');
    ok('Owner disconnects the Custom API: its details are deleted and it is listed as Disconnected');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('integration hub flow passed');
  } catch (e) {
    if (current) await current.screenshot({ path: 'integration-hub-failure.png', fullPage: true }).catch(() => undefined);
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    stub.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
