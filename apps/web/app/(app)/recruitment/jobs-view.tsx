'use client';
import { Badge, Card, CardHeader, EmptyState, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import Link from '@/components/app-link';
import type { Requisition } from '@/lib/types';
import { range, REQ_STATUS, REQ_TONE, WORK_MODE } from './labels';

const FILTERS = [
  { status: '', label: 'All' }, { status: 'open', label: 'Open' }, { status: 'pending_approval', label: 'Awaiting approval' },
  { status: 'draft', label: 'Drafts' }, { status: 'on_hold', label: 'On hold' }, { status: 'filled', label: 'Filled' }, { status: 'closed', label: 'Closed' },
];

/** The Jobs list. Jobs are opened, edited and managed from here, but not created (issues #177 / #184). */
export function JobsView({ reqs, filter }: { reqs: Requisition[]; filter: { status: string; scope: 'all' | 'mine' } }) {
  const href = (status: string, scope = filter.scope) => {
    const q = new URLSearchParams();
    if (status) q.set('status', status);
    if (scope === 'mine') q.set('scope', 'mine');
    return `/recruitment${q.size ? `?${q}` : ''}`;
  };
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Link key={f.status} href={href(f.status)} className={`rounded-full px-3 py-1 text-[0.8125rem] font-medium ${filter.status === f.status ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted hover:text-fg'}`}>{f.label}</Link>
        ))}
        <span className="mx-1 h-4 w-px bg-border" />
        <Link href={href(filter.status, filter.scope === 'mine' ? 'all' : 'mine')} className="text-[0.8125rem] font-medium text-accent hover:underline">
          {filter.scope === 'mine' ? 'Show all jobs I can see' : 'Only jobs I manage or raised'}
        </Link>
      </div>
      <Card>
        <CardHeader title="Job requisitions" />
        {reqs.length ? (
          <Table>
            <THead><tr><TH>Job</TH><TH>Department</TH><TH>Hiring manager</TH><TH>Status</TH><TH>Openings</TH><TH>Candidates</TH><TH>Budget</TH></tr></THead>
            <TBody>
              {reqs.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <Link className="font-medium text-accent hover:underline" href={`/recruitment/jobs/${r.id}`}>{r.title}</Link>
                    <div className="text-xs text-fg-muted"><span className="font-mono">{r.code}</span> · {WORK_MODE[r.workMode]}{r.locationName ? ` · ${r.locationName}` : ''}{r.published ? ' · On career site' : ''}</div>
                  </TD>
                  <TD>{r.departmentName}</TD>
                  <TD>{r.hiringManagerName}</TD>
                  <TD><Badge tone={REQ_TONE[r.status] ?? 'neutral'} dot>{REQ_STATUS[r.status] ?? r.status}</Badge></TD>
                  <TD className="tabular-nums">{r.hiredCount} of {r.headcount} filled</TD>
                  <TD className="tabular-nums">{r.activeApplications} active<span className="text-xs text-fg-muted"> / {r.totalApplications}</span></TD>
                  <TD className="text-fg-muted">{range(r.salaryMin, r.salaryMax, r.currency)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <EmptyState title={filter.status ? 'No jobs with this status' : 'No requisitions yet'} description="Requisitions you are involved in appear here." />
        )}
      </Card>
    </div>
  );
}
