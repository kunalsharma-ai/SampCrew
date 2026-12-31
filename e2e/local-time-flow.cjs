/**
 * Times follow the viewer's device (31 December 2026, Kunal: "All registered user/employee get time in GMT form into
 * dashboard recent login view. It should present local time as device."), in the Web Portal against the demo
 * workspace. The same person signs in from two browsers set to different time zones, India and New York:
 *   - Activity log: "Signed in <time>" is the sign-in instant written in that browser's zone, not the workspace's or UTC.
 *   - Home: the dashboard clock names the browser's zone.
 *   pnpm e2e:local-time
 */
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const squash = (s) => s.replace(/[\s\u202f\u00a0]+/g, ' ').trim();
/** The text <LocalTime preset="dateTimeMedium"> writes for an instant in a zone. */
const medium = (iso, timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

async function signIn(p) {
  for (let attempt = 1; ; attempt++) {
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', 'hr.admin@demo.crew.local');
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]);
    if (r === 'in') return;
    if (attempt >= 4) throw new Error('sign-in stayed rate limited');
    await p.waitForTimeout(20000);
  }
}

(async () => {
  const b = await chromium.launch();
  const errs = [];
  try {
    for (const timeZone of ['Asia/Kolkata', 'America/New_York']) {
      const p = await (await b.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: timeZone, locale: 'en-IN' })).newPage();
      p.on('pageerror', (e) => errs.push(`${timeZone}: ${e.message}`));
      await signIn(p);

      // Home: the dashboard clock says which zone it shows, and it is the device's.
      const zone = p.getByTestId('home-clock-zone');
      if (await zone.count()) {
        await p.waitForFunction((want) => document.querySelector('[data-testid=home-clock-zone]')?.textContent === want, timeZone.replaceAll('_', ' '), { timeout: 10000 });
        ok(`${timeZone}: Home clock shows the device's zone`);
      }

      // Activity log: the latest sign-in in the device's zone.
      await p.goto(BASE + '/activity');
      const signedIn = p.getByTestId('activity-signed-in').first();
      await signedIn.waitFor();
      await p.waitForFunction((want) => document.querySelector('[data-testid=activity-signed-in]')?.getAttribute('data-time-zone') === want, timeZone, { timeout: 10000 });
      const iso = await signedIn.getAttribute('datetime');
      const shown = squash(await signedIn.innerText());
      expect(shown === squash(medium(iso, timeZone)), `${timeZone}: sign-in shows "${shown}", expected "${medium(iso, timeZone)}" for ${iso}`);
      if (medium(iso, timeZone) !== medium(iso, 'UTC')) expect(shown !== squash(medium(iso, 'UTC')), `${timeZone}: sign-in time is still in GMT`);
      expect(Math.abs(Date.now() - Date.parse(iso)) < 10 * 60_000, `${timeZone}: the first sign-in listed is not the one just made (${iso})`);
      ok(`${timeZone}: Activity log shows the sign-in at ${shown} (device time), not GMT`);
      await p.context().close();
    }
    const real = errs.filter((e) => !/ResizeObserver/.test(e));
    expect(real.length === 0, `page errors: ${real.join(' | ')}`);
    ok('no page errors (no hydration mismatch)');
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
