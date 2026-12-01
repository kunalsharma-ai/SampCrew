import { DELETE_RESTORE_DAYS, type DeleteCentreItem, type DeleteCentreKind } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { DeleteCentreKinds, DeleteCentreList } from './centre-view';
import { EmployeeFieldsView } from './fields-view';

export const metadata: Metadata = { title: 'Delete centre' };

type Catalogue = { fields: { key: string; label: string; group: string; sensitive: boolean }[]; kept: { label: string; why: string }[] };

/**
 * Settings > Delete centre. Every kind of record the person may delete, with how many there are. Open a kind to search
 * it and delete records one by one, the ticked ones, or all of them, with one password. The Employee fields tab clears
 * single values on one employee, many, or everyone. Everything can be restored from Recently deleted for 30 days.
 * The Super Workspace reaches everything; an HR Workspace only the areas the Super Workspace handed to it.
 */
export default async function DeleteCentrePage({ searchParams }: { searchParams: Promise<{ tab?: string; kind?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === 'fields' ? 'fields' : 'records';
  const header = (
    <PageHeader
      eyebrow={<Link href="/settings" className="hover:underline">Settings</Link>}
      title="Delete centre"
      description={`Delete anything you are allowed to, one by one, the ones you tick, or all at once. Every delete asks for your password and can be restored from Recently deleted for ${DELETE_RESTORE_DAYS} days.`}
      actions={<Link href="/settings/recently-deleted" className="text-sm font-medium text-accent hover:underline" data-testid="dc-recently-deleted">Recently deleted</Link>}
    />
  );
  const tabs = (
    <nav aria-label="Delete centre" className="mb-4 flex gap-1" data-testid="dc-tabs">
      {[{ key: 'records', label: 'Records', href: '/settings/delete-centre' }, { key: 'fields', label: 'Employee fields', href: '/settings/delete-centre?tab=fields' }].map((t) => (
        <Link key={t.key} href={t.href} aria-current={tab === t.key ? 'page' : undefined}
          className={`rounded-full px-3 py-1 text-sm ${tab === t.key ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg'}`}>{t.label}</Link>
      ))}
    </nav>
  );

  if (tab === 'fields') {
    const catalogue = await load<Catalogue>('/delete-centre/employee-fields');
    return <>{header}{tabs}<EmployeeFieldsView catalogue={catalogue} /></>;
  }
  if (sp.kind) {
    const page = Math.max(1, Number(sp.page) || 1);
    const list = await load<{ kind: DeleteCentreKind; items: DeleteCentreItem[]; total: number; page: number; pageSize: number }>(
      `/delete-centre/kinds/${encodeURIComponent(sp.kind)}?${new URLSearchParams({ page: String(page), pageSize: '50', ...(sp.q ? { q: sp.q } : {}) })}`,
    );
    return <>{header}{tabs}<DeleteCentreList list={list} q={sp.q ?? ''} /></>;
  }
  const kinds = await load<DeleteCentreKind[]>('/delete-centre/kinds');
  return <>{header}{tabs}<DeleteCentreKinds kinds={kinds} /></>;
}
