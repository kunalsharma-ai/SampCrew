'use client';
import { Button, buttonClass, Card, Input, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { CalendarClock, Download, FileCheck2, FileWarning, Filter, KanbanSquare, List, Phone, Search, UsersRound } from 'lucide-react';
import Link from '@/components/app-link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { NoticeBar } from '../../recruitment/crm/crm-ui';
import { useRunner } from '../../recruitment/use-runner';
import { EmptyInbox } from '../career-art';
import { statusAction } from '../career-actions';
import type { CareerContext, CareerList, CareerRow } from '../career-types';
import { ago, CandidateFace, day, StageBadge, telOf, when } from '../career-ui';

const COLUMN_TOP: Record<string, string> = { open: 'border-t-indigo-500', won: 'border-t-emerald-500', lost: 'border-t-rose-500', paused: 'border-t-amber-400' };

export function ApplicationsView({ ctx, list, board, filters }: { ctx: CareerContext; list: CareerList; board: boolean; filters: Record<string, string> }) {
  const router = useRouter();
  const path = usePathname();
  const { pending, notice, run } = useRunner();
  const [f, setF] = useState(filters);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const stages = list.stages.filter((s) => s.active || list.rows.some((r) => r.stage === s.key));
  const go = (next: Record<string, string>, view = board) => {
    const q = new URLSearchParams(Object.entries(next).filter(([, v]) => v));
    if (view) q.set('view', 'board');
    router.push(`${path}?${q}`);
  };
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const canMove = ctx.canManage && ctx.caps.includes('manage');
  const exportHref = `/career-export?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`;

  const drop = (stage: string) => {
    const id = dragging;
    setDragging(null);
    setOver(null);
    const row = list.rows.find((r) => r.id === id);
    if (!row || row.stage === stage) return;
    run(() => statusAction(row.id, stage));
  };

  return (
    <div className="grid gap-4">
      <form className="grid gap-3 rounded-xl border border-border bg-bg-elevated p-4 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]" onSubmit={(e) => { e.preventDefault(); go(f); }} aria-label="Filter applications">
        <label className="relative">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-fg-subtle" aria-hidden />
          <Input value={f.q} onChange={set('q')} placeholder="Name, email, phone, Application ID or position" className="pl-9" data-testid="career-search" />
        </label>
        {!board && (
          <Select aria-label="Stage" value={f.stage} onChange={set('stage')}>
            <option value="">All stages</option>
            {list.stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        )}
        <Select aria-label="Assigned" value={f.assigned} onChange={set('assigned')}>
          <option value="">Anyone</option><option value="me">Assigned to me</option><option value="none">Not assigned</option>
        </Select>
        <Select aria-label="Candidate CRM" value={f.crm} onChange={set('crm')}>
          <option value="">In CRM or not</option><option value="out">Not in Candidate CRM</option><option value="in">Moved to Candidate CRM</option>
        </Select>
        <Input aria-label="Position" value={f.position} onChange={set('position')} placeholder="Position" />
        <Input aria-label="Department" value={f.department} onChange={set('department')} placeholder="Department" />
        <Input aria-label="From" type="date" value={f.from} onChange={set('from')} />
        <Input aria-label="To" type="date" value={f.to} onChange={set('to')} />
        <div className="flex flex-wrap items-center gap-2 md:col-span-4">
          <Button type="submit" variant="secondary" size="sm"><Filter className="size-3.5" /> Apply</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => { const empty = Object.fromEntries(Object.keys(f).map((k) => [k, ''])); setF(empty); go(empty); }}>Clear</Button>
          <span className="ml-auto flex items-center gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="View">
            <button type="button" onClick={() => go(f, false)} aria-pressed={!board} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${!board ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'}`}><List className="size-3.5" /> Table</button>
            <button type="button" onClick={() => go(f, true)} aria-pressed={board} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${board ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'}`} data-testid="career-board-toggle"><KanbanSquare className="size-3.5" /> Board</button>
          </span>
          {ctx.caps.includes('reports') && <a href={exportHref} className={buttonClass('secondary', 'sm')}><Download className="size-3.5" /> Export CSV</a>}
        </div>
      </form>
      <NoticeBar notice={notice} />
      <p className="text-xs text-fg-muted">{list.total.toLocaleString('en-IN')} application{list.total === 1 ? '' : 's'}{list.total > list.rows.length ? `, showing the latest ${list.rows.length}` : ''}</p>

      {list.rows.length === 0 ? (
        <Card className="grid place-items-center gap-2 px-5 py-12 text-center">
          <EmptyInbox className="h-24 w-auto" />
          <p className="text-sm font-medium">No applications match</p>
          <p className="text-xs text-fg-muted">Change the filters, or wait for the next application from the website.</p>
        </Card>
      ) : board ? (
        <div className="-mx-1 overflow-x-auto px-1 pb-2" data-testid="career-board">
          <div className="flex w-max gap-3">
            {stages.map((s) => {
              const cards = list.rows.filter((r) => r.stage === s.key);
              return (
                <section key={s.key} aria-label={s.label} data-stage={s.key}
                  onDragOver={(e) => { if (canMove && dragging) { e.preventDefault(); setOver(s.key); } }} onDragLeave={() => setOver((o) => (o === s.key ? null : o))} onDrop={() => drop(s.key)}
                  className={`flex w-64 shrink-0 flex-col rounded-xl border border-t-4 border-border bg-bg-subtle/60 ${COLUMN_TOP[s.kind] ?? COLUMN_TOP.open} ${over === s.key ? 'ring-2 ring-accent' : ''}`}>
                  <header className="flex items-center justify-between px-3 py-2 text-xs font-semibold text-fg">
                    <span>{s.label}</span><span className="rounded-full bg-bg px-2 py-0.5 tabular-nums text-fg-muted">{cards.length}</span>
                  </header>
                  <ul className="grid max-h-[65vh] gap-2 overflow-y-auto px-2 pb-2">
                    {cards.map((r) => <BoardCard key={r.id} r={r} draggable={canMove && !pending} onDrag={() => setDragging(r.id)} />)}
                    {!cards.length && <li className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-fg-subtle">Drop here</li>}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <THead><TR><TH>Candidate</TH><TH>Position</TH><TH>Stage</TH><TH>Assigned</TH><TH>CV</TH><TH>Received</TH><TH><span className="sr-only">Call</span></TH></TR></THead>
            <TBody>
              {list.rows.map((r) => (
                <TR key={r.id} data-testid="career-row">
                  <TD>
                    <Link href={`/career-enquiry/applications/${r.id}`} className="flex items-center gap-3">
                      <CandidateFace id={r.id} name={r.name} hasPhoto={r.hasPhoto} size={34} />
                      <span className="min-w-0"><span className="block truncate font-medium text-accent hover:underline">{r.name}</span><span className="block text-xs text-fg-subtle">{r.code}{r.inCrm ? ' · in CRM' : ''}{r.resubmissions ? ` · applied ${r.resubmissions + 1}×` : ''}</span></span>
                    </Link>
                  </TD>
                  <TD><span className="block">{r.position ?? (r.kind === 'enquiry' ? 'Career enquiry' : '—')}</span><span className="block text-xs text-fg-subtle">{r.department ?? ''}</span></TD>
                  <TD><StageBadge label={r.stageLabel} kind={r.stageKind} />{r.nextInterviewAt && <span className="mt-1 flex items-center gap-1 text-xs text-fg-muted"><CalendarClock className="size-3" /> {when(r.nextInterviewAt)}</span>}</TD>
                  <TD className="text-xs"><span className="block">{r.recruiterName ?? r.hrName ?? <span className="text-fg-subtle">Not assigned</span>}</span><span className="block text-fg-subtle">{r.hrWorkspaceName}</span></TD>
                  <TD>{r.cvState === 'stored' ? <FileCheck2 className="size-4 text-success" aria-label="CV received" /> : r.cvState === 'failed' ? <FileWarning className="size-4 text-danger" aria-label="CV could not be fetched" /> : r.cvState === 'pending' ? <span className="text-xs text-fg-subtle">Fetching…</span> : <span className="text-xs text-fg-subtle">None</span>}</TD>
                  <TD className="text-xs text-fg-muted" title={when(r.submittedAt)}>{day(r.submittedAt)}</TD>
                  <TD>{r.phone && ctx.caps.includes('contact') && <a href={telOf(r.phone)} className="inline-flex size-8 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20" aria-label={`Call ${r.name}`}><Phone className="size-4" /></a>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function BoardCard({ r, draggable, onDrag }: { r: CareerRow; draggable: boolean; onDrag: () => void }) {
  return (
    <li draggable={draggable} onDragStart={onDrag} data-testid="career-card" data-id={r.id}
      className={`ce-card rounded-lg border border-border bg-bg-elevated p-3 text-[0.8125rem] shadow-sm ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}>
      <Link href={`/career-enquiry/applications/${r.id}`} className="flex items-center gap-2">
        <CandidateFace id={r.id} name={r.name} hasPhoto={r.hasPhoto} size={30} />
        <span className="min-w-0"><span className="block truncate font-medium text-fg hover:text-accent">{r.name}</span><span className="block truncate text-xs text-fg-subtle">{r.code}</span></span>
      </Link>
      <p className="mt-2 truncate text-xs text-fg-muted">{r.position ?? 'Career enquiry'}</p>
      <p className="mt-1 flex items-center justify-between text-[0.6875rem] text-fg-subtle">
        <span className="flex items-center gap-1"><UsersRound className="size-3" /> {r.recruiterName ?? r.hrName ?? 'Not assigned'}</span>
        <span>{ago(r.submittedAt)}</span>
      </p>
    </li>
  );
}
