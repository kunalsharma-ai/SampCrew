import { BOOLEAN_FEATURES, CLIENT_STATUS_LABEL, CONSOLE_PERMISSIONS, LIMIT_FEATURES, REPORT_KINDS, SITE_PAGES, WEBSITE_ENQUIRY_TOPIC_LABELS } from '@crew/contracts';
import { type Call, columns, flat, item, type Item, lines, type List, list as join, moment, money, type Section, words } from './definition';

const name = new Map<string, string>([...BOOLEAN_FEATURES, ...LIMIT_FEATURES].map((f) => [f.key, f.name]));
const onOff = (on: unknown) => (on ? 'On' : 'Off');
const table = (title: string, cols: Record<string, string>, rows: Record<string, any>[]): Section => ({ kind: 'table', title, columns: columns(cols), rows: rows.slice(0, 200) });
const perms = new Map<string, string>(CONSOLE_PERMISSIONS.map((p) => [p.key, p.label]));
const invoice = (i: any): Item => item(i.id, i.number, {
  number: i.number, workspace: i.tenant, kind: words(i.kind), status: i.overdue ? 'Overdue' : words(i.status), currency: i.currency, subtotal: i.subtotal, tax: i.tax, total: i.total, issuedAt: i.issuedAt, dueAt: i.dueAt, paidAt: i.paidAt, paidBy: i.provider, reference: i.reference, voidReason: i.voidReason,
}, { id: i.tenantId, name: i.tenant });
const user = (u: any): Item => item(`${u.tenantId}~${u.membershipId}`, u.fullName, {
  name: u.fullName, email: u.email, workspace: u.tenantName, roles: u.roles.join(', '), status: words(u.status), account: words(u.accountStatus), lastLoginAt: u.lastLoginAt, joinedAt: u.joinedAt, invitedAt: u.invitedAt,
  twoStep: u.mfaEnabled, locked: !!u.lockedUntil && u.lockedUntil > new Date().toISOString(), newPassword: u.mustChangePassword, sessions: u.liveSessions.web + u.liveSessions.mobile, blockedFeatures: join(u.blockedFeatures),
}, { id: u.tenantId, name: u.tenantName });
const levels = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' } as const;

async function workspace(call: Call, id: string): Promise<Item> {
  const params = { id };
  const [t, rights, delegation, access, lop] = await Promise.all([
    call('GET /tenants/:id', { params }), call('GET /tenants/:id/access/delete-rights', { params }), call('GET /tenants/:id/hierarchy', { params }), call('GET /tenants/:id/access', { params }), call('GET /tenants/:id/leave/lop-template', { params }),
  ]);
  const bill = t.subscription?.status ? await call('GET /billing/tenants/:id', { params }) : null;
  const s = t.subscription ?? {};
  return item(t.id, t.name, {
    name: t.name, slug: t.slug, plan: s.planName, planKey: s.plan, status: words(t.status), subscription: words(s.status), subscriptionStatus: s.status, users: t.activeMembers, seats: s.seats, location: t.countryCode, createdAt: t.createdAt, demo: t.isDemo,
    statusReason: t.statusReason, billingCycle: s.billingCycle, unitPrice: s.unitPrice, trialEndsOn: s.trialEndsOn, currentPeriodEnd: s.currentPeriodEnd, cancelAtPeriodEnd: !!s.cancelAtPeriodEnd, readOnly: !!bill?.lockedAt,
    webApp: access.channels.web, mobileApp: access.channels.mobile, areasOff: join(rights.areas.filter((a: any) => !a.allowed).map((a: any) => a.key)),
    nonDelegable: join(delegation.nonDelegableFeatures), superMayCreateEmployees: delegation.superMayCreateEmployees, unpaidLeave: lop.enabledForAll,
    dealUnitPrice: bill?.deal?.unitPrice ?? null, dealDiscount: bill?.deal?.discountPercent ?? null, dealFeatures: join(bill?.deal?.features), dealEndsOn: bill?.deal?.endsOn ?? null, dealPartner: bill?.deal?.partner ?? '', dealNote: bill?.deal?.note ?? '',
  }, { id: t.id, name: t.name });
}

const client = (c: any): Item => item(c.id, c.name, {
  name: c.name, plan: c.planName, status: CLIENT_STATUS_LABEL[c.status as keyof typeof CLIENT_STATUS_LABEL], users: c.users, employees: c.employees, workspaces: c.superWorkspaces, location: c.location, renewsOn: c.nextRenewal, createdAt: c.createdAt, demo: c.isDemo,
}, { id: c.id, name: c.name });
async function oneClient(call: Call, id: string): Promise<Item> {
  const d = await call('GET /clients/:id', { params: { id } });
  const p = d.profile;
  const subs = d.workspaces.map((w: any) => w).filter((w: any) => w.subscription);
  return item(p.id, p.name, {
    name: p.name, plan: subs[0]?.plan?.name ?? null, status: d.statusLabel, users: d.totals.users, employees: d.totals.employees, workspaces: d.totals.superWorkspaces, location: [p.address?.city, p.countryCode].filter(Boolean).join(', '), renewsOn: subs[0]?.subscription.currentPeriodEnd ?? null, createdAt: p.createdAt, demo: p.isDemo,
    legalName: p.legalName, industry: p.industry, description: p.description, website: p.website, linkedin: p.linkedin, email: p.email, phone: p.phone, whatsapp: p.whatsapp, foundedYear: p.foundedYear, companySize: p.companySize,
    ...flat({ address: { line1: null, line2: null, city: null, state: null, postalCode: null, country: null, ...p.address }, primaryContact: { name: null, title: null, email: null, phone: null, ...p.primaryContact } }), tags: join(p.tags), accountManagerId: p.accountManagerId, accountManager: d.accountManager?.name ?? null, archived: !!p.archivedAt,
  }, { id: p.id, name: p.name });
}

const plan = (p: any): Item => {
  const price = (k: string) => (p.quoteOnly ? 'On request' : p.prices.map((x: any) => `${x.currency} ${x[k]}`).join(', '));
  return item(p.key, p.name, {
    name: p.name, status: p.retiredAt ? 'Retired' : p.archivedAt ? 'Archived' : p.isPublic ? 'Public' : 'Not public', monthly: price('monthly'), annual: price('annualPerMonth'), minimumSeats: p.minimumSeats, trialDays: p.trialDays,
    modules: p.features.filter((f: any) => f.limitValue === null).length, workspaces: p.tenants, tagline: p.tagline ?? '', quoteOnly: p.quoteOnly, isPublic: p.isPublic, sortOrder: p.sortOrder,
    features: join(p.features.filter((f: any) => f.limitValue === null).map((f: any) => f.key)), trialFeatures: join(p.trialFeatures), archived: !!p.archivedAt, retired: !!p.retiredAt,
  });
};
const thePlan = async (call: Call, key: string) => (await call<any[]>('GET /plans')).find((p) => p.key === key);

const ticket = (t: any): Item => item(t.id, `${t.ticketId} ${t.subject}`, {
  ticket: t.ticketId, subject: t.subject, client: t.workspace.name, raisedBy: t.raisedBy.name, category: t.category.label, status: t.statusLabel, state: t.status, assignee: t.assignee?.name, assigneeId: t.assignee?.id, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, type: t.typeLabel, level: t.raisedBy.levelLabel,
}, { id: t.workspace.id, name: t.workspace.name });

