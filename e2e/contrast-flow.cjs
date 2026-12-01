/**
 * Text contrast check across every level and theme (1 December 2026, Kunal: "in light mode several texts are not
 * visible"). axe-core's colour-contrast rule (WCAG 2.1 AA: 4.5:1 for body text, 3:1 for large text) runs on the
 * pages of each level, signed in as the person who uses them, in each theme the Web Portal offers:
 *
 *   light       appearance pinned to Light while the computer itself is dark (catches colours that follow the
 *               computer's setting instead of the chosen theme)
 *   dark        pinned to Dark while the computer is light
 *   classic     the flat Classic style in Light
 *   multicolor  the Multicolor theme from the Employee Workspace header
 *
 * on a desktop and a phone-width screen. The Super Admin Console keeps its theme on the browser, so it is checked
 * with the computer in light and in dark, and with Multicolor chosen in its header.
 *
 *   pnpm db:reset; start the API (4000), web (3000) and console (3001)
 *   pnpm e2e:contrast                         # the main pages of each level (CI)
 *   CONTRAST_CRAWL=1 pnpm e2e:contrast        # every page in each person's menu (a full audit, slow)
 *   SHOTS=dir pnpm e2e:contrast               # also saves a screenshot of each page in each theme
 *   CONTRAST_PAGES=/team-status,/settings/requests  # only these pages (with or without the crawl)
 *   node e2e/contrast-flow.cjs --report file  # writes the findings as a Markdown table
 *
 * Fails on any text below the WCAG AA ratio. Gradients and pictures behind text cannot be measured by axe and are
 * covered by the theme builder's unit tests (packages/contracts/src/experience.spec.ts) instead.
 */
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const API = process.env.CREW_API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD');
const CRAWL = process.env.CONTRAST_CRAWL === '1';
const SHOTS = process.env.SHOTS;
const REPORT = process.argv.includes('--report') ? process.argv[process.argv.indexOf('--report') + 1] : undefined;
const ONLY = process.env.CONTRAST_ONLY?.split(',');
const PAGES = process.env.CONTRAST_PAGES?.split(',');
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

/** The people whose pages are checked, one per level, with the pages checked when not crawling the menu. */
const PEOPLE = [
  { level: 'Super Workspace', email: 'owner@demo.crew.local', pages: ['/', '/employees', '/workspaces', '/settings', '/leave', '/attendance', '/approvals', '/requests'] },
  { level: 'HR Workspace', email: 'hr.admin@demo.crew.local', pages: ['/', '/employees', '/leave', '/attendance', '/approvals', '/recruitment', '/settings/appearance', '/imports'] },
  { level: 'Employee Workspace', email: 'operator2@demo.crew.local', pages: ['/', '/my-day', '/leave', '/attendance', '/requests', '/team-status', '/holidays', '/payslips', '/profile'] },
];
const VARIANTS = [
  { key: 'light', os: 'dark', appearance: { mode: 'light', style: 'neon', preset: 'workspace', backdrop: 'aurora' } },
  { key: 'dark', os: 'light', appearance: { mode: 'dark', style: 'neon', preset: 'workspace', backdrop: 'aurora' } },
  { key: 'classic', os: 'dark', appearance: { mode: 'light', style: 'classic', preset: 'workspace', backdrop: 'aurora' } },
  { key: 'multicolor', os: 'dark', appearance: { mode: 'light', style: 'neon', preset: 'multicolor', backdrop: 'gradient' } },
].filter((v) => !process.env.CONTRAST_VARIANTS || process.env.CONTRAST_VARIANTS.split(',').includes(v.key));
/**
 * The notice Kunal reported (Employees page, "Import employees is not switched on for your HR Workspace") shows only
 * to an HR Workspace admin whose HR Workspace has no Data import, so the flow makes one: an HR Workspace run by the QA
 * lead without that module. It is archived again at the end.
 */
