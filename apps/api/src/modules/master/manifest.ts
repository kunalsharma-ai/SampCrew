import { BOOLEAN_FEATURES, isPlannedFeature } from '@crew/contracts';
import type { AppConfig } from '../../platform/config/config';
import { sampledgeUrls } from '../identity/sampledge.service';
import { COMMANDS } from './commands';
import { LISTS } from './lists';

/** What SampCrew offers the Master Samp Console, in the shape of its integration contract (version 1). */
export const CONNECTION_SCOPE = 'connection';
export const STATS_SCOPE = 'stats.read';
export const LAUNCH_SCOPE = 'console.open';
export const EMAIL_READ = 'email.read';
export const EMAIL_WRITE = 'email.write';
export const OIDC_READ = 'oidc.read';
export const OIDC_WRITE = 'oidc.write';
export const IDENTITY_READ = 'identity.read';
export const IDENTITY_WRITE = 'identity.write';
export const TRIAL_READ = 'trial.read';
export const TRIAL_WRITE = 'trial.write';
export const TRIAL_START = 'trial.start';

const CLIENTS = ['tenants:read', 'billing:read', 'users:read', 'users:pii'];
const CONTENT = ['tenants:read', 'help:answer', 'help:manage'];
const SETTINGS = ['tenants:read', 'settings:manage', 'billing:read'];
/**
 * A scope the Master Console can be given, and the Console permissions a request with that scope runs with. Some of the
 * Console's own pages need a "manage" permission only to be read. A read scope still cannot change anything: nothing
 * but a command may run a route that writes (console-routes.ts), and every command needs a write scope.
 */
export const SCOPES: { key: string; label: string; area: string; access: 'read' | 'write'; permissions: string[] }[] = [
  { key: 'clients.read', label: 'See clients and workspaces, with their contact details and subscription', area: 'clients', access: 'read', permissions: CLIENTS },
  { key: 'clients.manage', label: 'Create, edit, invite, suspend and archive clients', area: 'clients', access: 'write', permissions: [...CLIENTS, 'tenants:manage', 'access:manage'] },
  { key: 'subscriptions.read', label: 'See invoices, payments, coupons and credit notes', area: 'subscriptions', access: 'read', permissions: ['billing:read'] },
  { key: 'subscriptions.manage', label: 'Change subscriptions, deals, invoices, coupons and billing rules', area: 'subscriptions', access: 'write', permissions: [...CLIENTS, 'billing:manage', 'settings:manage'] },
  { key: TRIAL_READ, label: 'See what a free trial from the website includes', area: 'subscriptions', access: 'read', permissions: [] },
  { key: TRIAL_WRITE, label: 'Change what a free trial from the website includes', area: 'subscriptions', access: 'write', permissions: [] },
  { key: TRIAL_START, label: 'Start free trials for visitors of the website', area: 'clients', access: 'write', permissions: [] },
  { key: 'subscriptions.refund', label: 'Refund invoices and cancel credit notes', area: 'subscriptions', access: 'write', permissions: ['billing:read', 'billing:refund'] },
  { key: 'plans.read', label: 'See plans, prices, add-ons and plan requests', area: 'plans', access: 'read', permissions: ['billing:read'] },
  { key: 'plans.manage', label: 'Change plans, prices and add-ons, answer plan requests', area: 'plans', access: 'write', permissions: ['billing:read', 'plans:manage'] },
  { key: 'features.read', label: 'See modules, pages and permissions, and whether they are on', area: 'features', access: 'read', permissions: ['tenants:read'] },
  { key: 'features.manage', label: 'Switch modules, pages, permissions and apps', area: 'features', access: 'write', permissions: [...CLIENTS, 'access:manage'] },
  { key: 'users.read', label: 'See users of every workspace, with their email addresses', area: 'users', access: 'read', permissions: ['users:read', 'users:pii', 'access:manage', 'audit:read'] },
  { key: 'users.manage', label: 'Suspend, unlock, sign out and invite users', area: 'users', access: 'write', permissions: ['users:read', 'users:pii', 'access:manage'] },
  { key: 'admins.read', label: 'See Console admins, roles, sessions and sign-ins', area: 'admins', access: 'read', permissions: ['admins:manage', 'security:manage'] },
  { key: 'admins.manage', label: 'Add, change, disable and sign out Console admins, change roles', area: 'admins', access: 'write', permissions: ['admins:manage', 'security:manage', 'roles:manage'] },
  { key: LAUNCH_SCOPE, label: 'Open the SampCrew console as a linked admin', area: 'admins', access: 'write', permissions: [] },
  { key: 'tickets.read', label: 'See help queries with their conversation, and the help content', area: 'tickets', access: 'read', permissions: CONTENT },
  { key: 'tickets.answer', label: 'Answer, assign and close help queries', area: 'tickets', access: 'write', permissions: CONTENT },
  { key: 'help.manage', label: 'Write help articles, notices and walkthroughs', area: 'tickets', access: 'write', permissions: [...CONTENT, 'settings:manage'] },
  { key: 'enquiries.read', label: 'See website enquiries, with contact details', area: 'enquiries', access: 'read', permissions: ['tenants:read'] },
  { key: 'enquiries.manage', label: 'Work on website enquiries', area: 'enquiries', access: 'write', permissions: ['tenants:read', 'tenants:manage'] },
  { key: 'integrations.read', label: 'See integrations, attendance machines and SampConnect, without keys', area: 'integrations', access: 'read', permissions: ['tenants:read', 'users:read', 'users:pii', 'health:read'] },
  { key: 'integrations.manage', label: 'Change integrations, attendance machines and SampConnect, without keys', area: 'integrations', access: 'write', permissions: ['tenants:read', 'tenants:manage', 'users:read', 'users:pii', 'access:manage', 'plans:manage', 'integrations:manage'] },
  { key: 'settings.read', label: 'See settings, country rules, website and email templates', area: 'settings', access: 'read', permissions: SETTINGS },
  { key: 'settings.manage', label: 'Change settings, country rules, website and email templates', area: 'settings', access: 'write', permissions: [...SETTINGS, 'statutory:manage'] },
  { key: EMAIL_READ, label: 'See email settings', area: 'settings', access: 'read', permissions: [] },
  { key: EMAIL_WRITE, label: 'Change email settings and send tests', area: 'settings', access: 'write', permissions: ['integrations:manage'] },
  { key: OIDC_READ, label: 'See the settings for signing in with a Sampledge account', area: 'settings', access: 'read', permissions: [] },
  { key: OIDC_WRITE, label: 'Change the settings for signing in with a Sampledge account', area: 'settings', access: 'write', permissions: [] },
  { key: IDENTITY_READ, label: 'See whether a person has an account', area: 'users', access: 'read', permissions: [] },
  { key: IDENTITY_WRITE, label: 'Suspend or reactivate a person everywhere', area: 'users', access: 'write', permissions: [] },
  { key: 'audit.read', label: 'See the Console audit log', area: 'audit', access: 'read', permissions: ['audit:read'] },
  { key: STATS_SCOPE, label: 'See counts, reports, alerts, system health and the email log', area: 'stats', access: 'read', permissions: ['tenants:read', 'billing:read', 'reports:read', 'health:read'] },
];

