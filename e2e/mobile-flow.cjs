/**
 * Mobile app end-to-end flow. Runs the Expo web build of the app (apps/mobile/dist-web) in Chromium at a phone
 * size, against the real API and the demo workspace. The native iOS and Android builds share every screen and
 * all app logic with this build; what differs (keychain, biometrics, push, screenshot blocking) is not
 * exercised here.
 *
 *   pnpm db:reset
 *   pnpm dev:api &                          # CORS_ORIGINS must include http://localhost:8081
 *   pnpm --filter @crew/mobile export:web   # with EXPO_PUBLIC_CREW_API_URL=http://localhost:4000
 *   node e2e/mobile-flow.cjs
 *
 * 1. The QA lead signs in (a wrong password is refused first) and sees the demo workspace notice.
 * 2. Punches in online, then punches out with no connection: the punch is kept on the phone and sent when the
 *    connection is back, with its original time and the "offline" flag.
 * 3. Applies for leave with a preview of working days; their manager approves it from the mobile app.
 * 4. Asks HR a question. HR replies and asks for more, the employee answers, HR resolves, the employee rates
 *    the answer and confirms. Case text never appears in the audit trail.
 * 5. Reads and acknowledges an announcement that HR published.
 * 6. Opens a payslip, when payroll has published one, and chooses, changes and removes their profile photo.
 * 7. Another employee with two-step sign-in signs in with an authenticator code.
 * 8. Signs this phone out from the devices screen; the server refuses its old refresh token afterwards.
 * Between 6 and 7: the QA lead picks the Emerald theme in dark mode on the phone. It is saved to their account (the
 * Web Portal reads the same preference), survives a reload, and signing out goes back to the default theme.
 * Fails on any browser error.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { authenticator } = require('otplib');

const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PORT = Number(process.env.MOBILE_PORT ?? 8081);
const APP = process.env.MOBILE_URL ?? `http://localhost:${PORT}`;
const DIST = path.join(__dirname, '..', 'apps', 'mobile', 'dist-web');
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => {
    // Requests made while the test has switched the network off fail on purpose.
    if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(m.text())) errs.push(`${who} ${m.text()}`);
  });
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
};

/** Serves the exported app; unknown paths get index.html so deep links work. */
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

// --- API helpers (the HR side of the flow) -------------------------------------------------------------------

