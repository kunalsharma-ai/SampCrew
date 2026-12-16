/**
 * Dashboard pop-ups and new-hire attendance (Kunal's list of 3 December 2026, items 7, 12 and 16), end to end in the
 * Web Portal against the demo workspace.
 *
 *   pnpm db:reset
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/attendance-reminders-flow.cjs          (SHOTS=<dir> also saves screenshots there)
 *
 * 1. Item 7: someone added today, with no check-in yet, is "not in yet": their day is never present and the
 *    All employees attendance register shows no "P" for them.
 * 2. Item 12: Neha (Employee Workspace) checked in on last Sunday, her weekly off. Signing in, the dashboard pops up
 *    "Apply for comp-off" for that Sunday; she sends it, and it waits for approval in Leave. Reloading does not ask again.
 * 3. Item 16: Neha has an all-day timing and has not checked in today. The dashboard pops up "You have not checked
 *    in yet"; "Remind me in 30 minutes" hides it, and "Check in now" from the pop-up checks her in. Skipped with a note
 *    on her weekly off, or in the last minutes of the day.
 * The pop-ups stay out of other automated flows; this one turns them on (localStorage crew-reminders = on).
 * Fails on any browser error.
 */
const { chromium } = require('playwright');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.SHOTS;
const PUNE = { latitude: 18.5205, longitude: 73.8566, accuracy: 20 };

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const expect = (cond, m) => {
  if (!cond) throw new Error(m);
};
const shot = async (p, name, opts = {}) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.waitForTimeout(400);
  await (opts.el ?? p).screenshot({ path: path.join(SHOTS, `${name}.png`), ...(opts.el ? {} : { fullPage: true }) });
};

async function api(token, method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 15000));
      continue;
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
}
async function must(token, method, p, body) {
  const r = await api(token, method, p, body);
  if (r.status >= 400) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function apiLogin(email) {
  const r = await must(null, 'POST', '/auth/login', { email, password: PASSWORD });
  if (r.status !== 'ok') throw new Error(`${email} needs ${r.status}; run on a fresh database (pnpm db:reset)`);
  return r.accessToken;
}
async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, geolocation: PUNE, permissions: ['geolocation'] });
  // Turn the dashboard pop-ups on for this browser (they stay out of the other automated flows).
  await ctx.addInitScript(() => { try { localStorage.setItem('crew-reminders', 'on'); } catch {} });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${email} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource.*(401|403|404)/.test(m.text()) && errs.push(`${email} ${m.text()}`));
  for (let attempt = 0; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 20000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 20000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}
const plus = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const istNow = () => new Date(Date.now() + 330 * 60_000);
const istToday = () => istNow().toISOString().slice(0, 10);

