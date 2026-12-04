/**
 * Communication Settings (3 December 2026, Kunal's spec), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API (with INTEGRATIONS_ALLOW_PRIVATE_URLS=true, so it may sign in to the stand-in mail servers here)
 *   and the Web Portal (:3000)
 *   node e2e/communication-settings-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots
 *
 * A stand-in SMTP server and a stand-in IMAP server on 127.0.0.1 play the company's shared sales@ mailbox.
 * 1. The Super Workspace opens Communication Settings from the menu.
 * 2. The 8-step wizard with a wrong password: the live test says why and Activate is held back.
 * 3. The right password: both tests pass; Neha gets Read-Only access, Arjun can read and reply. Activated.
 * 4. Neha (Employee Workspace) reads the inbox on her Email page: no Reply, Forward or Delete, a Read-Only notice,
 *    and the API refuses her a send.
 * 5. Arjun replies from the Email page: the stand-in SMTP server receives it from sales@, threaded to the original.
 * 6. The Super Workspace changes Neha to Read & reply (she gets Reply), then revokes her (the account disappears).
 * 7. Hand-over: the company HR team (Priya) may connect accounts only while the Super Workspace allows it.
 * 8. Phone width: no sideways scrolling.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const apiDir = path.join(__dirname, '../apps/api');
const { SMTPServer } = require(require.resolve('smtp-server', { paths: [apiDir] }));
const hoodiecrow = require(require.resolve('hoodiecrow-imap', { paths: [apiDir] }));

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;

const SALES = 'sales@demo.crew.local';
const SALES_PASS = 'sales-app-pass';
const NEHA = 'operator2@demo.crew.local';
const ARJUN = 'operator1@demo.crew.local';

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)|403 \(Forbidden\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

const raw = (lines) => lines.join('\r\n');
const imap = hoodiecrow({
  plugins: ['SPECIAL-USE', 'UIDPLUS', 'MOVE', 'IDLE'],
  users: { [SALES]: { password: SALES_PASS } },
  storage: {
    INBOX: {
      messages: [
        { raw: raw(['From: Client One <client@ext.example>', `To: ${SALES}`, 'Subject: Quote request', 'Message-ID: <q1@ext.example>', 'Date: Tue, 01 Dec 2026 09:00:00 +0000', '', 'Please send a quote for 40 seats.', '']), flags: [], internaldate: new Date('2026-12-01T09:00:00Z') },
        { raw: raw(['From: Vendor <billing@vendor.example>', `To: ${SALES}`, 'Subject: Invoice 2211', 'Message-ID: <i1@vendor.example>', 'Date: Mon, 30 Nov 2026 10:00:00 +0000', '', 'Invoice attached.', '']), flags: ['\\Seen'], internaldate: new Date('2026-11-30T10:00:00Z') },
      ],
    },
    '': { separator: '/', folders: { Sent: { 'special-use': '\\Sent', messages: [] }, Trash: { 'special-use': '\\Trash', messages: [] } } },
  },
});

const received = [];
const smtp = new SMTPServer({
  authMethods: ['PLAIN', 'LOGIN'], allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
  onAuth(auth, _s, cb) {
    if (String(auth.username).toLowerCase() === SALES && auth.password === SALES_PASS) return cb(null, { user: auth.username });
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
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

/** Switch a role=switch button to the wanted state. */
async function setSwitch(loc, on) {
  if ((await loc.getAttribute('aria-checked')) !== String(on)) await loc.click();
  await loc.page().waitForFunction(([el, want]) => el.getAttribute('aria-checked') === want, [await loc.elementHandle(), String(on)]);
}

/** The wizard from step 1 to the test step, with the given password. */
async function wizardToTest(p, ports, password) {
  await p.goto(BASE + '/communication-settings/connect');
  const w = p.locator('[data-testid=wizard]');
  await w.waitFor();
  await p.locator('[data-testid=wizard-provider-custom]').click();
  await p.locator('[data-testid=wizard-next]').click();
  await p.locator('[data-testid=wizard-email]').fill(SALES);
  await p.locator('[data-testid=wizard-display-name]').fill('Sales Team');
  await p.locator('[data-testid=wizard-username]').fill(SALES);
  await p.locator('[data-testid=wizard-password]').fill(password);
  await p.locator('[data-testid=wizard-next]').click();
  await p.locator('[data-testid=wizard-smtp-host]').fill('127.0.0.1');
  await p.locator('[data-testid=wizard-smtp-port]').fill(String(ports.smtp));
  await p.locator('[data-testid=wizard-smtp-security]').selectOption('none');
  await p.locator('[data-testid=wizard-next]').click();
  await p.locator('[data-testid=wizard-imap-host]').fill('127.0.0.1');
  await p.locator('[data-testid=wizard-imap-port]').fill(String(ports.imap));
  await p.locator('[data-testid=wizard-imap-security]').selectOption('none');
  await p.locator('[data-testid=wizard-next]').click();
  await p.locator('[data-testid=wizard-test-smtp]:not([data-ok=""])').waitFor({ timeout: 30000 });
  await p.locator('[data-testid=wizard-test-imap]:not([data-ok=""])').waitFor({ timeout: 30000 });
  return {
    smtp: await p.locator('[data-testid=wizard-test-smtp]').getAttribute('data-ok'),
    imap: await p.locator('[data-testid=wizard-test-imap]').getAttribute('data-ok'),
  };
}

