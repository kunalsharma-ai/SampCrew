/**
 * Web Portal and phone app stay in step (issue #157) and the weekly off is managed centrally (issue #156), end to end
 * in a real browser against a fresh demo workspace (it punches for an operator, so CI runs it after `pnpm db:reset`).
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/device-sync-flow.cjs        (SHOTS=<dir> saves a screenshot of each screen)
 *
 * 1. An operator has the Web Portal open. From the phone app (a second, phone sign-in) they check in: the web top bar
 *    shows "Working" without a reload. They start a break on the phone: the web shows the break. They end it on the
 *    phone: the web shows "Working" again.
 * 2. They start a break on the web: the phone's view of today (GET /attendance/today, what the app reads after the live
 *    event) shows the break, and the phone stream heard it (sync.changed, not its own).
 * 3. Weekly off: the HR Workspace sees "Change the weekly off for everyone" on the holiday calendar and the company
 *    weekly off editor; the operator sees their weekly off spelled out on their holiday calendar.
 * Fails on any browser error.
 */
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const HR = 'hr.admin@demo.crew.local';
const EMPLOYEE = 'operator1@demo.crew.local';
const PUNE = { latitude: 18.5205, longitude: 73.8566, accuracy: 20 };

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.SHOTS;
const save = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true, caret: 'initial', animations: 'allow' });
};
let current = null;
const assert = (c, m) => { if (!c) throw new Error(m); };

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, geolocation: PUNE, permissions: ['geolocation'] });
  const p = await ctx.newPage();
  watch(p, email);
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

