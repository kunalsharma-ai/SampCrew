import type { HelpQueryList } from '@crew/contracts';
import { HelpQueryListView, PageHeader, cn } from '@crew/ui';
import Link from 'next/link';
import type { Metadata } from 'next';
import { ConsoleHelp } from '@/components/help-centre';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'Help queries' };

type Search = { q?: string; status?: string; assigned?: string; tenant?: string; scope?: string };

export default async function HelpQueriesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const p = new URLSearchParams();
  if (sp.q) p.set('q', sp.q);
  if (sp.status) p.set('status', sp.status);
  if (sp.assigned) p.set('assigned', sp.assigned);
  if (sp.tenant) p.set('tenantId', sp.tenant);
  const all = sp.scope === 'all';
  if (all) p.set('scope', 'all');
  const list = await load<HelpQueryList>(`/platform/help/queries?${p}`);
  return (
    <>
      <PageHeader title="Help queries" description="Queries raised to SampCrew Support from Help & Support: by Super Workspaces, in SampCrew categories such as billing or a product problem, and escalations from each company. Assign them, reply, add internal notes and set the status." />
      <nav className="mb-3 flex gap-1" aria-label="Which questions" data-testid="help-queries-scope">
        <Link href="/help-queries" className={cn('rounded-full border px-3 py-1 text-xs', !all ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted')}>SampCrew Support queue</Link>
        <Link href="/help-queries?scope=all" className={cn('rounded-full border px-3 py-1 text-xs', all ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted')} data-testid="help-queries-all">Every company (read only)</Link>
      </nav>
      <ConsoleHelp><HelpQueryListView list={list} mode="console" search={sp} /></ConsoleHelp>
    </>
  );
}
