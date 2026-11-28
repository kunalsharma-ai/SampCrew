import { REQUEST_KINDS, REQUEST_STATUSES } from '@crew/contracts';
import { EmptyState, PageHeader, cn } from '@crew/ui';
import { ArrowRight, Inbox, Plane, Plus, Send } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { load } from '@/lib/api';
import { LiveRefresh } from './[id]/request-actions';
import { KindFilter } from './kind-filter';
import { KindTile, RequestsIllustration } from './kind-visual';
import { RequestCard } from './request-card';
import type { RequestList, RequestOptions, RequestSummary } from './types';

export const metadata: Metadata = { title: 'Requests' };

const TABS = [
  { key: '', label: 'All' }, { key: 'pending', label: 'Pending' }, { key: 'changes_requested', label: 'Changes requested' }, { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' }, { key: 'cancelled', label: 'Cancelled' },
] as const;

const href = (status: string, kind: string) => {
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (kind) q.set('kind', kind);
  const s = q.toString();
  return s ? `/requests?${s}` : '/requests';
};

/**
 * Requests (28 November 2026, one menu item): create a request (work from home, early leave, late arrival, comp off,
 * attendance regularization ...) or apply for leave, and on the same page follow every request you raised: its status,
 * approvers, comments and history. Requests for your decision stay in My Approvals. Every level.
 */
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string }> }) {
  const sp = await searchParams;
  const status = (REQUEST_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : '';
  const kind = (REQUEST_KINDS as readonly string[]).includes(sp.kind ?? '') ? sp.kind! : '';
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (kind) q.set('kind', kind);
  const [options, list, summary] = await Promise.all([
    load<RequestOptions>('/requests/options'),
    load<RequestList>(`/requests${q.size ? `?${q}` : ''}`),
    load<RequestSummary>('/requests/summary'),
  ]);
  const first = options.me.name.split(' ')[0];
  const leave = options.categories.find((c) => c.kind === 'leave');
  const others = options.categories.filter((c) => c.kind !== 'leave');
  const kinds = [...new Map(options.categories.map((c) => [c.kind, c.kind === 'leave' ? 'Leave' : c.label])).entries()].map(([value, label]) => ({ value, label }));
  const stat = (label: string, n: number, to: string, testId: string) => (
    <Link href={to} className="rounded-xl border border-border bg-surface/80 px-4 py-3 shadow-card backdrop-blur hover:border-accent/40" data-testid={testId}>
      <div className="text-2xl font-semibold tabular text-fg">{n}</div>
      <div className="text-xs text-fg-muted">{label}</div>
    </Link>
  );
  return (
    <>
      <LiveRefresh />
      <PageHeader title="Requests" eyebrow={options.me.levelLabel} description="Create a request or apply for leave, then follow each one here: its Request ID, status, approvers, comments and every update." />

      <section aria-label="Start a request" className="relative mb-6 overflow-hidden rounded-2xl border border-accent/20 bg-gradient-to-br from-accent-subtle via-surface to-surface p-5 shadow-card sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-accent/10 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Hi {first}, what do you need?</h2>
            <p className="mt-1 max-w-xl text-[0.8125rem] text-fg-muted">Your details, reporting manager and HR are filled in for you. Choose the primary approver, any additional approvers, and people to keep informed.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/requests/new" className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg shadow-card hover:bg-accent-hover" data-testid="raise-request"><Plus className="size-4" /> Create request</Link>
              {leave && <Link href="/leave/apply" className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-fg hover:bg-bg-subtle" data-testid="apply-leave-cta"><Plane className="size-4" /> Apply for leave</Link>}
            </div>
            <div className="mt-5 grid max-w-lg grid-cols-3 gap-2">
              {stat('Pending', summary.pending, href('pending', ''), 'summary-pending')}
              {stat('Changes asked', summary.changesRequested, href('changes_requested', ''), 'summary-changes')}
              {stat('For my approval', summary.toDecide, '/requests/approvals', 'summary-to-decide')}
            </div>
          </div>
          <RequestsIllustration className="mx-auto h-36 w-auto shrink-0 md:mx-0 md:h-40" />
        </div>
      </section>

      <details className="group/types mb-8 rounded-2xl border border-border bg-surface shadow-card" open={!list.counts.all}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <h2 id="types" className="text-[0.9375rem] font-semibold text-fg">Request types</h2>
          <span className="text-xs font-medium text-accent group-open/types:hidden">Show all {options.categories.length}</span>
          <span className="hidden text-xs font-medium text-accent group-open/types:inline">Hide</span>
        </summary>
        <ul className="grid grid-cols-1 gap-3 px-4 pb-4 sm:grid-cols-2 xl:grid-cols-3" aria-labelledby="types">
          {[...(leave ? [leave] : []), ...others].map((c) => (
            <li key={c.key}>
              <Link href={c.kind === 'leave' ? '/leave/apply' : `/requests/new?kind=${c.key}`} className="group flex h-full items-center gap-3 rounded-xl border border-border bg-surface p-3.5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-pop" data-testid={`kind-${c.key}`}>
                <KindTile kind={c.kind} />
                <span className="min-w-0">
                  <span className="block text-[0.875rem] font-semibold text-fg">{c.label}</span>
                  <span className="block text-xs text-fg-muted">{c.description}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </details>

      <section aria-labelledby="my-requests-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="my-requests-title" className="text-[0.9375rem] font-semibold text-fg">My requests</h2>
          <div className="flex flex-wrap items-center gap-3 text-[0.8125rem]">
            <KindFilter kinds={kinds} value={kind} status={status} />
            <Link href="/requests/approvals" className="inline-flex items-center gap-1 font-medium text-accent hover:underline"><Inbox className="size-4" /> My Approvals <ArrowRight className="size-3.5" /></Link>
          </div>
        </div>
        <nav aria-label="Filter requests" className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-card" data-testid="request-status-tabs">
          {TABS.map((t) => (
            <Link key={t.key} href={href(t.key, kind)} aria-current={status === t.key ? 'page' : undefined}
              className={cn('shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', status === t.key ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted hover:bg-bg-subtle hover:text-fg')}>
              {t.label} <span className="tabular opacity-80">{t.key ? list.counts[t.key] : list.counts.all}</span>
            </Link>
          ))}
        </nav>
        {list.items.length ? (
          <ul className="grid gap-3" data-testid="my-requests">{list.items.map((r) => <RequestCard key={r.id} r={r} activity />)}</ul>
        ) : (
          <EmptyState icon={<Send className="size-5" />} title={status || kind ? 'No requests match these filters' : 'No requests yet'} description="Requests and leave applications you submit appear here, with each approver's decision, comment and every update." />
        )}
      </section>
    </>
  );
}
