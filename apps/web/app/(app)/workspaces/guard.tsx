import { EmptyState } from '@crew/ui';
import { ShieldAlert } from 'lucide-react';
import type { Me } from '@/lib/types';

/** Workspaces is the Super Workspace's: everyone else sees why (the API refuses them too). */
export function superOnly(me: Me) {
  if (me.levels?.super && me.permissions['hierarchy:read']) return null;
  return (
    <div className="py-10" data-testid="workspaces-super-only">
      <EmptyState icon={<ShieldAlert className="size-6" aria-hidden />} title="Only the Super Workspace manages Workspaces" description="The Super Workspace decides what every HR Workspace and Employee Workspace gets. New employees get the Employee Workspace basics." />
    </div>
  );
}

/** The tabs across the top of every Workspaces page: the permission centre in five places. */
export function WorkspacesTabs({ active }: { active: 'overview' | 'flow' | 'hr' | 'employees' | 'employee' | 'menu' | 'fields' }) {
  const tabs = [
    { key: 'overview', label: 'Overview', href: '/workspaces' },
    { key: 'flow', label: 'Feature flow', href: '/workspaces/feature-flow' },
    { key: 'hr', label: 'HR Workspaces', href: '/workspaces/hr' },
    { key: 'employee', label: 'Employee Workspace rules', href: '/workspaces/employee-workspace' },
    { key: 'employees', label: 'Employees one by one', href: '/workspaces/employees' },
    { key: 'menu', label: 'Menu management', href: '/workspaces/menu' },
    { key: 'fields', label: 'Field management', href: '/workspaces/fields' },
  ] as const;
  return (
    <nav aria-label="Workspaces" className="crew-ws-tabs -mx-1 mb-6 flex gap-1 overflow-x-auto px-1 pb-1" data-testid="workspaces-tabs">
      {tabs.map((t) => (
        <a key={t.key} href={t.href} aria-current={t.key === active ? 'page' : undefined} data-testid={`ws-tab-${t.key}`}
          className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors duration-200 ${t.key === active ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-card' : 'text-fg-muted hover:bg-bg-subtle hover:text-fg'}`}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
