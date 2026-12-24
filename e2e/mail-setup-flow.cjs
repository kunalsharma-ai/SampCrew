/**
 * Mail setup (16 December 2026, Kunal: "no need for individual mailbox for any individual, only SMTP setup required
 * for sending notification, newsletter or any type of mail category"), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API (with INTEGRATIONS_ALLOW_PRIVATE_URLS=true, so it may sign in to the stand-in SMTP server here)
 *   and the Web Portal (:3000)
 *   node e2e/mail-setup-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * A stand-in SMTP server on 127.0.0.1 catches every email the API really sends.
 * 1. The Super Workspace finds Mail setup in the menu; Communication Settings and the Email page are gone (their
 *    old addresses lead to Mail setup and to the HR emails page).
 * 2. Adds an SMTP connection in the form with a wrong password: saved, marked Failed with the reason.
 * 3. Edits it with the right password: Connected, and as the first connection it is the company connection.
 * 4. Adds a second connection for newsletters and sends a real test email from it.
 * 5. Mail categories: announcements and newsletters go out through the newsletters connection, everything else
 *    through the company connection. Saved; the SMTP list says what each connection sends. (That queued emails really
 *    leave through the picked connection is covered by apps/api/test/mail-setup.spec.ts.)
 * 6. Delivery log: the emails with their category and connection, and the connection activity.
 * 7. HR and Employee Workspaces: no Mail setup, no Email page; the API refuses them.
 * 8. Phone width: no sideways scrolling. Fails on any browser error.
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

const NOTIFY = 'notifications@demo.crew.local';
const NEWS = 'newsletters@demo.crew.local';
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

async function waitForMail(match, what, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    const m = received.find(match);
    if (m) return m;
    if (Date.now() > end) throw new Error(`no email: ${what}\nreceived:\n${received.map((r) => `${r.from} -> ${r.to.join(',')}: ${(/Subject: (.*)/.exec(r.body) || [])[1]}`).join('\n')}`);
    await new Promise((r) => setTimeout(r, 500));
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

/** Fills the Add / Edit SMTP connection form and saves it. */
async function fillSmtp(p, port, { name, email, password }) {
  const form = p.locator('[data-testid=smtp-form]');
  await form.waitFor();
  if (name) await form.locator('[data-testid=smtp-name]').fill(name);
  if (email) {
    await form.locator('[data-testid=smtp-email]').fill(email);
    await form.locator('[data-testid=smtp-display-name]').fill('SampCrew Demo');
    await form.locator('[data-testid=smtp-host]').fill('127.0.0.1');
    await form.locator('[data-testid=smtp-port]').fill(String(port));
    await form.locator('[data-testid=smtp-security]').selectOption('none');
    await form.locator('[data-testid=smtp-username]').fill(email);
  }
  await form.locator('[data-testid=smtp-password]').fill(password);
  await form.locator('[data-testid=smtp-save]').click();
  await form.waitFor({ state: 'detached', timeout: 30000 });
}