const article = (a: any): Item => item(a.id, a.title, { title: a.title, category: a.categoryName, kind: a.kind, status: a.statusLabel, state: a.status, audiences: join(a.audiences), company: a.company?.name ?? a.company ?? null, views: a.views, helpful: a.yes, notHelpful: a.no, updatedAt: a.updatedAt });
const enquiry = (e: any): Item => item(e.id, `${e.name}, ${e.company}`, {
  name: e.name, company: e.company, email: e.email, phone: e.phone, topic: WEBSITE_ENQUIRY_TOPIC_LABELS[e.topic as keyof typeof WEBSITE_ENQUIRY_TOPIC_LABELS], message: e.message, status: words(e.status), state: e.status, note: e.note ?? '', createdAt: e.createdAt,
});

/** A statutory pack's settings are nested differently per country, so each single value is a row. */
function leaves(v: unknown, path: string[] = []): { path: string[]; value: string | number | boolean | null }[] {
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => leaves(x, [...path, k]));
  return [{ path, value: v as never }];
}

const SETTINGS: [key: string, label: string, read: (call: Call) => Promise<Record<string, unknown>>][] = [
  ...([['workspaceDefaults', 'New workspaces'], ['userDefaults', 'New users'], ['communication', 'Support and replies'], ['security', 'Console security'], ['notifications', 'Reminders'], ['branding', 'Console name and colour']] as const)
    .map(([k, label]): (typeof SETTINGS)[number] => [k, label, async (call) => flat({ [k]: (await call('GET /settings'))[k] })]),
  ['billing', 'Billing rules', async (call) => { const { seller: _, ...b } = await call('GET /billing/settings'); return flat({ billing: b }); }],
  ['seller', 'Seller on invoices', async (call) => flat({ seller: { addressLine2: '', ...(await call('GET /billing/settings')).seller } })],
  ['help', 'Help and queries', async (call) => flat({ help: (await call('GET /help')).settings })],
  ['emailStudio', 'Email Studio rules', async (call) => { const { updatedAt: _a, updatedBy: _b, brand, ...s } = await call('GET /email-studio/settings'); return flat({ emailStudio: { ...s, brand: { companyName: '', tagline: '', website: '', email: '', primary: '', footerText: '', ...brand } } }); }],
  ['websiteSeo', 'Website search texts', async (call) => { const { pages: _p, imageAlts: _i, ...s } = (await call('GET /website')).seo; return flat({ websiteSeo: s }); }],
  ['websiteAnalytics', 'Website analytics', async (call) => flat({ websiteAnalytics: (await call('GET /website')).analytics })],
  ['websiteContact', 'Website contact details', async (call) => flat({ websiteContact: (await call('GET /website')).contact })],
  ['samConnect', 'SampConnect for everyone', async (call) => { const s = await call('GET /sam-connect'); return { samConnect__enabled: s.enabled, samConnect__ready: s.configured }; }],
];
const setting = async (call: Call, [key, label, read]: (typeof SETTINGS)[number]) => item(key, label, { name: label, section: key, ...(await read(call)) });

