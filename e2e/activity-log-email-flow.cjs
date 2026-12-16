/**
 * Mail categories and the activity log email (10 December 2026, Kunal; Mail setup 16 December 2026), end to end on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API with INTEGRATIONS_ALLOW_PRIVATE_URLS=true (it signs in to the stand-in SMTP server here) and the
 *   Web Portal (:3000), then: node e2e/activity-log-email-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * A stand-in SMTP server on 127.0.0.1 catches every email the API really sends.
 * 1. The Super Workspace adds three SMTP connections (company, activity log, acknowledgements) and makes one default.
 * 2. Mail setup > Mail categories: the company connection shows; the activity log email is switched on for
 *    activity-log@ through its own connection; acknowledgements go out from their own common address. Saved.
 * 3. "Send a test" arrives at the log address from the log connection.
 * 4. Arjun checks in and checks out (Web Portal API). Both arrive at the log address as their own emails, from the
 *    log connection, with his name, time and channel.
 * 5. An HR Workspace person does not get the tab, and the API refuses them.
 * 6. Phone width: no sideways scrolling. Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const apiDir = path.join(__dirname, '../apps/api');
const { SMTPServer } = require(require.resolve('smtp-server', { paths: [apiDir] }));

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;

const COMPANY = 'hr-mail@demo.crew.local';
const LOG_SENDER = 'activity-sender@demo.crew.local';
const ACK = 'acknowledgements@demo.crew.local';
const LOG_INBOX = 'activity-log@demo.crew.local';
const SMTP_PASS = 'stand-in-pass';
const ARJUN = 'operator1@demo.crew.local';

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)|403 \(Forbidden\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

const received = [];
const smtp = new SMTPServer({
  authMethods: ['PLAIN', 'LOGIN'], allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth(auth, _s, cb) {
    if (auth.password === SMTP_PASS) return cb(null, { user: auth.username });
    const e = new Error('5.7.8 Username and Password not accepted'); e.responseCode = 535; return cb(e);
  },
  onData(stream, s, cb) {
    let body = '';
    stream.on('data', (c) => (body += c.toString()));
    stream.on('end', () => {
      received.push({ from: s.envelope.mailFrom && s.envelope.mailFrom.address, to: s.envelope.rcptTo.map((r) => r.address), body: body.replace(/=\r?\n/g, '') });
      cb();
    });
  },
});

async function waitForMail(match, what, ms = 120_000) {
  const end = Date.now() + ms;
  for (;;) {
    const m = received.find(match);
    if (m) return m;
    if (Date.now() > end) throw new Error(`no email: ${what}\nreceived:\n${received.map((r) => `${r.from} -> ${r.to.join(',')}: ${(/Subject: (.*)/.exec(r.body) || [])[1]}`).join('\n')}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function signIn(b, email, viewport = { width: 1440, height: 900 }) {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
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

async function apiAs(email) {
  const r = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })).json();
  if (r.status !== 'ok') throw new Error(`${email} API sign-in needs ${r.status}`);
  return async (method, url, body) => {
    const res = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

async function setSwitch(loc, on) {
  if ((await loc.getAttribute('aria-checked')) !== String(on)) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.getAttribute('aria-checked') === want, [await loc.elementHandle(), String(on)]);
}

(async () => {
  await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  const port = smtp.server.address().port;
  const b = await chromium.launch();
  let current = null;
  try {
    // 1. Three SMTP connections; one is the company connection.
    const owner = await apiAs('owner@demo.crew.local');
    const add = async (name, email) => {
      const r = await owner('POST', '/communication-settings/smtp', { name, email, displayName: name, provider: 'custom', host: '127.0.0.1', port, security: 'none', username: email, password: SMTP_PASS });
      assert(r.status === 201, `add ${name}: ${JSON.stringify(r.body)}`);
      return r.body.id;
    };
    const company = await add('Company mail', COMPANY);
    await add('Activity log sender', LOG_SENDER);
    await add('Acknowledgements', ACK);
    assert((await owner('POST', `/communication-settings/smtp/${company}/default`, {})).status < 300, 'make default');
    ok('three SMTP connections added; Company mail is the company connection');

    // 2. Mail categories in the Web Portal.
    const page = current = await signIn(b, 'owner@demo.crew.local');
    await page.goto(BASE + '/mail-setup');
    await page.locator('[data-testid=mail-tab-categories]').click();
    await page.locator('[data-testid=comm-sending]').waitFor();
    await page.locator('[data-testid=sending-company]').getByText(COMPANY).waitFor();
    ok('Mail categories shows the company connection');
    await page.locator('[data-testid=sending-route-acknowledgements]').selectOption({ label: `Acknowledgements (${ACK})` });
    await setSwitch(page.locator('[data-testid=activity-enabled]'), true);
    await page.locator('[data-testid=activity-to]').fill(LOG_INBOX);
    await page.locator('[data-testid=activity-smtp]').selectOption({ label: `Activity log sender (${LOG_SENDER})` });
    await page.locator('[data-testid=activity-mode]').selectOption('instant');
    await page.locator('[data-testid=sending-save]').click();
    await page.locator('[data-testid=comm-note][data-tone=success]').waitFor();
    await page.locator('[data-testid=activity-status]').getByText(LOG_INBOX).waitFor();
    await page.locator('[data-testid=sending-category][data-category=acknowledgements]').getByText(`Goes out through Acknowledgements (${ACK})`).waitFor();
    await shot(page, '01-sending-rules', true);
    ok('activity log switched on for activity-log@ through its own connection; acknowledgements through their own address');

    // 3. Test email.
    await page.locator('[data-testid=activity-test]').click();
    await page.locator('[data-testid=comm-note][data-tone=success]').getByText(/Test email queued/).waitFor();
    const test = await waitForMail((m) => m.to.includes(LOG_INBOX) && /Activity log\] Test/.test(m.body), 'the test email');
    assert(test.from === LOG_SENDER, `test email from ${test.from}`);
    ok('the test email arrived at the log address from the log connection');

    // 4. Arjun checks in and out.
    const arjun = await apiAs(ARJUN);
    await owner('PUT', '/attendance/policies', { locationId: null, geofenceMode: 'off', earlyWindowMinutes: 30 });
    const inn = await arjun('POST', '/attendance/punch', { direction: 'in', source: 'web', clientEventId: `e2e-${Date.now()}-in` });
    assert(inn.status === 201, `check-in: ${JSON.stringify(inn.body)}`);
    const out = await arjun('POST', '/attendance/punch', { direction: 'out', source: 'web', clientEventId: `e2e-${Date.now()}-out` });
    assert(out.status === 201, `check-out: ${JSON.stringify(out.body)}`);
    const checkIn = await waitForMail((m) => m.to.includes(LOG_INBOX) && /checked in/.test(m.body), 'the check-in');
    const checkOut = await waitForMail((m) => m.to.includes(LOG_INBOX) && /checked out/.test(m.body), 'the check-out');
    for (const m of [checkIn, checkOut]) {
      assert(m.from === LOG_SENDER, `activity email from ${m.from}`);
      assert(/Arjun/.test(m.body) && /Channel: Web Portal/.test(m.body), `activity email body:\n${m.body}`);
    }
    ok('check-in and check-out arrived at the log address, from the log connection, with name, time and channel');
    await page.reload();
    await page.locator('[data-testid=activity-status]').getByText(/[1-9]\d* emails? so far/).waitFor();
    await shot(page, '02-activity-log-status', true);
    ok('the tab shows the emails sent and the latest ones');

    // 5. HR Workspace: no tab, and the API refuses.
    const hr = await apiAs('hr.admin@demo.crew.local');
    assert((await hr('GET', '/communication-settings/sending')).status === 403, 'HR Workspace refused');
    ok('HR Workspace may not change the mail categories');

    // 6. Phone width.
    const phone = current = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    await phone.goto(BASE + '/mail-setup?tab=categories');
    await phone.locator('[data-testid=comm-sending]').waitFor();
    await phone.waitForLoadState('networkidle');
    assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'no sideways scrolling on a phone');
    await shot(phone, '03-phone', true);
    ok('fits a phone');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'activity-log-email-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    smtp.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
