'use client';
import { partForWebPath } from '@crew/contracts';
import { EmptyState } from '@crew/ui';
import { ToggleLeft } from 'lucide-react';
import Link from '@/components/app-link';
import type { ReactNode } from 'react';
import type { Me } from '@/lib/types';

const WHY: Record<string, string> = {
  platform_off: 'SAMPLEDGE has switched it off for now.',
  workspace_off: 'SAMPLEDGE has switched it off for your company.',
  admin_off: 'Your company’s Super Workspace switched it off.',
  level_off: 'Your company’s Super Workspace switched it off for your access level.',
  hr_level_off: 'Your HR team switched it off for Employee Workspace.',
  hr_workspace_off: 'It is not given to your HR Workspace.',
  hr_member_off: 'It is not given to you.',
  member_blocked: 'It is not given to you.',
  channel_off: 'It is switched off in this app.',
  module_off: 'Its module is switched off.',
};

/**
 * Feature management on direct URLs: a page whose part (FEATURE_PARTS) is switched off at any level shows why instead
 * of its content, also when its address is typed in. The server refuses the page's own data routes as well.
 */
export function FeatureGate({ me, pathname, children }: { me: Pick<Me, 'features' | 'featureBlocks' | 'labels'>; pathname: string; children: ReactNode }) {
  const part = partForWebPath(pathname);
  if (!part || me.features.includes(part.key)) return <>{children}</>;
  // A whole module that is unavailable is explained by the page itself (switched-off and upgrade messages); here only
  // a page switched off while its module is on.
  if (!me.features.includes(part.feature)) return <>{children}</>;
  const blocks = (me.featureBlocks ?? {}) as Record<string, string>;
  const reason = blocks[part.key];
  if (!reason) return <>{children}</>;
  return (
    <div data-testid="feature-off" className="py-10">
      <EmptyState
        icon={<ToggleLeft className="size-6" aria-hidden />}
        title={`${me.labels?.byKey[part.key] ?? part.name} is switched off`}
        description={`${WHY[reason] ?? 'It is not available to you.'} Nothing was deleted; it comes back when it is switched on again.`}
        action={<Link href="/" className="text-sm font-medium text-accent hover:underline">Go to Home</Link>}
      />
    </div>
  );
}

/**
 * A page whose menu tab is not in the person's workspace (issue #102): an Employee Workspace opens only its own menu's
 * pages, and an HR Workspace does not open the tabs the Super Workspace switched off for HR Workspaces.
 */
export function MenuClosed({ employee }: { employee: boolean }) {
  return (
    <div data-testid="menu-closed" className="py-10">
      <EmptyState
        icon={<ToggleLeft className="size-6" aria-hidden />}
        title={employee ? 'This page is not in your Employee Workspace' : 'This page is switched off for HR Workspaces'}
        description={employee
          ? 'Your Employee Workspace shows your own work. Pages about other people are for HR Workspace and Super Workspace. Your Super Workspace can add a page to the Employee Workspace menu.'
          : 'Your Super Workspace switched this page off for HR Workspaces in Menu management. Nothing was deleted; it comes back when it is switched on again.'}
        action={<Link href="/" className="text-sm font-medium text-accent hover:underline">Go to Home</Link>}
      />
    </div>
  );
}

/**
 * A page about someone's own work opened in the Super Workspace (1 December 2026): the client's super admin manages
 * requests, leave and attendance; it does not raise them or check in.
 */
export function SuperAdminOnly({ canSwitch }: { canSwitch: boolean }) {
  return (
    <div data-testid="super-admin-only" className="py-10">
      <EmptyState
        icon={<ToggleLeft className="size-6" aria-hidden />}
        title="The Super Workspace manages this, it does not use it"
        description={canSwitch
          ? 'Check-in, requests, leave and My Day are for your own work. Switch to your HR Workspace in the header and open My Day to raise your own requests. Here you manage how they work for everyone.'
          : 'Check-in, requests, leave and My Day are for HR Workspace and Employee Workspace people. As the Super Workspace you set up how they work for everyone in the Admin Control Centre.'}
        action={<Link href="/control-centre" className="text-sm font-medium text-accent hover:underline" data-testid="open-control-centre">Open the Admin Control Centre</Link>}
      />
    </div>
  );
}
