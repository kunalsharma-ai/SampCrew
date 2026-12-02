/**
 * Rich announcements (1 December 2026), end to end in the Web Portal on the demo company.
 *
 *   pnpm build && pnpm db:reset        # demo workspace (CREW_SEED_DEMO=true)
 *   start the API and the Web Portal (:3000)
 *   node e2e/rich-announcements-flow.cjs   # E2E_SHOTS=<dir> also saves screenshots (light, dark, classic)
 *
 * 1. HR Workspace starts a Diwali announcement from the ready template, adds a cover picture and a picture in the
 *    body, pastes a template from "Word" (its look is kept; its script and an outside picture are not), attaches a
 *    PDF, ticks "Also send it as an email", previews it and publishes it to everyone.
 * 2. Everyone gets a designed email with the pictures inside (checked in the mail queue).
 * 3. An employee sees it on the feed as a post with its cover, opens the full post (heading, table, picture,
 *    attachment tile) and it looks right in the light, dark and classic styles.
 * 4. HR sees email delivery next to each name, saves the post as a template, and finds it with the ready ones.
 * Fails on any browser error.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));

const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');
const SHOTS = process.env.E2E_SHOTS;

const ok = (m) => console.log(`ok - ${m}`);
const assert = (c, m) => { if (!c) throw new Error(m); };
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/EventSource|net::ERR_ABORTED|404 \(Not Found\)/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
/** A screenshot; a full-page one first stretches the window to the page so the side menu runs the whole height. */
async function shot(p, name, fullPage = false) {
  if (!SHOTS) return;
  const size = p.viewportSize();
  if (fullPage) {
    const h = await p.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('main, [data-scroll-root]')].map((e) => e.scrollHeight)));
    await p.setViewportSize({ width: size.width, height: Math.min(Math.max(h, size.height), 6000) });
    await p.waitForTimeout(300);
  }
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
  if (fullPage) await p.setViewportSize(size);
}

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

/** A real picture to upload: a festive scene drawn in the browser and saved as PNG. */
async function picture(b, { width, height, html }) {
  const p = await (await b.newContext({ viewport: { width, height } })).newPage();
  await p.setContent(`<body style="margin:0">${html}</body>`);
  const buf = await p.screenshot({ type: 'png' });
  await p.context().close();
  return buf;
}
const COVER = `<div style="width:1600px;height:700px;background:radial-gradient(circle at 30% 30%,#fbbf24 0,#b45309 30%,#5b0a1f 75%);display:flex;align-items:center;justify-content:center;gap:40px;font-size:150px">🪔✨🪔✨🪔</div>`;
const RANGOLI = `<div style="width:900px;height:500px;background:conic-gradient(#f43f5e,#f59e0b,#10b981,#3b82f6,#a855f7,#f43f5e);display:flex;align-items:center;justify-content:center"><div style="width:300px;height:300px;border-radius:50%;background:#fff7ed;display:flex;align-items:center;justify-content:center;font:700 44px sans-serif;color:#9a3412">Rangoli 2026</div></div>`;

/** Sets the member's own appearance (the stored row is what the app follows) and reloads the page. */
async function setTheme(db, p, email, mode, style) {
  const user = await db.collection('users').findOne({ email });
  const m = await db.collection('memberships').findOne({ user_id: user._id });
  const row = await db.collection('member_preferences').findOne({ membership_id: m._id });
  const appearance = { ...(row?.appearance ?? {}), mode, style };
  if (row) await db.collection('member_preferences').updateOne({ _id: row._id }, { $set: { appearance, updated_at: new Date() } });
  else await db.collection('member_preferences').insertOne({ _id: require('crypto').randomUUID(), tenant_id: m.tenant_id, membership_id: m._id, appearance, favourites: [], recents: [], dashboard: null, notes: '', updated_at: new Date() });
  await p.reload();
  await p.waitForFunction(([t, s]) => document.documentElement.dataset.theme === t && document.documentElement.dataset.style === s, [mode, style], { timeout: 15000 }).catch(() => p.reload());
  await p.waitForFunction(([t, s]) => document.documentElement.dataset.theme === t && document.documentElement.dataset.style === s, [mode, style], { timeout: 15000 });
}
const settle = (p) => p.waitForFunction(() => [...document.querySelectorAll('img')].every((i) => i.complete));