/** A phone sign-in (x-crew-client: mobile): its own session, as the app has. */
async function phoneAs(email) {
  const r = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-crew-client': 'mobile' }, body: JSON.stringify({ email, password: PASSWORD }) })).json();
  if (r.status !== 'ok') throw new Error(`${email} phone sign-in needs ${r.status}`);
  const call = async (method, url, body) => {
    const res = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json', 'x-crew-client': 'mobile' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  call.token = r.accessToken;
  return call;
}

/** Listens to the phone's live stream (GET /notifications/stream) and keeps every event. */
function listen(token) {
  const events = [];
  const ctrl = new AbortController();
  void (async () => {
    try {
      const res = await fetch(`${API}/notifications/stream`, { headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' }, signal: ctrl.signal });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const type = /^event: (.*)$/m.exec(chunk)?.[1];
          const data = /^data: (.*)$/m.exec(chunk)?.[1];
          if (type) events.push({ type, data: data ? JSON.parse(data) : {} });
        }
      }
    } catch {
      /* stopped */
    }
  })();
  return { events, stop: () => ctrl.abort() };
}

const until = async (fn, what, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
};

(async () => {
  const b = await chromium.launch();
  try {
    // 1. The Web Portal is open; the phone checks in, starts and ends a break.
    const web = await signIn(b, EMPLOYEE);
    current = web;
    const bar = web.locator('[data-testid="header-punch"]');
    await bar.waitFor({ timeout: 15000 });
    const phase = () => bar.getAttribute('data-phase');
    const phone = await phoneAs(EMPLOYEE);
    const device = await phone('POST', '/mobile/devices', { installationId: `e2e-sync-${randomUUID().slice(0, 12)}`, platform: 'android', appVersion: '0.8.0', model: 'E2E phone', osVersion: '15' });
    const deviceId = device.id ?? device.device?.id;
    assert(deviceId, `no device id in ${JSON.stringify(device)}`);
    let seq = Date.now();
    const punch = async (direction, purpose) => {
      const r = await phone('POST', '/mobile/punches', { deviceId, punches: [{ sequence: seq++, direction, purpose, capturedAt: new Date().toISOString(), latitude: PUNE.latitude, longitude: PUNE.longitude, accuracyM: 20, locationStatus: 'ok' }] });
      const res = r.results?.[0] ?? r.punches?.[0] ?? r;
      assert(!res.status || ['accepted', 'duplicate'].includes(res.status), `phone punch ${direction}/${purpose} refused: ${JSON.stringify(r)}`);
    };
    const start = await phase();
    if (start === 'on_break') await punch('in', 'break');
    if (start === 'working' || start === 'on_break') { await punch('out', 'work'); await until(async () => (await phase()) === 'done', 'web to show checked out'); }
    await punch('in', 'work');
    await web.waitForFunction(() => document.querySelector('[data-testid="header-punch"]')?.getAttribute('data-phase') === 'working', null, { timeout: 10000 });
    ok('checked in on the phone: the web top bar shows Working without a reload');
    await punch('out', 'break');
    await web.waitForFunction(() => document.querySelector('[data-testid="header-punch"]')?.getAttribute('data-phase') === 'on_break', null, { timeout: 10000 });
    await web.locator('[data-testid="header-end-break"]').waitFor({ timeout: 5000 });
    await save(web, '01-web-follows-phone-break');
    ok('break started on the phone: the web shows the break and offers End break');
    await punch('in', 'break');
    await web.waitForFunction(() => document.querySelector('[data-testid="header-punch"]')?.getAttribute('data-phase') === 'working', null, { timeout: 10000 });
    ok('break ended on the phone: the web is back to Working');

    // 2. A break started on the web reaches the phone.
    const stream = listen(phone.token);
    await until(() => stream.events.some((e) => e.type === 'ready'), 'the phone stream to open');
    await web.locator('[data-testid="header-start-break"]').click();
    await web.waitForFunction(() => document.querySelector('[data-testid="header-punch"]')?.getAttribute('data-saving') === 'false', null, { timeout: 15000 });
    await until(() => stream.events.some((e) => e.type === 'sync.changed' && e.data.self === false), 'the phone to hear the web break (sync.changed)');
    await until(() => stream.events.some((e) => e.type === 'attendance.changed'), 'the phone to hear attendance.changed');
    const today = await phone('GET', '/attendance/today');
    assert(today.state === 'on_break' || today.punches.at(-1)?.direction === 'out', `phone view of today is not on a break: ${JSON.stringify(today).slice(0, 300)}`);
    ok('break started on the web: the phone heard it at once and its view of today shows the break');
    const ended = stream.events.length;
    await web.locator('[data-testid="header-end-break"]').click();
    // The web shows the punch at once and saves it in the background: the phone hears it once it is saved.
    await until(() => stream.events.slice(ended).some((e) => e.type === 'sync.changed' && e.data.self === false), 'the phone to hear the web end the break');
    await web.waitForFunction(() => {
      const el = document.querySelector('[data-testid="header-punch"]');
      return el?.getAttribute('data-phase') === 'working' && el?.getAttribute('data-saving') === 'false';
    }, null, { timeout: 15000 });
    // The phone's own punch is marked as its own (it does not reload for it).
    const before = stream.events.length;
    await punch('out', 'work');
    await until(() => stream.events.slice(before).some((e) => e.type === 'sync.changed'), 'the phone to hear its own change');
    assert(stream.events.slice(before).filter((e) => e.type === 'sync.changed').every((e) => e.data.self === true), 'the phone own change was not marked self');
    await web.waitForFunction(() => document.querySelector('[data-testid="header-punch"]')?.getAttribute('data-phase') === 'done', null, { timeout: 10000 });
    ok("the phone's own change is marked as its own; the web shows the check-out");
    stream.stop();

    // 3. Weekly off and holidays managed centrally (issue #156).
    const hr = await signIn(b, HR);
    current = hr;
    await hr.goto(`${BASE}/holidays`);
    await hr.locator('[data-testid="weekly-off-description"]').waitFor({ timeout: 15000 });
    await hr.locator('[data-testid="manage-weekly-off"]').click();
    await hr.waitForURL((u) => u.searchParams.get('tab') === 'weekly-off', { timeout: 15000 });
    await hr.locator('[data-testid="weekly-off-company"]').waitFor({ timeout: 15000 });
    const canCompany = await hr.locator('[data-testid="edit-company-weekly-off"]').count();
    const canAll = await hr.locator('[data-testid="edit-all-my-weekly-off"]').count();
    const canOne = await hr.locator('[data-testid^="edit-weekly-off-"]').count();
    assert(canCompany + canAll + canOne > 0, 'the HR Workspace cannot change any weekly off');
    await save(hr, '02-hr-weekly-off');
    ok(`the HR Workspace manages weekly offs from the holiday calendar (company: ${canCompany ? 'yes' : 'no'}, HR Workspaces: ${canOne})`);
    current = web;
    await web.goto(`${BASE}/holidays`);
    const desc = (await web.locator('[data-testid="weekly-off-description"]').textContent({ timeout: 15000 })) ?? '';
    assert(/day/.test(desc), `the operator's weekly off is not spelled out: "${desc}"`);
    assert(!/Friday/.test(desc), `the operator already has Friday off: "${desc}"`);
    assert(!(await web.locator('[data-testid="manage-weekly-off"]').count()), 'the Employee Workspace is offered to change the weekly off');
    ok(`the operator sees their weekly off on the holiday calendar: ${desc.trim()}`);
    // The company-wide HR Workspace adds Friday to the company weekly off; the operator's open calendar follows.
    if (canCompany) {
      current = hr;
      await hr.locator('[data-testid="edit-company-weekly-off"]').click();
      await hr.locator('[data-testid="weekly-off-editor"]').waitFor({ timeout: 10000 });
      if ((await hr.locator('[data-testid="weekly-off-day-5"]').getAttribute('aria-pressed')) !== 'true') await hr.locator('[data-testid="weekly-off-day-5"]').click();
      await hr.locator('[data-testid="weekly-off-save"]').click();
      await hr.locator('[data-testid="weekly-off-company-days"]', { hasText: 'Friday' }).waitFor({ timeout: 15000 });
      ok('the company-wide HR Workspace set the company weekly off to include Friday');
      current = web;
      await web.locator('[data-testid="weekly-off-description"]', { hasText: 'Friday' }).waitFor({ timeout: 15000 });
      await save(web, '03-employee-weekly-off-live');
      ok(`the operator's open holiday calendar shows the new weekly off without a reload: ${(await web.locator('[data-testid="weekly-off-description"]').textContent())?.trim()}`);
    }

    assert(!errs.length, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    await current?.screenshot({ path: process.env.SHOT ?? '/tmp/device-sync-fail.png', fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
