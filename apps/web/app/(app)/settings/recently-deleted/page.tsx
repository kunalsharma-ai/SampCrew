import { DELETE_RESTORE_DAYS, type DeletedBatchView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { RecentlyDeletedView } from './deleted-view';

export const metadata: Metadata = { title: 'Recently deleted' };

/**
 * Settings > Recently deleted. Every password-confirmed delete is kept for 30 days with what it removed and changed,
 * and comes back in one click. The Super Workspace sees every delete of the company and can delete one for good; HR
 * Workspace people see and restore their own.
 */
export default async function RecentlyDeletedPage() {
  const items = await load<DeletedBatchView[]>('/deleted');
  return (
    <>
      <PageHeader
        eyebrow={<Link href="/settings" className="hover:underline">Settings</Link>}
        title="Recently deleted"
        description={`Every delete stays here for ${DELETE_RESTORE_DAYS} days. Restore puts back everything it removed, with the same details, and the values it cleared. After ${DELETE_RESTORE_DAYS} days it is removed for good, files included.`}
        actions={<Link href="/settings/delete-centre" className="text-sm font-medium text-accent hover:underline">Delete centre</Link>}
      />
      <RecentlyDeletedView items={items} />
    </>
  );
}
