/**
 * The public SampCrew website, the one sign-in address and the website's SEO settings, end to end on a demo workspace.
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/website-flow.cjs          (SHOTS=/some/folder also saves screenshots there)
 *
 * 1. "/" is the website for visitors; every page in the sitemap answers 200 with its own title, description, canonical
 *    address, one h1 and structured data; robots.txt points at the sitemap; workspace pages are marked noindex.
 * 2. One sign-in address (Kunal, 2 January 2027): Super, HR and Employee Workspace accounts all sign in at /login and
 *    each lands in their own workspace; old per-level sign-in addresses redirect to /login.
 * 3. The contact form stores an enquiry, which the SampCrew team sees and updates through the Console API.
 * 4. Console > Website & SEO: a page title and a redirect set there reach the live website without a code change.
 * 5. No page runs wider than the screen from 320 to 1440 px, the header's links never overlap, and no browser errors.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
const ADMIN_EMAIL = process.env.CREW_BOOTSTRAP_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.CREW_BOOTSTRAP_ADMIN_PASSWORD;
const SHOTS = process.env.SHOTS;
if (!PASSWORD || !ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD and CREW_BOOTSTRAP_ADMIN_EMAIL/_PASSWORD (source .env)');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const ok = (m) => console.log(`ok - ${m}`);
const expect = (cond, m) => { if (!cond) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/Failed to load resource.*(401|403|404)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, opts = {}) => {
  if (!SHOTS) return;
  await p.waitForTimeout(opts.wait ?? 400);
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: opts.full ?? false });
};
async function api(token, method, p, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 429 && attempt < 5) { await new Promise((r) => setTimeout(r, 15000)); continue; }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
}
const must = async (token, method, p, body) => {
  const r = await api(token, method, p, body);
  if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};
const page = (url, init = {}) => fetch(url.startsWith('http') ? url : BASE + url, { redirect: 'manual', ...init });
const pick = (html, re) => (html.match(re) ?? [])[1];
const decode = (s) => s?.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const until = async (fn, what, ms = 80000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
};

(async () => {
  // 1. The website and its SEO basics, for every page in the sitemap.
  const home = await page('/');
  expect(home.status === 200, `a visitor at / should get the website, got ${home.status} ${home.headers.get('location') ?? ''}`);
  const homeHtml = await home.text();
  expect(!/noindex/.test(home.headers.get('x-robots-tag') ?? ''), 'the home page must be indexable');
  expect(/"@type":"Organization"/.test(homeHtml) && /"@type":"WebSite"/.test(homeHtml), 'the home page carries Organization and WebSite structured data');
  const moved = await page('/website');
  expect(moved.status === 308 && new URL(moved.headers.get('location'), BASE).pathname === '/', '/website is not a second address for the home page');

  const sitemap = await (await page('/sitemap.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(urls.length >= 30, `the sitemap should list every website page, found ${urls.length}`);
  expect(/<image:loc>/.test(sitemap), 'the sitemap lists the pages’ screenshots for image search');
  const robots = await (await page('/robots.txt')).text();
  expect(/Sitemap: .*\/sitemap\.xml/.test(robots) && /Disallow: \/employees/.test(robots), `robots.txt points at the sitemap and keeps crawlers out of workspaces:\n${robots}`);

  const titles = new Map();
  const descriptions = new Map();
  for (const loc of urls) {
    const u = new URL(loc);
    const res = await page(u.pathname);
    expect(res.status === 200, `${u.pathname} -> ${res.status}`);
    const html = await res.text();
    const title = decode(pick(html, /<title>([^<]*)<\/title>/));
    const desc = decode(pick(html, /<meta name="description" content="([^"]*)"/));
    const canonical = pick(html, /<link rel="canonical" href="([^"]*)"/);
    expect(title && title.length <= 70, `${u.pathname}: title "${title}"`);
    expect(desc && desc.length >= 50 && desc.length <= 200, `${u.pathname}: description of ${desc?.length} characters`);
    expect(canonical && new URL(canonical).pathname === u.pathname, `${u.pathname}: canonical ${canonical}`);
    expect((html.match(/<h1[\s>]/g) ?? []).length === 1, `${u.pathname}: exactly one h1`);
    expect(/application\/ld\+json/.test(html), `${u.pathname}: structured data`);
    expect(/<meta property="og:title"/.test(html) && /<meta name="twitter:card"/.test(html), `${u.pathname}: social cards`);
    expect(/hrefLang="en"|hreflang="en"/i.test(html), `${u.pathname}: hreflang`);
    expect(!titles.has(title), `${u.pathname} has the same title as ${titles.get(title)}`);
    expect(!descriptions.has(desc), `${u.pathname} has the same description as ${descriptions.get(desc)}`);
    titles.set(title, u.pathname);
    descriptions.set(desc, u.pathname);
  }
  for (const p of ['/employees', '/leave', '/settings']) {
    const r = await page(p);
    expect(/noindex/.test(r.headers.get('x-robots-tag') ?? ''), `${p} should be noindex, got ${r.headers.get('x-robots-tag')}`);
  }
  const login = await page('/login');
  expect(login.status === 200 && !/noindex/.test(login.headers.get('x-robots-tag') ?? ''), 'the sign-in page answers and can be found');
  ok(`${urls.length} website pages: 200, unique titles and descriptions, canonical, one h1, structured data, social cards; workspaces noindex`);

  // 2. One sign-in address.
  for (const old of ['/hr-login', '/employee-login', '/super-login', '/manager/login', '/workforce-login', '/login?space=hr']) {
    const r = await page(old);
    const to = r.headers.get('location') ? new URL(r.headers.get('location'), BASE) : null;
    expect(r.status === 308 && to?.pathname === '/login' && !to.searchParams.has('space'), `${old} should redirect to /login, got ${r.status} ${to}`);
  }
  const b = await chromium.launch();
  try {
    const accounts = [
      ['owner@demo.crew.local', 'organization-home', 'Super Workspace'],
      ['hr.admin@demo.crew.local', 'workforce-home', 'HR Workspace'],
      ['operator1@demo.crew.local', 'employee-home', 'Employee Workspace'],
    ];
    for (const [email, home, level] of accounts) {
      const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
      const p = await ctx.newPage();
      watch(p, email);
      await p.goto(`${BASE}/login`);
      expect((await p.getByTestId('welcome-choice').count()) === 0, 'no level chips on the sign-in page');
      expect((await p.getByTestId('welcome-level').innerText()).toLowerCase() === 'sampcrew workspace', 'the sign-in page names no level');
      await p.fill('input[name=email]', email);
      await p.fill('input[name=password]', PASSWORD);
      await p.click('button[type=submit]');
      await p.waitForURL((u) => u.pathname === '/' || u.pathname === '/my-day', { timeout: 30000 });
      await p.getByTestId('welcome-intro').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
      await p.getByTestId(home).waitFor({ timeout: 30000 });
      // Signed in, "/" is the workspace, not the website.
      expect((await p.locator('.sx').count()) === 0, `${email}: signed in, / should be the workspace`);
      await ctx.close();
      ok(`${email} signed in at /login and landed in the ${level}`);
    }

    // 3. The contact form stores an enquiry for the SampCrew team.
    const run = Date.now().toString(36);
    const email = `website-${run}@example.com`;
    const v = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const vp = await v.newPage();
    watch(vp, 'visitor');
    await vp.goto(`${BASE}/contact?utm_source=e2e&utm_medium=test&utm_campaign=website-${run}`);
    await vp.fill('input[name=name]', 'Asha Rao');
    await vp.fill('input[name=email]', email);
    await vp.fill('input[name=company]', `Example ${run}`);
    await vp.selectOption('select[name=companySize]', '51-200');
    await vp.fill('textarea[name=message]', 'We would like a demo for 120 people.');
    await vp.click('button[type=submit]');
    await vp.locator('.sx-form [role=alert]').waitFor();
    expect(!(await vp.getByTestId('enquiry-sent').count()), 'the form needs consent before it sends');
    await vp.check('input[name=consent]');
    await vp.click('button[type=submit]');
    await vp.getByTestId('enquiry-sent').waitFor({ timeout: 20000 });
    await shot(vp, 'contact-sent');

    const login = await must(null, 'POST', '/platform/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect(login.status === 'ok', `console admin signs in (${login.status})`);
    const staff = login.accessToken;
    const list = await must(staff, 'GET', `/platform/website/enquiries?q=${encodeURIComponent(email)}`);
    const enq = list.items.find((e) => e.email === email);
    expect(enq && enq.status === 'new' && enq.companySize === '51-200' && enq.utm.campaign === `website-${run}` && enq.page.startsWith('/contact'), `the enquiry is stored with its campaign tags: ${JSON.stringify(enq)}`);
    const upd = await must(staff, 'PATCH', `/platform/website/enquiries/${enq.id}`, { status: 'contacted', note: 'Called back' });
    expect(upd.status === 'contacted', 'the SampCrew team can update an enquiry');
    const bot = await api(null, 'POST', '/public/website/enquiries', { name: 'Bot', email: `bot-${run}@example.com`, company: 'Bots', consent: true, website: 'http://spam' });
    expect(bot.status === 400 || bot.status === 422, `a filled bot trap is refused (${bot.status})`);
    ok('the contact form needs consent, stores the enquiry with page and campaign tags, and the Console can update it');

    // 4. Console > Website & SEO reaches the live website.
    const before = await must(staff, 'GET', '/platform/website');
    const title = `SampCrew features ${run}`;
    await must(staff, 'PUT', '/platform/website', {
      seo: { ...before.seo, pages: { ...before.seo.pages, features: { title, description: `Every SampCrew feature on one page, set from the Console in run ${run}.` } } },
      redirects: [...before.redirects, { from: `/old-${run}`, to: '/features', permanent: true }],
    });
    const other = await must(staff, 'GET', '/platform/website');
    expect(JSON.stringify(other.analytics) === JSON.stringify(before.analytics), 'saving two sections leaves the others as they were');
    const bad = await api(staff, 'PUT', '/platform/website', { redirects: [{ from: '/login', to: '/features' }] });
    expect(bad.status === 400 || bad.status === 422, `the sign-in page cannot be redirected (${bad.status})`);
    await until(async () => decode(pick(await (await page('/features')).text(), /<title>([^<]*)<\/title>/))?.startsWith(title), 'the new features title');
    await until(async () => { const r = await page(`/old-${run}`); return r.status === 301 && new URL(r.headers.get('location'), BASE).pathname === '/features'; }, 'the new redirect');
    await must(staff, 'PUT', '/platform/website', { seo: before.seo, redirects: before.redirects });
    ok('a page title and a redirect set in Console > Website & SEO reach the live website');

    // 5. Every screen size: nothing wider than the screen, header links never overlap.
    const paths = ['/', '/platform', '/features', '/features/payroll-compensation', '/ecosystem', '/why-sampcrew', '/resources', '/contact', '/faq'];
    for (const width of [320, 390, 768, 1024, 1440]) {
      const ctx = await b.newContext({ viewport: { width, height: width < 800 ? 844 : 900 }, isMobile: width < 800, hasTouch: width < 800 });
      const p = await ctx.newPage();
      watch(p, `w${width}`);
      for (const pth of paths) {
        await p.goto(BASE + pth);
        await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); });
        const r = await p.evaluate(() => {
          const wide = [...document.querySelectorAll('.sx *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[data-scroll-x]'); }).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`);
          const links = [...document.querySelectorAll('.sx-header a, .sx-header button')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && getComputedStyle(e).visibility !== 'hidden'; }).map((e) => e.getBoundingClientRect());
          const hit = links.some((a, i) => links.slice(i + 1).some((z) => a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1));
          return { scroll: document.documentElement.scrollWidth, wide, hit };
        });
        expect(r.scroll <= width, `${pth} at ${width}px is ${r.scroll}px wide (${r.wide.join(', ')})`);
        expect(!r.hit, `${pth} at ${width}px: header links overlap`);
      }
      await shot(p, `home-${width}`, { wait: 600 });
      await ctx.close();
    }
    ok(`${paths.length} pages at 320, 390, 768, 1024 and 1440 px: nothing wider than the screen, no overlapping header links`);

    // Reduced motion: the site stands still.
    const still = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const sp = await still.newPage();
    await sp.goto(BASE + '/');
    const moving = await sp.evaluate(() => [...document.querySelectorAll('.sx *')].filter((e) => { const s = getComputedStyle(e); return s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.02 && s.animationIterationCount === 'infinite'; }).length);
    expect(moving === 0, `with reduced motion nothing should loop, ${moving} elements still do`);
    await still.close();
    ok('with reduced motion nothing on the website loops');

    expect(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    console.log('website flow: OK');
  } finally {
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