const ENVIRONMENT: Record<string, string> = { local: 'development' };

export const manifest = (config: Pick<AppConfig, 'CREW_ENV' | 'WEB_PUBLIC_URL' | 'API_PUBLIC_URL'>) => ({
  contract: 1,
  application: { key: 'sampcrew', name: 'SampCrew', version: process.env.CREW_VERSION || 'local', environment: ENVIRONMENT[config.CREW_ENV] ?? config.CREW_ENV },
  modules: BOOLEAN_FEATURES.filter((f) => !isPlannedFeature(f.key)).map((f) => ({ key: f.key, label: f.name })),
  scopes: SCOPES.map(({ key, label, area, access }) => ({ key, label, area, access })),
  resources: LISTS.map(({ resource, label, group, scope, columns, description, parent, details }) => ({ resource, label, group, scope, columns, description, parent, details: !!details })),
  commands: COMMANDS.map((c) => ({
    type: c.type, label: c.label, description: c.description ?? '', scope: c.scope, target: c.on ?? null, list: c.above, sensitive: !!c.sensitive,
    fields: (c.fields ?? []).map((f) => ({ key: f.key, label: f.label, kind: f.kind, required: !!f.required, help: f.help, options: f.options, source: f.source, min: f.min, max: f.max, from: sourceField(c, f) })),
  })),
  email: { readScope: EMAIL_READ, writeScope: EMAIL_WRITE },
  launch: { scope: LAUNCH_SCOPE },
  trial: { readScope: TRIAL_READ, writeScope: TRIAL_WRITE, startScope: TRIAL_START },
  plans: { readScope: 'plans.read', writeScope: 'plans.manage' },
  oidc: { readScope: OIDC_READ, writeScope: OIDC_WRITE },
  identity: { readScope: IDENTITY_READ, writeScope: IDENTITY_WRITE, ...sampledgeUrls(config) },
});

/** The record's field that fills an input: on an edit form the one with the same key, unless another or none ("-") is named. */
export const sourceField = (c: { edit?: boolean }, f: { key: string; from?: string }) => (f.from === '-' ? undefined : f.from ?? (c.edit ? f.key : undefined));
