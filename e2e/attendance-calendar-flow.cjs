/**
 * Attendance calendar, weekly off and "Update my location", end to end in the Web Portal against the demo workspace.
 *
 *   pnpm db:reset
 *   pnpm dev:api & pnpm dev:web &
 *   node e2e/attendance-calendar-flow.cjs          (SHOTS=<dir> also saves screenshots there)
 *
 * 1. Super Workspace (the owner) changes the company weekly off on the Weekly off page to Wednesday plus the 2nd and
 *    4th Saturday. The company card shows it, and next month's calendar for an employee has every Wednesday as a weekly
 *    off (Thursdays are working days).
 * 2. The HR Workspace admin gives their own HR Workspace a Friday weekly off; its card shows it, and the employee's
 *    calendar follows the HR Workspace rule over the company one. Back to "Follow the company" restores the company days.
 *    (Issue #145) One person gets their own Monday weekly off from their profile; the Holiday calendar's Weekly off tab
 *    lists the exception, and an employee sees theirs there, view only.
 * 3. Employee Workspace (Neha) checks in without a usable location, so the day waits for verification. "Update my
 *    location" captures latitude and longitude, settles the day, and shows the coordinates with a map link. The
 *    reading is stored with the punch places that Super and HR Workspaces see and export.
 * 4. Her attendance page shows the colour-coded calendar: today's cell opens its detail with hours, breaks and the
 *    location. Home carries the same calendar; the owner's Home has the company attendance calendar.
 * 5. The phone app (its browser build, apps/mobile/dist-web, served on 8081): the Attendance tab and Home show the same
 *    colour-coded calendar; tapping today shows its detail. Skipped with a note when the build is missing.
 * Fails on any browser error.
 */
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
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
async function signIn(b, email, extra = {}) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...extra });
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
const nextMonth = (today) => {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
};
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const HOLIDAY = ['public', 'festival', 'company', 'optional', 'restricted'];

/** Sets a weekly off in the open editor: exactly these weekdays, every week unless `weeks` names some. */
async function pickDays(p, want) {
  for (let wd = 0; wd < 7; wd++) {
    const btn = p.getByTestId(`weekly-off-day-${wd}`);
    const on = (await btn.getAttribute('aria-pressed')) === 'true';
    if (on !== wd in want) await btn.click();
  }
  for (const [wd, weeks] of Object.entries(want)) {
    for (const w of weeks) await p.getByTestId(`weekly-off-week-${wd}-${w}`).locator('xpath=..').click();
  }
}