async function addPerson(p, email, preset) {
  await p.locator('[data-testid=wizard-people-search]').fill(email.split('@')[0]);
  await p.locator(`[data-testid=wizard-person][data-email="${email}"]`).click();
  await p.locator('[data-testid=wizard-chosen]').last().locator('[data-testid=wizard-preset]').selectOption(preset);
}

/** Opens /mail until the first sync has brought the inbox in. */
async function openInbox(p) {
  for (let i = 0; i < 30; i++) {
    await p.goto(BASE + '/mail');
    if (await p.locator('[data-testid=mail-item]').count()) return;
    await p.waitForTimeout(1000);
  }
  throw new Error('the inbox never arrived on the Email page');
}

(async () => {
  await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => imap.listen(0, '127.0.0.1', resolve));
  const ports = { smtp: smtp.server.address().port, imap: (imap.server ?? imap._server).address().port };
  const b = await chromium.launch();
  let current;
  try {
    // 1. The Super Workspace finds it in the menu.
    const owner = current = await signIn(b, 'owner@demo.crew.local');
    // It sits in the Settings group of the menu (collapsed until opened).
    assert(await owner.locator('nav a[href="/communication-settings"]').count() > 0, 'Communication Settings is in the menu');
    assert(!(await owner.locator('nav a[href="/email-connections"], nav a[href="/settings/email"]').count()), 'the old Email setup and Email connections entries are gone');
    await owner.goto(BASE + '/communication-settings');
    await owner.getByRole('heading', { name: 'Communication Settings' }).first().waitFor();
    await owner.locator('[data-testid=comm-totals]').waitFor();
    await shot(owner, '01-overview');
    ok('Super Workspace opens Communication Settings');

    // 2. Wrong password: the test says why and the account cannot be activated.
    const bad = await wizardToTest(owner, ports, 'wrong-password');
    assert(bad.smtp === 'false' && bad.imap === 'false', `both tests fail with a wrong password (${JSON.stringify(bad)})`);
    const why = await owner.locator('[data-testid=wizard-test-smtp]').innerText();
    assert(/password|sign|accepted|auth/i.test(why), `the failure says why: ${why}`);
    await shot(owner, '02-wrong-password');
    await owner.locator('[data-testid=wizard-next]').click();
    await owner.locator('[data-testid=wizard-error]').waitFor();
    ok('wrong password: both tests fail with the reason, and Activate is held back');

    // 3. The right password, people and permissions, activate.
    const good = await wizardToTest(owner, ports, SALES_PASS);
    assert(good.smtp === 'true' && good.imap === 'true', `both tests pass (${JSON.stringify(good)})`);
    await shot(owner, '03-tests-passed');
    await owner.locator('[data-testid=wizard-next]').click(); // Workspaces
    await owner.locator('[data-testid=wizard-owner]').waitFor();
    await owner.locator('[data-testid=wizard-next]').click(); // People
    await addPerson(owner, NEHA, 'read_only');
    await addPerson(owner, ARJUN, 'read_reply');
    assert(await owner.locator('[data-testid=wizard-chosen]').count() === 2, 'two people chosen');
    await shot(owner, '04-people');
    await owner.locator('[data-testid=wizard-next]').click(); // Activate
    await owner.locator('[data-testid=wizard-finish]').click();
    await owner.locator('[data-testid=wizard-done]').waitFor({ timeout: 30000 });
    await shot(owner, '05-activated');
    ok('sales@ connected: both tests passed, Neha Read-Only, Arjun Read & reply');

    await owner.goto(BASE + '/communication-settings?tab=accounts');
    await owner.locator(`[data-testid=account-card][data-email="${SALES}"]`).waitFor();
    await shot(owner, '06-accounts', true);

    // 4. Neha reads, and cannot change anything.
    const neha = current = await signIn(b, NEHA);
    await openInbox(neha);
    assert(await neha.locator('[data-testid=mail][data-readonly=true]').count() === 1, 'Neha\'s Email page says read-only');
    await neha.locator('[data-testid=mail-item]').filter({ hasText: 'Quote request' }).first().click();
    await neha.locator('[data-testid=mail-reader]').waitFor();
    await neha.getByText('Read-Only Email Access').waitFor();
    for (const id of ['mail-reply', 'mail-reply-all', 'mail-forward', 'mail-delete']) assert(!(await neha.locator(`[data-testid=${id}]`).count()), `no ${id} for Read-Only`);
    await shot(neha, '07-read-only-reader');
    const nehaApi = await apiAs(NEHA);
    const boxes = (await nehaApi('GET', '/mail/mailboxes')).body;
    const salesBox = boxes.find((x) => x.email === SALES);
    assert(salesBox, 'Neha has the sales@ mailbox');
    const refusedSend = await nehaApi('POST', `/mail/${salesBox.id}/send`, { mode: 'new', to: ['someone@ext.example'], subject: 'Should not send', text: 'x' });
    assert(refusedSend.status === 403, `the API refuses a Read-Only send (${refusedSend.status} ${JSON.stringify(refusedSend.body)})`);
    ok('Neha reads the inbox; no reply, forward or delete; the API refuses her send (403)');

    // 5. Arjun replies.
    const arjun = current = await signIn(b, ARJUN);
    await openInbox(arjun);
    await arjun.locator('[data-testid=mail-item]').filter({ hasText: 'Quote request' }).first().click();
    await arjun.locator('[data-testid=mail-reply]').click();
    assert(!(await arjun.locator('[data-testid=mail-forward]').count()), 'Read & reply has no Forward');
    await arjun.locator('[data-testid=compose-text]').fill('Thanks, a quote for 40 seats follows today.');
    const before = received.length;
    await arjun.locator('[data-testid=compose-send]').click();
    for (let i = 0; i < 60 && received.length === before; i++) await arjun.waitForTimeout(500);
    const reply = received.slice(before).find((m) => /40 seats follows/.test(m.body));
    assert(reply && reply.from === SALES, `the reply left from sales@ (${JSON.stringify(received.slice(before).map((m) => m.from))})`);
    assert(/In-Reply-To: <q1@ext\.example>/i.test(reply.body), 'the reply is threaded to the original');
    await shot(arjun, '08-reply-sent');
    ok(`Arjun replied from ${reply.from} to ${reply.to.join(', ')}, threaded`);
    await arjun.context().close();

    // 6. Change Neha to Read & reply, then revoke her.
    current = owner;
    await owner.goto(BASE + '/communication-settings?tab=accounts');
    const card = owner.locator(`[data-testid=account-card][data-email="${SALES}"]`);
    await card.locator('[data-testid=account-access-toggle]').click();
    const nehaRow = card.locator('[data-testid=access-row]').filter({ hasText: /Neha/ });
    await nehaRow.locator('[data-testid=access-preset]').selectOption('read_reply');
    await nehaRow.locator('[data-testid=access-save]').click();
    await owner.waitForTimeout(800);
    await shot(owner, '09-access-editor');
    current = neha;
    await openInbox(neha);
    await neha.locator('[data-testid=mail-item]').filter({ hasText: 'Quote request' }).first().click();
    await neha.locator('[data-testid=mail-reply]').waitFor();
    ok('Neha changed to Read & reply: Reply appears');
    current = owner;
    await nehaRow.locator('[data-testid=access-revoke]').click();
    // Removing access asks for the password.
    const pw = owner.locator('input[type=password]').last();
    if (await pw.isVisible({ timeout: 3000 }).catch(() => false)) {
      await pw.fill(PASSWORD);
      await owner.getByRole('button', { name: /^(Delete|Confirm|Remove|Revoke)/ }).last().click();
    }
    await card.locator('[data-testid=access-row]').filter({ hasText: /Neha/ }).waitFor({ state: 'detached', timeout: 15000 });
    current = neha;
    await neha.goto(BASE + '/mail');
    await neha.getByText('No email accounts for you yet').waitFor();
    ok('Neha revoked: the account is gone from her Email page');
    await neha.context().close();

    // 7. Hand-over to the company HR team.
    current = owner;
    await owner.goto(BASE + '/communication-settings?tab=permissions');
    const central = owner.locator('[data-testid=delegation-row][data-group=central]');
    await central.waitFor();
    await setSwitch(central.locator('[data-testid=deleg-connectOwn]'), true);
    await shot(owner, '10-hand-over');
    const priya = current = await signIn(b, 'hr.admin@demo.crew.local');
    await priya.goto(BASE + '/communication-settings/connect');
    await priya.locator('[data-testid=wizard]').waitFor();
    ok('company HR team may connect accounts once allowed');
    current = owner;
    for (const k of ['manageSmtp', 'manageImap', 'connectOwn', 'assignEmployees', 'changeEmployeePermissions', 'viewActivity']) await setSwitch(central.locator(`[data-testid=deleg-${k}]`), false);
    current = priya;
    await priya.goto(BASE + '/communication-settings/connect');
    await priya.getByText(/has not (allowed|handed any email settings to) your HR Workspace/).waitFor();
    ok('stopped again: the company HR team is told the Super Workspace has not allowed it');
    await priya.context().close();

    // 8. Phone width.
    const phone = current = await signIn(b, 'owner@demo.crew.local', { width: 390, height: 844 });
    for (const url of ['/communication-settings', '/communication-settings?tab=accounts', '/communication-settings/connect']) {
      await phone.goto(BASE + url);
      await phone.waitForLoadState('networkidle');
      const wide = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert(!wide, `no sideways scrolling on a phone: ${url}`);
    }
    await shot(phone, '11-phone');
    ok('fits a phone');

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'communication-settings-failure.png'), fullPage: true }).catch(() => undefined);
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    smtp.close();
    imap.close(() => undefined);
  }
})().catch((e) => { console.error(e); process.exit(1); });
