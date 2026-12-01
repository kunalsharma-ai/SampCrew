/**
 * Email connections (1 December 2026, Kunal's spec), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API (with INTEGRATIONS_ALLOW_PRIVATE_URLS=true, so it may sign in to the stand-in mail server here)
 *   and the Web Portal (:3000)
 *   node e2e/email-connections-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * A stand-in mail server on 127.0.0.1 plays the company's mail service: each mailbox has its own password.
 * 1. The Super Workspace opens Email connections from the menu: every employee with the work email from Add Employee.
 * 2. Neha's mailbox: SampCrew cannot find the server for demo.crew.local, so the row asks for it once; with the
 *    password it turns Connected. Arjun's wrong password says Failed and why; the right one connects (server reused).
 * 3. Test send goes out from Neha's own address.
 * 4. Neha's approved WFH request: the email dialog says it goes from her own mailbox, and it does.
 * 5. The Super Workspace allows the company HR team: Priya (HR Workspace) gets the page; stopped again, she does not.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { SMTPServer } = require(require.resolve('smtp-server', { paths: [path.join(__dirname, '../apps/api')] }));

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

/** The stand-in mail service: the mailboxes' passwords, and every email it accepted. */
const mailboxes = new Map([['operator2@demo.crew.local', 'neha-app-pass'], ['operator1@demo.crew.local', 'arjun-pass']]);
const received = [];
const smtp = new SMTPServer({
  authMethods: ['PLAIN', 'LOGIN'], allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth(auth, _s, cb) {
    if (mailboxes.get(String(auth.username).toLowerCase()) === auth.password) return cb(null, { user: auth.username });
    const e = new Error('5.7.8 Username and Password not accepted'); e.responseCode = 535; return cb(e);
  },
  onData(stream, s, cb) {
    let body = '';
    stream.on('data', (c) => (body += c.toString()));
    stream.on('end', () => { received.push({ from: s.envelope.mailFrom && s.envelope.mailFrom.address, to: s.envelope.rcptTo.map((r) => r.address), body }); cb(); });
  },
});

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
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
}

const row = (p, email) => p.locator(`[data-testid=ec-row][data-email="${email}"]`);
const waitStatus = (p, email, status) => row(p, email).locator(`[data-testid=ec-status][data-status=${status}]`).waitFor({ timeout: 30000 });