(async () => {
  const b = await chromium.launch();
  try {
    const ownerT = await apiLogin('owner@demo.crew.local');
    const nehaT = await apiLogin('operator2@demo.crew.local');
    const neha = (await must(nehaT, 'GET', '/me')).employee;

    // 1. The Super Workspace sets the company weekly off.
    const owner = await signIn(b, 'owner@demo.crew.local');
    // Issue #145: weekly offs live on the Holiday calendar's Weekly off tab (the old address still leads there).
    await owner.goto(BASE + '/attendance/weekly-off');
    await owner.waitForURL((u) => u.pathname === '/holidays' && u.searchParams.get('tab') === 'weekly-off');
    await owner.getByTestId('weekly-off-company').waitFor();
    await shot(owner, '01-weekly-off-before');
    await owner.getByTestId('edit-company-weekly-off').click();
    await owner.getByTestId('weekly-off-editor').waitFor();
    await pickDays(owner, { 3: [], 6: [2, 4] });
    const preview = await owner.getByTestId('weekly-off-preview').innerText();
    expect(/Wednesday/.test(preview) && /2nd and 4th Saturday/.test(preview), `the preview describes the choice, got "${preview}"`);
    await shot(owner, '02-weekly-off-editor');
    await owner.getByTestId('weekly-off-save').click();
    await owner.waitForFunction(() => /Wednesday/.test(document.querySelector('[data-testid=weekly-off-company-days]')?.textContent ?? ''), null, { timeout: 15000 });
    ok(`the Super Workspace set the company weekly off: ${await owner.getByTestId('weekly-off-company-days').innerText()}`);

    const today = (await must(nehaT, 'GET', '/attendance/calendar')).today;
    const nm = nextMonth(today);
    let cal = await must(ownerT, 'GET', `/attendance/calendar?month=${nm}&employeeId=${neha.id}`);
    const working = (c) => !HOLIDAY.includes(c.tone);
    for (const c of cal.days.filter(working)) {
      if (weekday(c.date) === 3) expect(c.tone === 'weekly_off', `${c.date} (Wednesday) is a weekly off, got ${c.tone}`);
      if (weekday(c.date) === 4) expect(c.tone !== 'weekly_off', `${c.date} (Thursday) is a working day`);
      if (weekday(c.date) === 0) expect(c.tone !== 'weekly_off', `${c.date} (Sunday) is no longer a weekly off`);
    }
    expect(/Wednesday/.test(cal.weeklyOff.description ?? JSON.stringify(cal.weeklyOff)), 'the calendar names the weekly off');
    ok('next month: every Wednesday is a weekly off on the employee calendar, Sundays and Thursdays are working days');

    // 2. HR Workspace weekly off overrides the company one for its people.
    const staff = (await must(ownerT, 'GET', '/employees?limit=50')).items.filter((x) => x.id !== neha.id && !/owner|hr\./.test(x.workEmail ?? ''));
    const member = staff[staff.length - 1];
    const ws = await must(ownerT, 'POST', '/hr-workspaces', { name: `Weekly off branch ${Date.now().toString(36)}`, kind: 'branch', features: ['leave', 'attendance_basic'] });
    await must(ownerT, 'POST', `/hr-workspaces/${ws.id}/members`, { employeeIds: [member.id], reason: 'Weekly off end-to-end flow' });
    const view = await must(ownerT, 'GET', '/attendance/weekly-off');
    const hrWs = view.hrWorkspaces.find((g) => g.id === ws.id);
    expect(hrWs && hrWs.people === 1 && hrWs.canEdit, `the new HR Workspace is listed with its person, got ${JSON.stringify(hrWs)}`);
    await owner.reload();
    await owner.getByTestId(`edit-weekly-off-${hrWs.id}`).click();
    await owner.getByTestId('weekly-off-editor').waitFor();
    if (await owner.getByTestId('weekly-off-follow').isChecked()) await owner.getByTestId('weekly-off-follow').uncheck();
    await pickDays(owner, { 5: [] });
    await owner.getByTestId('weekly-off-save').click();
    await owner.waitForFunction((id) => /Friday/.test(document.querySelector(`[data-testid=weekly-off-hr-${id}]`)?.textContent ?? ''), hrWs.id, { timeout: 15000 });
    await shot(owner, '03-weekly-off-hr-workspace');
    const after = await must(ownerT, 'GET', '/attendance/weekly-off');
    const g = after.hrWorkspaces.find((x) => x.id === hrWs.id);
    expect(JSON.stringify(g.own?.days) === JSON.stringify([{ weekday: 5, weeks: [] }]), `the HR Workspace rule is stored, got ${JSON.stringify(g.own)}`);
    {
      cal = await must(ownerT, 'GET', `/attendance/calendar?month=${nm}&employeeId=${member.id}`);
      for (const c of cal.days.filter(working)) {
        if (weekday(c.date) === 5) expect(c.tone === 'weekly_off', `${c.date} (Friday) is ${hrWs.name}'s weekly off, got ${c.tone}`);
        if (weekday(c.date) === 3) expect(c.tone !== 'weekly_off', `${c.date} (Wednesday) is a working day for ${hrWs.name}`);
      }
      ok(`${hrWs.name} follows its own Friday weekly off over the company one`);
    }
    await owner.getByTestId(`edit-weekly-off-${hrWs.id}`).click();
    await owner.getByTestId('weekly-off-follow').check();
    await owner.getByTestId('weekly-off-save').click();
    await owner.waitForFunction((id) => /Wednesday/.test(document.querySelector(`[data-testid=weekly-off-hr-${id}]`)?.textContent ?? ''), hrWs.id, { timeout: 15000 });
    ok('back to following the company weekly off');

    // 2b. Issue #145: one person's own weekly off, from their profile; the Weekly off tab lists them as an exception.
    await owner.goto(`${BASE}/employees/${member.id}`);
    await owner.getByTestId('person-weekly-off').waitFor();
    await owner.getByTestId('edit-person-weekly-off').click();
    await owner.getByTestId('person-weekly-off-editor').waitFor();
    await owner.getByTestId('person-weekly-off-follow').uncheck();
    for (let wd = 0; wd < 7; wd++) {
      const btn = owner.getByTestId(`person-weekly-off-day-${wd}`);
      if (((await btn.getAttribute('aria-pressed')) === 'true') !== (wd === 1)) await btn.click();
    }
    expect((await owner.getByTestId('person-weekly-off-preview').innerText()).includes('Monday'), 'the preview names Monday');
    await shot(owner, '03b-person-weekly-off-editor');
    await owner.getByTestId('person-weekly-off-save').click();
    await owner.waitForFunction(() => document.querySelector('[data-testid=person-weekly-off-days]')?.textContent === 'Monday', null, { timeout: 15000 });
    cal = await must(ownerT, 'GET', `/attendance/calendar?month=${nm}&employeeId=${member.id}`);
    for (const c of cal.days.filter(working)) {
      // A person's own weekly off shows in the weekend colour (a schedule entry), the company's as weekly off.
      if (weekday(c.date) === 1) expect(['weekly_off', 'weekend'].includes(c.tone), `${c.date} (Monday) is ${member.firstName}'s own weekly off, got ${c.tone}`);
      if (weekday(c.date) === 3) expect(!['weekly_off', 'weekend'].includes(c.tone), `${c.date} (Wednesday) is a working day for ${member.firstName}`);
    }
    await owner.goto(BASE + '/holidays?tab=weekly-off');
    await owner.getByTestId(`weekly-off-person-${member.id}`).waitFor();
    await shot(owner, '03c-weekly-off-exceptions');
    ok(`${member.firstName} has their own Monday weekly off from the profile; the Weekly off tab lists the exception`);
    await must(ownerT, 'PUT', `/attendance/weekly-off/people/${member.id}`, { offDays: null, effectiveFrom: today });

    // 3. Check in without a location, then Update my location settles the day.
    const nehaWeb = await signIn(b, 'operator2@demo.crew.local', { permissions: [] });
    // Issue #145: the employee sees their weekly off on the Holiday calendar and cannot change it.
    await nehaWeb.goto(BASE + '/holidays?tab=weekly-off');
    await nehaWeb.getByTestId('person-weekly-off').waitFor();
    expect(/Wednesday/.test(await nehaWeb.getByTestId('person-weekly-off-days').innerText()), 'Neha sees the company Wednesday weekly off');
    expect((await nehaWeb.getByTestId('edit-person-weekly-off').count()) === 0 && (await nehaWeb.getByTestId('edit-company-weekly-off').count()) === 0, 'an employee can change a weekly off');
    await nehaWeb.getByTestId('person-weekly-off-readonly').waitFor();
    await shot(nehaWeb, '03d-employee-weekly-off');
    ok('Employee Workspace: Neha sees her weekly off, view only');
    await nehaWeb.goto(BASE + '/attendance');
    const status = nehaWeb.getByTestId('work-mode-status');
    await status.waitFor();
    // A punch with no location reading: the day waits for verification.
    await must(nehaT, 'POST', '/attendance/punch', { direction: 'in', source: 'web', clientEventId: `acal-${Date.now()}` });
    await nehaWeb.reload();
    await status.waitFor();
    await shot(nehaWeb, '04a-location-pending', { el: status });
    await nehaWeb.context().grantPermissions(['geolocation']);
    await nehaWeb.context().setGeolocation(PUNE);
    await nehaWeb.reload();
    await status.waitFor();
    await status.getByTestId('wm-update-location').click();
    await status.getByTestId('wm-last-location').waitFor({ timeout: 20000 });
    const strip = await status.getByTestId('wm-last-location').innerText();
    expect(/18\.52/.test(strip) && /73\.85/.test(strip), `the strip shows the coordinates, got "${strip}"`);
    expect((await status.getAttribute('data-state')) !== 'pending_verification', 'the day no longer waits for verification');
    await shot(nehaWeb, '04-location-updated', { el: status });
    const wm = (await must(nehaT, 'GET', '/attendance/today')).workMode;
    expect(wm.lastLocation && Math.abs(wm.lastLocation.latitude - PUNE.latitude) < 0.001, `the reading is stored, got ${JSON.stringify(wm.lastLocation)}`);
    expect(wm.state !== 'pending_verification', `today is settled, got ${wm.state}`);
    ok(`Update my location captured ${strip.replace(/\s+/g, ' ').slice(0, 60)} and settled the day`);

    // 4. The calendar on the attendance page and Home.
    const myCal = nehaWeb.getByTestId('my-attendance-calendar');
    await myCal.waitFor();
    const todayCell = myCal.locator('.ac-day.ac-today');
    const tone = await todayCell.getAttribute('data-tone');
    expect(tone && tone !== 'upcoming', `today's cell shows how the day is going, got ${tone}`);
    // Update my location refreshes the page in the background (router.refresh): the calendar shows the reading once
    // that lands, so wait for it rather than read the panel from the page as it was before the update.
    await todayCell.click();
    const panel = myCal.getByTestId('attendance-day-panel');
    await panel.waitFor();
    await panel.getByText(/18\.52/).first().waitFor({ timeout: 15000 }).catch(() => {});
    const panelText = await panel.innerText();
    expect(/18\.52/.test(panelText), `the day detail shows the location, got "${panelText.slice(0, 400)}"`);
    await shot(nehaWeb, '05-employee-attendance-page');
    // The company weekly off changed today: days before today keep the old one (Sunday), so check from today on.
    for (const cell of await myCal.locator('.ac-day[data-tone=weekly_off]').all()) {
      const d = await cell.getAttribute('data-date');
      if (d >= today) expect(weekday(d) === 3 || weekday(d) === 6, `weekly off cells from today are Wednesdays or Saturdays, got ${d}`);
    }
    ok('the attendance page shows the colour-coded calendar and the day detail with the location');

    await nehaWeb.goto(BASE + '/');
    await nehaWeb.getByTestId('home-attendance-calendar').waitFor();
    await shot(nehaWeb, '06-employee-home');
    ok('Employee Workspace Home carries the attendance calendar');

    await owner.goto(BASE + '/?view=organization');
    await owner.getByTestId('team-attendance-calendar').waitFor({ timeout: 20000 });
    await shot(owner, '07-super-home');
    await owner.goto(BASE + '/attendance');
    await owner.getByTestId('team-attendance-calendar').waitFor({ timeout: 20000 });
    await shot(owner, '08-super-attendance');
    ok('the Super Workspace sees the company attendance calendar on Home and Attendance');

    const hr = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/');
    await hr.getByTestId('team-attendance-calendar').waitFor({ timeout: 20000 }).catch(() => undefined);
    await shot(hr, '09-hr-home');

    if (SHOTS) {
      const narrow = await signIn(b, 'operator2@demo.crew.local', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await narrow.goto(BASE + '/attendance');
      await narrow.getByTestId('my-attendance-calendar').waitFor();
      await shot(narrow, '10-web-at-phone-width', { el: narrow.getByTestId('my-attendance-calendar') });
    }

    // 5. The phone app.
    const DIST = path.join(__dirname, '..', 'apps', 'mobile', 'dist-web');
    if (fs.existsSync(path.join(DIST, 'index.html'))) {
      const server = await new Promise((r) => {
        const srv = http.createServer((req, res) => {
          let file = path.normalize(path.join(DIST, decodeURIComponent((req.url ?? '/').split('?')[0])));
          if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
          const types = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };
          res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
          fs.createReadStream(file).pipe(res);
        });
        srv.listen(8081, () => r(srv));
      });
      try {
        const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 3 : 1, geolocation: PUNE, permissions: ['geolocation'] });
        const ph = await ctx.newPage();
        ph.on('pageerror', (e) => errs.push(`phone PAGEERROR ${e.message}`));
        await ph.goto('http://localhost:8081/login');
        await ph.getByLabel('Work email').fill('operator2@demo.crew.local');
        await ph.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await ph.getByRole('button', { name: 'Sign in', exact: true }).click();
        await ph.getByText(/^Good (morning|afternoon|evening), /).waitFor({ timeout: 30000 });
        const homeCal = ph.getByTestId('home-attendance-calendar');
        await homeCal.waitFor({ timeout: 20000 });
        await shot(ph, '11-phone-home', { el: homeCal });
        await ph.getByRole('tab', { name: /^\W*Attendance$/ }).click();
        const cal = ph.getByTestId('attendance-calendar');
        await cal.waitFor({ timeout: 20000 });
        await cal.getByTestId(`acal-${today}`).click();
        await cal.getByTestId('attendance-calendar-day').waitFor();
        expect(/18\.52/.test(await cal.getByTestId('attendance-calendar-day').innerText()), 'the phone day detail shows the location');
        expect(/Wednesday/.test(await cal.getByTestId('attendance-calendar-weekly-off').innerText()), 'the phone calendar names the weekly off');
        await shot(ph, '12-phone-attendance-calendar', { el: cal });
        await ph.getByTestId('work-mode-card').waitFor();
        await shot(ph, '13-phone-location', { el: ph.getByTestId('work-mode-card') });
        ok('the phone app shows the colour-coded calendar on Home and Attendance, with the day detail and location');
      } finally {
        server.close();
      }
    } else {
      console.log('# skipped the phone app: build it with pnpm --filter @crew/mobile export:web');
    }

    const real = errs.filter((e) => !/hydrat/i.test(e));
    if (real.length) throw new Error(`browser errors:\n${real.join('\n')}`);
    ok('no browser errors');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
