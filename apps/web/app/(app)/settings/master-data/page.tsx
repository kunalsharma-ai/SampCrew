import { MASTER_LIST_INFO, MASTER_LISTS, type MasterList, type MasterListSummary, type MasterValue } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import { ArrowRight, BookOpenText, ListChecks, MousePointerClick, PencilLine } from 'lucide-react';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { MasterDataView } from './master-data-view';

export const metadata: Metadata = { title: 'Master data' };

export default async function MasterDataPage({ searchParams }: { searchParams: Promise<{ list?: string; q?: string; category?: string; disabled?: string }> }) {
  const sp = await searchParams;
  const list: MasterList = (MASTER_LISTS as readonly string[]).includes(sp.list ?? '') ? (sp.list as MasterList) : 'industry';
  const disabled = sp.disabled === 'true' || sp.disabled === 'all' ? sp.disabled : 'false';
  const qs = new URLSearchParams({ disabled });
  if (sp.q) qs.set('q', sp.q);
  if (sp.category) qs.set('category', sp.category);
  const [lists, values] = await Promise.all([
    load<MasterListSummary[]>('/master-data'),
    load<{ list: MasterListSummary; categories: string[]; items: MasterValue[] }>(`/master-data/${list}?${qs}`),
  ]);
  return (
    <>
      <PageHeader title="Master data" description="The ready-made choices behind SampCrew’s dropdowns, so people pick instead of type. Add your own values, rename and group them, or disable the ones you do not use: a value in use is disabled, never deleted." />
      <MasterDataExplainer />
      <MasterDataView lists={lists} list={list} data={values} q={sp.q ?? ''} category={sp.category ?? ''} disabled={disabled} />
    </>
  );
}

/**
 * "What is master data?" (issue #102, point 6: "I didn't understand the concept of Master Data in Settings"): a plain
 * explanation with an example and where each list is used, open on the page itself.
 */
function MasterDataExplainer() {
  const steps = [
    { icon: ListChecks, title: '1. A list of choices', text: 'Master data is the set of ready-made values SampCrew offers in its dropdowns: departments, job titles, locations, skills, education, candidate sources and more.' },
    { icon: MousePointerClick, title: '2. People pick, not type', text: 'When HR adds an employee and opens the Department dropdown, the choices come from here. Everyone picks the same spelling, so reports and filters stay clean.' },
    { icon: PencilLine, title: '3. You keep it tidy', text: 'Add your own values, rename them, group them in categories, or disable the ones you never use. A value already used is disabled, never deleted, so old records keep it.' },
  ];
  return (
    <details open className="group mb-6 overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent-subtle/60 via-surface to-surface shadow-card" data-testid="master-data-explainer">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-fg">
        <BookOpenText className="size-4 text-accent" aria-hidden /> What is master data?
        <span className="ml-auto text-[0.75rem] font-normal text-fg-muted group-open:hidden">Show</span>
        <span className="ml-auto hidden text-[0.75rem] font-normal text-fg-muted group-open:inline">Hide</span>
      </summary>
      <div className="grid gap-3 px-5 pb-4 md:grid-cols-3">
        {steps.map((s) => (
          <div key={s.title} className="min-w-0 rounded-xl border border-border bg-surface p-3">
            <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold"><s.icon className="size-4 text-accent" aria-hidden />{s.title}</p>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-fg-muted">{s.text}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-border px-5 py-3">
        <p className="mb-2 text-[0.75rem] font-semibold text-fg">Where each list is used</p>
        <ul className="grid gap-x-6 gap-y-1 text-[0.75rem] sm:grid-cols-2 xl:grid-cols-3" data-testid="master-data-used-in">
          {MASTER_LISTS.map((k) => (
            <li key={k} className="flex min-w-0 items-start gap-1.5"><ArrowRight className="mt-0.5 size-3 shrink-0 text-fg-subtle" aria-hidden /><span className="min-w-0"><strong className="font-medium text-fg">{MASTER_LIST_INFO[k].label}</strong> <span className="text-fg-muted">→ {MASTER_LIST_INFO[k].usedIn}</span></span></li>
          ))}
        </ul>
      </div>
    </details>
  );
}
