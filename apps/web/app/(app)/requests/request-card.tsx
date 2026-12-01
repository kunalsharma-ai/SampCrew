import type { RequestView } from '@crew/contracts';
import { requestDateLabel } from '@crew/contracts';
import { Avatar, cn } from '@crew/ui';
import { ArrowRight, Check, ChevronDown, MessageSquareQuote, RotateCcw, X } from 'lucide-react';
import Link from '@/components/app-link';
import { KindTile, StatusChip } from './kind-visual';
import { at, EVENT, Progress } from './request-timeline';

/**
 * One request in the Requests list: ID, type, dates, submission date, status, who it waits for and the approvers. Its
 * activity (progress, each approver's decision and comment, CC and the history) opens in place; the card opens the request.
 */
export function RequestCard({ r, activity = false }: { r: RequestView; activity?: boolean }) {
  const comments = r.events.filter((e) => e.comment).length || r.approvers.filter((a) => a.comment).length;
  return (
    <li className="group relative rounded-xl border border-border bg-surface shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-pop" data-testid="request-card" data-request-id={r.id}>
      <div className="relative flex items-start gap-3 p-4">
        <Link href={`/requests/${r.id}`} className="absolute inset-0 rounded-xl" aria-label={`Open ${r.title}, ${r.ref}`} />
        <KindTile kind={r.kind} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 truncate text-[0.9375rem] font-semibold text-fg">{r.title}</h3>
            {r.title !== r.kindLabel && <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[0.6875rem] font-medium text-fg-muted">{r.kindLabel}</span>}
            <StatusChip status={r.status} />
            <span className="font-mono text-[0.6875rem] text-fg-subtle" data-testid="request-card-ref">{r.ref}</span>
          </div>
          <p className="mt-0.5 text-[0.8125rem] text-fg-muted">{r.when}{r.leave ? ` · ${r.leave.days} day(s) of ${r.leave.leaveTypeName}` : ''} · submitted {requestDateLabel(r.createdAt.slice(0, 10))}{r.updatedAt.slice(0, 16) !== r.createdAt.slice(0, 16) ? ` · updated ${requestDateLabel(r.updatedAt.slice(0, 10))}` : ''}</p>
          <p className="mt-1.5 line-clamp-2 break-words text-[0.8125rem] text-fg">{r.reason}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <ul className="flex flex-wrap items-center gap-1.5" aria-label="Approvers">
              {r.approvers.map((a) => (
                <li key={a.membershipId} className="relative" title={`${a.name} (${a.levelLabel}): ${a.status.replace('_', ' ')}`}>
                  <Avatar name={a.name} size={26} />
                  <span className={cn('absolute -bottom-0.5 -right-0.5 inline-flex size-3.5 items-center justify-center rounded-full ring-2 ring-surface',
                    a.status === 'approved' ? 'bg-success text-on-success' : a.status === 'rejected' ? 'bg-danger text-on-danger' : a.status === 'changes_requested' ? 'bg-info text-on-info' : a.status === 'pending' ? 'bg-warning' : 'bg-fg-subtle')}>
                    {a.status === 'approved' ? <Check className="size-2.5" strokeWidth={3} /> : a.status === 'rejected' ? <X className="size-2.5" strokeWidth={3} /> : a.status === 'changes_requested' ? <RotateCcw className="size-2" strokeWidth={3} /> : null}
                  </span>
                </li>
              ))}
            </ul>
            <span className="text-xs text-fg-muted">{r.statusMessage}</span>
            {comments > 0 && <span className="inline-flex items-center gap-1 text-xs text-fg-muted"><MessageSquareQuote className="size-3.5" /> {comments} comment{comments === 1 ? '' : 's'}</span>}
          </div>
        </div>
        <ArrowRight className="mt-1 size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
      </div>
      {activity && (
        <details className="group/act border-t border-border" data-testid="request-activity">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2 text-xs font-medium text-accent hover:bg-bg-subtle/60 [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-3.5 transition-transform group-open/act:rotate-180" aria-hidden /> Track activity
            <span className="text-fg-subtle">· {r.events.length} update{r.events.length === 1 ? '' : 's'}</span>
          </summary>
          <div className="grid gap-4 px-4 pb-4 pt-1 md:grid-cols-[1fr_16rem]">
            <div className="grid content-start gap-3">
              <Progress r={r} />
              <ol className="relative grid gap-3 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-border" data-testid="request-activity-timeline">
                {r.events.map((e) => {
                  const v = EVENT[e.action];
                  const Icon = v.icon;
                  return (
                    <li key={e.id} className="relative flex gap-2.5" data-testid={`activity-${e.action}`}>
                      <span className={cn('relative z-10 inline-flex size-6 shrink-0 items-center justify-center rounded-full ring-4 ring-surface', v.cls)}><Icon className="size-3" /></span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs"><span className="font-semibold text-fg">{v.label}</span>{e.by ? <span className="text-fg-muted"> · {e.by}{e.byLevel ? ` (${e.byLevel})` : ''}</span> : null}<span className="text-fg-subtle"> · {at(e.at)}</span></div>
                        {e.comment && <blockquote className="mt-1 whitespace-pre-line break-words rounded-lg rounded-tl-none bg-bg-subtle px-2.5 py-1.5 text-xs text-fg">{e.comment}</blockquote>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
            <div className="grid content-start gap-3 text-xs">
              <div>
                <div className="mb-1.5 font-semibold text-fg">Approvers</div>
                <ul className="grid gap-1.5">
                  {r.approvers.map((a) => (
                    <li key={a.membershipId} className="flex items-center gap-2">
                      <Avatar name={a.name} size={22} />
                      <span className="min-w-0 flex-1 truncate">{a.name} <span className="text-fg-subtle">({a.part === 'primary' ? 'primary' : 'additional'})</span></span>
                      <span className="shrink-0 capitalize text-fg-muted">{a.status.replace('_', ' ')}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {r.cc.length > 0 && (
                <div>
                  <div className="mb-1 font-semibold text-fg">CC</div>
                  <p className="text-fg-muted">{r.cc.map((c) => c.name).join(', ')}</p>
                </div>
              )}
              <Link href={`/requests/${r.id}`} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Open the request <ArrowRight className="size-3.5" /></Link>
            </div>
          </div>
        </details>
      )}
    </li>
  );
}
