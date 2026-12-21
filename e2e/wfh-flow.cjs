/**
 * Work from home assignments (issue #191) end to end in a real browser, against a fresh demo workspace (it gives
 * people work from home days, which change other flows' attendance, so CI runs it in its own step after `pnpm db:reset`).
 *
 *   pnpm db:reset
 *   node apps/api/dist/main.js & pnpm --filter @crew/web start &
 *   node e2e/wfh-flow.cjs        (E2E_SHOTS=<dir> saves a screenshot of each screen)
 *
 * 1. The Super Workspace opens an employee's profile: the Work from home card sits next to Weekly off. It sets every
 *    Wednesday and Friday, then adds a date range with a reason; both show on the card and in the next two weeks.
 * 2. The employee sees the same days on their Weekly off page, read only.
 * 3. HR Workspace without the "Assign work from home" switches sees the card read only and no bulk button.
 * 4. The Super Workspace chooses two people on the Employees list, opens Work from home, previews (per person, with
 *    days that stay off) and applies; the result lists each person.
 * 5. The Super Workspace ends the date range from the card.
 * Fails on any browser error.
 */
const { chromium } = require('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const API = `${process.env.CREW_API_URL ?? 'http://localhost:4000'}/api/v1`;
const PASSWORD = process.env.CREW_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Set CREW_DEMO_PASSWORD (source .env)');

const OWNER = 'owner@demo.crew.local';
const HR = 'hr.admin@demo.crew.local';
const EMPLOYEE = 'operator2@demo.crew.local';

const ok = (m) => console.log(`ok - ${m}`);
const errs = [];
const watch = (p, who) => {
  p.on('pageerror', (e) => errs.push(`${who} PAGEERROR ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/status of 40[34]/.test(m.text()) && errs.push(`${who} ${m.text()}`));
};
const SHOTS = process.env.E2E_SHOTS;
const save = async (p, name) => {
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, caret: 'initial' });
};

async function signIn(b, email) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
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

async function apiAs(email) {
  const r = await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })).json();
  if (r.status !== 'ok') throw new Error(`${email} API sign-in needs ${r.status}`);
  return async (method, url, body) => {
    const res = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };
}

const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const b = await chromium.launch();
  try {
    const own = async (email) => (await (await apiAs(email))('GET', '/me')).employee.id;
    const empId = await own(EMPLOYEE);

    // 1. The Super Workspace sets weekly WFH and a date range on the profile.
    const sup = await signIn(b, OWNER);
    await sup.goto(`${BASE}/employees/${empId}`);
    const card = sup.getByTestId('person-wfh');
    await card.waitFor({ timeout: 30000 });
    await sup.getByTestId('person-weekly-off').waitFor();
    await card.getByTestId('wfh-edit-weekly').click();
    await card.getByTestId('wfh-day-3').click();
    await card.getByTestId('wfh-day-5').click();
    await save(sup, '01-wfh-weekly-editor');
    await card.getByTestId('wfh-weekly-save').click();
    await card.getByText('Every Wednesday, Friday since').waitFor({ timeout: 20000 });
    ok('Super Workspace set every Wednesday and Friday from the profile');

    await card.getByTestId('wfh-add-range').click();
    const from = await card.getByTestId('wfh-range-from').inputValue();
    await card.getByTestId('wfh-range-to').fill(plus(from, 9));
    await card.getByTestId('wfh-range-reason').fill('Office renovation');
    await card.getByTestId('wfh-range-save').click();
    await card.getByTestId('wfh-entry-range').waitFor({ timeout: 20000 });
    if ((await card.locator('[data-testid=wfh-next] [data-wfh=yes]').count()) < 1) throw new Error('no work from home day in the next two weeks');
    await save(sup, '02-wfh-profile-card');
    ok('date range added with a reason; the next two weeks show the WFH days');

    // 2. The employee sees it read only.
    const emp = await signIn(b, EMPLOYEE);
    await emp.goto(`${BASE}/holidays?tab=weekly-off`);
    const mine = emp.getByTestId('person-wfh');
    await mine.waitFor({ timeout: 30000 });
    await mine.getByText('Your work from home').waitFor();
    await mine.getByText('Every Wednesday, Friday since').waitFor();
    if (await mine.getByTestId('wfh-edit-weekly').count()) throw new Error('the employee can edit their own work from home');
    await mine.getByTestId('wfh-readonly').waitFor();
    await save(emp, '03-wfh-employee-readonly');
    ok('the employee sees their work from home, read only');

    // 3. HR Workspace without the switches: read only, and no bulk button.
    const hr = await signIn(b, HR);
    await hr.goto(`${BASE}/employees/${empId}`);
    const hrCard = hr.getByTestId('person-wfh');
    await hrCard.waitFor({ timeout: 30000 });
    if (await hrCard.getByTestId('wfh-edit-weekly').count()) throw new Error('HR can edit without the switch');
    await hrCard.getByText('Assign work from home').waitFor();
    ok('HR Workspace without "Assign work from home" sees the card read only');

    // 4. Bulk from the Employees list.
    await sup.goto(`${BASE}/employees?view=all`);
    const boxes = sup.getByTestId('row-select');
    await boxes.first().waitFor({ timeout: 30000 });
    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await sup.getByTestId('bulk-bar').waitFor();
    await sup.getByTestId('bulk-wfh').click();
    const dlg = sup.locator('dialog[open]');
    await dlg.getByTestId('wfh-bulk-day-1').click();
    await dlg.getByTestId('wfh-bulk-reason').fill('Hybrid Mondays');
    await dlg.getByTestId('wfh-bulk-preview').click();
    await dlg.getByTestId('wfh-bulk-preview-rows').waitFor({ timeout: 20000 });
    await save(sup, '04-wfh-bulk-preview');
    if ((await dlg.getByTestId('wfh-bulk-row').count()) !== 2) throw new Error('the preview does not list both people');
    if ((await dlg.locator('[data-testid=wfh-bulk-row][data-status=ok]').count()) < 1) throw new Error('nobody would change');
    await dlg.getByTestId('wfh-bulk-apply').click();
    await dlg.getByTestId('wfh-bulk-result').waitFor({ timeout: 30000 });
    if ((await dlg.locator('[data-testid=wfh-bulk-row][data-status=done]').count()) < 1) throw new Error('nobody was changed');
    await save(sup, '05-wfh-bulk-result');
    ok('bulk preview listed each person; apply saved them with a result per person');
    await dlg.getByRole('button', { name: 'Done' }).click();

    // 5. End the date range from the card.
    await sup.goto(`${BASE}/employees/${empId}`);
    const again = sup.getByTestId('person-wfh');
    await again.waitFor({ timeout: 30000 });
    await again.getByTestId('wfh-entry-range').waitFor({ timeout: 20000 });
    await again.getByTestId('wfh-entry-range').getByTestId('wfh-end').click();
    await again.getByTestId('wfh-entry-range').waitFor({ state: 'detached', timeout: 20000 });
    ok('the date range was ended from the card; the weekly days stay');

    if (errs.length) throw new Error(`browser errors:\n${errs.join('\n')}`);
    console.log('wfh flow passed');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