(async () => {
  const mongo = await MongoClient.connect(MONGODB_URL);
  const db = mongo.db();
  const b = await chromium.launch();
  let neha;
  try {
    const ownerT = await apiLogin('owner@demo.crew.local');
    const nehaT = await apiLogin('operator2@demo.crew.local');
    const me = await must(nehaT, 'GET', '/me');
    const nehaId = me.employee.id;
    const tenant = await db.collection('tenants').findOne({ _id: me.tenant.id });
    expect(tenant, 'the demo workspace was not found');

    // 1. Item 7: a new hire today with no check-in is "not in yet", never present.
    const fresh = await must(ownerT, 'POST', '/employees', { legalEntityId: (await db.collection('employees').findOne({ _id: nehaId })).current_legal_entity_id, dateOfJoining: istToday(), probationMonths: 0, onboardingTemplateId: null, firstName: 'Navya', lastName: `New${crypto.randomUUID().slice(0, 4)}` });
    await must(ownerT, 'POST', '/attendance/recompute', { employeeId: fresh.employee.id, from: istToday(), to: istToday() });
    const freshDay = await db.collection('attendance_days').findOne({ employee_id: fresh.employee.id, work_date: istToday() });
    expect(!freshDay || !['present', 'in_progress'].includes(freshDay.status), `a new hire without a check-in shows ${freshDay?.status}`);
    const reg = await must(ownerT, 'GET', `/attendance/register?month=${istToday().slice(0, 7)}`);
    const row = reg.rows.find((r) => r.employeeId === fresh.employee.id);
    expect(row && row.totals.present === 0, `the register counts the new hire present: ${JSON.stringify(row?.totals)}`);
    ok(`a person added today without a check-in is ${freshDay?.status ?? 'not counted'}, with 0 present days in the register`);

    // Setup for item 16 / issue #139: a timing for Neha that started 5 minutes ago, so the reminder is due now (it
    // shows only in the first 30 minutes of the shift). Made before the Sunday check-in below, which is placed inside
    // this timing: a comp-off request recomputes that day with her current timing, and a punch outside its window
    // (10:00 against a timing from 15:08, for example) is not counted, so the flow failed in the afternoon.
    const minute = istNow().getUTCHours() * 60 + istNow().getUTCMinutes();
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const startAt = Math.max(0, minute - 5);
    const shift = await must(ownerT, 'POST', '/shifts/templates', { code: `AD${crypto.randomUUID().slice(0, 4).toUpperCase()}`, name: 'Just started', startTime: hhmm(startAt), endTime: hhmm(Math.min(1439, startAt + 300)), graceLateMinutes: 0 });
    await db.collection('employees').updateOne({ _id: nehaId }, { $set: { default_shift_id: shift.id } });
    await db.collection('attendance_policies').updateMany({ tenant_id: tenant._id }, { $set: { early_window_minutes: 30 } });

    // 2. Setup for item 12: a Compensatory Off leave type, and a check-in by Neha last Sunday (her weekly off).
    const types = await must(ownerT, 'GET', '/leave/types');
    if (!types.some((x) => x.kind === 'comp_off')) await must(ownerT, 'POST', '/leave/types', { code: 'CO', name: 'Compensatory Off', kind: 'comp_off' });
    let sunday = plus(istToday(), -1);
    while (new Date(`${sunday}T00:00:00Z`).getUTCDay() !== 0) sunday = plus(sunday, -1);
    for (const [time, direction] of [[hhmm(Math.min(1380, startAt + 30)), 'in'], [hhmm(Math.min(1439, startAt + 270)), 'out']]) {
      await db.collection('attendance_events').insertOne({
        _id: crypto.randomUUID(), tenant_id: tenant._id, employee_id: nehaId, source: 'import', source_event_id: `e2e-${crypto.randomUUID()}`, captured_at: new Date(`${sunday}T${time}:00+05:30`),
        direction, arrived_after_lock: false, received_at: new Date(), risk_flags: [],
      });
    }
    await must(ownerT, 'POST', '/attendance/recompute', { employeeId: nehaId, from: sunday, to: sunday });
    const sunDay = await db.collection('attendance_days').findOne({ employee_id: nehaId, work_date: sunday });
    const sundayOff = sunDay && ['weekly_off', 'holiday'].includes(sunDay.day_type);
    const eligible = await must(nehaT, 'GET', '/leave/comp-off/eligible');
    expect(!sundayOff || eligible.days.some((d) => d.workDate === sunday), `last Sunday is not offered for comp-off: ${JSON.stringify(eligible)}`);

    const reminder = (await must(nehaT, 'GET', '/attendance/check-in-reminder')).reminder;
    const today = await must(nehaT, 'GET', '/attendance/today');
    // The flow takes a few minutes: only when the 30 minutes will not run out meanwhile, and not near midnight.
    const checkInDue = today.dayType === 'working' && today.state === 'not_started' && minute > 40 && minute < 1130;
    expect(!checkInDue || reminder, 'the API has no check-in reminder although Neha has not checked in');

    // 3. Neha signs in: the check-in reminder first, then comp-off.
    neha = await signIn(b, 'operator2@demo.crew.local');
    if (checkInDue) {
      const dialog = neha.getByTestId('checkin-reminder');
      await dialog.waitFor({ timeout: 20000 });
      expect(/not checked in/i.test(await neha.locator('dialog[open]').innerText()), 'the check-in pop-up does not say she has not checked in');
      await shot(neha, '01-checkin-reminder');
      await neha.getByTestId('checkin-reminder-later').click();
      await dialog.waitFor({ state: 'hidden' });
      ok('the dashboard reminds her to check in; "Remind me in 10 minutes" hides it');
    } else {
      // Late at night the reminder can still be due (its timing started 5 minutes ago): put it aside so comp-off shows.
      const due = neha.getByTestId('checkin-reminder');
      if (reminder && (await due.waitFor({ timeout: 10000 }).then(() => true, () => false))) {
        await neha.getByTestId('checkin-reminder-later').click();
        await due.waitFor({ state: 'hidden' });
      }
      ok(`check-in reminder skipped: ${today.dayType !== 'working' ? `today is a ${today.dayType}` : today.state !== 'not_started' ? 'she already punched today' : 'too close to midnight'}`);
    }
    if (sundayOff) {
      const comp = neha.getByTestId('compoff-reminder');
      await comp.waitFor({ timeout: 20000 });
      expect((await comp.getAttribute('data-date')) === sunday, 'the comp-off pop-up is not about last Sunday');
      await neha.getByTestId('compoff-reminder-reason').fill('Covered the weekend release');
      await shot(neha, '02-compoff-reminder');
      await neha.getByTestId('compoff-reminder-apply').click();
      await neha.locator('dialog[open]').getByText(/sent for approval/).waitFor({ timeout: 15000 });
      await neha.locator(`[data-testid=compoff-reminder][data-date="${sunday}"]`).waitFor({ state: 'hidden', timeout: 10000 });
      // Another worked day off may follow (see the reload check below): put it aside with "Not now", as a person would.
      if (await comp.isVisible().catch(() => false)) {
        await neha.getByTestId('compoff-reminder-later').click();
        await comp.waitFor({ state: 'hidden', timeout: 10000 });
      }
      const mine = await must(nehaT, 'GET', '/leave/comp-off');
      expect(mine.some((c) => c.workDate === sunday && c.status === 'pending'), `the comp-off request was not saved: ${JSON.stringify(mine)}`);
      ok(`the dashboard offers comp-off for Sunday ${sunday}; sending it puts a request in for approval`);
    } else {
      ok(`comp-off pop-up skipped: ${sunday} is not a weekly off for Neha`);
    }

    // Reloading: the check-in reminder is snoozed and the comp-off day is asked for, so nothing pops up.
    await neha.reload();
    await neha.getByTestId('home-header').or(neha.locator('main')).first().waitFor();
    await neha.waitForTimeout(1500);
    expect(!(await neha.getByTestId('checkin-reminder').isVisible().catch(() => false)), 'the snoozed check-in reminder came back at once');
    // Only the day she asked for must not come back. Another worked day off may still be offered: run in the evening,
    // her "Just started" timing makes a real Monday-morning demo check-in belong to the Sunday before (CI, 16 Dec 2026).
    const again = neha.getByTestId('compoff-reminder');
    const againDate = (await again.isVisible().catch(() => false)) ? await again.getAttribute('data-date') : null;
    expect(againDate !== sunday, 'comp-off was offered again for a day already asked for');
    ok('after a reload nothing pops up again: the reminder is snoozed and the Sunday is asked for');

    // "Check in now" from the pop-up.
    if (checkInDue) {
      await neha.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('crew-checkin-snooze:')) localStorage.removeItem(k); });
      await neha.reload();
      await neha.getByTestId('checkin-reminder').waitFor({ timeout: 20000 });
      await neha.getByTestId('checkin-reminder-checkin').click();
      await neha.locator('dialog[open]').getByText('Checked in. Have a good day.', { exact: true }).waitFor({ timeout: 20000 });
      const after = await must(nehaT, 'GET', '/attendance/today');
      expect(after.state === 'working', `she is not checked in after "Check in now": ${after.state}`);
      expect((await must(nehaT, 'GET', '/attendance/check-in-reminder')).reminder === null, 'the reminder is still due after checking in');
      await shot(neha, '03-checked-in');
      ok('"Check in now" in the pop-up checks her in and the reminder is gone');
    }

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (neha) await neha.screenshot({ path: path.join(process.env.SHOTS ?? '/tmp', 'attendance-reminders-failure.png'), fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await b.close();
    await mongo.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