const NO_IMPORT = { level: 'HR Workspace without Data import', email: 'qa.lead@demo.crew.local', pages: ['/employees'], expect: { '/employees': 'import-employees-off' } };
const WIDTHS = [{ key: 'desktop', viewport: { width: 1360, height: 900 } }, { key: 'phone', viewport: { width: 390, height: 844 } }];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function apiToken(email) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
    if (res.status === 429 && attempt < 6) { await sleep(20000); continue; }
    const j = await res.json();
    if (j.status !== 'ok') throw new Error(`${email} needs ${j.status ?? res.status} to sign in through the API; run on a fresh database`);
    return j.accessToken;
  }
}
/** Calls the API as a person (by email); signs in again when the short-lived access token has expired. */
const tokens = new Map();
async function api(email, method, p, body) {
  if (!tokens.has(email)) tokens.set(email, await apiToken(email));
  const send = () => fetch(`${API}/api/v1${p}`, { method, headers: { authorization: `Bearer ${tokens.get(email)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let res = await send();
  if (res.status === 401) {
    tokens.set(email, await apiToken(email));
    res = await send();
  }
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${await res.text()}`);
  return res.json().catch(() => null);
}

async function signIn(ctx, email) {
  const p = await ctx.newPage();
  for (let attempt = 1; ; attempt++) {
    await p.goto(`${WEB}/login`);
    await p.fill('input[name=email]', email);
    await p.fill('input[name=password]', PASSWORD);
    await p.click('button[type=submit]');
    const r = await Promise.race([
      p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).then(() => 'in'),
      p.locator('text=Too many requests').waitFor({ timeout: 15000 }).then(() => 'limited'),
    ]).catch(() => 'stuck');
    if (r === 'in') return p;
    if (attempt >= 5) throw new Error(`sign-in for ${email} did not finish (${r})`);
    await sleep(20000);
  }
}

/**
 * Runs axe's colour-contrast rule and returns one entry per failing element, with its text and colours. axe cannot
 * measure text over gradients, pictures or translucent layers (most of the neon design) and reports those as
 * "incomplete"; for them the check hides all text, takes a screenshot and measures the text colour against the real
 * pixels behind each line of text (the darkest or lightest tenth, so a gradient must work where it is worst).
 */
async function check(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  // Let entrance animations finish: a fading card is not yet its real colour.
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.waitForTimeout(250);
  await page.addScriptTag({ content: AXE });
  const { violations, unsure } = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] }, resultTypes: ['violations', 'incomplete'] });
    const textOf = (el) => (el?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 70);
    // Text inside a picture (role="img", e.g. the email signature preview, drawn in the company's own colours) is
    // part of that picture, as are elements marked data-contrast-exempt.
    // WCAG also exempts controls that are switched off (disabled) and purely decorative text (aria-hidden).
    const exempt = (el) => Boolean(el?.closest('[role="img"], [data-contrast-exempt], [aria-hidden="true"], :disabled, [aria-disabled="true"]'));
    const violations = r.violations.flatMap((v) => v.nodes.filter((n) => !exempt(document.querySelector(n.target[0]))).map((n) => {
      const d = n.any[0]?.data ?? {};
      return { target: n.target.join(' '), text: textOf(document.querySelector(n.target[0])), fg: d.fgColor, bg: d.bgColor, ratio: d.contrastRatio, needed: d.expectedContrastRatio };
    }));
    // Computed colours can be oklch() (Tailwind 4); a 1-pixel canvas turns any CSS colour into sRGB and alpha.
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgba = (css) => {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#000';
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
    };
    const unsure = [];
    for (const v of r.incomplete) {
      for (const n of v.nodes) {
        if (n.target.length !== 1) continue;
        const el = document.querySelector(n.target[0]);
        if (!el || exempt(el)) continue;
        // Floating parts are hidden while measuring (below), so text inside them cannot be measured this way.
        let floating = false;
        for (let q = el; q && q !== document.body; q = q.parentElement) if (getComputedStyle(q).position === 'fixed' && !q.classList.contains('crew-ambient')) { floating = true; break; }
        if (floating) continue;
        const cs = getComputedStyle(el);
        // SVG text is painted with fill, not color.
        const paint = el instanceof SVGElement ? cs.fill : cs.color;
        if (cs.visibility !== 'visible' || Number(cs.opacity) < 0.1) continue;
        // The part of the page a scrolling or clipping parent (the menu, a table) actually shows for this element.
        let clip = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const ps = getComputedStyle(p);
          if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
          const pr = p.getBoundingClientRect();
          clip = { l: Math.max(clip.l, pr.left), t: Math.max(clip.t, pr.top), r: Math.min(clip.r, pr.right), b: Math.min(clip.b, pr.bottom) };
        }
        // The boxes of the element's own lines of text, in page coordinates, cut to what is visible.
        const rects = [];
        for (const t of el.childNodes) {
          if (t.nodeType !== 3 || !t.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const b of range.getClientRects()) {
            const l = Math.max(b.left, clip.l), tp = Math.max(b.top, clip.t), r = Math.min(b.right, clip.r), bt = Math.min(b.bottom, clip.b);
            if (r - l >= 2 && bt - tp >= 4) rects.push({ x: l + scrollX, y: tp + scrollY, w: r - l, h: bt - tp });
          }
        }
        if (!rects.length) continue;
        const size = parseFloat(cs.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        unsure.push({ target: n.target[0], text: textOf(el), color: rgba(paint), rects, needed: large ? 3 : 4.5 });
      }
    }
    return { violations, unsure };
  });
  if (!unsure.length) return violations;
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.id = 'contrast-hide-text';
    st.textContent = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}text,tspan{fill:transparent!important;stroke:transparent!important}';
    document.head.append(st);
    // Floating parts (the corner chat button, toasts) sit over whatever is beneath them at that moment; in a full-page
    // picture they would land on unrelated text, so they are hidden while measuring. The fixed backdrop stays.
    for (const el of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || el.classList.contains('crew-ambient')) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height < innerWidth * innerHeight * 0.5) { el.dataset.contrastHidden = el.style.visibility || ' '; el.style.visibility = 'hidden'; }
    }
  });
  const png = await page.screenshot({ fullPage: true });
  await page.evaluate(() => {
    document.getElementById('contrast-hide-text')?.remove();
    for (const el of document.querySelectorAll('[data-contrast-hidden]')) { el.style.visibility = el.dataset.contrastHidden.trim(); delete el.dataset.contrastHidden; }
  });
  const measured = await page.evaluate(async ({ data, unsure }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const k = window.devicePixelRatio || 1;
    const lin = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const out = [];
    for (const u of unsure) {
      const m = u.color.match(/[\d.]+/g)?.map(Number);
      if (!m || m.length < 3) continue;
      const alpha = m.length > 3 ? m[3] : 1;
      if (alpha < 0.05) continue; // gradient-filled text (transparent colour) is drawn by its background
      const samples = [];
      for (const r of u.rects) {
        const x0 = Math.max(0, Math.floor(r.x * k)), y0 = Math.max(0, Math.floor(r.y * k));
        const w = Math.min(c.width - x0, Math.ceil(r.w * k)), h = Math.min(c.height - y0, Math.ceil(r.h * k));
        if (w < 1 || h < 1) continue;
        const px = ctx.getImageData(x0, y0, w, h).data;
        const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 300)));
        for (let yy = 0; yy < h; yy += step) for (let xx = 0; xx < w; xx += step) {
          const i = (yy * w + xx) * 4;
          samples.push([px[i], px[i + 1], px[i + 2]]);
        }
      }
      if (!samples.length) continue;
      const scored = samples.map((bg) => {
        const fg = [0, 1, 2].map((j) => m[j] * alpha + bg[j] * (1 - alpha));
        return { bg, fg, r: ratio(fg, bg) };
      }).sort((a, b) => a.r - b.r);
      const worst = scored[Math.floor(scored.length * 0.1)];
      if (worst.r < u.needed - 0.05) out.push({ target: u.target, text: u.text, fg: hex(worst.fg), bg: hex(worst.bg), ratio: Math.round(worst.r * 100) / 100, needed: `${u.needed}:1`, measured: 'pixels' });
    }
    return out;
  }, { data: png.toString('base64'), unsure });
  return [...violations, ...measured];
}