(async () => {
  await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  const port = smtp.server.address().port;
  const b = await chromium.launch();
  let current;
  try {
    // 1. Menu and old addresses.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    assert(await owner.locator('nav a[href="/mail-setup"]').count() > 0, 'Mail setup is in the menu');
    assert(!(await owner.locator('nav a[href="/communication-settings"], nav a[href="/mail"]').count()), 'Communication Settings and the Email page are gone from the menu');
    await owner.goto(BASE + '/communication-settings?tab=accounts');
    await owner.waitForURL((u) => u.pathname === '/mail-setup');
    await owner.goto(BASE + '/mail');
    await owner.waitForURL((u) => u.pathname === '/');
    await owner.goto(BASE + '/communication-settings?tab=sending');
    await owner.waitForURL((u) => u.pathname === '/mail-setup' && u.searchParams.get('tab') === 'categories');
    ok('Mail setup is in the menu; old Communication Settings and Email addresses lead to their new places (the Email page, removed with Communication, leads home)');

    // 2. A connection with a wrong password: saved, marked Failed with the reason.
    await owner.goto(BASE + '/mail-setup');
    await owner.getByRole('heading', { name: 'Mail setup' }).first().waitFor();
    await owner.locator('[data-testid=smtp-add]').click();
    await fillSmtp(owner, port, { name: 'Notifications', email: NOTIFY, password: 'wrong-password' });
    const row = owner.locator(`[data-testid=smtp-row][data-email="${NOTIFY}"]`);
    await row.locator('[data-testid=smtp-health][data-health=failed]').waitFor();
    const why = await row.locator('[data-testid=comm-problem]').first().innerText();
    assert(/password|sign|accepted|auth/i.test(why), `the failure says why: ${why}`);
    await shot(owner, '01-wrong-password');
    ok('a wrong password is marked Failed, with the reason');

    // 3. The right password: Connected, and the first connection is the company connection.
    await row.locator('[data-testid=smtp-edit]').click();
    await fillSmtp(owner, port, { password: SMTP_PASS });
    await row.locator('[data-testid=smtp-health][data-health=ok]').waitFor();
    await row.locator('[data-testid=smtp-company]').waitFor();
    ok('the right password connects; the first connection is the company connection');

    // 4. A newsletters connection, and a real test email from it.
    await owner.locator('[data-testid=smtp-add]').click();
    await fillSmtp(owner, port, { name: 'Newsletters', email: NEWS, password: SMTP_PASS });
    const news = owner.locator(`[data-testid=smtp-row][data-email="${NEWS}"]`);
    await news.locator('[data-testid=smtp-health][data-health=ok]').waitFor();
    assert(!(await news.locator('[data-testid=smtp-company]').count()), 'the second connection is not the company connection');
    await news.locator('[data-testid=smtp-send-to]').fill('kunal.check@demo.crew.local');
    await news.locator('[data-testid=smtp-send-test]').click();
    await news.locator('[data-testid=comm-note][data-tone=success]').waitFor();
    const test = await waitForMail((m) => m.to.includes('kunal.check@demo.crew.local'), 'the test email');
    assert(test.from === NEWS, `test email from ${test.from}`);
    await shot(owner, '02-smtp-connections', true);
    ok('a second connection for newsletters; its test email arrived from newsletters@');

    // 5. Mail categories.
    await owner.locator('[data-testid=mail-tab-categories]').click();
    await owner.locator('[data-testid=comm-sending]').waitFor();
    await owner.locator('[data-testid=sending-company]').getByText(NOTIFY).waitFor();
    await owner.locator('[data-testid=sending-route-announcements]').selectOption({ label: `Newsletters (${NEWS})` });
    await owner.locator('[data-testid=sending-save]').click();
    await owner.locator('[data-testid=comm-note][data-tone=success]').waitFor();
    await owner.locator('[data-testid=sending-category][data-category=announcements]').getByText(`Goes out through Newsletters (${NEWS})`).waitFor();
    await owner.locator('[data-testid=sending-category][data-category=employee]').getByText(`Goes out through the company connection, Notifications (${NOTIFY})`).waitFor();
    await shot(owner, '03-mail-categories', true);
    const api = await apiAs('owner@demo.crew.local');
    const list = (await api('GET', '/communication-settings/smtp')).body;
    assert(list.find((c) => c.email === NEWS).categories.includes('announcements'), 'the newsletters connection sends announcements');
    await owner.locator('[data-testid=mail-tab-smtp]').click();
    await news.locator('[data-testid=smtp-uses]').getByText(/Announcements & newsletters/).waitFor();
    ok('announcements and newsletters go out through the newsletters connection; everything else through the company connection');


    // 6. Delivery log.
    await owner.goto(BASE + '/mail-setup?tab=delivery');
    await owner.locator('[data-testid=activity-row][data-event=smtp_created]').first().waitFor();
    await owner.locator('[data-testid=activity-row][data-event=test_failed]').first().waitFor();
    await shot(owner, '04-delivery-log', true);
    ok('the delivery log shows the connection activity');

    // 7. HR and Employee Workspaces.
    const hr = current = await signIn(b, 'hr.admin@demo.crew.local');
    assert(!(await hr.locator('nav a[href="/mail-setup"]').count()), 'HR has no Mail setup in the menu');
    await hr.goto(BASE + '/mail-setup');
    await hr.getByText('Super Workspace only').waitFor();
    const hrApi = await apiAs('hr.admin@demo.crew.local');
    assert((await hrApi('GET', '/communication-settings/smtp')).status === 403, 'the API refuses HR');
    await hr.context().close();
    const arjun = current = await signIn(b, ARJUN);
    assert(!(await arjun.locator('nav a[href="/mail"], nav a[href="/mail-setup"]').count()), 'no Email page or Mail setup for an employee');
    await arjun.context().close();
    ok('HR and Employee Workspaces have no Mail setup and no mailbox');

    // 8. Phone width.
    const phone = current = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    for (const url of ['/mail-setup', '/mail-setup?tab=categories', '/mail-setup?tab=delivery']) {
      await phone.goto(BASE + url);
      await phone.getByRole('heading', { name: 'Mail setup' }).first().waitFor();
      await phone.waitForLoadState('networkidle');
      assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `no sideways scrolling on a phone: ${url}`);
    }
    await shot(phone, '05-phone', true);
    ok('fits a phone');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'mail-setup-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    smtp.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
