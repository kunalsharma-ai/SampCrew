/**
 * Offer letters and the HR Workspace "Add new assets" switch (3 December 2026, Kunal, items 13 and 14), end to end in
 * a real browser against the demo workspace.
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & (cd apps/web && npx next start -p 3000) &
 *   node e2e/offer-letters-flow.cjs
 *
 * 1. The HR Workspace adds an employee and, on the Review step, makes the offer letter: the details come from the form
 *    (name, designation, joining date, CTC, today's date), one is changed, the wording of this letter is changed, the
 *    draft is saved and downloaded as PDF. Adding the employee links the letter to them.
 * 2. Offer letters: the letter is listed with the employee, made final (locked), downloaded as Word; a new template is
 *    added as the default.
 * 3. A recruiter (HR Workspace, recruitment only) registers an asset while the Super Workspace's "Add new assets"
 *    switch is on, and cannot once the Super Workspace switches it off on Workspace Permissions.
 * Fails on any browser error. SHOTS=<dir> saves a screenshot of each screen.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pickGeo } = require('./geo-helper.cjs');
const { chromium } = require('playwright');
const { MongoClient } = require(require.resolve('mongodb', { paths: [path.join(__dirname, '../apps/api')] }));
const MONGODB_URL = process.env.MONGODB_URL ?? 'mongodb://localhost:27017/crew?replicaSet=rs0';
const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.SHOTS;
const save = async (p, name, opts = {}) => {
  if (SHOTS) await (opts.el ?? p).screenshot({ path: `${SHOTS}/${name}.png`, ...(opts.el || !opts.full ? {} : { fullPage: true }), caret: 'initial' });
};
const fail = async (p, e) => {
  await p.screenshot({ path: process.env.SHOT ?? '/tmp/offer-letters-fail.png', fullPage: true }).catch(() => {});
  throw e;
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const stamp = Date.now().toString(36).slice(-5).toUpperCase();
const today = new Date().toISOString().slice(0, 10);
const long = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`; };

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: SHOTS ? 1100 : 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
  const p = await ctx.newPage();
  watch(p, email);
  // Sign-in is rate limited (10 a minute). After the other flows in CI, wait for the window instead of failing.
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

async function download(p, click) {
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), click()]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

(async () => {
  const mongo = await MongoClient.connect(MONGODB_URL);
  const db = mongo.db();
  const b = await chromium.launch();
  try {
    const tenant = await db.collection('tenants').findOne({ slug: 'demo-northwind' });
    const t = { tenant_id: tenant._id };

    // 1. Add employee with an offer letter.
    const hr = await signIn(b, 'hr.admin@demo.crew.local');
    await hr.goto(BASE + '/employees');
    const d = hr.locator('dialog[open]');
    for (let i = 0; i < 5 && !(await d.locator('input[name=firstName]').isVisible()); i++) {
      await hr.getByRole('button', { name: 'Add employee' }).last().click();
      await d.locator('input[name=firstName]').waitFor({ timeout: 6000 }).catch(() => {});
    }
    await d.locator('input[name=firstName]').waitFor().catch((e) => fail(hr, e));
    const next = async (label) => {
      await d.getByRole('button', { name: `Next: ${label}` }).click();
      await d.locator('h3', { hasText: label }).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    };
    const first = 'Riya';
    const last = `Kapoor ${stamp}`;
    const work = `riya.${stamp.toLowerCase()}@northwind.example`;
    await d.locator('input[name=firstName]').fill(first);
    await d.locator('input[name=lastName]').fill(last);
    await d.locator('input[name=phone]').fill(`+91 98201 ${String(Date.now()).slice(-5)}`);
    await d.locator('input[name=workEmail]').fill(work);
    await d.locator('input[name=personalEmail]').fill(`riya.${stamp.toLowerCase()}@gmail.example`);
    await pickGeo(d, 'hire-geo-city', 'Pune', 'Maharashtra');
    await next('Employment');
    await d.locator('input[name=designation]').fill('Quality Engineer');
    await next('Department & reporting');
    await d.locator('input[name=manager]').fill('Sunita Patil');
    await d.getByText(/Linked to Sunita Patil/).first().waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    await next('Compensation');
    await d.getByTestId('salary-gross-input').fill('600000');
    await d.getByRole('button', { name: 'Suggest breakup' }).click();
    await next('Documentation');
    await next('Attendance & access');
    await d.locator('input[name=loginMode][value=none]').check();
    await next('Review');

    const panel = d.getByTestId('hire-offer-letter');
    await panel.getByTestId('hire-offer-toggle').click();
    const preview = panel.getByTestId('offer-letter-preview');
    await preview.waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    // Filled in from the form: name, designation, the reporting manager, today's date and the joining date (today).
    for (const s of [`${first} ${last}`, `Dear ${first},`, 'position of Quality Engineer', 'You will report to Sunita Patil.', `Date: ${long(today)}`]) {
      await preview.getByText(s, { exact: false }).first().waitFor({ timeout: 5000 }).catch((e) => fail(hr, new Error(`preview misses "${s}": ${e.message}`)));
    }
    const ctc = await panel.locator('input[name=offer_annual_ctc]').inputValue();
    expect(Number(ctc) > 0, `the CTC was not filled from the salary breakup: "${ctc}"`);
    // Changed for this letter: the CTC and the joining date.
    await panel.locator('input[name=offer_annual_ctc]').fill('720000');
    await panel.locator('input[name=offer_date_of_joining]').fill('2027-01-04');
    await preview.getByText('₹7,20,000 (Rupees Seven Lakh Twenty Thousand Only), that is ₹60,000 a month', { exact: false }).waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    await preview.getByText('You will join us on 4 January 2027.', { exact: false }).waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    // The salary breakdown of the Compensation step is in the letter's table (Annexure A).
    await preview.getByTestId('offer-salary-table').getByText('Total cost to company (CTC)').waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    // A clause added for this letter only (4 December 2026).
    await panel.getByTestId('offer-tab-clauses').click();
    await panel.getByTestId('offer-clause-add').click();
    await panel.getByLabel('Clause title').last().fill('Laptop policy');
    await panel.getByLabel('Clause text').last().fill('Your laptop stays company property.');
    await preview.getByText('Laptop policy', { exact: false }).waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    // This letter's own wording.
    await panel.getByTestId('offer-tab-wording').click();
    const body = panel.locator('textarea[name=offerBody]');
    await body.fill(`${await body.inputValue()}\n\nP.S. Your laptop will be ready on {{date_of_joining}}.`);
    await preview.getByText('Your laptop will be ready on 4 January 2027.', { exact: false }).waitFor({ timeout: 5000 }).catch((e) => fail(hr, e));
    await panel.getByTestId('offer-tab-details').click();
    await save(hr, '01-hire-offer-letter', { el: d });
    await panel.getByTestId('offer-save-draft').click();
    await panel.getByTestId('offer-letter-notice').waitFor({ timeout: 10000 }).catch((e) => fail(hr, e));
    const pdf = await download(hr, () => panel.getByTestId('offer-download-pdf').click());
    expect(pdf.bytes.subarray(0, 5).toString() === '%PDF-', 'the download is not a PDF');
    expect(/offer-letter-Riya-Kapoor-.*-draft\.pdf$/.test(pdf.name), `PDF name: ${pdf.name}`);
    const draft = await db.collection('offer_letters').findOne({ ...t, candidate_name: `${first} ${last}` });
    expect(draft && draft.status === 'draft' && draft.values.annual_ctc === '720000' && draft.hire_draft_id && draft.body.includes('laptop') && draft.salary.length > 0 && draft.clauses.some((c) => c.title === 'Laptop policy'), `the draft: ${JSON.stringify(draft)}`);
    ok(`the offer letter is made on Add employee from the form, edited, saved as draft ${draft.code} and downloaded as PDF`);

    await d.getByTestId('hire-submit').click();
    await hr.waitForURL(/\/employees\/[0-9a-f-]{36}/, { timeout: 20000 }).catch((e) => fail(hr, e));
    const e = await db.collection('employees').findOne({ ...t, work_email: work });
    expect(e, 'the employee was not created');
    const linked = await db.collection('offer_letters').findOne({ _id: draft._id });
    expect(linked.employee_id === e._id, 'the letter was not linked to the new employee');
    ok('adding the employee links the letter to them');

    // 2. Offer letters page.
    await hr.goto(BASE + '/employees');
    await hr.getByRole('link', { name: 'Offer letters' }).first().click();
    await hr.waitForURL(/\/employees\/offer-letters/, { timeout: 15000 }).catch((er) => fail(hr, er));
    const row = hr.getByRole('row', { name: new RegExp(draft.code) });
    await row.getByRole('link', { name: `${first} ${last}` }).waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    await save(hr, '02-offer-letters');
    await row.getByRole('button', { name: draft.code }).click();
    const ed = hr.locator('dialog[open]').getByTestId('offer-letter-editor');
    await ed.getByTestId('offer-make-final').click();
    await ed.getByTestId('offer-reopen').waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    expect(await ed.locator('input[name=offer_annual_ctc]').isDisabled(), 'a final letter should be locked');
    const word = await download(hr, () => ed.getByTestId('offer-download-docx').click());
    expect(word.bytes.subarray(0, 2).toString() === 'PK' && word.name.endsWith('.docx') && !word.name.includes('draft'), `Word file: ${word.name}`);
    expect((await db.collection('offer_letters').findOne({ _id: draft._id })).status === 'final', 'the letter is not final');
    await save(hr, '03-offer-letter-final', { el: hr.locator('dialog[open]') });
    ok('the letter is listed with the employee, made final and downloaded as Word');

    // Sent to the employee as a PDF in their welcome email, with the sign-in details and the documents (4 December 2026).
    await ed.getByTestId('offer-send').click();
    const sd = hr.locator('dialog[open]').last();
    await sd.getByTestId('offer-send-with-login').waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    await sd.getByRole('textbox').last().fill('We loved meeting you. Welcome aboard!');
    await save(hr, '03b-offer-send', { el: sd });
    await sd.getByTestId('offer-send-confirm').click();
    await hr.getByTestId('offer-send-done').waitFor({ timeout: 20000 }).catch((er) => fail(hr, er));
    const mail = await db.collection('email_messages').findOne({ ...t, template: 'employee.welcome', to_email: work });
    expect(mail && (mail.attachments ?? []).some((a) => a.contentType === 'application/pdf' && a.filename.startsWith('offer-letter-Riya-Kapoor-')), `the welcome email has no offer letter: ${JSON.stringify(mail && mail.attachments)}`);
    // The body is removed once the queue is done with it (it carries a temporary password); the subject stays.
    expect(/Your offer letter and portal sign-in$/.test(mail.subject), `the subject does not mention the offer letter: ${mail.subject}`);
    const sentLetter = await db.collection('offer_letters').findOne({ _id: draft._id });
    expect((sentLetter.sends ?? []).length === 1, `the send is not kept on the letter: ${JSON.stringify(sentLetter.sends)}`);
    await hr.keyboard.press('Escape');
    await hr.keyboard.press('Escape');
    ok('the letter is sent as a PDF in the welcome email with the sign-in details');

    await hr.goto(BASE + '/employees/offer-letters?tab=templates');
    await hr.getByTestId('offer-template-new').click();
    const td = hr.locator('dialog[open]');
    await td.locator('input[name=templateName]').fill(`Interns ${stamp}`);
    await td.locator('input[name=templateTitle]').fill('Internship Offer');
    await td.locator('textarea[name=templateBody]').fill('Dear {{first_name}},\n\nWelcome to {{company_name}} as {{designation}} from {{date_of_joining}}, with a stipend of {{monthly_ctc}} a month.');
    await td.getByLabel('Use this template for new letters (default)').check();
    await td.getByTestId('offer-template-save').click();
    // Added: the dialog moves on to the letterhead, where a footer line is saved.
    await td.getByTestId('offer-design-letterhead').waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    await td.getByTestId('offer-footer-text').fill('Acme Pvt Ltd · Pune');
    await td.getByTestId('offer-design-save').click();
    await td.getByText('Letterhead saved.').waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    await td.getByRole('button', { name: 'Close' }).last().click();
    await hr.getByRole('row', { name: new RegExp(`Interns ${stamp}`) }).getByText('Default').waitFor({ timeout: 10000 }).catch((er) => fail(hr, er));
    await save(hr, '04-offer-templates');
    ok('a new template is added as the default, with its footer line');

    // The company's own Word letter becomes a template, its blank spaces linked to the employee's details.
    const { zipSync, strToU8 } = require(require.resolve('fflate', { paths: [path.join(__dirname, '../apps/api')] }));
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const para = (x) => `<w:p><w:r><w:t xml:space="preserve">${x}</w:t></w:r></w:p>`;
    const docx = Buffer.from(zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${[para('Date: __________'), para('Dear [Candidate Name],'), para('You join us as &lt;&lt;Designation&gt;&gt; on Date of Joining: __________, reporting to ..........'), para('Yours sincerely,')].join('')}</w:body></w:document>`),
    }));
    await hr.getByTestId('offer-template-import').click();
    const imp = hr.locator('dialog[open]');
    await imp.getByTestId('offer-import-file').setInputFiles({ name: `Acme letter ${stamp}.docx`, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx });
    await imp.getByTestId('offer-import-submit').click();
    const report = hr.locator('dialog[open]').getByTestId('offer-detect-report');
    await report.waitFor({ timeout: 15000 }).catch((er) => fail(hr, er));
    for (const s2 of ['First name', 'Designation', 'Date of joining', 'Reporting manager']) await report.getByText(s2, { exact: false }).first().waitFor({ timeout: 5000 }).catch((er) => fail(hr, er));
    const imported = await db.collection('offer_letter_templates').findOne({ ...t, name: `Acme letter ${stamp}` });
    expect(imported && imported.body.includes('{{designation}}') && imported.body.includes('{{reporting_manager}}'), `the imported template: ${JSON.stringify(imported && imported.body)}`);
    await save(hr, '05-offer-word-import', { el: hr.locator('dialog[open]') });
    await hr.keyboard.press('Escape');
    ok('a Word letter becomes a template with its blank spaces linked');

    // 3. Add new assets: on for HR Workspace by default, so a recruiter registers an asset.
    const rec = await signIn(b, 'recruiter@demo.crew.local');
    await rec.goto(BASE + '/assets');
    await rec.getByRole('button', { name: 'Register asset' }).first().waitFor({ timeout: 15000 }).catch((er) => fail(rec, er));
    ok('a recruiter (HR Workspace, recruitment only) may add assets while the switch is on');
    const owner = await signIn(b, 'owner@demo.crew.local');
    await owner.goto(BASE + '/settings/workspace-permissions?level=hr');
    const cat = owner.getByTestId('perm-category-asset_management');
    await cat.waitFor({ timeout: 15000 }).catch((er) => fail(owner, er));
    await cat.locator('button[aria-expanded]').first().click();
    const item = owner.getByTestId('perm-item-assets.add');
    await item.waitFor({ timeout: 15000 }).catch((er) => fail(owner, er));
    await item.getByText('Add new assets').first().waitFor();
    await save(owner, '05-add-new-assets-switch', { el: owner.getByTestId('perm-category-asset_management') });
    await owner.getByTestId('perm-switch-assets.add').click();
    await owner.getByTestId('perm-save').click();
    for (let i = 0; i < 20; i++) {
      const row2 = await db.collection('level_permissions').findOne({ ...t, subject_type: 'hr_workspace', subject_id: 'central' });
      if (row2?.permissions?.['assets.add'] === false) break;
      if (i === 19) await fail(owner, new Error('the switch was not saved'));
      await owner.waitForTimeout(500);
    }
    await rec.goto(BASE + '/assets');
    await rec.waitForLoadState('networkidle');
    expect(!(await rec.getByRole('button', { name: 'Register asset' }).count()), 'the recruiter can still register assets after the switch went off');
    ok('switched off by the Super Workspace, HR Workspace people no longer add assets');

    expect(!errs.length, `browser errors:\n${errs.join('\n')}`);
    console.log('offer letters flow passed');
  } finally {
    await b.close();
    await mongo.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
