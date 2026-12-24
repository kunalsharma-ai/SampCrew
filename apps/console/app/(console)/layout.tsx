import { redirect } from 'next/navigation';
import { CONSOLE_DELETE_PERMISSION, type ConsoleAlerts, type ConsoleNotificationSummary, type ConsoleSettings } from '@crew/contracts';
import { DeletePasswordProvider, WelcomeIntro } from '@crew/ui';
import { api, load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { confirmDeleteAction } from './delete-actions';
import { Shell, type NavGroup } from './shell';

/**
 * The Console menu in groups: what is happening, the clients, revenue, support, security and the platform itself.
 * Each entry needs a permission; entries the admin's role cannot open are left out (the API refuses them too).
 */
const NAV: (Omit<NavGroup, 'items'> & { items: (NavGroup['items'][number] & { cap?: string })[] })[] = [
  { label: 'Overview', items: [
    { href: '/', label: 'Command center', icon: 'gauge', cap: 'tenants:read' },
    { href: '/notifications', label: 'Notifications', icon: 'bell' },
    { href: '/reports', label: 'Reports', icon: 'chart', cap: 'reports:read' },
  ] },
  { label: 'Clients', items: [
    { href: '/clients', label: 'Clients', icon: 'briefcase', cap: 'tenants:read' },
    { href: '/tenants', label: 'Super Workspaces', icon: 'building', cap: 'tenants:read' },
    { href: '/users', label: 'All users', icon: 'users', cap: 'access:manage' },
    { href: '/configuration', label: 'Master configuration', icon: 'workflow', cap: 'tenants:read' },
    { href: '/features', label: 'Feature management', icon: 'toggle', cap: 'tenants:read' },
    { href: '/email-studio', label: 'Email Studio', icon: 'palette', cap: 'settings:manage' },
    { href: '/sync', label: 'Sync status', icon: 'refresh', cap: 'tenants:read' },
    { href: '/sam-connect', label: 'SampConnect', icon: 'messages', cap: 'tenants:read' },
    { href: '/devices', label: 'Attendance machines', icon: 'fingerprint', cap: 'tenants:read' },
    { href: '/career-integrations', label: 'Career integrations', icon: 'globe', cap: 'tenants:read' },
    { href: '/integration-catalogue', label: 'Integration catalogue', icon: 'grid', cap: 'tenants:read' },
  ] },
  { label: 'Revenue', items: [
    { href: '/plans', label: 'Plans & pricing', icon: 'tag', cap: 'billing:read' },
    { href: '/billing', label: 'Billing & revenue', icon: 'receipt', cap: 'billing:read' },
  ] },
  { label: 'Support', items: [
    { href: '/support', label: 'Support inbox', icon: 'headset', cap: 'support:chat' },
    { href: '/help-queries', label: 'Help queries', icon: 'ticket', cap: 'help:answer' },
    { href: '/help-content', label: 'Help content', icon: 'book', cap: 'help:manage' },
  ] },
  { label: 'Security', items: [
    { href: '/security', label: 'Security', icon: 'lock', cap: 'security:manage' },
    { href: '/audit', label: 'Audit log', icon: 'scroll', cap: 'audit:read' },
    { href: '/password-resets', label: 'Password resets', icon: 'key', cap: 'audit:read' },
    { href: '/admins', label: 'Console admins', icon: 'shield', cap: 'admins:manage' },
    { href: '/roles', label: 'Roles & permissions', icon: 'shieldCheck', cap: 'admins:manage' },
  ] },
  { label: 'Platform', items: [
    { href: '/health', label: 'System health', icon: 'activity', cap: 'health:read' },
    { href: '/integrations', label: 'Platform services', icon: 'plug', cap: 'health:read' },
    { href: '/statutory-packs', label: 'Payroll country packs', icon: 'globe', cap: 'tenants:read' },
    { href: '/settings', label: 'Settings', icon: 'settings', cap: 'tenants:read' },
    { href: '/help', label: 'Help & Support', icon: 'lifebuoy' },
  ] },
];

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await load<Admin>('/platform/auth/me');
  // A temporary password set by another admin is replaced before anything else (the API refuses other actions too).
  if (me.mustChangePassword) redirect('/change-password');
  const [support, help, alerts, summary, settings] = await Promise.all([
    // The support inbox badge: unread messages from Super Workspaces.
    hasCap(me, 'support:chat') ? api<{ unread: number }>('/platform/support/unread').catch(() => null) : null,
    // The help queries badge: queries waiting for SampCrew Support's first answer.
    hasCap(me, 'help:answer') ? api<{ waiting: number }>('/platform/help/queries/waiting').catch(() => null) : null,
    // System alerts for the bell (admins who can see workspaces).
    hasCap(me, 'tenants:read') ? api<ConsoleAlerts>('/platform/alerts').catch(() => null) : null,
    api<ConsoleNotificationSummary>('/platform/notifications/summary').catch(() => null),
    // Branding from Console > Settings (name, accent colour, support email).
    hasCap(me, 'tenants:read') ? api<ConsoleSettings>('/platform/settings').catch(() => null) : null,
  ]);
  const nav: NavGroup[] = NAV.map((g) => ({
    label: g.label,
    items: g.items.filter((n) => !n.cap || hasCap(me, n.cap)).map(({ cap: _c, ...n }) => (n.href === '/support' && support?.unread ? { ...n, badge: support.unread } : n.href === '/help-queries' && help?.waiting ? { ...n, badge: help.waiting } : n)),
  })).filter((g) => g.items.length);
  // Password-confirmed deletion: delete buttons (data-delete-area="console") are hidden without "Delete records", and
  // every delete asks for the admin's own password first (the API refuses both cases too).
  return (
    <DeletePasswordProvider confirm={confirmDeleteAction}>
      {!hasCap(me, CONSOLE_DELETE_PERMISSION) && <style>{'[data-delete-area="console"]{display:none!important}'}</style>}
      {/* The welcome that plays once right after signing in. */}
      <WelcomeIntro scene="console" name={me.fullName} workspace="SAMPLEDGE" />
      <Shell me={me} nav={nav} alerts={alerts} summary={summary} live={hasCap(me, 'support:chat')} branding={settings?.branding ?? null}>{children}</Shell>
    </DeletePasswordProvider>
  );
}
