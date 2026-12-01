/**
 * Menu management (issue #102) for e2e flows: an Employee Workspace's menu shows only its own pages, so a flow that
 * checks a team lead's team pages (Team attendance, Late coming, Shared integrations) first opens those tabs to every
 * Employee Workspace, as the Super Workspace does in Workspaces > Menu management (the same API), and closes them
 * again afterwards so the next flow on the same database starts from SampCrew's menus.
 */
const API = (process.env.CREW_API_URL ?? 'http://localhost:4000') + '/api/v1';
const PASSWORD = process.env.CREW_DEMO_PASSWORD;

let token = null;
async function owner() {
  if (token) return token;
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@demo.crew.local', password: PASSWORD }) });
    const body = await r.json().catch(() => ({}));
    if (body.accessToken) return (token = body.accessToken);
    if (r.status !== 429) throw new Error(`menu helper: owner sign-in failed ${r.status} ${JSON.stringify(body)}`);
    await new Promise((res) => setTimeout(res, 20000));
  }
  throw new Error('menu helper: owner sign-in stayed rate limited');
}

async function change(fn) {
  const headers = { authorization: `Bearer ${await owner()}`, 'content-type': 'application/json' };
  const now = await (await fetch(`${API}/workspace-control/menu`, { headers })).json();
  const next = fn(now);
  const r = await fetch(`${API}/workspace-control/menu`, { method: 'PUT', headers, body: JSON.stringify({ employeeExtra: next.employeeExtra, employeeHidden: now.employeeHidden, hrOff: now.hrOff }) });
  if (!r.ok) throw new Error(`menu helper: saving the menu failed ${r.status} ${await r.text()}`);
}

/** Opens tabs to every Employee Workspace (people still need the permission for each page). */
const openToEmployees = (hrefs) => change((m) => ({ employeeExtra: [...new Set([...m.employeeExtra, ...hrefs])] }));
/** Takes the tabs out of the Employee Workspace menu again. */
const closeToEmployees = (hrefs) => change((m) => ({ employeeExtra: m.employeeExtra.filter((h) => !hrefs.includes(h)) }));

module.exports = { openToEmployees, closeToEmployees };
