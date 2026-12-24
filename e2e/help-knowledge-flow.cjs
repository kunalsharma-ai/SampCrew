/**
 * Help & Support knowledge centre end to end (23 December 2026), in the real Web Portal and Console, on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API, the Web Portal (:3000) and the Console (:3001)
 *   node e2e/help-knowledge-flow.cjs    # E2E_SHOTS=<dir> also saves screenshots
 *
 * 1. Employee Workspace: the new landing page (header, eight cards, sections), the Troubleshooting Centre with its
 *    resolution legend, a "No" vote with what was missing.
 * 2. The module help button beside a page title opens that page's articles; the page's walkthrough runs (replayed
 *    with ?tour=), step by step, and is marked done under Interactive tutorials.
 * 3. A Console Admin posts a Known issue with a banner: the employee sees the banner and System status; an update
 *    marks it resolved and it moves to the resolved list.
 * 4. Company help content: the Console lets the demo company write with approval; the Super Workspace writes and
 *    submits an article; the Console approves it; the employee finds it.
 * 5. The Console sees the employee's comment under Feedback, the Analytics tab counts from the records, and the CSV
 *    export downloads.
 * 6. Version history: an article changed in the Console lists both versions.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
require('./delete-password.cjs');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const { hashPassword } = require(path.join(__dirname, '../apps/api/dist/platform/auth/crypto.js'));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:3001';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const shot = async (p, name, fullPage = false) => SHOTS && p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });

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
      p
        .locator('text=Too many requests')
        .waitFor({ timeout: 15000 })
        .then(() => 'limited'),
    ]);
    if (r === 'in') return p;
    if (attempt >= 4) throw new Error(`sign-in for ${email} stayed rate limited`);
    await p.waitForTimeout(20000);
  }
}

async function consoleSignIn(b, email, password) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  watch(p, email);
  await p.goto(`${CONSOLE}/login`);
  await p.fill('input[name=email]', email);
  await p.fill('input[name=password]', password);
  await p.click('button[type=submit]');
  await p.waitForURL(`${CONSOLE}/`);
  return p;
}

async function run(b, adminEmail, adminPassword, stamp, company) {
  let current;
  try {
    // 1. The landing page and the Troubleshooting Centre.
    const emp = (current = await signIn(b, 'operator2@demo.crew.local'));
    await emp.goto(`${BASE}/help`);
    await emp.getByTestId('help-hero').getByText('How Can We Help You Today?').waitFor();
    for (const id of ['card-getting-started', 'quick-guides', 'quick-faqs', 'card-troubleshooting', 'card-videos', 'card-whats-new', 'quick-raise', 'card-my-requests'])
      await emp.getByTestId(id).waitFor();
    for (const id of ['help-faqs', 'help-recently-updated', 'help-categories', 'help-still-need']) await emp.getByTestId(id).waitFor();
    await emp.getByTestId('help-still-need').getByText('Need More Help?').waitFor();
    await shot(emp, '01-help-landing', true);
    ok('the landing page has the header, eight cards and the sections');

    await emp.getByTestId('card-troubleshooting').click();
    await emp.waitForURL(/kind=troubleshooting/);
    await emp.getByTestId('help-search-heading').getByText('Troubleshooting Centre').waitFor();
    await emp.getByTestId('help-resolution-legend').waitFor();
    const first = emp.getByTestId('help-search-results').getByTestId('help-article-title').first();
    await first.waitFor();
    await first.click();
    await emp.waitForURL(/\/help\/articles\//);
    await emp.getByTestId('help-article').waitFor();
    await shot(emp, '02-troubleshooting-article', true);
    const articleUrl = emp.url();
    const why = `The fix did not mention the phone app ${stamp}`;
    await emp.getByTestId('help-helpful-no').click();
    await emp.getByTestId('help-feedback-comment').fill(why);
    await emp.getByTestId('help-feedback-send').click();
    await emp.getByTestId('help-feedback-thanks').waitFor();
    ok('the Troubleshooting Centre lists fixes with how sure they are; a "No" vote takes what was missing');

    // 2. Module help and the page walkthrough.
    await emp.goto(`${BASE}/leave`);
    await emp.getByTestId('module-help').click();
    await emp.getByTestId('module-help-panel').waitFor();
    await emp.getByTestId('module-help-article').or(emp.getByTestId('module-help-empty')).first().waitFor();
    assert((await emp.getByTestId('module-help-article').count()) > 0, 'module help on Leave lists no leave articles');
    await shot(emp, '03-module-help');
    await emp.keyboard.press('Escape');
    await emp.goto(`${BASE}/leave?tour=leave`);
    const tour = emp.getByTestId('walkthrough');
    await tour.waitFor({ timeout: 15000 });
    assert((await tour.getAttribute('data-key')) === 'leave', 'the Leave walkthrough did not open on Leave');
    await shot(emp, '04-walkthrough-step-1');
    for (let i = 0; i < 6 && (await emp.getByTestId('walkthrough').count()); i++) {
      await emp.getByTestId('walkthrough-next').click();
      await emp.waitForTimeout(300);
    }
    assert((await emp.getByTestId('walkthrough').count()) === 0, 'the walkthrough did not finish');
    await emp.waitForTimeout(800);
    await emp.goto(`${BASE}/help/walkthroughs`);
    await emp.getByTestId('help-walkthrough').and(emp.locator('[data-key=leave]')).getByText('Done').waitFor();
    ok('module help lists the page articles; the walkthrough runs step by step and is marked done');

    // 3. Known issue with a banner, then resolved.
    const admin = (current = await consoleSignIn(b, adminEmail, adminPassword));
    await admin.goto(`${CONSOLE}/help-content?tab=notices`);
    await admin.getByTestId('notice-new').click();
    const title = `Payslip downloads are slow ${stamp}`;
    await admin.getByTestId('notice-title').fill(title);
    await admin.getByTestId('notice-body').fill('Downloads can take a minute. Your payslips are safe; try again shortly.');
    await admin.getByTestId('notice-save').click();
    await admin.getByTestId('notice-row').filter({ hasText: title }).waitFor();
    await shot(admin, '05-console-notices');
    current = emp;
    await emp.goto(`${BASE}/`);
    await emp.getByTestId('notice-banner').getByText(title).waitFor({ timeout: 15000 });
    await shot(emp, '06-notice-banner');
    await emp.goto(`${BASE}/help/status`);
    await emp.getByTestId('help-notice').filter({ hasText: title }).and(emp.locator('[data-active=true]')).waitFor();
    current = admin;
    await admin.getByTestId('notice-row').filter({ hasText: title }).getByTestId('notice-post-update').click();
    await admin.getByTestId('notice-update-state').selectOption('resolved');
    await admin.getByTestId('notice-update-text').fill('Fixed: downloads are back to normal.');
    await admin.getByTestId('notice-update-save').click();
    await admin.getByText('Update posted.').waitFor();
    current = emp;
    await emp.goto(`${BASE}/help/status`);
    await emp.getByTestId('help-notice').filter({ hasText: title }).and(emp.locator('[data-active=false]')).waitFor();
    await shot(emp, '07-system-status', true);
    ok('a Known issue shows as a banner and on System status, and moves to resolved after the update');

    // 4. Company help content with approval.
    current = admin;
    await admin.goto(`${CONSOLE}/help-content?tab=companies`);
    const org = admin.getByTestId('org-row').filter({ hasText: company });
    await org.getByTestId('org-publish').selectOption('approval');
    await org.getByTestId('org-save').click();
    await admin.getByText('Saved.').waitFor();
    const owner = (current = await signIn(b, 'owner@demo.crew.local'));
    await owner.goto(`${BASE}/help/manage`);
    await owner.getByTestId('company-help-rule').waitFor();
    await owner.getByTestId('company-help-new').click();
    const orgTitle = `Where to park at the Pune office ${stamp}`;
    await owner.getByTestId('company-help-title').fill(orgTitle);
    await owner.getByTestId('help-body-editor').fill('Use the basement levels B1 and B2. Visitors park at the front gate.');
    await owner.getByTestId('company-help-submit').click();
    await owner.getByText('Sent to SampCrew for approval.').waitFor();
    await owner.getByTestId('company-help-row').filter({ hasText: orgTitle }).and(owner.locator('[data-status=pending_review]')).waitFor();
    await shot(owner, '08-company-help');
    current = emp;
    // The unique stamp only: "Pune office" also finds built-in articles (office days, location permission).
    await emp.goto(`${BASE}/help/search?q=${encodeURIComponent(String(stamp))}`);
    await emp.getByTestId('help-search-total').getByText('0 articles').waitFor();
    current = admin;
    await admin.goto(`${CONSOLE}/help-content?tab=companies`);
    await admin.getByTestId('review-row').filter({ hasText: orgTitle }).getByTestId('review-approve').click();
    await admin.getByText('Approved and published.').waitFor();
    current = emp;
    await emp.goto(`${BASE}/help/search?q=${encodeURIComponent(String(stamp))}`);
    await emp.getByTestId('help-search-results').getByText(orgTitle).waitFor();
    ok('the Super Workspace writes company help, the Console approves it, and only then the employee finds it');

    // 5. Feedback, analytics and the CSV export.
    current = admin;
    await admin.goto(`${CONSOLE}/help-content?tab=feedback`);
    await admin.getByTestId('feedback-row').filter({ hasText: why }).waitFor();
    await admin.goto(`${CONSOLE}/help-content?tab=analytics`);
    await admin.getByTestId('analytics-stats').waitFor();
    await admin.getByTestId('analytics-negative').waitFor();
    await shot(admin, '09-console-analytics', true);
    const csv = await admin.request.get(`${CONSOLE}/help-analytics-export`);
    assert(csv.ok(), `the analytics export failed (${csv.status()})`);
    assert(/text\/csv/.test(csv.headers()['content-type'] ?? ''), 'the analytics export is not a CSV file');
    assert((await csv.text()).length > 20, 'the analytics export is empty');
    ok("the Console sees the reader's comment, analytics from the records and a CSV export");

    // 6. Version history.
    await admin.goto(`${CONSOLE}/help-content/articles/new`);
    const faq = `Can I carry forward leave ${stamp}`;
    await admin.getByTestId('article-title').fill(faq);
    await admin.getByTestId('article-kind').selectOption('faq');
    await admin.getByTestId('article-body').fill('Yes, up to the limit your company set.');
    await admin.getByTestId('article-publish').click();
    await admin.waitForURL(/\/help-content\?tab=articles/);
    await admin.getByTestId('manage-article-title').filter({ hasText: faq }).click();
    await admin.waitForURL(/\/help-content\/articles\/[0-9a-f-]{36}$/);
    const editUrl = admin.url();
    await admin.getByTestId('article-body').fill('Yes, up to the limit your company set. Ask HR for the exact number.');
    await admin.getByTestId('article-change-note').fill('Added who to ask');
    await admin.getByTestId('article-publish').click();
    await admin.waitForURL(/\/help-content\?tab=articles/);
    await admin.goto(editUrl);
    await admin.getByTestId('article-history').waitFor();
    assert((await admin.getByTestId('revision-row').count()) >= 2, 'the version history does not list both versions');
    await shot(admin, '10-console-version-history', true);
    ok('an article changed in the Console keeps its version history');
    void articleUrl;
  } catch (e) {
    if (current) await current.screenshot({ path: '/tmp/help-knowledge-failure.png', fullPage: true }).catch(() => {});
    throw e;
  }
}

(async () => {
  const stamp = Date.now();
  const b = await chromium.launch();
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const users = db.collection('users');
  const people = ['owner@demo.crew.local', 'operator2@demo.crew.local'];
  const before = await users.find({ email: { $in: people } }).toArray();
  if (before.length !== people.length) throw new Error('demo people missing: run pnpm db:reset with CREW_SEED_DEMO=true');
  await users.updateMany({ email: { $in: people } }, { $set: { mfa_enabled: false, mfa_secret_enc: null } });
  const ownerUser = before.find((u) => u.email === 'owner@demo.crew.local');
  const membership = await db.collection('memberships').findOne({ user_id: ownerUser.id ?? ownerUser._id });
  const tenant = membership && (await db.collection('tenants').findOne({ $or: [{ id: membership.tenant_id }, { _id: membership.tenant_id }] }));
  if (!tenant) throw new Error('demo company not found');
  const adminEmail = `knowledge.${stamp}@sampledge.test`;
  const adminPassword = `E2e-Know-${stamp}!`;
  const now = new Date();
  await db.collection('platform_admins').insertOne({
    _id: require('node:crypto').randomUUID(),
    email: adminEmail,
    full_name: 'Rahul Console',
    password_hash: await hashPassword(adminPassword),
    role: 'super_admin',
    status: 'active',
    mfa_enabled: false,
    must_change_password: false,
    failed_login_count: 0,
    created_at: now,
    updated_at: now,
  });
  try {
    await run(b, adminEmail, adminPassword, stamp, tenant.name);
  } finally {
    for (const u of before) await users.updateOne({ _id: u._id }, { $set: { mfa_enabled: u.mfa_enabled ?? false, mfa_secret_enc: u.mfa_secret_enc ?? null } });
    await db.collection('platform_admins').updateOne({ email: adminEmail }, { $set: { status: 'disabled' } });
    await mongo.close();
    await b.close();
  }
  if (errs.length) throw new Error('browser errors:\n' + errs.join('\n'));
  console.log('help knowledge flow: all checks passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
