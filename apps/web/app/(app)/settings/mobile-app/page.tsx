import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { load } from '@/lib/api';
import type { MobileAppVersion } from './actions';
import { MobileAppManager } from './mobile-app-manager';
import type { MobileAppOverview } from './types';

export const metadata: Metadata = { title: 'Mobile app' };

export default async function MobileAppPage() {
  const [overview, versions] = await Promise.all([load<MobileAppOverview>('/mobile-app'), load<MobileAppVersion[]>('/mobile-app/versions')]);
  return (
    <>
      <PageHeader
        eyebrow="Super Workspace"
        title="Mobile app"
        description="One SampCrew app for Super Workspace, HR Workspace and Employee Workspace. Choose what phones show to each level, preview it, then publish. Hiding a module never deletes its data and never changes the Web Portal."
        actions={<Link href="/settings/mobile-users" data-testid="open-mobile-users" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-[0.8125rem] font-medium text-fg hover:bg-bg-subtle"><Users className="size-4 text-accent" aria-hidden />Mobile app users</Link>}
      />
      <MobileAppManager initial={overview} initialVersions={versions} />
    </>
  );
}
