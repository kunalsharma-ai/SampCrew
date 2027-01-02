import { BOOLEAN_FEATURES, isPlannedFeature } from '@crew/contracts';

/**
 * What SampCrew offers the Master Samp Console, in the shape of its integration contract (version 1). Read-only: there
 * are no write scopes and no commands.
 */
export const CONNECTION_SCOPE = 'connection';
export const STATS_SCOPE = 'stats.read';

/** A scope the Master Console can be given, and the Console permissions a request with that scope runs with. */
export const SCOPES: { key: string; label: string; area: string; permissions: string[] }[] = [
  { key: 'clients.read', label: 'See client companies, without contact details or money', area: 'clients', permissions: ['tenants:read'] },
  { key: 'users.read', label: 'See users of every workspace, with their email addresses', area: 'users', permissions: ['users:read', 'users:pii'] },
  { key: 'admins.read', label: 'See Console admins', area: 'admins', permissions: [] },
  { key: 'plans.read', label: 'See plans and prices', area: 'plans', permissions: ['billing:read'] },
  { key: 'features.read', label: 'See modules and pages, and whether they are on', area: 'features', permissions: ['tenants:read'] },
  { key: 'tickets.read', label: 'See help queries sent to SampCrew Support', area: 'tickets', permissions: ['help:answer'] },
  { key: 'enquiries.read', label: 'See website enquiries, with contact details', area: 'enquiries', permissions: ['tenants:read'] },
  { key: 'audit.read', label: 'See the Console audit log', area: 'audit', permissions: ['audit:read'] },
  { key: STATS_SCOPE, label: 'See counts', area: 'stats', permissions: ['tenants:read'] },
];

type Kind = 'text' | 'number' | 'date' | 'status' | 'boolean';
const cols = (c: Record<string, [label: string, kind?: Kind]>) => Object.entries(c).map(([key, [label, kind = 'text']]) => ({ key, label, kind }));
export const LISTS = [
  { resource: 'organisations', label: 'Clients', scope: 'clients.read', columns: cols({ name: ['Company'], plan: ['Plan'], status: ['Status', 'status'], users: ['Users', 'number'], employees: ['Employees', 'number'], workspaces: ['Workspaces', 'number'], location: ['Location'], renewsOn: ['Next renewal', 'date'], createdAt: ['Registered', 'date'], demo: ['Demo', 'boolean'] }) },
  { resource: 'users', label: 'Users', scope: 'users.read', columns: cols({ name: ['Name'], email: ['Email'], workspace: ['Workspace'], roles: ['Access'], status: ['Status', 'status'], lastLoginAt: ['Last sign-in', 'date'], joinedAt: ['Joined', 'date'] }) },
  { resource: 'admins', label: 'Console admins', scope: 'admins.read', columns: cols({ name: ['Name'], email: ['Email'], role: ['Role'], status: ['Status', 'status'], twoStep: ['Two-step sign-in', 'boolean'], lastLoginAt: ['Last sign-in', 'date'] }) },
  { resource: 'plans', label: 'Plans', scope: 'plans.read', columns: cols({ name: ['Plan'], status: ['Status', 'status'], monthly: ['Per user, monthly'], annual: ['Per user a month, paid yearly'], minimumUsers: ['Minimum users', 'number'], trialDays: ['Trial days', 'number'], modules: ['Modules', 'number'], workspaces: ['Workspaces on it', 'number'] }) },
  { resource: 'features', label: 'Features', scope: 'features.read', columns: cols({ name: ['Feature'], module: ['Group'], partOf: ['Part of'], status: ['Status', 'status'], workspaces: ['Workspaces with it in their plan', 'number'] }) },
  { resource: 'tickets', label: 'Help queries', scope: 'tickets.read', columns: cols({ ticket: ['Number'], subject: ['Subject'], client: ['Workspace'], raisedBy: ['From'], category: ['Category'], status: ['Status', 'status'], assignee: ['Assigned to'], createdAt: ['Sent', 'date'], lastMessageAt: ['Last message', 'date'] }) },
  { resource: 'enquiries', label: 'Website enquiries', scope: 'enquiries.read', columns: cols({ name: ['Name'], company: ['Company'], email: ['Email'], phone: ['Phone'], topic: ['Topic'], message: ['Message'], status: ['Status', 'status'], createdAt: ['Received', 'date'] }) },
  { resource: 'audit', label: 'Console audit log', scope: 'audit.read', columns: cols({ at: ['When', 'date'], who: ['Who'], what: ['What'], area: ['Area'], result: ['Result', 'status'], ip: ['IP address'] }) },
] as const;
export type ListKey = (typeof LISTS)[number]['resource'];

const ENVIRONMENT: Record<string, string> = { local: 'development' };

export const manifest = (env: string) => ({
  contract: 1,
  application: { key: 'sampcrew', name: 'SampCrew', version: process.env.CREW_VERSION || 'local', environment: ENVIRONMENT[env] ?? env },
  modules: BOOLEAN_FEATURES.filter((f) => !isPlannedFeature(f.key)).map((f) => ({ key: f.key, label: f.name })),
  scopes: SCOPES.map(({ key, label, area }) => ({ key, label, area, access: 'read' })),
  resources: LISTS,
  commands: [],
});