(async () => {
  const mongo = new MongoClient(MONGODB_URL);
  await mongo.connect();
  const db = mongo.db();
  const b = await chromium.launch();
  const stamp = Date.now();
  let current;
  try {
    // 1. HR writes the Diwali post.
    const hr = current = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/announcements/manage/new');
    await hr.getByTestId('open-templates').click();
    const gallery = hr.getByTestId('template-gallery');
    await gallery.getByText('Festivals and occasions').waitFor();
    await shot(hr, '01-template-gallery');
    await gallery.locator('[data-template="builtin:diwali"]').click();
    const subject = hr.getByTestId('announcement-subject');
    assert((await subject.inputValue()).startsWith('Happy Diwali'), 'the Diwali template did not fill the subject');
    await subject.fill(`Happy Diwali from all of us! 🪔 ${stamp}`);
    await hr.locator('[data-testid="rich-text"] table').waitFor();
    ok('HR started from the ready Diwali template: subject, summary, banner theme and a formatted message with a table');

    await hr.getByTestId('cover-input').setInputFiles({ name: 'diwali-cover.png', mimeType: 'image/png', buffer: await picture(b, { width: 1600, height: 700, html: COVER }) });
    await hr.getByTestId('cover-preview').getByTestId('post-cover').waitFor();
    // A picture inside the message, where the cursor is.
    await hr.locator('[data-testid="rich-text"] h3').first().click();
    await hr.getByTestId('insert-picture-input').setInputFiles({ name: 'rangoli.png', mimeType: 'image/png', buffer: await picture(b, { width: 900, height: 500, html: RANGOLI }) });
    await hr.locator('[data-testid="rich-text"] img[src^="/announcement-files/"]').waitFor();
    // Pasting a template from Word keeps its look but not its script or a picture from another website.
    await hr.locator('[data-testid="rich-text"] blockquote').click();
    await hr.evaluate(() => {
      const el = document.querySelector('[data-testid="rich-text"]');
      const dt = new DataTransfer();
      dt.setData('text/html', '<html><body><!--StartFragment--><h3 style="color:#C00000;font-family:Calibri">Sweet corner 🍬</h3><p class="MsoNormal" style="color:windowtext">Kaju katli and <span style="background:yellow">jalebi</span> at reception.</p><img src="https://tracker.example.com/p.gif"><script>window.__pwned = 1</script><!--EndFragment--></body></html>');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await hr.getByText(/1 picture from the pasted content was left out/).waitFor();
    const editor = await hr.getByTestId('rich-text').innerHTML();
    // The browser may write the kept colours as rgb(); the server stores them as hex.
    assert(editor.includes('Sweet corner') && /color:\s*(#c00000|rgb\(192, 0, 0\))/.test(editor) && /background-color:\s*(#ffff00|rgb\(255, 255, 0\))/.test(editor), `the pasted formatting was not kept: ${editor}`);
    assert(!/tracker\.example|script|MsoNormal|Calibri/.test(editor), 'the paste kept something it should not');
    ok('HR added a cover picture and a picture in the message, and pasted a template from Word: look kept, script and outside picture left out');

    await hr.getByTestId('announcement-file-input').setInputFiles({ name: `holiday-list-${stamp}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% holidays\n%%EOF\n') });
    await hr.getByRole('list', { name: 'Attachments' }).getByText(`holiday-list-${stamp}.pdf`).waitFor();
    await hr.getByTestId('audience-picker').getByRole('checkbox', { name: 'Everyone in the workspace' }).check();
    await hr.getByTestId('announcement-send-email').check();
    await shot(hr, '02-composer', true);
    await hr.getByTestId('announcement-preview').click();
    await hr.getByRole('dialog').getByTestId('post-title').waitFor();
    await shot(hr, '03-preview');
    await hr.keyboard.press('Escape');
    await hr.getByTestId('announcement-publish').click();
    await hr.getByText(/Published to \d+ (person|people)/).first().waitFor();
    ok('HR previewed the post and published it to everyone, also as an email');

    // 2. The email copies.
    const ann = await db.collection('announcements').findOne({ title: `Happy Diwali from all of us! 🪔 ${stamp}` });
    assert(ann && ann.theme === 'diwali' && ann.cover_file_id && ann.image_ids.length === 1 && ann.send_email, 'the announcement was not saved as a rich post');
    // Rows keep their id in _id.
    const copies = await db.collection('announcement_emails').find({ announcement_id: ann._id }).toArray();
    assert(copies.length > 5, `only ${copies.length} email copies were queued`);
    const mail = await db.collection('email_messages').findOne({ _id: copies[0].email_message_id });
    assert(mail.subject === ann.title && mail.html_body.includes(`cid:cover-${ann.cover_file_id}`) && mail.html_body.includes(`cid:img-${ann.image_ids[0]}`), 'the email does not carry the cover and picture');
    assert(mail.attachments.some((a) => a.filename === `holiday-list-${stamp}.pdf`), 'the PDF is not attached to the email');
    ok(`${copies.length} people were emailed the post, with the cover and picture inside and the PDF attached`);

    // 3. An employee reads it.
    const neha = current = await signIn(b, 'operator2@demo.crew.local');
    await neha.goto(BASE + '/announcements');
    const card = neha.getByTestId('announcement-card').filter({ hasText: String(stamp) });
    await card.getByTestId('post-cover').waitFor();
    await neha.waitForFunction(() => [...document.querySelectorAll('[data-testid="post-cover"]')].every((i) => i.complete && i.naturalWidth > 0));
    await card.scrollIntoViewIfNeeded();
    await shot(neha, '04-feed-light');
    await card.getByRole('link', { name: /Happy Diwali/ }).click();
    await neha.getByTestId('post-title').waitFor();
    const post = neha.getByTestId('announcement-post');
    await post.locator('.prose-post table').waitFor();
    await post.locator('.prose-post img').waitFor();
    await neha.waitForFunction(() => [...document.querySelectorAll('.prose-post img, [data-testid="post-cover"]')].every((i) => i.complete && i.naturalWidth > 0));
    await post.getByTestId('announcement-files').getByText(`holiday-list-${stamp}.pdf`).waitFor();
    await post.getByText('Sweet corner').waitFor();
    await shot(neha, '05-post-light', true);
    const NEHA = 'operator2@demo.crew.local';
    const before = (await db.collection('member_preferences').findOne({ membership_id: (await db.collection('memberships').findOne({ user_id: (await db.collection('users').findOne({ email: NEHA }))._id }))._id }))?.appearance ?? {};
    await setTheme(db, neha, NEHA, 'dark', 'neon');
    await post.locator('.prose-post table').waitFor();
    await settle(neha);
    await shot(neha, '06-post-dark', true);
    await neha.goto(BASE + '/announcements');
    await card.scrollIntoViewIfNeeded();
    await settle(neha);
    await shot(neha, '07-feed-dark');
    await setTheme(db, neha, NEHA, 'light', 'classic');
    await card.scrollIntoViewIfNeeded();
    await settle(neha);
    await shot(neha, '08-feed-classic');
    const nehaM = await db.collection('memberships').findOne({ user_id: (await db.collection('users').findOne({ email: NEHA }))._id });
    await db.collection('member_preferences').updateOne({ membership_id: nehaM._id }, { $set: { appearance: before } });
    ok('the employee sees a post with its cover on the feed and the full post with its heading, table, picture and attachment, in light, dark and classic');

    // 4. HR: delivery per person, and the post saved as a template.
    current = hr;
    await hr.goto(`${BASE}/announcements/manage/${ann._id}`);
    await hr.getByRole('row').filter({ hasText: 'Neha' }).getByText(/On the way|Sent|Email not set up|Failed/).waitFor();
    await shot(hr, '09-receipts', true);
    await hr.goto(`${BASE}/announcements/manage/${ann._id}/edit`);
    await hr.getByTestId('save-as-template').click();
    await hr.getByRole('dialog').getByLabel('Template name').fill(`Our Diwali ${stamp}`);
    await hr.getByTestId('save-template-confirm').click();
    await hr.getByText(`Saved as the template "Our Diwali ${stamp}"`).waitFor();
    await hr.goto(BASE + '/announcements/manage/templates');
    await hr.getByTestId('template-card').filter({ hasText: `Our Diwali ${stamp}` }).waitFor();
    await shot(hr, '10-templates');
    ok('HR sees email delivery next to each name and saved the post as a template beside the ready ones');

    assert(errs.length === 0, `browser errors:\n${errs.join('\n')}`);
    ok('no browser errors');
  } catch (e) {
    if (current) await current.screenshot({ path: path.join(SHOTS ?? '/tmp', 'rich-announcements-failure.png'), fullPage: true }).catch(() => {});
    console.error(errs.join('\n'));
    throw e;
  } finally {
    await b.close();
    await mongo.close();
  }
})();
