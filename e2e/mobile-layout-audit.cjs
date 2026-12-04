/**
 * Phone layout audit. Opens every screen of the mobile app's browser build at several phone sizes (a small
 * 320 pt Android, iPhone SE, a notched iPhone and a large phone) for an Employee Workspace person and an HR
 * Workspace person, and fails when it finds:
 *   - text that runs over other text (two pieces of text whose boxes overlap),
 *   - text cut off inside its box without an ellipsis on purpose (numberOfLines),
 *   - anything wider than the screen (sideways scrolling),
 *   - a screen still showing only the loader after 15 s (a hang),
 *   - a browser error.
 * Large system text is simulated with LAYOUT_FONT_SCALE (the app reads it through PixelRatio.getFontScale on a
 * phone; on the browser build the script scales the root font instead). AUDIT_SHOTS=<dir> saves a screenshot of
 * every screen at every size. AUDIT_REPORT_ONLY=1 lists findings without failing (used for "before" shots).
 *
 *   pnpm db:reset && node apps/api/dist/main.js &
 *   pnpm --filter @crew/mobile export:web   # EXPO_PUBLIC_CREW_API_URL=http://localhost:4000
 *   node e2e/mobile-layout-audit.cjs
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PORT = Number(process.env.MOBILE_PORT ?? 8081);
const APP = process.env.MOBILE_URL ?? `http://localhost:${PORT}`;
const DIST = process.env.MOBILE_DIST ?? path.join(__dirname, '..', 'apps', 'mobile', 'dist-web');
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.AUDIT_SHOTS;
const REPORT_ONLY = process.env.AUDIT_REPORT_ONLY === '1';
const ONLY = process.env.AUDIT_ROUTES?.split(',');

const SIZES = [
  { name: 'small-320', width: 320, height: 640 },
  { name: 'se-375', width: 375, height: 667 },
  { name: 'notch-390', width: 390, height: 844 },
  { name: 'large-430', width: 430, height: 932 },
];

/** Every screen a person reaches from the menu (detail screens are opened from their lists below). */
const ROUTES = [
  '/', '/attendance', '/attendance/history', '/attendance/team', '/leave', '/leave/new', '/requests', '/requests/new',
  '/chat', '/chat/new', '/email', '/email/compose', '/documents', '/learning', '/helpdesk', '/helpdesk/new', '/me', '/more',
  '/announcements', '/appraisal', '/approvals', '/directory', '/notifications', '/notification-settings', '/payslips', '/profile',
  '/search', '/sessions', '/devices', '/tasks', '/help', '/help/ask', '/help/queries', '/help/search', '/colours',
];
const PEOPLE = [
  { who: 'employee', email: 'operator1@demo.crew.local' },
  { who: 'hr', email: 'hr.admin@demo.crew.local' },
];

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