async function api(token, method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + p, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 15000));
      continue;
    }
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text}`);
    return json;
  }
}
async function apiLogin(email) {
  const r = await api(null, 'POST', '/auth/login', { email, password: PASSWORD });
  if (r.status !== 'ok') throw new Error(`${email} needs ${r.status} to sign in through the API; run on a fresh database (pnpm db:reset)`);
  return r.accessToken;
}

// --- App helpers -----------------------------------------------------------------------------------------------

async function phone(b, who) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: { latitude: 18.5205, longitude: 73.8566, accuracy: 15 }, permissions: ['geolocation'] });
  const p = await ctx.newPage();
  watch(p, who);
  return { ctx, p };
}

async function signIn(p, email, { code } = {}) {
  for (let attempt = 0; ; attempt++) {
    await p.goto(APP + '/login');
    await p.getByLabel('Work email').fill(email);
    await p.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (code) {
      // The password step can be rate limited too (10 sign-ins a minute); wait and try again rather than time out.
      const step = await Promise.race([
        p.getByText('Two-step sign-in').waitFor({ timeout: 20000 }).then(() => 'code'),
        p.getByText('Too many attempts').waitFor({ timeout: 20000 }).then(() => 'limited'),
      ]);
      if (step === 'limited') {
        if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
        await p.waitForTimeout(20000);
        continue;
      }
      await p.getByLabel('Code').fill(code());
      await p.getByRole('button', { name: 'Verify' }).click();
    }
    const r = await Promise.race([
      p.getByText(/^Good (morning|afternoon|evening), /).waitFor({ timeout: 20000 }).then(() => 'in'),
      p.getByText('Too many attempts').waitFor({ timeout: 20000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

/**
 * Opens a module from the bottom bar, or from More when the Super Workspace placed it there (the default bar holds
 * Attendance, SampConnect and Documents; Leave and Ask HR are in More).
 */
const tab = async (p, name, moreName = name) => {
  const named = (n) => new RegExp(`^\\W*${n}$`);
  const inBar = p.getByRole('tab', { name: named(name) });
  // Right after sign-in the bar is drawn before the published app layout arrives, so the module may move from More
  // into the bar a moment later: look in both places until one has it.
  const deadline = Date.now() + 30000;
  for (;;) {
    if (await inBar.isVisible().catch(() => false)) return inBar.click();
    await p.getByRole('tab', { name: named('More') }).click();
    const link = p.getByTestId('more-list').getByRole('link').filter({ has: p.getByText(moreName, { exact: true }) });
    if (await link.waitFor({ timeout: 2000 }).then(() => true, () => false)) return link.click();
    if (Date.now() > deadline) return link.click();
    await p.waitForTimeout(500);
  }
};

const shot = async (p, e) => {
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/mobile-fail.png', fullPage: true }).catch(() => {});
  throw e;
};

/** A weekday about three weeks ahead with no leave request yet (so the flow can run again). */
function futureWeekday(taken) {
  const d = new Date();
  d.setDate(d.getDate() + 21);
  const iso = () => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  while (d.getDay() === 0 || d.getDay() === 6 || taken.has(iso())) d.setDate(d.getDate() + 1);
  return iso();
}

(async () => {
  const server = await serve();
  const b = await chromium.launch();
  const hr = await apiLogin('hr.admin@demo.crew.local');
  const qaEmail = 'qa.lead@demo.crew.local';
  const { ctx, p } = await phone(b, 'qa.lead');
  try {
    // 1. Sign in: a wrong password is refused, the browser build says where tokens are kept.
    await p.goto(APP + '/');
    await p.getByTestId('web-preview-notice').waitFor();
    await p.getByLabel('Work email').fill(qaEmail);
    await p.getByLabel('Password', { exact: true }).fill('not-the-password');
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.getByTestId('login-error').waitFor();
    await signIn(p, qaEmail);
    await p.getByTestId('demo-banner').waitFor();
    ok('QA lead signed in on the mobile app; wrong password refused; demo workspace labelled');
    const qa = JSON.parse(await p.evaluate(() => localStorage.getItem('crew.tokens'))).accessToken;
    const devices = await api(qa, 'GET', '/mobile/devices');
    assert(devices.some((d) => d.platform === 'web' && !d.revokedAt), 'this browser is registered as a device');

    // 2. Punch in online, punch out offline, then send.
    await tab(p, 'Attendance');
    // Works whether or not the QA lead has punched already today (reruns): first punch follows the server.
    const first = (await api(qa, 'GET', '/attendance/today')).nextDirection;
    const second = first === 'in' ? 'out' : 'in';
    // The check-in card (1 December 2026): "Check in" (or "Check in again"), "Check out" with a confirmation.
    const label = (d) => (d === 'in' ? /^Check in/ : 'Check out');
    const press = async (d) => {
      await p.getByTestId('punch-button').click();
      if (d === 'out') await p.getByTestId('punch-confirm').click();
    };
    await p.getByTestId('punch-button').getByText(label(first)).waitFor();
    await p.getByTestId('punches-card').waitFor();
    await press(first);
    await p.getByTestId('punch-result').getByText(new RegExp(`Checked ${first} at`)).waitFor();
    await p.getByTestId('punches-card').getByText(/Mobile app/).first().waitFor();
    ok(`punched ${first} online with the phone location`);

    await ctx.setOffline(true);
    await p.getByTestId('punch-button').getByText(label(second)).waitFor();
    await press(second);
    await p.getByTestId('punch-result').getByText(/Saved on this phone/).waitFor({ timeout: 30000 });
    await p.getByTestId('queue-card').getByText('Waiting to send (1)').waitFor();
    const queuedAt = Date.now();
    ok(`punched ${second} with no connection: kept on the phone`);
    await p.waitForTimeout(1500);
    await ctx.setOffline(false);
    await p.getByTestId('sync-button').click();
    await p.getByTestId('queue-card').waitFor({ state: 'detached', timeout: 20000 });
    await p.getByTestId('punches-card').getByText(/Sent after being offline/).last().waitFor({ timeout: 20000 });
    const today = await api(qa, 'GET', '/attendance/today');
    const out = today.punches.filter((x) => x.direction === second).pop();
    assert(out && out.source === 'mobile' && out.flags.includes('offline'), 'the offline punch is stored with the offline flag');
    assert(Math.abs(Date.parse(out.at) - queuedAt) < 5000, `the punch keeps the time it was made (${out.at})`);
    ok('back online: queued punch sent with its original time and flagged as offline');

    // 3. Leave request with preview; approved by the manager on their phone.
    await tab(p, 'Leave');
    await p.getByTestId('apply-leave').click();
    // A request the leave rules refuse says why next to the button before it is sent (permanent leave needs notice).
    // The form starts on today, so on a weekend the first rule to refuse is the weekly off instead.
    await p.getByRole('radio', { name: /^Permanent Leave/ }).click();
    await p.getByTestId('leave-refusal').getByText(/days' notice|all weekly offs or holidays/).waitFor();
    await p.getByRole('radio', { name: /^Casual Leave/ }).click();
    const mine = await api(qa, 'GET', '/leave/requests');
    const day = futureWeekday(new Set(mine.filter((r) => r.status !== 'cancelled' && r.status !== 'rejected').map((r) => r.startDate)));
    // Dates are picked on a calendar, not typed.
    const pickDay = async (field, date) => {
      await p.getByTestId(field).click();
      const cal = p.getByTestId(`${field}-calendar`);
      for (let i = 0; i < 24 && !(await cal.getByTestId(`day-${date}`).count()); i++) await cal.getByRole('button', { name: 'Next month' }).click();
      await cal.getByTestId(`day-${date}`).click();
    };
    await pickDay('leave-start', day);
    await pickDay('leave-end', day);
    const reason = `Mobile e2e ${Date.now()}: family visit`;
    await p.getByLabel('Reason (optional)').fill(reason);
    await p.getByTestId('leave-preview').waitFor();
    await p.getByTestId('send-leave').click();
    await p.getByTestId('leave-sent').getByText(/to HR Workspace\. It is waiting for \S/).waitFor();
    await p.getByTestId('leave-sent-done').click();
    await p.getByTestId('leave-requests').getByText(reason, { exact: false }).waitFor();
    await p.getByTestId('leave-requests').getByText('Waiting for approval').first().waitFor();
    // The leave calendar on the Leave tab marks the day as waiting for approval.
    const cal = p.getByTestId('leave-calendar');
    for (let i = 0; i < 24 && !(await cal.getByTestId(`day-${day}`).count()); i++) await cal.getByRole('button', { name: 'Next month' }).click();
    await cal.locator(`[data-testid="day-${day}"][aria-label*="pending"]`).waitFor({ timeout: 15000 });
    ok(`applied for casual leave on ${day} picked on a calendar, with a preview, told who approves it, and marked on the leave calendar`);

    const mgr = await phone(b, 'plant.head');
    await signIn(mgr.p, 'plant.head@demo.crew.local');
    await mgr.p.getByTestId('home-approvals').click();
    const item = mgr.p.getByTestId('approval-item').filter({ hasText: reason });
    await item.getByRole('button', { name: 'Approve' }).click();
    await mgr.p.getByTestId('approval-message').getByText(/Approved/).waitFor();
    ok('the plant head approved it from the Approvals screen');
    await p.reload();
    await p.getByTestId('leave-requests').getByText(/HR Workspace: waiting/).first().waitFor();
    const hrPhone = await phone(b, 'hr.admin');
    await signIn(hrPhone.p, 'hr.admin@demo.crew.local');
    await hrPhone.p.getByTestId('home-approvals').click();
    await hrPhone.p.getByTestId('approval-item').filter({ hasText: reason }).getByRole('button', { name: 'Approve' }).click();
    await hrPhone.p.getByTestId('approval-message').getByText(/Approved/).waitFor();
    await hrPhone.ctx.close();
    ok('after the manager, HR approved it from the Approvals screen on their phone');
    await p.reload();
    await p.getByTestId('leave-requests').locator('div').filter({ hasText: reason }).filter({ hasText: 'Approved' }).last().waitFor();
    ok('the QA lead sees the leave approved');

    // 4. Helpdesk conversation.
    await tab(p, 'Ask HR', 'Help and support');
    await p.getByTestId('new-case').click();
    await p.getByRole('radio', { name: 'Pay and payslips' }).click();
    const subject = `Mobile e2e ${Date.now()}: shift allowance missing`;
    await p.getByLabel('Subject').fill(subject);
    await p.getByLabel('Your question').fill('My night shift allowance for last month is not on my payslip. Can you check?');
    await p.getByTestId('send-case').click();
    await p.getByTestId('case-header').getByText(subject).waitFor();
    const caseId = p.url().split('/').pop();
    const created = await api(hr, 'GET', `/helpdesk/cases/${caseId}`);
    assert(/^HR-\d{4}$/.test(created.ref) && created.status === 'open', 'case is numbered and open');
    ok(`raised ${created.ref} from the app`);

    await api(hr, 'POST', `/helpdesk/cases/${caseId}/messages`, { body: 'Which dates did you work nights?', internal: false });
    await api(hr, 'POST', `/helpdesk/cases/${caseId}/messages`, { body: 'Check the roster export (internal)', internal: true });
    await api(hr, 'POST', `/helpdesk/cases/${caseId}/status`, { status: 'waiting_on_employee' });
    await p.reload();
    await p.getByText('HR is waiting for your reply.').waitFor();
    await p.getByText('Which dates did you work nights?').waitFor();
    assert((await p.getByText('Check the roster export (internal)').count()) === 0, 'internal note is hidden from the employee');
    await p.getByLabel('Reply').fill('The 14th to the 18th.');
    await p.getByTestId('send-reply').click();
    await p.getByTestId('conversation').getByText('The 14th to the 18th.').waitFor();
    assert((await api(hr, 'GET', `/helpdesk/cases/${caseId}`)).status === 'in_progress', 'employee reply moves the case back to in progress');
    ok('HR asked for more, the employee answered from the app; internal note stayed hidden');

    await api(hr, 'POST', `/helpdesk/cases/${caseId}/status`, { status: 'resolved', message: 'Added to this month as arrears.' });
    await p.reload();
    await p.getByText('Added to this month as arrears.').waitFor();
    const rate = p.getByTestId('rate-card');
    await rate.getByRole('radio', { name: '5' }).click();
    await rate.getByRole('button', { name: 'Send rating' }).click();
    await p.getByTestId('case-message').getByText('Thanks for the feedback.').waitFor();
    await p.getByTestId('move-closed').click();
    await p.getByTestId('case-message').getByText('Thanks. The case is closed.').waitFor();
    const closed = await api(hr, 'GET', `/helpdesk/cases/${caseId}`);
    assert(closed.status === 'closed' && closed.satisfaction === 5, 'case closed with rating 5');
    const trail = await api(await apiLogin('auditor@demo.crew.local'), 'GET', `/audit-events?resourceType=helpdesk_case&resourceId=${caseId}`);
    assert(JSON.stringify(trail).includes('helpdesk.'), 'case actions are audited');
    assert(!JSON.stringify(trail).includes('shift allowance') && !JSON.stringify(trail).includes('14th to the 18th'), 'case text is not in the audit trail');
    ok('HR resolved it; the employee rated and confirmed it from the app');

    // 4b. A question in a category with no named handlers (every new workspace starts that way) still reaches HR
    // in the Web Portal's notifications, and HR's reply reaches the phone's notifications.
    await p.goto(APP + '/helpdesk');
    await p.getByTestId('new-case').click();
    await p.getByRole('radio', { name: 'Something else' }).click();
    const subject2 = `Mobile e2e ${Date.now()}: parking pass`;
    await p.getByLabel('Subject').fill(subject2);
    await p.getByLabel('Your question').fill('Where do I collect a parking pass for the new building?');
    await p.getByTestId('send-case').click();
    await p.getByTestId('case-header').getByText(subject2).waitFor();
    const caseId2 = p.url().split('/').pop();
    const ref2 = (await api(hr, 'GET', `/helpdesk/cases/${caseId2}`)).ref;
    const hrNotes = await api(hr, 'GET', '/notifications?limit=50');
    assert(hrNotes.items.some((n) => n.title === `New helpdesk case ${ref2} in Something else` && n.link === `/helpdesk/${caseId2}`), 'HR is notified of a question raised from the phone');
    await api(hr, 'POST', `/helpdesk/cases/${caseId2}/messages`, { body: 'At reception, with your employee card.', internal: false });
    await p.goto(APP + '/notifications');
    await p.getByText(`HR replied on ${ref2}`).first().waitFor();
    // Nobody is notified about what they did themselves: raising the question sends no "HR has your question" notice.
    assert(!(await p.getByText(`HR has your question ${ref2}`).count()), 'the employee was notified about their own question');
    ok(`raised ${ref2} with no named handler: HR was notified on the web, and HR's reply showed on the phone`);

    // 5. Announcement with acknowledgement.
    const annTitle = `Mobile e2e ${Date.now()}: new canteen timings`;
    const ann = await api(hr, 'POST', '/announcements', { title: annTitle, body: 'Lunch is now served from 12:30 to 14:00.', requiresAck: true });
    await api(hr, 'POST', `/announcements/${ann.id}/publish`);
    await p.goto(APP + '/');
    const row = p.getByTestId('home-announcements').getByText(annTitle);
    await row.waitFor();
    await row.click();
    await p.getByTestId('acknowledge').click();
    await p.getByTestId('acknowledged').waitFor();
    const receipts = await api(hr, 'GET', `/announcements/manage/${ann.id}`);
    const me = receipts.people.find((x) => x.name.includes('Farhan'));
    assert(me && me.readAt && me.acknowledgedAt, 'HR sees the read and the acknowledgement');
    ok('read and acknowledged an announcement; HR sees the receipt');

    // 6. Payslip (present once the payroll flow has published one).
    const slips = await api(qa, 'GET', '/payslips?mine=true');
    if (slips.length) {
      await p.goto(APP + '/me');
      await p.getByTestId('payslips').getByText(/₹/).first().click();
      await p.getByTestId('net-pay').waitFor();
      const shown = await p.getByTestId('net-pay').textContent();
      assert(shown.replace(/[^\d.]/g, '') === slips[0].net, `net pay shown exactly (${shown} vs ${slips[0].net})`);
      ok('opened a payslip; net pay shown to the paisa');
    } else ok('# skip payslip: no published payslip for the QA lead yet (run after e2e:payroll)');

    // 6a. Profile photo: choose one from the phone, change it, remove it. It is saved to their employee record.
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await p.goto(APP + '/me');
    const photoCard = p.getByTestId('photo-card');
    await photoCard.waitFor();
    const choose = async () => {
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.getByTestId('photo-choose').click()]);
      await chooser.setFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
      await p.getByTestId('me-message').getByText('Your photo is saved').waitFor({ timeout: 15000 });
    };
    await choose();
    // The photo is downloaded with the session and shown from a data: address.
    await p.waitForFunction(() => (document.querySelector('[data-testid="me-photo"]')?.outerHTML ?? '').includes('data:image/png'), null, { timeout: 15000 });
    const photo1 = (await api(qa, 'GET', '/me')).employee;
    assert(photo1 && photo1.photoUpdatedAt, 'the photo is saved on the employee record');
    await p.getByTestId('photo-choose').getByText('Change photo').waitFor();
    await choose();
    const photo2 = (await api(qa, 'GET', '/me')).employee;
    assert(new Date(photo2.photoUpdatedAt) >= new Date(photo1.photoUpdatedAt), 'changing the photo saves a new one');
    await p.getByTestId('photo-remove').click();
    await p.getByTestId('me-message').getByText('Your photo is removed').waitFor();
    assert((await api(qa, 'GET', '/me')).employee.photoUpdatedAt === null, 'the photo is removed from the record');
    await p.getByTestId('photo-choose').getByText('Choose a photo').waitFor();
    ok('chose a profile photo on the phone, changed it and removed it; the employee record follows');

    // 6b. Theme: saved to the account and shared with the Web Portal.
    await p.goto(APP + '/me');
    const card = p.getByTestId('appearance');
    await card.waitFor();
    const colours = () => card.evaluate((el) => ({ card: getComputedStyle(el).backgroundColor }));
    const themeBefore = await colours();
    await card.getByRole('radio', { name: 'Emerald Command' }).click();
    await p.getByTestId('me-message').getByText('Theme changed to Emerald Command.').waitFor();
    await card.getByRole('radio', { name: 'Dark', exact: true }).click();
    await p.getByTestId('me-message').getByText('SampCrew now uses dark mode.').waitFor();
    const themed = await colours();
    assert(themed.card !== themeBefore.card, `the card colour changed with the theme (${themeBefore.card} -> ${themed.card})`);
    const saved = (await api(qa, 'GET', '/me/preferences')).appearance;
    assert(saved.preset === 'emerald' && saved.mode === 'dark', `theme saved to the account (${saved.preset}, ${saved.mode})`);
    await p.reload();
    await card.waitFor();
    assert((await colours()).card === themed.card, 'the theme survives a reload');
    assert((await card.getByRole('radio', { name: 'Emerald Command' }).getAttribute('aria-checked')) === 'true', 'Emerald still selected after a reload');
    if (process.env.SHOTS) { await card.getByRole('radio', { name: 'Emerald Command' }).scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOTS}/design6-mobile-theme.png` }); }
    // A change made in the Web Portal reaches the phone on the next start.
    await api(qa, 'PUT', '/me/preferences/appearance', { preset: 'sunset' });
    await p.reload();
    // The app opens in the theme kept on the phone, then switches when the account's preference arrives.
    await card.locator('[role="radio"][aria-label="Sunset Fusion"][aria-checked="true"]').waitFor();
    ok('picked Emerald in dark mode on the phone; saved to the account, kept after a reload, and a web change reaches the phone');

    // 6b'. Light / Dark / Multicolor in the app's header (1 December 2026), the same saved choice as the web's switch.
    // 4 December 2026: one palette button in the header opens App colours (Light / Dark / Multicolor and every theme).
    await p.getByTestId('theme-open').first().click();
    await p.getByTestId('colours-screen').waitFor();
    const hsw = p.getByTestId('colours-screen').getByTestId('theme-switch');
    await hsw.waitFor();
    await hsw.getByTestId('theme-multicolor').click();
    await hsw.locator('[data-testid="theme-multicolor"][aria-checked="true"]').waitFor();
    let hs = (await api(qa, 'GET', '/me/preferences')).appearance;
    for (let i = 0; i < 20 && hs.preset !== 'multicolor'; i++) { await p.waitForTimeout(250); hs = (await api(qa, 'GET', '/me/preferences')).appearance; }
    assert(hs.preset === 'multicolor' && hs.mode === 'light', `Multicolor from the header is saved (${hs.preset}, ${hs.mode})`);
    const box = await hsw.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= (p.viewportSize()?.width ?? 390), 'the switch fits the phone screen');
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/mobile-header-theme-switch.png` });
    await hsw.getByTestId('theme-light').click();
    await hsw.locator('[data-testid="theme-light"][aria-checked="true"]').waitFor();
    for (let i = 0; i < 20 && hs.preset === 'multicolor'; i++) { await p.waitForTimeout(250); hs = (await api(qa, 'GET', '/me/preferences')).appearance; }
    assert(hs.preset === 'workspace' && hs.mode === 'light', `Light from the header goes back to the workspace design (${hs.preset}, ${hs.mode})`);
    // A colour theme from the grid, drawn in its own colours, is saved too; then back to the workspace design.
    await p.getByTestId('colour-oceanic').click();
    await p.locator('[data-testid="colour-oceanic"][aria-checked="true"]').waitFor();
    for (let i = 0; i < 20 && hs.preset !== 'oceanic'; i++) { await p.waitForTimeout(250); hs = (await api(qa, 'GET', '/me/preferences')).appearance; }
    assert(hs.preset === 'oceanic', `a colour theme from App colours is saved (${hs.preset})`);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/mobile-app-colours.png`, fullPage: true });
    await p.getByTestId('colour-workspace').click();
    await p.locator('[data-testid="colour-workspace"][aria-checked="true"]').waitFor();
    await p.goBack();
    ok('the header palette opens App colours: Light / Dark / Multicolor and every colour theme, saved to the account like the web switch');

    // 6c. Neon design: Home's KPI tiles come from live records; templates and the Classic style save to the account.
    await p.goto(APP + '/');
    const tileText = async (id) => (await p.getByTestId(id).textContent()).replace(/\s+/g, ' ');
    await p.getByTestId('tile-approvals').waitFor();
    const inboxNow = await api(qa, 'GET', '/approvals/inbox');
    assert((await tileText('tile-approvals')).includes(`${inboxNow.length}Approvals`), `approvals tile shows ${inboxNow.length}`);
    const notesNow = await api(qa, 'GET', '/notifications?limit=1');
    assert((await tileText('tile-notifications')).includes(`${notesNow.unread}Unread`), `unread tile shows ${notesNow.unread}`);
    const bal = (await api(qa, 'GET', '/leave/balances')).balances.filter((x) => x.tracked);
    const avail = Number(bal.reduce((s, x) => s + Number(x.available), 0).toFixed(1));
    assert((await tileText('tile-leave')).includes(`${avail}Leave days left`), `leave tile shows ${avail} days (${await tileText('tile-leave')})`);
    await p.goto(APP + '/me');
    await card.waitFor();
    await card.getByRole('radio', { name: /^Tech Futuristic/ }).click();
    await p.getByTestId('me-message').getByText('Tech Futuristic applied.').waitFor();
    let look = (await api(qa, 'GET', '/me/preferences')).appearance;
    assert(look.preset === 'cyber' && look.mode === 'dark' && look.style === 'neon' && look.backdrop === 'cosmos', `template saved (${JSON.stringify(look)})`);
    assert((await card.getByRole('radio', { name: /^Tech Futuristic/ }).getAttribute('aria-checked')) === 'true', 'the template shows as chosen');
    await card.getByRole('radio', { name: 'Gradient', exact: true }).click();
    await p.getByTestId('me-message').getByText('Background changed to gradient.').waitFor();
    await card.getByRole('radio', { name: 'Classic', exact: true }).click();
    await p.getByTestId('me-message').getByText('The classic design is on.').waitFor();
    look = (await api(qa, 'GET', '/me/preferences')).appearance;
    assert(look.style === 'classic' && look.backdrop === 'gradient', `style and background saved (${look.style}, ${look.backdrop})`);
    assert((await card.getByRole('radio', { name: 'Gradient', exact: true }).count()) === 0, 'background choice hidden in the classic style');
    await card.getByRole('radio', { name: 'Neon', exact: true }).click();
    await p.getByTestId('me-message').getByText('The neon design is on.').waitFor();
    ok('neon Home tiles match live approvals, notifications and leave; a template, background and style save to the account');

    // 7. Sign-in needs no authenticator code any more (retired 30 November 2026).
    const ukSales = 'uk.sales@demo.crew.local';
    const two = await phone(b, 'uk.sales');
    await signIn(two.p, ukSales);
    await two.p.getByText(/^Good (morning|afternoon|evening), Oliver\b/).waitFor();
    ok('an employee signed in on the phone with email and password only');
    await two.ctx.close();
    await mgr.ctx.close();

    // 8. Sign this phone out from the devices screen.
    const tokens = JSON.parse(await p.evaluate(() => localStorage.getItem('crew.tokens')));
    await p.goto(APP + '/me');
    await p.getByRole('button', { name: 'Signed-in devices' }).click();
    await p.getByText('(this device)', { exact: false }).waitFor();
    await p.getByTestId('sign-out-this-device').click();
    await p.getByLabel('Work email').waitFor();
    const refresh = await fetch(API + '/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
    assert(refresh.status === 401, `old refresh token refused after sign-out (got ${refresh.status})`);
    const after = await api(await apiLogin(qaEmail), 'GET', '/mobile/devices');
    assert(after.every((d) => d.revokedAt), 'the device shows as signed out');
    const loginBg = await p.evaluate(() => {
      for (let el = document.querySelector('input'); el; el = el.parentElement) {
        const c = getComputedStyle(el).backgroundColor;
        if (c && c !== 'rgba(0, 0, 0, 0)' && el.tagName !== 'INPUT') return c;
      }
      return null;
    });
    assert(loginBg !== themed.card, `signing out leaves the member's theme behind (${loginBg})`);
    await api(await apiLogin(qaEmail), 'PUT', '/me/preferences/appearance', { preset: 'midnight', mode: 'system' });
    ok('signed the phone out; the server refuses its old session');

    if (errs.length) throw new Error('browser errors:\n' + errs.join('\n'));
    console.log('mobile flow passed');
  } catch (e) {
    await shot(p, e);
  } finally {
    await b.close();
    server?.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
