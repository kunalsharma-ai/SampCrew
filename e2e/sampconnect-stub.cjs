/**
 * A stand-in for SampConnect for e2e/sam-connect-v2-flow.cjs (master prompt v2): the partner API (me, me/origins, orgs,
 * people, plan, sign-out), the module launch API and a /launch page that behaves like the SampConnect frame: it reads
 * the one-use code from the address fragment, posts sampconnect:ready and an unread count to its parent (to the parent's
 * exact origin), and posts a notice when asked by a button. Nothing real is called. Port: SC_STUB_PORT (4300).
 */
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');

function startSampConnectStub({ port = Number(process.env.SC_STUB_PORT ?? 4300), partnerKey = 'pk_sampcrew_e2e_partner_key_0001' } = {}) {
  const web = `http://localhost:${port}`;
  const orgs = new Map();
  const launches = [];
  const origins = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const json = (status, body) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(body));
      };
      const url = req.url ?? '';
      if (req.method === 'GET' && url.startsWith('/launch')) {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        // Who may frame this page: the origins SampCrew registered (frame-ancestors, as SampConnect does).
        res.setHeader('content-security-policy', `frame-ancestors ${(origins.at(-1) ?? []).join(' ') || "'none'"}`);
        return res.end(LAUNCH_PAGE);
      }
      const body = raw ? JSON.parse(raw) : {};
      const auth = req.headers.authorization ?? '';
      if (url === '/api/v1/integration/launch') {
        const org = [...orgs.values()].find((o) => `Bearer ${o.moduleKey}` === auth);
        if (!org) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Invalid module key' } });
        const p = org.people.get(body.user?.externalUserId);
        if (!p || p.status !== 'active') return json(404, { error: { code: 'NOT_FOUND', message: 'Connect user for this person not found' } });
        launches.push(body);
        const hash = new URLSearchParams({ code: `c-${randomUUID()}`, name: p.name, ...(body.withUser ? { with: body.withUser.externalUserId } : {}), ...(body.view === 'embed' ? { embed: '1' } : {}), ...(body.mode ? { mode: body.mode } : {}), app: 'sampcrew' });
        return json(201, { code: 'x', expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: p.userId, url: `${web}/launch#${hash}` });
      }
      if (auth !== `Bearer ${partnerKey}`) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Invalid or revoked partner key' } });
      if (url === '/api/v1/partner/me') return json(200, { partnerId: 'p1', product: 'sampcrew', name: 'SampCrew', origins: origins.at(-1) ?? [], orgCount: orgs.size, webUrl: web });
      if (url === '/api/v1/partner/me/origins') {
        origins.push(body.origins);
        return json(200, { origins: body.origins });
      }
      const m = /^\/api\/v1\/partner\/orgs\/([^/]+)(\/plan|\/people(?:\/([^/]+)\/sign-out)?)?$/.exec(url);
      if (!m) return json(404, { error: { code: 'NOT_FOUND', message: 'Not found' } });
      const ext = decodeURIComponent(m[1]);
      if (!m[2] && req.method === 'PUT') {
        let org = orgs.get(ext);
        const created = !org;
        if (!org) {
          org = { tenantId: randomUUID(), slug: `org-${ext.slice(0, 6)}`, moduleKey: '', ownerExt: body.owner.externalUserId, people: new Map() };
          org.people.set(body.owner.externalUserId, { userId: randomUUID(), name: body.owner.name, email: body.owner.email, status: 'active' });
          orgs.set(ext, org);
        }
        let moduleKey = null;
        if (created || body.issueModuleKey) {
          org.moduleKey = `sk_sampcrew_${randomUUID()}`;
          moduleKey = { connectApiKey: org.moduleKey, signingSecret: 'secret' };
        }
        return json(200, { externalOrgId: ext, tenantId: org.tenantId, slug: org.slug, name: body.name, status: body.status, created, ownerUserId: org.people.get(org.ownerExt).userId, moduleKey });
      }
      const org = orgs.get(ext);
      if (!org) return json(404, { error: { code: 'NOT_FOUND', message: 'Organization not found' } });
      if (m[2] === '/plan') return json(200, { ok: true });
      if (m[3]) return json(200, { externalUserId: m[3], ended: 1 });
      const results = body.people.map((p) => {
        const prev = org.people.get(p.externalUserId);
        const want = p.status === 'active' ? 'active' : 'deactivated';
        if (!prev) {
          if (want !== 'active') return { externalUserId: p.externalUserId, userId: null, outcome: 'unchanged', error: null };
          const n = { userId: randomUUID(), name: p.name, email: p.email, status: 'active' };
          org.people.set(p.externalUserId, n);
          return { externalUserId: p.externalUserId, userId: n.userId, outcome: 'created', error: null };
        }
        const deactivated = prev.status === 'active' && want !== 'active';
        Object.assign(prev, { name: p.name, email: p.email, status: want });
        return { externalUserId: p.externalUserId, userId: prev.userId, outcome: deactivated ? 'deactivated' : 'updated', error: null };
      });
      return json(200, { results });
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, web, partnerKey, launches, origins, orgs, code: (apiUrl) => `scc1_${Buffer.from(JSON.stringify({ u: apiUrl, k: partnerKey })).toString('base64url')}` })));
}

/** The frame page: talks to its parent only, at the parent's exact origin (from document.referrer / ancestorOrigins). */
const LAUNCH_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>SampConnect</title>
<style>body{margin:0;font:14px system-ui,sans-serif;background:#0f172a;color:#e2e8f0}header{padding:14px 16px;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;font-weight:700}
main{padding:16px;display:grid;gap:10px}.chat{background:#1e293b;border-radius:10px;padding:10px 12px}.chat b{display:block}button{padding:8px 10px;border-radius:8px;border:0;background:#ec4899;color:#fff;font-weight:600}</style></head>
<body><header>SampConnect <span id="who" style="font-weight:400;opacity:.85"></span></header>
<main><div class="chat"><b>Chetan Colleague</b>Can you share the sales sheet?</div><div class="chat"><b>Sales team</b>Standup moved to 10:30</div>
<div id="with" class="chat" hidden></div><button id="notify" type="button">Send a test notice</button></main>
<script>
const h=new URLSearchParams(location.hash.slice(1));history.replaceState(null,'',location.pathname);
document.getElementById('who').textContent='· '+(h.get('name')||'')+' · '+(h.get('mode')||'full');
if(h.get('with')){const w=document.getElementById('with');w.hidden=false;w.innerHTML='<b>Direct chat</b>Opened on your chat with a colleague';}
const parentOrigin=(location.ancestorOrigins&&location.ancestorOrigins[0])||(document.referrer?new URL(document.referrer).origin:null);
const post=(m)=>{if(parentOrigin&&window.parent!==window)window.parent.postMessage(m,parentOrigin);};
let shown=false;
window.addEventListener('message',(e)=>{if(e.origin!==parentOrigin||e.source!==window.parent)return;if(e.data&&e.data.type==='sampconnect:shown')shown=!!e.data.shown;});
post({type:'sampconnect:ready'});post({type:'sampconnect:unread',count:3});
let n=0;document.getElementById('notify').onclick=()=>post({type:'sampconnect:notify',id:'n'+(++n),title:'Chetan Colleague',body:'Can you share the sales sheet?',kind:'message'});
window.__scNotify=()=>post({type:'sampconnect:notify',id:'n'+(++n),title:'Chetan Colleague',body:'Can you share the sales sheet?',kind:'message'});
</script></body></html>`;

module.exports = { startSampConnectStub };