async function shot(page, name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name.replace(/[^a-z0-9-]+/gi, '_')}.png`), fullPage: true }).catch(() => {});
}

/** Every page in the person's menu (crawl mode): links in the sidebar, without downloads or sign-out. */
async function menuPages(page) {
  await page.goto(`${WEB}/`);
  const hrefs = await page.$$eval('aside a[href^="/"], nav a[href^="/"]', (as) => as.map((a) => a.getAttribute('href')));
  return [...new Set(['/', ...hrefs.map((h) => h.split('#')[0]).filter((h) => h && !/export|logout|sign-out|download|files\//.test(h))])];
}

async function noImportWorkspace() {
  const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
  const mongo = new MongoClient(process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0');
  await mongo.connect();
  try {
    const user = await mongo.db().collection('users').findOne({ email: NO_IMPORT.email });
    const membership = await mongo.db().collection('memberships').findOne({ user_id: user._id });
    const owner = 'owner@demo.crew.local';
    const stamp = Date.now().toString(36).slice(-5).toUpperCase();
    const w = await api(owner, 'POST', '/hr-workspaces', { name: `Contrast check ${stamp}`, code: `CC${stamp}`, kind: 'department', features: ['attendance_basic', 'leave'], adminMembershipIds: [membership._id] });
    return async () => api(owner, 'POST', `/hr-workspaces/${w.id}/status`, { status: 'archived', reason: 'Contrast check finished' }).catch(() => undefined);
  } finally {
    await mongo.close();
  }
}

(async () => {
  const b = await chromium.launch();
  const found = [];
  const missing = [];
  let views = 0;
  const people = [...PEOPLE];
  let cleanUp = null;
  if (!ONLY || ONLY.some((o) => NO_IMPORT.email.startsWith(o))) {
    cleanUp = await noImportWorkspace();
    people.push(NO_IMPORT);
  }
  try {
    for (const person of people) {
      if (ONLY && !ONLY.some((o) => person.email.startsWith(o))) continue;
      const token = person.email;
      const original = (await api(token, 'GET', '/me/preferences')).appearance;
      try {
        for (const width of WIDTHS) {
          const ctx = await b.newContext({ viewport: width.viewport, isMobile: width.key === 'phone', hasTouch: width.key === 'phone', colorScheme: 'light' });
          let page = await signIn(ctx, person.email);
          const pages = (CRAWL && !person.expect ? await menuPages(page) : person.pages).filter((x) => !PAGES || PAGES.includes(x));
          for (const variant of VARIANTS) {
            await api(token, 'PUT', '/me/preferences/appearance', variant.appearance);
            if (page.isClosed() || !(await page.emulateMedia({ colorScheme: variant.os }).then(() => true, () => false))) {
              page = await ctx.newPage();
              await page.emulateMedia({ colorScheme: variant.os });
            }
            for (const p of pages) {
              const label = `${person.level} ${p} (${variant.key}, ${width.key})`;
              try {
                const res = await page.goto(`${WEB}${p}`).catch(() => null);
                if (!res || res.status() >= 400) continue;
                // The shell applies the saved appearance once it loads; wait until <html> shows it.
                await page.waitForFunction((a) => document.documentElement.getAttribute('data-style') === a.style && document.documentElement.getAttribute('data-preset') === a.preset, variant.appearance, { timeout: 10000 }).catch(() => {});
                const testId = person.expect?.[p];
                if (testId && !(await page.getByTestId(testId).isVisible().catch(() => false))) missing.push(`${label}: ${testId} is not shown`);
                views++;
                for (const v of await check(page)) found.push({ page: label, ...v });
                await shot(page, `${person.level}-${variant.key}-${width.key}${p === '/' ? '-home' : p}`);
              } catch (e) {
                // A very long page can crash the browser tab; note it and carry on in a fresh tab.
                missing.push(`${label}: could not be checked (${String(e.message).split('\n')[0]})`);
                await page.close().catch(() => {});
                page = await ctx.newPage();
                await page.emulateMedia({ colorScheme: variant.os });
              }
            }
          }
          await ctx.close();
        }
      } finally {
        await api(token, 'PUT', '/me/preferences/appearance', original).catch(() => {});
      }
    }
    // The Super Admin Console: no per-person theme, so the computer's own setting.
    const email = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
    const password = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;
    if (email && password && (!ONLY || ONLY.includes('console'))) {
      for (const width of WIDTHS) {
        for (const os of ['light', 'dark', 'multicolor']) {
          const ctx = await b.newContext({ viewport: width.viewport, colorScheme: os === 'dark' ? 'dark' : 'light' });
          // Multicolor is the header switch's choice, kept on the browser (1 December 2026).
          if (os === 'multicolor') await ctx.addInitScript(() => { try { localStorage.setItem('crew-theme', 'multicolor'); } catch {} });
          const p = await ctx.newPage();
          if (!(await p.goto(`${CONSOLE}/login`).then(() => true, () => false))) { await ctx.close(); continue; }
          views++;
          for (const v of await check(p)) found.push({ page: `Console /login (${os}, ${width.key})`, ...v });
          await p.fill('input[name=email]', email);
          await p.fill('input[name=password]', password);
          await p.click('button[type=submit]');
          const signedIn = await p.waitForURL(`${CONSOLE}/`, { timeout: 15000 }).then(() => true, () => false);
          if (signedIn) {
            const consolePages = CRAWL ? await p.$$eval('aside a[href^="/"], nav a[href^="/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]) : ['/', '/tenants', '/plans', '/admins', '/health'];
            for (const route of consolePages) {
              if (!route || /logout|export/.test(route)) continue;
              await p.goto(`${CONSOLE}${route}`);
              views++;
              for (const v of await check(p)) found.push({ page: `Console ${route} (${os}, ${width.key})`, ...v });
              await shot(p, `Console-${os}-${width.key}${route === '/' ? '-home' : route}`);
            }
          }
          await ctx.close();
        }
      }
    }
  } finally {
    await b.close();
    await cleanUp?.();
  }

  const lines = [
    '# Text contrast check (axe-core colour-contrast, WCAG 2.1 AA)',
    '',
    `- Run at: ${new Date().toISOString()}`,
    `- Page views checked: ${views} (themes: ${VARIANTS.map((v) => v.key).join(', ')}; desktop and phone width)`,
    `- Text below the required ratio: ${found.length}`,
    '',
    ...(found.length
      ? ['| Page | Text | Colours | Ratio | Element |', '|---|---|---|---:|---|', ...found.map((v) => `| ${v.page} | ${v.text.replace(/\|/g, '/')} | ${v.fg} on ${v.bg} | ${v.ratio} (needs ${v.needed}) | \`${v.target.replace(/\|/g, '\\|').slice(0, 90)}\` |`), '']
      : ['All text on the pages checked meets WCAG AA.', '']),
    ...(missing.length ? ['Expected on the page but not shown:', ...missing.map((m) => `- ${m}`), ''] : []),
  ];
  console.log(lines.join('\n'));
  if (REPORT) writeFileSync(REPORT, `${lines.join('\n')}\n`);
  if (found.length || missing.length) process.exit(1);
  console.log('ok - text contrast meets WCAG AA in every theme checked');
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