export const LISTS: List[] = [
  // ---- Overview
  { resource: 'figures', label: 'Key figures', group: 'Overview', scope: 'stats.read', description: 'The numbers of the Console dashboard for the last 30 days. Demo clients are left out.', columns: columns({ name: 'Figure', value: 'Value', area: 'Area' }),
    all: async (call) => {
      const [c, r] = await Promise.all([call('GET /command-center'), call('GET /billing/revenue')]);
      const of = (area: string, v: Record<string, unknown>) => Object.entries(v).filter(([, x]) => x === null || typeof x !== 'object').map(([k, x]) => item(`${area}~${k}`, words(k), { name: words(k), value: x === null ? 'Not enough data' : String(x), area }));
      return [...of('Workspaces', c.workspaces), ...of(`Revenue, ${c.currency}`, c.revenue), ...of('Subscriptions now', r.subscriptions), ...Object.entries(r.mrr as Record<string, string>).map(([k, v]) => item(`mrr~${k}`, `Monthly revenue in ${k}`, { name: `Monthly revenue in ${k}`, value: v, area: 'Revenue by currency' }))];
    } },
  { resource: 'activity', label: 'Recent activity', group: 'Overview', scope: 'stats.read', columns: columns({ at: 'When|date', title: 'What', company: 'Client', who: 'Details', status: 'Result|status' }),
    all: async (call) => (await call<any[]>('GET /activity', { query: { limit: 100 } })).map((a) => item(a.id, a.title, { at: a.at, title: a.title, company: a.company, who: a.user, status: words(a.status) })) },
  { resource: 'alerts', label: 'Alerts', group: 'Overview', scope: 'stats.read', columns: columns({ title: 'Alert', detail: 'Details', level: 'Level|status', count: 'Count|number' }),
    all: async (call) => (await call('GET /alerts')).items.map((a: any) => item(a.key, a.title, { title: a.title, detail: a.detail, level: words(a.level), count: a.count })) },
  { resource: 'reports', label: 'Reports', group: 'Overview', scope: 'stats.read', description: 'The Console’s reports for the last twelve months.', details: true, columns: columns({ name: 'Report' }),
    all: async () => REPORT_KINDS.map((k) => item(k, `${words(k)} report`, { name: `${words(k)} report` })),
    sections: async (call, id) => {
      const r = await call('GET /reports/:kind', { params: { kind: id } });
      const cols = r.table.columns.slice(0, 20);
      return [{ kind: 'facts', title: `${r.from} to ${r.to}`, facts: r.summary.slice(0, 60).map((s: any) => ({ label: s.label, value: s.value })) }, { kind: 'table', title: 'By month', columns: cols.map((c: any) => ({ key: c.key, label: c.label, kind: 'text' })), rows: r.table.rows.slice(0, 200) }];
    } },

  // ---- Clients
  { resource: 'organisations', label: 'Clients', group: 'Clients', scope: 'clients.read', description: 'Companies. Each one has one or more workspaces.', details: true,
    columns: columns({ name: 'Company', plan: 'Plan', status: 'Status|status', users: 'Users|number', employees: 'Employees|number', workspaces: 'Workspaces|number', location: 'Location', renewsOn: 'Next renewal|date', createdAt: 'Registered|date', demo: 'Demo|boolean' }),
    page: async (call, q) => { const r = await call('GET /clients', { query: { q: q.q, sort: 'name', dir: 'asc', limit: q.limit, offset: q.offset } }); return { items: r.items.map(client), total: r.total }; },
    one: oneClient,
    sections: async (call, id) => {
      const d = await call('GET /clients/:id', { params: { id } });
      return [
        { kind: 'facts', title: 'Numbers', facts: [...Object.entries(d.totals as Record<string, number>).map(([k, v]) => ({ label: words(k), value: v, kind: 'number' as const })), { label: 'Open help queries', value: d.support.openTickets, kind: 'number' as const }, { label: 'Monthly revenue', value: money(d.money?.mrr) }, { label: 'Paid so far', value: money(d.money?.revenue) }, { label: 'Outstanding', value: money(d.money?.outstanding) }] },
        table('Workspaces', { name: 'Workspace', plan: 'Plan', status: 'Status|status', users: 'Users|number', employees: 'Employees|number', renews: 'Period ends|date', last: 'Last activity|date' }, d.workspaces.map((w: any) => ({ name: w.name, plan: w.plan?.name ?? null, status: words(w.status), users: w.counts.users, employees: w.counts.employees, renews: w.subscription?.currentPeriodEnd ?? null, last: w.lastActivityAt }))),
        table('People with Super Workspace access', { name: 'Name', email: 'Email' }, d.superWorkspaceAdmins.map((a: any) => ({ name: a.name, email: a.email }))),
      ];
    } },
  { resource: 'workspaces', label: 'Workspaces', group: 'Clients', scope: 'clients.read', description: 'Subscription, apps, modules and rights of each client workspace.', details: true,
    columns: columns({ name: 'Workspace', plan: 'Plan', status: 'Status|status', subscription: 'Subscription|status', seats: 'Seats|number', users: 'Active users|number', location: 'Country', createdAt: 'Created|date', demo: 'Demo|boolean' }),
    page: async (call, q) => {
      const r = await call('GET /tenants', { query: { q: q.q, limit: q.limit, cursor: q.after } });
      return { items: r.items.map((t: any) => item(t.id, t.name, { name: t.name, plan: words(t.plan), status: words(t.status), subscription: words(t.subscriptionStatus), subscriptionStatus: t.subscriptionStatus, seats: t.seats, users: t.activeMembers, location: t.countryCode, createdAt: t.createdAt, demo: t.isDemo }, { id: t.id, name: t.name })), next: r.nextCursor };
    },
    one: workspace,
    sections: async (call, id) => {
      const params = { id };
      const [t, limits, history] = await Promise.all([call('GET /tenants/:id', { params }), call('GET /tenants/:id/workspace-limits', { params }), call<any[]>('GET /tenants/:id/subscription/history', { params })]);
      const b = t.subscription?.status ? await call('GET /billing/tenants/:id', { params }) : null;
      return [
        { kind: 'facts', title: 'Numbers', facts: [{ label: 'Web address name', value: t.slug }, { label: 'Region', value: t.region }, { label: 'Time zone', value: t.timezone }, { label: 'Currency', value: t.currency }, { label: 'Pending invitations', value: t.pendingInvites, kind: 'number' }, { label: 'Legal entities', value: t.legalEntities, kind: 'number' }, { label: 'AI credits this month', value: t.aiCreditsThisMonth, kind: 'number' }, { label: 'HR Workspaces', value: limits.hr.text }, { label: 'Employee Workspaces', value: limits.employee.text }, { label: 'Last activity', value: t.lastActivityAt, kind: 'date' }, { label: 'Monthly revenue', value: b ? `${b.currency} ${b.mrr}` : null }, { label: 'Payment through', value: b?.provider ?? null }, { label: 'Coupon', value: b?.coupon?.code ?? null }, { label: 'Overdue since', value: b?.pastDueSince ?? null, kind: 'date' }] },
        ...(b ? [
          table('Use of the plan', { name: 'Limit', used: 'Used|number', limit: 'Included', percent: 'Percent|number' }, b.usage.map((u: any) => ({ name: u.name, used: Number(u.used), limit: u.limit === -1 || u.limit === null ? 'No limit' : String(u.limit), percent: u.percent }))),
          table('Add-ons', { name: 'Add-on', quantity: 'Quantity|number', price: 'Price each' }, b.addons.map((a: any) => ({ name: a.name, quantity: a.quantity, price: a.unitPrice }))),
          table('Invoices', { number: 'Number', status: 'Status|status', total: 'Total', due: 'Due|date' }, b.invoices.map((i: any) => ({ number: i.number, status: i.overdue ? 'Overdue' : words(i.status), total: `${i.currency} ${i.total}`, due: i.dueAt }))),
        ] : []),
        table('Subscription history', { at: 'When|date', what: 'What', who: 'Who' }, history.map((h) => ({ at: h.createdAt, what: words(h.action), who: h.actorLabel }))),
        table('Support access', { at: 'Asked|date', by: 'By', reason: 'Reason', status: 'Status|status' }, t.supportAccess.map((s: any) => ({ at: s.createdAt, by: s.requestedBy, reason: s.reason, status: words(s.status) }))),
      ];
    } },
  { resource: 'workspace-modules', label: 'Modules', group: 'Clients', parent: 'workspaces', scope: 'features.read', description: 'What the plan gives, and what was switched for this workspace alone.', columns: columns({ name: 'Module', area: 'Group', inPlan: 'In the plan|boolean', own: 'This workspace', status: 'Now|status', web: 'Web|boolean', mobile: 'Mobile|boolean', blocked: 'People without it|number' }),
    all: async (call, id) => {
      const a = await call('GET /tenants/:id/access', { params: { id } });
      return a.features.map((f: any) => item(`${id}~${f.key}`, f.name, { name: f.name, area: words(f.module), core: !!f.core, inPlan: f.inPlan, state: f.override === null ? 'plan' : f.override ? 'on' : 'off', own: f.override === null ? 'As in the plan' : f.override ? 'Always on' : 'Always off', status: onOff(f.effective), web: !a.channels.webOff.includes(f.key), mobile: !a.channels.mobileOff.includes(f.key), blocked: f.blockedMembers }));
    } },
  { resource: 'workspace-pages', label: 'Modules and pages by level', group: 'Clients', parent: 'workspaces', scope: 'features.read', description: 'Who sees what: the Super Workspace, HR Workspaces and Employee Workspaces.', columns: columns({ name: 'Module or page', area: 'Group', super: 'Super|status', hr: 'HR|status', employee: 'Employee|status', locked: 'Locked|boolean' }),
    all: async (call, id) => (await call('GET /configuration/:tenantId', { params: { tenantId: id } })).rows.map((r: any) => item(`${id}~${r.key}`, r.name, { name: r.parent ? `${name.get(r.parent) ?? words(r.parent)}: ${r.name}` : r.name, area: words(r.module), core: !!r.core, super: onOff(r.levels.super?.on), hr: onOff(r.levels.hr?.on), employee: onOff(r.levels.employee?.on), superOn: !!r.levels.super?.on, hrOn: !!r.levels.hr?.on, employeeOn: !!r.levels.employee?.on, locked: !!r.locked })) },
  { resource: 'workspace-permissions', label: 'Permissions', group: 'Clients', parent: 'workspaces', scope: 'features.read', columns: columns({ name: 'Permission', area: 'Group', sensitive: 'Sensitive|boolean', status: 'Status|status', roles: 'Roles with it|number', members: 'People with it|number' }),
    all: async (call, id) => (await call('GET /tenants/:id/access', { params: { id } })).permissions.map((p: any) => item(`${id}~${p.key}`, p.description, { name: p.description, area: p.module, sensitive: p.sensitive, status: onOff(p.enabled), roles: p.roles, members: p.members })) },
  { resource: 'workspace-clocks', label: 'Attendance machine makes', group: 'Clients', parent: 'workspaces', scope: 'integrations.read', columns: columns({ name: 'Make', status: 'Allowed|status', devices: 'Machines|number' }),
    all: async (call, id) => (await call('GET /tenants/:id/devices', { params: { id } })).integrations.map((d: any) => item(`${id}~${d.key}`, d.name, { name: d.name, status: onOff(d.enabled), devices: d.devices })) },
  { resource: 'workspace-integrations', label: 'Integrations', group: 'Clients', parent: 'workspaces', scope: 'integrations.read', columns: columns({ name: 'Integration', category: 'Category', access: 'Access', connected: 'Connected|number', errors: 'Errors|number' }),
    all: async (call, id) => (await call('GET /integration-catalogue/companies/:id', { params: { id } })).providers.map((p: any) => item(`${id}~${p.key}`, p.name, { name: p.name, category: words(p.category), access: p.accessLabel, connected: p.connected, errors: p.errors })) },
  { resource: 'users', label: 'Users', group: 'Clients', scope: 'users.read', details: true, columns: columns({ name: 'Name', email: 'Email', workspace: 'Workspace', roles: 'Access', status: 'Status|status', twoStep: 'Two-step|boolean', locked: 'Locked|boolean', lastLoginAt: 'Last sign-in|date', joinedAt: 'Joined|date' }),
    page: async (call, q) => { const r = await call('GET /users', { query: { q: q.q, limit: q.limit, offset: q.offset } }); return { items: r.items.map(user), total: r.total }; },
    one: async (call, id) => { const u = (await call('GET /tenants/:id/users', { params: { id: id.split('~')[0]! }, query: { limit: 200 } })); let found = u.items; for (let offset = 200; offset < u.total && !found.some((x: any) => x.membershipId === id.split('~')[1]); offset += 200) found = (await call('GET /tenants/:id/users', { params: { id: id.split('~')[0]! }, query: { limit: 200, offset } })).items; const m = found.find((x: any) => x.membershipId === id.split('~')[1]); return m ? user(m) : null; } },
  { resource: 'features', label: 'Features', group: 'Clients', scope: 'features.read', description: 'Modules and pages for every workspace at once.', columns: columns({ name: 'Feature', module: 'Group', partOf: 'Part of', status: 'Status|status', workspaces: 'Workspaces with it in their plan|number' }),
    all: async (call) => { const { items } = await call('GET /features'); const names = new Map(items.map((f: any) => [f.key, f.name])); return items.map((f: any) => item(f.key, f.name, { name: f.name, module: words(f.module), partOf: f.parent && names.get(f.parent), status: f.core ? 'Always on' : f.state === 'active' ? 'On' : words(f.state), workspaces: f.companies })); } },
  { resource: 'sync', label: 'Access updates', group: 'Clients', scope: 'features.read', description: 'How changes of access reached the apps of each workspace.', columns: columns({ at: 'When|date', workspace: 'Workspace', level: 'Level', what: 'What', status: 'Status|status', attempts: 'Attempts|number', error: 'Problem' }),
    all: async (call) => (await call('GET /access-sync', { query: { limit: 200 } })).items.map((e: any) => { const what = [...e.areas, ...e.actions].map(words).join(', ') || 'Change'; return item(e.id, what.slice(0, 200), { at: e.createdAt, workspace: e.tenantName ?? 'All', level: e.levelLabel, what, by: e.actorLabel, status: words(e.status), state: e.status, attempts: e.attempts, error: e.lastError }, e.tenantId && { id: e.tenantId, name: e.tenantName ?? '' }); }) },

  // ---- Revenue
  { resource: 'plans', label: 'Plans', group: 'Revenue', scope: 'plans.read', details: true, columns: columns({ name: 'Plan', status: 'Status|status', monthly: 'Per user, monthly', annual: 'Per user a month, paid yearly', minimumSeats: 'Minimum users|number', trialDays: 'Trial days|number', modules: 'Modules|number', workspaces: 'Workspaces on it|number' }),
    all: async (call) => (await call<any[]>('GET /plans')).map(plan),
    sections: async (call, key) => {
      const i = await call('GET /plans/:key/impact', { params: { key } });
      return [{ kind: 'facts', title: 'Who is on it', facts: [...Object.entries(i.subscribers as Record<string, number>).map(([k, v]) => ({ label: words(k), value: v, kind: 'number' as const })), { label: 'Monthly revenue', value: money(i.mrr) }] }, table('Workspaces', { name: 'Workspace', status: 'Subscription|status', seats: 'Seats|number' }, i.companies.map((c: any) => ({ name: c.name, status: words(c.status), seats: c.seats })))];
    } },
  { resource: 'plan-prices', label: 'Prices', group: 'Revenue', parent: 'plans', scope: 'plans.read', columns: columns({ currency: 'Currency', monthly: 'Per user, monthly', annualPerMonth: 'Per user a month, paid yearly' }),
    all: async (call, key) => { const p = await thePlan(call, key); return !p || p.quoteOnly ? [] : ['INR', 'USD'].map((c) => { const x = p.prices.find((y: any) => y.currency === c); return item(`${key}~${c}`, `${p.name}, ${c}`, { currency: c, monthly: x?.monthly ?? null, annualPerMonth: x?.annualPerMonth ?? null }); }); } },
  { resource: 'plan-limits', label: 'Limits', group: 'Revenue', parent: 'plans', scope: 'plans.read', columns: columns({ name: 'Limit', shown: 'Included', policy: 'When it is reached', priceINR: 'Price above it, INR', priceUSD: 'Price above it, USD' }),
    all: async (call, key) => { const p = await thePlan(call, key); return !p ? [] : LIMIT_FEATURES.map((f) => { const v = p.features.find((x: any) => x.key === f.key)?.limitValue ?? null; const o = p.overage?.[f.key]; return item(`${key}~${f.key}`, `${p.name}, ${f.name}`, { key: f.key, name: f.name, value: v, shown: v === null ? 'Not set' : v === -1 ? 'No limit' : String(v), policy: o?.policy === 'overage' ? 'Goes on at a price' : 'Stops', policyKey: o?.policy ?? 'block', priceINR: o?.prices?.INR ?? null, priceUSD: o?.prices?.USD ?? null }); }); } },
  { resource: 'plan-requests', label: 'Plan requests', group: 'Revenue', scope: 'plans.read', columns: columns({ workspace: 'Workspace', plan: 'Asks for', now: 'Has now', seats: 'Seats|number', status: 'Status|status', by: 'Asked by', note: 'Message', createdAt: 'Asked|date' }),
    all: async (call) => (await call<any[]>('GET /plan-requests')).map((r) => item(r.id, `${r.tenantName}, ${r.planName}`, { workspace: r.tenantName, plan: r.planName, now: r.currentPlanName, seats: r.seats, billingCycle: r.billingCycle, status: words(r.status), state: r.status, by: r.requestedBy, note: r.message, createdAt: r.createdAt, decisionNote: r.decisionNote, decidedBy: r.decidedBy }, { id: r.tenantId, name: r.tenantName })) },
  { resource: 'addons', label: 'Add-ons', group: 'Revenue', scope: 'plans.read', columns: columns({ name: 'Add-on', gives: 'Gives', monthly: 'Monthly', annual: 'A month, paid yearly', plans: 'For plans', status: 'Status|status', workspaces: 'Workspaces|number' }),
    all: async (call) => (await call<any[]>('GET /billing/addons')).map((a) => { const p = (c: string, k: string) => a.prices.find((x: any) => x.currency === c)?.[k] ?? null; return item(a.key, a.name, { name: a.name, description: a.description, gives: `${a.kind === 'limit' ? `${a.unitQuantity} more: ` : ''}${name.get(a.featureKey) ?? a.featureKey}`, unitQuantity: a.unitQuantity, monthly: a.prices.map((x: any) => `${x.currency} ${x.monthly}`).join(', '), annual: a.prices.map((x: any) => `${x.currency} ${x.annualPerMonth}`).join(', '), monthlyINR: p('INR', 'monthly'), annualINR: p('INR', 'annualPerMonth'), monthlyUSD: p('USD', 'monthly'), annualUSD: p('USD', 'annualPerMonth'), plans: a.planKeys.length ? a.planKeys.map(words).join(', ') : 'All', planKeys: join(a.planKeys), isPublic: a.isPublic, status: a.archived ? 'Archived' : a.isPublic ? 'Public' : 'Not public', archived: a.archived, workspaces: a.workspaces }); }) },
  { resource: 'coupons', label: 'Coupons', group: 'Revenue', scope: 'subscriptions.read', columns: columns({ code: 'Code', name: 'Name', discount: 'Discount', duration: 'Runs', redeemed: 'Used|number', maximum: 'At most|number', validUntil: 'Until|date', partner: 'Partner', status: 'Status|status' }),
    all: async (call) => (await call<any[]>('GET /billing/coupons')).map((c) => item(c.id, c.code, { code: c.code, name: c.name, discount: c.kind === 'percent' ? `${c.value}%` : `${c.currency} ${c.value}`, duration: c.duration === 'repeating' ? `${c.cycles} periods` : words(c.duration), redeemed: c.redeemed, maximum: c.maxRedemptions, validUntil: c.validUntil, partner: c.partner, status: onOff(c.active) })) },
  { resource: 'invoices', label: 'Invoices', group: 'Revenue', scope: 'subscriptions.read', columns: columns({ number: 'Number', workspace: 'Workspace', kind: 'Kind', status: 'Status|status', currency: 'Currency', total: 'Total', issuedAt: 'Issued|date', dueAt: 'Due|date', paidAt: 'Paid|date', reference: 'Payment reference' }),
    all: async (call) => (await call<any[]>('GET /billing/invoices')).map(invoice) },
  { resource: 'credit-notes', label: 'Refunds and credit notes', group: 'Revenue', scope: 'subscriptions.read', columns: columns({ number: 'Number', workspace: 'Workspace', invoice: 'Invoice', amount: 'Amount', method: 'How', status: 'Status|status', reason: 'Reason', createdAt: 'When|date', by: 'By' }),
    all: async (call) => (await call<any[]>('GET /credit-notes')).map((n) => item(n.id, n.number, { number: n.number, workspace: n.workspace, invoice: n.invoiceNumber, amount: `${n.currency} ${n.amount}`, method: words(n.method), status: words(n.status), reason: n.reason, createdAt: n.createdAt, by: n.createdBy }, { id: n.tenantId, name: n.workspace })) },
  { resource: 'payment-events', label: 'Payment messages', group: 'Revenue', scope: 'subscriptions.read', description: 'What Razorpay and Stripe reported, newest first.', columns: columns({ at: 'When|date', provider: 'From', type: 'Message', status: 'Result|status', detail: 'Details' }),
    all: async (call) => (await call<any[]>('GET /billing/payment-events')).map((e) => item(e.eventId, e.type, { at: e.receivedAt, provider: words(e.provider), type: e.type, status: words(e.status), detail: typeof e.detail === 'object' && e.detail ? JSON.stringify(e.detail) : e.detail })) },

  // ---- Support
  { resource: 'tickets', label: 'Help queries', group: 'Support', scope: 'tickets.read', details: true, columns: columns({ ticket: 'Number', subject: 'Subject', client: 'Workspace', raisedBy: 'From', category: 'Category', status: 'Status|status', assignee: 'Assigned to', createdAt: 'Sent|date', lastMessageAt: 'Last message|date' }),
    all: async (call) => (await call('GET /help/queries')).items.map(ticket),
    one: async (call, id) => ticket(await call('GET /help/queries/:id/view', { params: { id } })),
    sections: async (call, id) => {
      const t = await call('GET /help/queries/:id/view', { params: { id } });
      const who = (m: any) => (m.author ? `${m.author.name}${m.author.workspace ? `, ${m.author.workspace}` : ''}` : 'SampCrew');
      return [{ kind: 'facts', title: 'Query', facts: [{ label: 'Email', value: t.raisedBy.email }, { label: 'Page', value: t.page }, { label: 'Feature', value: t.feature && (name.get(t.feature) ?? t.feature) }, { label: 'Question', value: String(t.description ?? '').slice(0, 4000) }] }, { kind: 'messages', title: 'Conversation', messages: t.messages.slice(-300).map((m: any) => ({ who: who(m), at: m.createdAt, text: m.body + (m.files.length ? `\n(${m.files.length} files, to be opened in the SampCrew console)` : ''), ...(m.kind === 'note' ? { note: 'Internal note' } : m.kind === 'event' ? { note: 'Event' } : {}) })) }];
    } },
  { resource: 'help-articles', label: 'Help articles', group: 'Support', scope: 'tickets.read', details: true, columns: columns({ title: 'Article', category: 'Category', kind: 'Kind', status: 'Status|status', company: 'Company', views: 'Views|number', helpful: 'Helpful|number', notHelpful: 'Not helpful|number', updatedAt: 'Changed|date' }),
    all: async (call) => (await call('GET /help/manage')).articles.map(article),
    one: async (call, id) => {
      const [a, m] = await Promise.all([call('GET /help/manage/articles/:id', { params: { id } }), call('GET /help/manage')]);
      const summary = m.articles.find((x: any) => x.id === id) ?? { ...a, statusLabel: words(a.status), categoryName: null };
      const base = article(summary);
      return item(a.id, a.title, { ...base.fields, slug: a.slug, categoryId: a.categoryId, summary: a.summary, body: a.body, feature: a.feature, keywords: join(a.keywords), href: a.href, videoUrl: a.videoUrl, imageUrl: a.imageUrl, related: join(a.related), sort: a.sort, notes: a.notes, featured: a.featured, pinned: a.pinned, priority: a.priority, internal: a.internal, author: a.author, version: a.version });
    },
    sections: async (call, id) => {
      const a = await call('GET /help/manage/articles/:id', { params: { id } });
      return [
        ...(a.steps.length ? [table('Steps', { title: 'Step', body: 'Text' }, a.steps.map((s: any) => ({ title: s.title, body: s.body ?? '' })))] : []),
        ...(a.faqs.length ? [table('Questions and answers', { question: 'Question', answer: 'Answer' }, a.faqs.map((f: any) => ({ question: f.question, answer: f.answer })))] : []),
      ];
    } },
  { resource: 'article-versions', label: 'Earlier versions', group: 'Support', parent: 'help-articles', scope: 'tickets.read', columns: columns({ version: 'Version|number', title: 'Title', who: 'By', note: 'Note', at: 'When|date' }),
    all: async (call, id) => (await call<any[]>('GET /help/manage/articles/:id/revisions', { params: { id } })).map((r) => item(`${id}~${r.id}`, `Version ${r.version}`, { version: r.version, title: r.title, who: r.by, note: r.note, at: r.at })) },
  { resource: 'help-categories', label: 'Help categories', group: 'Support', scope: 'tickets.read', columns: columns({ name: 'Category', description: 'Description', parent: 'Inside', audience: 'For', articles: 'Articles|number', status: 'Status|status' }),
    all: async (call) => { const { categories: c } = await call('GET /help/manage'); return c.map((x: any) => item(x.id, x.name, { name: x.name, key: x.key, description: x.description, icon: x.icon, parentId: x.parentId, parent: c.find((y: any) => y.id === x.parentId)?.name ?? null, audiences: join(x.audiences), audience: x.audiences.map(words).join(', '), feature: x.feature, sort: x.sort, articles: x.count, status: words(x.status), state: x.status })); } },
  { resource: 'query-categories', label: 'Query categories', group: 'Support', scope: 'tickets.read', columns: columns({ label: 'Category', description: 'Description', toConsole: 'Goes straight to SampCrew Support|boolean', active: 'In use|boolean' }),
    all: async (call) => (await call('GET /help/manage')).queryCategories.map((c: any) => item(c.id, c.label, { label: c.label, key: c.key, description: c.description, toConsole: c.toConsole, active: c.active, sort: c.sort })) },
  { resource: 'help-notices', label: 'Notices', group: 'Support', scope: 'tickets.read', details: true, description: 'Known issues, maintenance and news shown in the apps.', columns: columns({ title: 'Notice', kindLabel: 'Kind', stateLabel: 'State|status', severity: 'Severity', audience: 'For', published: 'Published|boolean', active: 'Shown now|boolean', updatedAt: 'Changed|date' }),
    all: async (call) => (await call<any[]>('GET /help/manage/notices')).map((n) => item(n.id, n.title, { title: n.title, kind: n.kind, kindLabel: n.kindLabel, body: n.body, state: n.state, stateLabel: n.stateLabel, severity: n.severity, modules: join(n.modules), audiences: join(n.audiences), audience: n.audiences.map(words).join(', '), startsAt: moment(n.startsAt), endsAt: moment(n.endsAt), banner: n.banner, published: n.published, active: n.active, articleSlug: n.articleSlug, updatedAt: n.updatedAt })),
    sections: async (call, id) => { const n = (await call<any[]>('GET /help/manage/notices')).find((x) => x.id === id); return [{ kind: 'messages', title: 'Updates', messages: (n?.updates ?? []).map((u: any) => ({ who: u.stateLabel, at: u.at, text: u.text })) }]; } },
  { resource: 'walkthroughs', label: 'Walkthroughs', group: 'Support', scope: 'tickets.read', details: true, columns: columns({ title: 'Walkthrough', route: 'Page', audience: 'For', count: 'Steps|number', active: 'In use|boolean' }),
    all: async (call) => (await call<any[]>('GET /help/manage/walkthroughs')).map((w) => item(w.id, w.title, { title: w.title, key: w.key, route: w.route, feature: w.feature, audiences: join(w.audiences), audience: w.audiences.map(words).join(', '), count: w.steps.length, steps: lines(w.steps.map((s: any) => [s.target ?? '', s.title, s.body].map((x: string) => x.replace(/[|\n]/g, ' ')).join(' | '))), active: w.active })),
    sections: async (call, id) => [table('Steps', { title: 'Step', body: 'Text', target: 'Points at' }, ((await call<any[]>('GET /help/manage/walkthroughs')).find((w) => w.id === id)?.steps ?? []).map((s: any) => ({ title: s.title, body: s.body, target: s.target })))] },
  { resource: 'help-companies', label: 'Companies’ own help', group: 'Support', scope: 'tickets.read', description: 'Whether a company may publish help articles of its own.', columns: columns({ name: 'Company', publishing: 'Publishing', level: 'Who may write', articles: 'Articles|number', waiting: 'Waiting for approval|number' }),
    all: async (call) => (await call<any[]>('GET /help/manage/organizations')).map((o) => item(o.tenantId, o.name, { name: o.name, publish: o.publish, publishing: { off: 'Off', approval: 'After approval', direct: 'At once' }[o.publish as 'off'], levels: join(o.levels), level: o.levels.map((l: 'super') => levels[l]).join(', '), articles: o.articles, waiting: o.waiting }, { id: o.tenantId, name: o.name })) },
  { resource: 'help-reviews', label: 'Articles to approve', group: 'Support', scope: 'tickets.read', columns: columns({ title: 'Article', company: 'Company', author: 'Written by', kind: 'Kind', submittedAt: 'Sent|date' }),
    all: async (call) => (await call<any[]>('GET /help/manage/reviews')).map((a) => item(a.id, a.title, { title: a.title, company: a.company.name, author: a.author, kind: words(a.kind), submittedAt: a.submittedAt }, a.company)) },
  { resource: 'help-feedback', label: 'Feedback on articles', group: 'Support', scope: 'tickets.read', columns: columns({ article: 'Article', comment: 'Comment', company: 'Company', level: 'From', at: 'When|date', reviewed: 'Looked at|boolean' }),
    all: async (call) => (await call<any[]>('GET /help/manage/feedback')).map((f) => item(f.id, f.articleTitle, { article: f.articleTitle, comment: f.comment, company: f.company, level: words(f.level), at: f.at, reviewed: f.reviewed })) },
  { resource: 'enquiries', label: 'Website enquiries', group: 'Support', scope: 'enquiries.read', columns: columns({ name: 'Name', company: 'Company', email: 'Email', phone: 'Phone', topic: 'Topic', message: 'Message', status: 'Status|status', note: 'Note', createdAt: 'Received|date' }),
    page: async (call, q) => {
      // The Console pages enquiries by 25, so a page here may need parts of several of those.
      const found: any[] = [];
      let page = Math.floor(q.offset / 25) + 1;
      const skip = q.offset % 25;
      let total = 0;
      do { const r = await call('GET /website/enquiries', { query: { q: q.q, page } }); total = r.total; found.push(...r.items); page += 1; } while (found.length < skip + q.limit && (page - 1) * 25 < total);
      return { items: found.slice(skip, skip + q.limit).map(enquiry), total };
    },
    one: async (call, id) => { for (let page = 1; ; page++) { const r = await call('GET /website/enquiries', { query: { page } }); const e = r.items.find((x: any) => x.id === id); if (e) return enquiry(e); if (page * 25 >= r.total) return null; } } },

  // ---- Integrations
  { resource: 'devices', label: 'Attendance machines', group: 'Integrations', scope: 'integrations.read', columns: columns({ name: 'Machine', workspace: 'Workspace', make: 'Make', serial: 'Serial number', place: 'Place', status: 'Status|status', lastSeenAt: 'Last contact|date', punches: 'Punches in 7 days|number', error: 'Problem', paused: 'Why paused' }),
    all: async (call) => (await call('GET /devices')).items.map((d: any) => item(`${d.tenantId}~${d.id}`, d.name, { name: d.name, workspace: d.tenantName, make: `${words(d.vendor)}${d.model ? ` ${d.model}` : ''}`, serial: d.serialNumber, place: d.locationName, status: words(d.status), lastSeenAt: d.lastSeenAt, punches: d.punches7d, error: d.lastError, paused: d.pausedReason, isPaused: !!d.pausedAt }, { id: d.tenantId, name: d.tenantName })) },
  { resource: 'sampconnect', label: 'SampConnect', group: 'Integrations', scope: 'integrations.read', details: true, description: 'Which workspaces use SampConnect, and what they may use there.', columns: columns({ name: 'Workspace', status: 'Status|status', people: 'People|number', synced: 'Ready|number', failed: 'Failed|number', may: 'May use', lastSuccessAt: 'Last update|date', error: 'Problem' }),
    all: async (call) => (await call('GET /sam-connect')).companies.map((c: any) => item(c.tenantId, c.name, { name: c.name, status: words(c.syncStatus), people: c.people.total, synced: c.people.synced, failed: c.people.failed, may: Object.entries(c.allowed).filter(([, v]) => v).map(([k]) => words(k)).join(', '), allowed: join(Object.entries(c.allowed).filter(([, v]) => v).map(([k]) => k)), off: c.syncStatus === 'disabled', lastSuccessAt: c.lastSuccessAt, error: c.lastError }, { id: c.tenantId, name: c.name })),
    sections: async (call, id) => [table('People', { name: 'Name', email: 'Email', level: 'Level', status: 'Status|status', error: 'Problem', at: 'Updated|date' }, (await call<any[]>('GET /sam-connect/companies/:id/people', { params: { id } })).map((p) => ({ name: p.name, email: p.email, level: words(p.level), status: words(p.status), error: p.error, at: p.syncedAt })))] },
  { resource: 'career-sites', label: 'Career websites', group: 'Integrations', scope: 'integrations.read', columns: columns({ company: 'Workspace', site: 'Website', url: 'Address', status: 'Status|status', received: 'Applications in 7 days|number', total: 'All applications|number', failed: 'Failed|number', lastReceivedAt: 'Last one|date', error: 'Problem' }),
    all: async (call) => (await call('GET /career-integrations')).rows.map((r: any) => item(r.tenantId, r.company, { company: r.company, site: r.websiteName, url: r.websiteUrl, status: !r.enabled ? 'Off' : r.connected ? 'Connected' : 'Not connected', received: r.received7d, total: r.total, failed: r.failed, lastReceivedAt: r.lastReceivedAt, error: r.lastError }, { id: r.tenantId, name: r.company })) },
  { resource: 'integration-catalogue', label: 'Integration catalogue', group: 'Integrations', scope: 'integrations.read', columns: columns({ name: 'Integration', category: 'Category', build: 'Kind', own: 'Added by you|boolean', status: 'Status|status', companies: 'Workspaces|number', errors: 'Errors|number' }),
    all: async (call) => (await call('GET /integration-catalogue')).providers.map((p: any) => item(p.key, p.name, { name: p.name, category: p.categoryName, categoryKey: p.category, description: p.description, build: p.buildLabel, own: p.custom, status: words(p.state), companies: p.companies, errors: p.errors, ...(p.input ? { baseUrl: p.input.baseUrl, auth: p.input.auth, authName: p.input.authName ?? '', testPath: p.input.testPath ?? '', docsUrl: p.input.docsUrl ?? '', instructions: p.input.instructions ?? '' } : {}) })) },
  { resource: 'integration-plans', label: 'Integrations by plan', group: 'Integrations', scope: 'integrations.read', columns: columns({ name: 'Plan', gives: 'Gives', maxConnections: 'Connections at most|number', monthlyCalls: 'Calls a month|number' }),
    all: async (call) => (await call('GET /integration-catalogue')).plans.map((p: any) => item(p.key, p.name, { name: p.name, mode: p.rule.mode, gives: p.rule.mode === 'all' ? 'All integrations' : `${p.rule.categories.length} categories, ${p.rule.providers.length} single ones`, categories: join(p.rule.categories), providers: join(p.rule.providers), addonProviders: join(p.rule.addonProviders), maxConnections: p.rule.maxConnections, monthlyCalls: p.rule.monthlyCalls })) },
  { resource: 'integration-clients', label: 'Integrations by workspace', group: 'Integrations', scope: 'integrations.read', details: true, description: 'What single workspaces get beside their plan.', columns: columns({ name: 'Workspace' }),
    all: async (call) => { const out: Item[] = []; let cursor: string | undefined; do { const r = await call('GET /tenants', { query: { limit: 200, cursor } }); out.push(...r.items.map((t: any) => item(t.id, t.name, { name: t.name }, { id: t.id, name: t.name }))); cursor = r.nextCursor ?? undefined; } while (cursor); return out; },
    one: async (call, id) => { const c = await call('GET /integration-catalogue/companies/:id', { params: { id } }); return item(id, c.name, { name: c.name, granted: join(c.company.granted), blocked: join(c.company.blocked), blockedCategories: join(c.company.blockedCategories), maxConnections: c.company.maxConnections, monthlyCalls: c.company.monthlyCalls, note: c.company.note ?? '' }, { id, name: c.name }); },
    sections: async (call, id) => { const c = await call('GET /integration-catalogue/companies/:id', { params: { id } }); return [{ kind: 'facts', title: 'Use', facts: [{ label: 'Connections', value: `${c.limits.connections} of ${c.limits.maxConnections === -1 ? 'any number' : c.limits.maxConnections}` }, { label: 'Calls this month', value: `${c.limits.callsThisMonth} of ${c.limits.monthlyCalls === -1 ? 'any number' : c.limits.monthlyCalls}` }] }, table('Integrations', { name: 'Integration', access: 'Access', connected: 'Connected|number', errors: 'Errors|number' }, c.providers.map((p: any) => ({ name: p.name, access: p.accessLabel, connected: p.connected, errors: p.errors })))]; } },
  { resource: 'services', label: 'Connected services', group: 'Integrations', scope: 'integrations.read', description: 'Keys and other secrets are never shown or changed here. They stay in the SampCrew console.', columns: columns({ name: 'Service', status: 'Status|status', source: 'Set up', tested: 'Last test|date', result: 'Result|status', changedBy: 'Changed by' }),
    all: async (call) => (await call<any[]>('GET /integrations')).map((i) => item(i.key, words(i.key), { name: words(i.key), key: i.key, status: i.enabled ? 'On' : 'Off', source: { none: 'No', env: 'On the server', environment: 'On the server' }[i.source as 'none'] ?? 'In the Console', tested: i.lastTest?.at ?? i.lastTest?.testedAt ?? null, result: i.lastTest ? (i.lastTest.ok ? 'Working' : 'Failed') : null, changedBy: i.updatedBy })) },

  // ---- Email Studio
  { resource: 'email-clients', label: 'Email by workspace', group: 'Email Studio', scope: 'settings.read', columns: columns({ name: 'Workspace', status: 'Email Studio|status', why: 'Why', sent: 'Sent in 30 days|number', failed: 'Failed in 30 days|number' }),
    all: async (call) => (await call<any[]>('GET /email-studio/companies')).map((c) => item(c.id, c.name, { name: c.name, status: onOff(c.on), why: c.reason, sent: c.sent30d, failed: c.failed30d, access: c.override.access, dailyLimit: c.override.dailyLimit, allowBranding: c.override.allowBranding === null ? 'inherit' : c.override.allowBranding ? 'yes' : 'no', allowCustomHtml: c.override.allowCustomHtml === null ? 'inherit' : c.override.allowCustomHtml ? 'yes' : 'no', disabledCategories: join(c.override.disabledCategories), note: c.override.note ?? '' }, { id: c.id, name: c.name })) },
  { resource: 'email-templates', label: 'Email templates', group: 'Email Studio', scope: 'settings.read', details: true, description: 'The standard emails every workspace starts with.', columns: columns({ name: 'Email', category: 'Category', audience: 'To', trigger: 'Sent when', changed: 'Changed|boolean', status: 'Status|status', updatedAt: 'Last change|date' }),
    all: async (call) => (await call<any[]>('GET /email-studio/templates')).map((t) => item(t.key, t.name, { name: t.name, category: words(t.category), audience: words(t.audience), trigger: t.trigger, changed: t.custom, status: words(t.status), updatedAt: t.updatedAt })),
    one: async (call, id) => {
      const [all, t] = await Promise.all([call<any[]>('GET /email-studio/templates'), call('GET /email-studio/templates/:eventKey', { params: { eventKey: id } })]);
      const s = all.find((x) => x.key === id)!;
      const d = t.template ?? t;
      return item(id, s.name, { name: s.name, category: words(s.category), audience: words(s.audience), trigger: s.trigger, changed: s.custom, status: words(s.status), updatedAt: s.updatedAt, title: d.name, subject: d.subject, preheader: d.preheader ?? '', design: d.design, useBrandColours: !!d.useBrandColours, state: s.status === 'built_in' ? 'active' : s.status });
    } },
  { resource: 'template-texts', label: 'Texts', group: 'Email Studio', parent: 'email-templates', scope: 'settings.read', columns: columns({ place: 'Part', text: 'Text', hidden: 'Hidden|boolean' }),
    all: async (call, id) => { const t = await call('GET /email-studio/templates/:eventKey', { params: { eventKey: id } }); return (t.template ?? t).blocks.flatMap((b: any, i: number) => ['title', 'subtitle', 'text', 'label', 'url'].filter((k) => typeof b[k] === 'string').map((k) => item(`${id}~${i}.${k}`, `${words(b.type)} ${i + 1}, ${words(k).toLowerCase()}`, { place: `${i + 1}. ${words(b.type)}, ${words(k).toLowerCase()}`, text: b[k], hidden: !!b.hidden }))); } },
  { resource: 'email-log', label: 'Email log', group: 'Email Studio', scope: 'stats.read', columns: columns({ at: 'When|date', to: 'To', subject: 'Subject', company: 'Workspace', status: 'Status|status', error: 'Problem' }),
    page: async (call, q) => { const size = 50; const r = await call('GET /email-studio/logs', { query: { q: q.q, limit: size, page: Math.floor(q.offset / size) + 1 } }); const rows = r.rows.slice(q.offset % size, (q.offset % size) + q.limit); const end = q.offset + rows.length; return { items: rows.map((m: any) => item(m.id, m.subject, { at: m.at, to: m.to, subject: m.subject, company: m.company, status: words(m.status), error: m.error })), next: rows.length && end < r.total ? String(end) : null, total: r.total }; } },

  // ---- Security
  { resource: 'admins', label: 'Console admins', group: 'Security', scope: 'admins.read', details: true, description: 'Who can sign in to the SampCrew console. They stay as they are.', columns: columns({ name: 'Name', email: 'Email', role: 'Role', status: 'Status|status', twoStep: 'Two-step sign-in|boolean', locked: 'Locked|boolean', lastLoginAt: 'Last sign-in|date' }),
    all: async (call) => { const [admins, roles] = await Promise.all([call<any[]>('GET /admins'), call<any[]>('GET /roles')]); const r = new Map(roles.map((x) => [x.key, x.name])); return admins.map((a) => item(a.id, a.fullName, { name: a.fullName, email: a.email, role: r.get(a.role) ?? words(a.role), roleKey: a.role, status: words(a.status), twoStep: a.mfaEnabled, locked: a.locked, newPassword: a.mustChangePassword, lastLoginAt: a.lastLoginAt })); } },
  { resource: 'roles', label: 'Console roles', group: 'Security', scope: 'admins.read', columns: columns({ name: 'Role', description: 'Description', rights: 'Rights', admins: 'Admins|number', builtIn: 'Built in|boolean' }),
    all: async (call) => (await call<any[]>('GET /roles')).filter((r) => !r.archived).map((r) => item(r.key, r.name, { name: r.name, description: r.description ?? '', permissions: join(r.permissions), rights: r.permissions.length === perms.size ? 'Everything' : r.permissions.map((p: string) => perms.get(p) ?? p).join(', '), admins: r.admins, builtIn: r.system })) },
  { resource: 'sessions', label: 'Signed-in admins', group: 'Security', scope: 'admins.read', columns: columns({ admin: 'Admin', email: 'Email', device: 'Device', ip: 'IP address', createdAt: 'Since|date', expiresAt: 'Until|date', status: 'Status|status' }),
    all: async (call) => (await call('GET /security')).sessions.map((s: any) => item(s.id, `${s.admin}, ${s.device}`, { admin: s.admin, email: s.email, device: s.device, ip: s.ip, createdAt: s.createdAt, expiresAt: s.expiresAt, status: s.active ? 'Active' : 'Ended' })) },
  { resource: 'sign-ins', label: 'Sign-in history', group: 'Security', scope: 'admins.read', columns: columns({ at: 'When|date', admin: 'Admin', result: 'Result|status', detail: 'Details', ip: 'IP address', device: 'Device' }),
    all: async (call) => (await call('GET /security')).logins.map((l: any, i: number) => item(`${l.at}~${i}`, l.admin ?? 'Unknown', { at: l.at, admin: l.admin, result: l.ok ? 'Ok' : 'Failed', detail: l.detail, ip: l.ip, device: l.device })) },
  { resource: 'warnings', label: 'Security warnings', group: 'Security', scope: 'admins.read', columns: columns({ title: 'Warning', detail: 'Details', level: 'Level|status', at: 'When|date' }),
    all: async (call) => (await call('GET /security')).suspicious.map((s: any, i: number) => item(`${s.key}~${i}`, s.title, { title: s.title, detail: s.detail, level: words(s.level), at: s.at })) },
  { resource: 'password-resets', label: 'Password resets', group: 'Security', scope: 'users.read', columns: columns({ at: 'Asked|date', who: 'Name', email: 'Email', level: 'Level', status: 'Status|status', ip: 'IP address' }),
    page: async (call, q) => { const r = await call('GET /password-resets', { query: { q: q.q, limit: q.limit, offset: q.offset } }); return { items: r.items.map((x: any) => item(x.id, x.email, { at: x.requestedAt, who: x.fullName, email: x.email, level: words(x.level), status: words(x.status), ip: x.ip })), total: r.total }; } },
  { resource: 'audit', label: 'Console audit log', group: 'Security', scope: 'audit.read', description: 'Actions in the Console and from here. What people do inside a client’s workspace stays there.', columns: columns({ at: 'When|date', who: 'Who', what: 'What', area: 'Area', result: 'Result|status', ip: 'IP address' }),
    page: async (call, q) => { const r = await call('GET /audit-log', { query: { q: q.q, cursor: q.after, limit: q.limit } }); return { items: r.items.map((e: any) => item(e.id, e.label, { at: e.at, who: e.actor, what: e.label, area: words(e.area), result: words(e.status), ip: e.ip })), next: r.next }; } },

  // ---- Platform
  { resource: 'system', label: 'System health', group: 'Platform', scope: 'stats.read', columns: columns({ name: 'Part', level: 'Status|status', detail: 'Details' }),
    all: async (call) => (await call('GET /status')).components.map((c: any) => item(c.key, c.name, { name: c.name, level: words(c.level), detail: c.detail })) },
  { resource: 'country-packs', label: 'Country rules', group: 'Platform', scope: 'settings.read', details: true, description: 'Payroll contributions and taxes by country.', columns: columns({ country: 'Country', currency: 'Currency', basis: 'Basis', active: 'In use|boolean', changed: 'Changed|boolean', updatedAt: 'Last change|date' }),
    all: async (call) => (await call<any[]>('GET /statutory-packs')).map((p) => item(p.countryCode, p.country, { country: p.country, currency: p.currency, basis: p.basis, summary: p.summary, active: p.active, changed: !!p.customisedAt, builtIn: p.builtIn, changedBy: p.customisedBy, updatedAt: p.updatedAt })) },
  { resource: 'country-values', label: 'Values', group: 'Platform', parent: 'country-packs', scope: 'settings.read', columns: columns({ name: 'Rule', value: 'Value' }),
    all: async (call, id) => { const p = (await call<any[]>('GET /statutory-packs')).find((x) => x.countryCode === id); return leaves(p?.settings ?? {}).map(({ path, value }) => item(`${id}~${path.join('.')}`, path.map(words).join(', '), { name: path.map((k) => (/^\d+$/.test(k) ? `row ${Number(k) + 1}` : words(k))).join(', '), value: value === null ? null : String(value), type: value === null ? 'null' : typeof value })); } },
  { resource: 'website-pages', label: 'Website pages', group: 'Platform', scope: 'settings.read', description: 'Titles and descriptions for search engines.', columns: columns({ name: 'Page', title: 'Title', description: 'Description', noindex: 'Hidden from search|boolean' }),
    all: async (call) => { const { pages } = (await call('GET /website')).seo; return SITE_PAGES.map(({ key, path }) => { const p = { title: '', description: '', keywords: '', canonical: '', noindex: false, ogTitle: '', ogDescription: '', ogImage: '', ...pages[key] }; return item(key, path, { name: path, ...p }); }); } },
  { resource: 'website-redirects', label: 'Website redirects', group: 'Platform', scope: 'settings.read', columns: columns({ from: 'From', to: 'To', permanent: 'For good|boolean' }),
    all: async (call) => (await call('GET /website')).redirects.map((r: any) => item(r.from, r.from, { from: r.from, to: r.to, permanent: r.permanent })) },
  { resource: 'settings', label: 'Settings', group: 'Platform', scope: 'settings.read', details: true, columns: columns({ name: 'Section' }),
    all: async () => SETTINGS.map(([key, label]) => item(key, label, { name: label, section: key })),
    one: async (call, id) => { const s = SETTINGS.find(([k]) => k === id); return s ? setting(call, s) : null; } },
];