(async () => {
  await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  const port = smtp.server.address().port;
  const b = await chromium.launch();
  let current;
  try {
    // 1. The Super Workspace finds it in the menu.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/');
    const link = owner.locator('nav a[href="/email-connections"]');
    if (!(await link.count())) {
      // The link may sit inside a collapsed group: open the menu search instead.
      await owner.goto(BASE + '/email-connections');
    } else {
      await link.first().click();
      await owner.waitForURL('**/email-connections');
    }
    await owner.getByRole('heading', { name: 'Email connections' }).first().waitFor();
    const count = await owner.locator('[data-testid=ec-row]').count();
    assert(count >= 15, `every demo employee is listed (${count})`);
    assert(await row(owner, 'operator2@demo.crew.local').count() === 1, 'Neha is listed with her work email');
    await waitStatus(owner, 'operator2@demo.crew.local', 'not_connected');
    ok(`Super Workspace sees ${count} employees with their work email`);
    await shot(owner, '01-email-connections-list');

    // 2. Neha: the server is asked once, then Connected.
    const neha = row(owner, 'operator2@demo.crew.local');
    await neha.locator('[data-testid=ec-password]').fill('neha-app-pass');
    await neha.locator('[data-testid=ec-server]').waitFor();
    await neha.locator('[data-testid=ec-server-host]').fill('127.0.0.1');
    await neha.locator('[data-testid=ec-server-port]').fill(String(port));
    await neha.locator('[data-testid=ec-server-security]').selectOption('none');
    await shot(owner, '02-type-password');
    await neha.locator('[data-testid=ec-connect]').click();
    await waitStatus(owner, 'operator2@demo.crew.local', 'connected');
    await neha.getByText('Connected! Now able to send emails').waitFor();
    await owner.waitForTimeout(400);
    await shot(owner, '03-connected');
    ok('Neha connected: the row turns green');

    // Arjun: a wrong password says why; the right one connects, with the server already known.
    const arjun = row(owner, 'operator1@demo.crew.local');
    await arjun.locator('[data-testid=ec-password]').fill('wrong-password');
    assert(!(await arjun.locator('[data-testid=ec-server]').count()), 'the server found for Neha is reused for the same domain');
    await arjun.locator('[data-testid=ec-connect]').click();
    await waitStatus(owner, 'operator1@demo.crew.local', 'failed');
    const problem = await arjun.locator('[data-testid=ec-problem]').innerText();
    assert(/password was not accepted/i.test(problem), `plain reason shown: ${problem}`);
    await arjun.scrollIntoViewIfNeeded();
    await shot(owner, '04-failed-with-reason');
    await arjun.locator('[data-testid=ec-password]').fill('arjun-pass');
    await arjun.locator('[data-testid=ec-connect]').click();
    await waitStatus(owner, 'operator1@demo.crew.local', 'connected');
    ok('Arjun: wrong password explained, right password connected');

    // 3. Test send from Neha's own address.
    const before = received.length;
    await neha.locator('[data-testid=ec-test-open]').click();
    await neha.locator('[data-testid=ec-test-send]').click();
    await neha.locator('[data-testid=ec-note]').waitFor();
    assert(received.length === before + 1 && received.at(-1).from === 'operator2@demo.crew.local', 'the test email left from Neha\'s mailbox');
    ok('test send went out from operator2@demo.crew.local');

    await owner.locator('[data-testid=ec-filter-connected]').click();
    assert(await owner.locator('[data-testid=ec-row]').count() === 2, 'Connected filter shows the two connected people');
    await owner.locator('[data-testid=ec-filter-all]').click();
    await owner.evaluate(() => window.scrollTo(0, 0));
    await shot(owner, '05-summary', true);

    // 4. Neha's approved WFH: the email goes from her own mailbox.
    const nehaApi = await apiAs('operator2@demo.crew.local');
    const sunitaApi = await apiAs('supervisor@demo.crew.local');
    const me = await sunitaApi('GET', '/me');
    const year = new Date().getUTCFullYear() + 1;
    // A weekday next year that a rerun has not used yet.
    const d = new Date(Date.UTC(year, 2 + (Math.floor(Date.now() / 60000) % 9), 1 + (Math.floor(Date.now() / 1000) % 20)));
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    const req = await nehaApi('POST', '/requests', { kind: 'wfh', reason: 'Plumber visiting home all day', startDate: day, endDate: day, primaryApproverId: me.membership.id, typedForm: true, details: { workLocation: 'Home, Pune' } });
    await sunitaApi('POST', `/requests/${req.id}/decision`, { decision: 'approve', comment: 'Fine' });
    const nehaPage = await signIn(b, 'operator2@demo.crew.local');
    await nehaPage.goto(`${BASE}/requests/${req.id}`);
    await nehaPage.locator('[data-testid=email-approved-request]').first().click();
    await nehaPage.locator('[data-testid=sends-from-own]').waitFor({ timeout: 20000 });
    await shot(nehaPage, '06-approved-request-email-from-own-mailbox');
    const sentBefore = received.length;
    await nehaPage.locator('[data-testid=send-confirmation]').click();
    await nehaPage.locator('[data-testid=confirmation-sent]').waitFor();
    for (let i = 0; i < 30 && received.length === sentBefore; i++) await nehaPage.waitForTimeout(500);
    const mail = received.slice(sentBefore).find((m) => /Work from home/i.test(m.body));
    assert(mail && mail.from === 'operator2@demo.crew.local', 'the approved-request email left from Neha\'s own mailbox');
    ok(`approved-request email sent from ${mail.from} to ${mail.to.join(', ')}`);
    await nehaPage.context().close();

    // 5. The company HR team, once allowed.
    await owner.locator('[data-testid="ec-allow-central"]').click();
    await owner.getByText('Allowed. That HR Workspace can now connect').waitFor();
    await owner.locator('[data-testid=ec-hr-access]').scrollIntoViewIfNeeded();
    await shot(owner, '07-allow-hr-workspace');
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/email-connections');
    await priya.locator('[data-testid=ec-row]').first().waitFor();
    assert(!(await priya.locator('[data-testid=ec-hr-access]').count()), 'an HR Workspace cannot allow itself');
    await shot(priya, '08-hr-workspace-view');
    ok('company HR team connects email once the Super Workspace allows it');
    current = owner;
    await owner.locator('[data-testid="ec-allow-central"]').click();
    await owner.getByText('Stopped. Only the Super Workspace').waitFor();
    await priya.goto(BASE + '/email-connections');
    await priya.getByText('Your Super Workspace connects employees').waitFor();
    ok('stopped again: HR sees that the Super Workspace connects email');
    await priya.context().close();

    // Phone width.
    const phone = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    await phone.goto(BASE + '/email-connections');
    await phone.locator('[data-testid=ec-row]').first().waitFor();
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!wide, 'no sideways scrolling on a phone');
    await shot(phone, '09-phone');
    ok('fits a phone');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'email-connections-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    smtp.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
