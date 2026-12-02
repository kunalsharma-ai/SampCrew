'use client';
import {
  OPEN_ACK_STATUSES, POLICY_CATEGORIES, POLICY_CATEGORY_INFO, POLICY_CONCERN_KINDS, POLICY_CONCERN_KIND_LABEL, versionLabel,
  type MyPolicies, type MyPolicyCard, type PolicyConcernKind,
} from '@crew/contracts';
import { Alert, Button, Dialog, EmptyState, Field, Textarea, cn } from '@crew/ui';
import { BookOpen, CalendarClock, CheckCircle2, ChevronRight, FileCheck2, Info, MessageCircleQuestion, Paperclip, PartyPopper, Receipt, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { acknowledgeAction, raiseConcernAction } from './actions';
import { AckChip, CategoryTile, Chip, fmtDay, fmtSeconds, fmtTime } from './policy-ui';

type Filter = 'all' | 'open' | 'done';
const needsMe = (p: MyPolicyCard) => p.ackRequired && OPEN_ACK_STATUSES.includes(p.status);

/**
 * The acknowledgment view (Part 2 of the spec): the person's policies grouped by category, each with a tick box. Open
 * a policy to read it; tick it (or Select all), tick the final declaration and press Submit Acknowledgment. Raising a
 * concern is a separate path and never marks a policy accepted.
 */
export function MyPoliciesView({ data }: { data: MyPolicies }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(data.pending ? 'open' : 'all');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [declared, setDeclared] = useState(false);
  const [selectAll, setSelectAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ receipt: string; acknowledged: number; at: string; policies: { code: string; version: number }[] } | null>(null);
  const [concern, setConcern] = useState<MyPolicyCard | null>(null);
  const [pending, start] = useTransition();

  const actionable = useMemo(() => data.policies.filter(needsMe), [data.policies]);
  const shown = data.policies.filter((p) => filter === 'all' || (filter === 'open' ? needsMe(p) : p.status === 'accepted'));
  const groups = POLICY_CATEGORIES.map((c) => ({ category: c, list: shown.filter((p) => p.category === c) })).filter((g) => g.list.length);
  const allPicked = actionable.length > 0 && actionable.every((p) => picked.has(p.id));

  const toggle = (id: string) => {
    setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    setSelectAll(false);
  };
  const toggleAll = () => {
    if (allPicked) { setPicked(new Set()); setSelectAll(false); }
    else { setPicked(new Set(actionable.map((p) => p.id))); setSelectAll(true); }
  };
  const submit = () => {
    setError(null);
    const items = data.policies.filter((p) => picked.has(p.id)).map((p) => ({ policyId: p.id, version: p.version }));
    start(async () => {
      const r = await acknowledgeAction(items, declared, selectAll && allPicked);
      if (!r.ok) {
        setError(r.code === 'policy_changed' ? `${r.message} The list has been refreshed: read the new version and tick it again.` : r.message);
        if (r.code === 'policy_changed') { setPicked(new Set()); router.refresh(); }
        return;
      }
      setReceipt(r.data ?? null);
      setPicked(new Set());
      setDeclared(false);
      setSelectAll(false);
      router.refresh();
    });
  };

  if (!data.policies.length) {
    return <EmptyState icon={<ShieldCheck className="size-6" />} title="No policies for you yet" description="When your company publishes a policy that applies to you, it appears here to read and acknowledge." />;
  }

  return (
    <div className="grid gap-5" data-testid="my-policies">
      {receipt && (
        <section className="relative overflow-hidden rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-50 to-teal-50 p-5 shadow-card dark:from-emerald-500/10 dark:to-teal-500/10" data-testid="ack-receipt">
          <div className="flex flex-wrap items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-500/40"><PartyPopper className="size-6" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-fg">Acknowledgment submitted</h2>
              <p className="text-sm text-fg-muted">{receipt.acknowledged} {receipt.acknowledged === 1 ? 'policy' : 'policies'} recorded at {fmtTime(receipt.at)} (server time), linked to your account.</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface px-2.5 py-1 font-mono text-[0.8125rem] font-semibold text-fg ring-1 ring-border" data-testid="receipt-number"><Receipt className="size-4 text-emerald-600" /> {receipt.receipt}</p>
              <p className="mt-2 text-xs text-fg-muted">{receipt.policies.map((p) => `${p.code} v${versionLabel(p.version)}`).join(' · ')}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setReceipt(null)}>Close</Button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-surface p-1 shadow-card" role="tablist" aria-label="Show">
          {([['open', `Needs my action (${actionable.length})`], ['all', `All (${data.policies.length})`], ['done', `Acknowledged (${data.counts.accepted})`]] as [Filter, string][]).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} data-testid={`filter-${k}`}
              className={cn('rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', filter === k ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted hover:text-fg')}>{label}</button>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-fg-muted"><Info className="size-3.5" /> Acknowledging records that a policy was presented to you and read. It is not agreement and never waives a legal right.</p>
      </div>

      {!shown.length && <EmptyState icon={<CheckCircle2 className="size-6" />} title={filter === 'open' ? 'Nothing waiting for you' : 'Nothing here'} description={filter === 'open' ? 'You have acknowledged every policy that needs it.' : undefined} />}

      {groups.map((g) => (
        <section key={g.category} className="grid gap-3" data-testid={`group-${g.category}`}>
          <header className="flex items-center gap-3">
            <CategoryTile category={g.category} />
            <div>
              <h2 className="text-base font-bold text-fg">{POLICY_CATEGORY_INFO[g.category].label} <span className="text-fg-muted">({g.list.length})</span></h2>
              <p className="text-xs text-fg-muted">{POLICY_CATEGORY_INFO[g.category].description}</p>
            </div>
          </header>
          <ul className="grid gap-3 lg:grid-cols-2">
            {g.list.map((p) => {
              const can = needsMe(p);
              const on = picked.has(p.id);
              return (
                <li key={p.id} data-testid={`policy-${p.code}`}
                  className={cn('group relative flex gap-3 rounded-2xl border bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-pop', on ? 'border-emerald-500 ring-2 ring-emerald-500/30' : 'border-border')}>
                  <div className="pt-0.5">
                    {can ? (
                      <input type="checkbox" checked={on} onChange={() => toggle(p.id)} aria-label={`I have read ${p.title}`} data-testid={`tick-${p.code}`}
                        className="size-5 cursor-pointer rounded-md border-border-strong accent-emerald-600" />
                    ) : p.status === 'accepted' ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Acknowledged" /> : <BookOpen className="size-5 text-fg-subtle" aria-hidden />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[0.6875rem] font-semibold text-fg-muted">{p.code}</span>
                      <Chip tone="slate">v{versionLabel(p.version)}</Chip>
                      <Chip tone={p.priority === 'mandatory' ? 'violet' : 'slate'}>{p.priority === 'mandatory' ? 'Mandatory' : 'Optional'}</Chip>
                      <AckChip status={p.status} />
                    </div>
                    <Link href={`/hr-policies/${p.id}`} className="mt-1.5 block text-[0.9375rem] font-semibold text-fg hover:text-accent" data-testid={`open-${p.code}`}>{p.title}</Link>
                    {p.description && <p className="mt-0.5 line-clamp-2 text-[0.8125rem] text-fg-muted">{p.description}</p>}
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                      <span className="inline-flex items-center gap-1"><FileCheck2 className="size-3.5" />{p.clauseCount} {p.clauseCount === 1 ? 'clause' : 'clauses'}</span>
                      {p.changedClauses > 0 && <span className="inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-300"><RefreshCw className="size-3.5" />{p.changedClauses} changed in v{versionLabel(p.version)}</span>}
                      {p.ackDeadline && p.ackRequired && <span className={cn('inline-flex items-center gap-1', p.status === 'expired' && 'font-semibold text-red-700 dark:text-red-300')}><CalendarClock className="size-3.5" />Acknowledge by {fmtDay(p.ackDeadline)}</span>}
                      {p.files > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3.5" />{p.files}</span>}
                      {p.hasSalaryLink && <span className="inline-flex items-center gap-1"><Wallet className="size-3.5" />Linked to salary</span>}
                      {p.lastAck && <span>Acknowledged v{versionLabel(p.lastAck.version)} on {fmtDay(p.lastAck.at)}</span>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link href={`/hr-policies/${p.id}`} className="inline-flex items-center gap-1 rounded-lg bg-bg-subtle px-2.5 py-1 text-xs font-semibold text-fg hover:bg-accent-subtle hover:text-accent">Read policy <ChevronRight className="size-3.5" /></Link>
                      <button type="button" onClick={() => setConcern(p)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-bg-subtle hover:text-fg" data-testid={`concern-${p.code}`}>
                        <MessageCircleQuestion className="size-3.5" /> Raise a concern
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {actionable.length > 0 && (
        <div className="sticky bottom-3 z-30 rounded-2xl border border-emerald-500/30 bg-surface/95 px-4 py-3 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.35)] backdrop-blur" data-testid="ack-bar">
          <div className="grid gap-2.5">
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] font-semibold text-fg">
                <input type="checkbox" checked={allPicked} onChange={toggleAll} className="size-4 rounded accent-emerald-600" data-testid="select-all" />
                Select all ({actionable.length})
              </label>
              <span className="text-xs text-fg-muted" data-testid="picked-count">{picked.size} ticked</span>
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-[0.8125rem] text-fg">
                <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-0.5 size-4 shrink-0 rounded accent-emerald-600" data-testid="declaration" />
                <span>{data.declaration}</span>
              </label>
              <Button onClick={submit} loading={pending} disabled={!picked.size || !declared} data-testid="submit-ack"
                className="bg-gradient-to-r from-emerald-500 to-teal-600 text-white hover:opacity-95">
                <ShieldCheck className="size-4" /> Submit Acknowledgment
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConcernDialog policy={concern ? { id: concern.id, title: concern.title, code: concern.code } : null} onClose={() => setConcern(null)} />
    </div>
  );
}

/** Raise a concern or ask for clarification: never marks a policy accepted. */
export function ConcernDialog({ policy, clauses, onClose }: { policy: { id: string; title: string; code: string } | null; clauses?: { id: string; code: string; title: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<PolicyConcernKind>('clarification');
  const [clauseId, setClauseId] = useState<string>('');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [pending, start] = useTransition();
  const close = () => { setResult(null); setMessage(''); setClauseId(''); onClose(); };
  return (
    <Dialog open={Boolean(policy)} onClose={close} title="Raise a concern" description={policy ? `${policy.code} · ${policy.title}` : undefined}
      footer={result?.ok ? <Button onClick={close}>Done</Button> : (
        <>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button loading={pending} disabled={message.trim().length < 5} data-testid="send-concern" onClick={() => start(async () => {
            const r = await raiseConcernAction(policy!.id, clauseId || null, kind, message);
            setResult(r);
            if (r.ok) router.refresh();
          })}>Send to HR</Button>
        </>
      )}>
      {result?.ok ? <Alert tone="success">{result.message}</Alert> : (
        <div className="grid gap-4">
          {result && !result.ok && <Alert tone="danger">{result.message}</Alert>}
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What is it">
            {POLICY_CONCERN_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={cn('rounded-xl border px-3 py-2 text-left text-[0.8125rem] font-medium', kind === k ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg')}>
                {POLICY_CONCERN_KIND_LABEL[k]}
              </button>
            ))}
          </div>
          {clauses && clauses.length > 0 && (
            <Field label="About a clause (optional)">
              {(f) => <select {...f} value={clauseId} onChange={(e) => setClauseId(e.target.value)} className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-fg">
                <option value="">The whole policy</option>
                {clauses.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
              </select>}
            </Field>
          )}
          <Field label="Your concern or question" required>
            {(f) => <Textarea {...f} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What is unclear, or what you disagree with" data-testid="concern-message" />}
          </Field>
          <p className="text-xs text-fg-muted">This goes to the Super Workspace and the HR team looking after you. The policy shows as &quot;Concern raised&quot; until it is answered; it is never marked acknowledged by a concern.</p>
        </div>
      )}
    </Dialog>
  );
}

export interface MyAckRow { id: string; receipt: string; policyId: string; policyCode: string; policyTitle: string; version: number; at: string; clauseCodes: string[]; selectAll: boolean; ip: string | null; device: string | null; seconds: number | null }

/** Every acknowledgment the person made: one record per policy and version, never changed. */
export function MyHistoryView({ rows }: { rows: MyAckRow[] }) {
  if (!rows.length) return <EmptyState icon={<Receipt className="size-6" />} title="No acknowledgments yet" description="Each policy you acknowledge is recorded here with its version, the server time and a receipt number." />;
  return (
    <ol className="relative grid gap-3 border-l-2 border-emerald-500/30 pl-5" data-testid="my-history">
      {rows.map((r) => (
        <li key={r.id} className="relative rounded-2xl border border-border bg-surface p-4 shadow-card">
          <span aria-hidden className="absolute -left-[1.85rem] top-5 size-3.5 rounded-full border-2 border-surface bg-emerald-500 shadow" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-fg-muted">{r.policyCode}</span>
            <Chip tone="slate">v{versionLabel(r.version)}</Chip>
            <AckChip status="accepted" />
            <span className="ml-auto font-mono text-xs text-fg-muted">{r.receipt}</span>
          </div>
          <Link href={`/hr-policies/${r.policyId}`} className="mt-1 block font-semibold text-fg hover:text-accent">{r.policyTitle}</Link>
          <p className="mt-1 text-xs text-fg-muted">
            {fmtTime(r.at)} · {r.clauseCodes.length} clauses{r.selectAll ? ' · ticked with Select all' : ''}{r.seconds != null ? ` · open ${fmtSeconds(r.seconds)}` : ''}{r.ip ? ` · ${r.ip}` : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}