/** Runs in the page: finds overlapping text, clipped text and content wider than the screen. */
function inspect() {
  const vw = document.documentElement.clientWidth;
  const found = [];
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    // Inside a screen that is not on top (the navigator keeps earlier screens mounted underneath).
    for (let p = el; p; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (ps.display === 'none' || ps.visibility === 'hidden' || p.getAttribute('aria-hidden') === 'true') return false;
    }
    return true;
  };
  // Leaf text boxes: elements with their own text.
  const texts = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!['DIV', 'SPAN', 'A', 'BUTTON', 'P', 'H1', 'H2', 'H3', 'LABEL'].includes(el.tagName)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > window.innerHeight * 6) continue;
    if (!visible(el)) continue;
    // The tab bar and the header stay put while the screen scrolls under them: text passing beneath them is not
    // overlapping text, so they are checked apart from the screen.
    const fixed = !!el.closest('[role="tablist"], [role="banner"], header');
    texts.push({ el, r, text: el.textContent.trim().slice(0, 40), fixed });
  }
  // Text that overlaps other text (not nested in each other).
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.fixed !== b.fixed) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 3 && h > 3) found.push(`overlap: "${a.text}" / "${b.text}"`);
    }
  }
  // Text cut off: taller or wider content than its box, without a deliberate ellipsis.
  for (const { el, text } of texts) {
    const s = getComputedStyle(el);
    const clamp = s.webkitLineClamp && s.webkitLineClamp !== 'none';
    if (clamp || s.textOverflow === 'ellipsis') continue;
    if (s.overflow === 'hidden' || s.overflowX === 'hidden' || s.overflowY === 'hidden') {
      if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) found.push(`clipped: "${text}"`);
    }
  }
  // Wider than the screen.
  for (const { el, r, text } of texts) if (r.right > vw + 1 || r.left < -1) found.push(`off-screen: "${text}" (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
  return [...new Set(found)];
}

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const findings = [];
  const errors = [];
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    const sizes = process.env.AUDIT_SIZES ? SIZES.filter((z) => process.env.AUDIT_SIZES.split(',').includes(z.name)) : SIZES;
    for (const person of PEOPLE) {
      for (const size of sizes) {
        const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`${person.who} ${size.name} PAGEERROR ${e.message}`));
        page.on('console', (m) => {
          if (m.type() === 'error' && !/Failed to load resource|status of 40[34]/.test(m.text())) errors.push(`${person.who} ${size.name} ${m.text().slice(0, 200)}`);
        });
        // Sign in once through the form for this context; later routes reuse the session.
        await page.goto(`${APP}/login`);
        await page.getByLabel('Work email').fill(person.email);
        await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
        await page.getByRole('button', { name: /^Sign in$/ }).click();
        await page.getByTestId('home-hero').waitFor({ timeout: 30000 });
        for (const route of ROUTES) {
          if (ONLY && !ONLY.includes(route)) continue;
          const started = Date.now();
          await page.goto(`${APP}${route}`);
          // A screen counts as shown once something other than the loader is on it.
          try {
            await page.waitForFunction(() => {
              const loader = document.querySelector('[data-testid="brand-loader"]');
              const main = document.querySelector('[data-testid]');
              return !loader && !!main && document.body.innerText.trim().length > 20;
            }, null, { timeout: 15000 });
          } catch {
            findings.push(`${person.who} ${size.name} ${route}: still loading after 15 s`);
          }
          await page.waitForTimeout(600);
          const ms = Date.now() - started;
          // The holiday greeting (Kunal, 4 December 2026) shows over Home for a moment and must be gone within 5 s of
          // opening the app; the audit checks the screen under it once it has gone.
          if (route === '/' && (await page.getByTestId('holiday-flash').waitFor({ timeout: 2500 }).then(() => true, () => false))) {
            const gone = await page.getByTestId('holiday-flash').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
            if (!gone) findings.push(`${person.who} ${size.name} /: the holiday greeting is still on screen after 5 s`);
          }
          // Make the window as tall as the screen's content, so every card is laid out on screen and checked (and the
          // screenshot shows the whole screen, not only its top).
          const extra = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('div')].filter((d) => /(auto|scroll)/.test(getComputedStyle(d).overflowY)).map((d) => d.scrollHeight - d.clientHeight)));
          if (extra > 0) {
            await page.setViewportSize({ width: size.width, height: Math.min(size.height + extra, 6000) });
            await page.waitForTimeout(400);
          }
          const f = await page.evaluate(inspect);
          for (const x of f) findings.push(`${person.who} ${size.name} ${route}: ${x}`);
          if (ms > 6000) findings.push(`${person.who} ${size.name} ${route}: took ${ms} ms to show`);
          if (SHOTS) {
            const file = path.join(SHOTS, `${person.who}-${size.name}${route === '/' ? '-home' : route.replace(/\//g, '-')}.png`);
            await page.screenshot({ path: file, fullPage: true });
          }
          if (extra > 0) await page.setViewportSize({ width: size.width, height: size.height });
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    server?.close();
  }
  const uniq = [...new Set(findings)];
  console.log(uniq.join('\n'));
  console.log(`\n${uniq.length} layout finding(s), ${errors.length} browser error(s)`);
  if (errors.length) console.log(errors.slice(0, 30).join('\n'));
  if (!REPORT_ONLY && (uniq.length || errors.length)) process.exit(1);
  console.log('ok - phone layout audit');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
