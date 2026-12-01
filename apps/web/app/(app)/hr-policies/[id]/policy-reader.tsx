'use client';
import { OPEN_ACK_STATUSES, POLICY_CATEGORY_INFO, POLICY_CONCERN_KIND_LABEL, POLICY_SUBJECT_LABEL, appraisalParameterLabel, salaryAreaLabel, versionLabel, type MyPolicyDetail } from '@crew/contracts';
import { Alert, Button, cn } from '@crew/ui';
import { ArrowLeft, CalendarClock, CheckCircle2, FileText, Gavel, History, MessageCircleQuestion, Paperclip, Pencil, Receipt, RefreshCw, ShieldCheck, Star, Timer, Wallet } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { acknowledgeAction, pingAction } from '../actions';
import { ConcernDialog } from '../my-policies';
import { AckChip, CATEGORY_ICON, Chip, Tile3D, fmtDay, fmtSeconds, fmtTime, gradientOf } from '../policy-ui';

/**
 * Reading one policy. While it is open on screen the page pings the server every 15 seconds, so the time it was open
 * is measured by the server (never claimed as proof of reading). The person acknowledges it here or from the list.
 */
export function PolicyReader({ policy: p, declaration, canManage }: { policy: MyPolicyDetail; declaration: string; canManage: boolean }) {
  const router = useRouter();
  const [read, setRead] = useState(false);
  const [declared, setDeclared] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [concern, setConcern] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const info = POLICY_CATEGORY_INFO[p.category];
  const needs = p.ackRequired && OPEN_ACK_STATUSES.includes(p.status);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void pingAction(p.viewId).then((r) => { if (r.ok && r.data) setSeconds(r.data.seconds); });
    }, 15_000);
    return () => clearInterval(t);
  }, [p.viewId]);

  const submit = () => start(async () => {
    const r = await acknowledgeAction([{ policyId: p.id, version: p.version }], declared, false);
    if (!r.ok) { setResult({ ok: false, text: r.message }); if (r.code === 'policy_changed') router.refresh(); return; }
    setResult({ ok: true, text: `Acknowledged. Receipt ${r.data?.receipt}, ${fmtTime(r.data?.at)} (server time).` });
    router.refresh();
  });

  return (
    <div className="grid gap-5" data-testid="policy-reader">
      <Link href="/hr-policies" className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-fg-muted hover:text-fg"><ArrowLeft className="size-4" /> HR Policies</Link>

      <section className={cn('relative overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-white shadow-pop sm:p-7', gradientOf(info.tone))}>
        <span aria-hidden className="absolute -right-12 -top-16 size-56 rounded-full bg-white/20 blur-3xl" />
        <div className="relative flex flex-wrap items-start gap-4">
          <Tile3D icon={CATEGORY_ICON[p.category]} tone={info.tone} size="lg" className="ring-white/50" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/80">{info.label} · {POLICY_SUBJECT_LABEL[p.subject]}</p>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl" data-testid="policy-title">{p.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-mono font-semibold">{p.code}</span>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-semibold">Version {versionLabel(p.version)} · {fmtDay(p.publishedAt)}</span>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-semibold">{p.priority === 'mandatory' ? 'Mandatory' : 'Optional'}</span>
              <AckChip status={p.status} className="bg-white text-slate-900 ring-0 dark:bg-white dark:text-slate-900" />
            </div>
          </div>
          {canManage && <Link href={`/hr-policies/manage/${p.id}`} className="relative inline-flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 text-[0.8125rem] font-semibold hover:bg-white/30"><Pencil className="size-4" /> Edit</Link>}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-4">
          {p.version > 1 && p.changeSummary && (
            <Alert tone="info" title={`What changed in version ${versionLabel(p.version)}`}>{p.changeSummary}</Alert>
          )}
          {p.description && <p className="whitespace-pre-line rounded-2xl border border-border bg-surface p-4 text-[0.9375rem] leading-relaxed text-fg shadow-card">{p.description}</p>}

          <ol className="grid gap-3" data-testid="policy-clauses">
            {p.clauses.map((c, i) => (
              <li key={c.id} className={cn('relative rounded-2xl border bg-surface p-4 shadow-card', c.changedSinceMyAck ? 'border-sky-500 ring-2 ring-sky-500/20' : 'border-border')} data-testid={`clause-${c.code}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-slate-700 to-slate-900 text-xs font-bold text-white shadow dark:from-slate-200 dark:to-slate-400 dark:text-slate-900">{i + 1}</span>
                  <span className="font-mono text-[0.6875rem] text-fg-muted">{c.code}</span>
                  <Chip tone={c.mandatory ? 'violet' : 'slate'}>{c.mandatory ? 'Mandatory' : 'Optional'}</Chip>
                  {!c.ackRequired && <Chip tone="slate">For information</Chip>}
                  {c.changedSinceMyAck ? <Chip tone="sky"><RefreshCw className="size-3" />Changed since you acknowledged</Chip> : c.changedInVersion ? <Chip tone="sky"><RefreshCw className="size-3" />Changed in v{versionLabel(p.version)}</Chip> : null}
                  {c.effectiveFrom && <span className="text-xs text-fg-muted">From {fmtDay(c.effectiveFrom)}</span>}
                </div>
                <h2 className="mt-2 font-semibold text-fg">{c.title}</h2>
                <p className="mt-1 whitespace-pre-line text-[0.875rem] leading-relaxed text-fg">{c.body}</p>
              </li>
            ))}
          </ol>

          {p.legalReference && <p className="flex gap-2 rounded-2xl border border-amber-500/30 bg-amber-50/60 p-3 text-[0.8125rem] text-fg dark:bg-amber-500/10"><Gavel className="mt-0.5 size-4 shrink-0 text-amber-600" /><span><span className="font-semibold">Legal reference: </span>{p.legalReference}</span></p>}

          {needs ? (
            <section className="grid gap-3 rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-50 to-teal-50 p-4 shadow-card dark:from-emerald-500/10 dark:to-teal-500/10" data-testid="reader-ack">
              <h2 className="flex items-center gap-2 font-bold text-fg"><ShieldCheck className="size-5 text-emerald-600" /> Acknowledge this policy</h2>
              <label className="flex cursor-pointer items-start gap-2 text-[0.875rem] text-fg"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} className="mt-0.5 size-4 accent-emerald-600" data-testid="reader-read" />I have read {p.title} (version {versionLabel(p.version)}).</label>
              <label className="flex cursor-pointer items-start gap-2 text-[0.875rem] text-fg"><input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} className="mt-0.5 size-4 accent-emerald-600" data-testid="reader-declaration" />{declaration}</label>
              {result && <Alert tone={result.ok ? 'success' : 'danger'}>{result.text}</Alert>}
              <div className="flex flex-wrap gap-2">
                <Button onClick={submit} loading={pending} disabled={!read || !declared} className="bg-gradient-to-r from-emerald-500 to-teal-600 text-white" data-testid="reader-submit"><ShieldCheck className="size-4" /> Submit Acknowledgment</Button>
                <Button variant="secondary" onClick={() => setConcern(true)}><MessageCircleQuestion className="size-4" /> Raise a concern</Button>
              </div>
              <p className="text-xs text-fg-muted">Acknowledging is not agreement and never waives a legal right. If you disagree, raise a concern instead.</p>
            </section>
          ) : (
            <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
              {p.status === 'accepted' ? <CheckCircle2 className="size-5 text-emerald-600" /> : <FileText className="size-5 text-fg-muted" />}
              <p className="flex-1 text-[0.875rem] text-fg">{result?.ok ? result.text : p.status === 'accepted' ? `You acknowledged version ${versionLabel(p.lastAck?.version ?? p.version)} on ${fmtTime(p.lastAck?.at)}.` : p.status === 'disputed' ? 'Your concern is open. HR will reply here.' : 'This policy is for information; no acknowledgment is needed.'}</p>
              <Button variant="secondary" size="sm" onClick={() => setConcern(true)} data-testid="reader-concern"><MessageCircleQuestion className="size-4" /> Raise a concern</Button>
            </section>
          )}
        </div>

        <aside className="grid content-start gap-4">
          <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
            <h2 className="mb-2 text-[0.8125rem] font-semibold text-fg">Key dates</h2>
            <dl className="grid gap-1.5 text-[0.8125rem]">
              {p.effectiveFrom && <div className="flex justify-between"><dt className="text-fg-muted">Effective from</dt><dd className="text-fg">{fmtDay(p.effectiveFrom)}</dd></div>}
              {p.ackDeadline && <div className="flex justify-between"><dt className="flex items-center gap-1 text-fg-muted"><CalendarClock className="size-3.5" />Acknowledge by</dt><dd className="font-semibold text-fg">{fmtDay(p.ackDeadline)}</dd></div>}
              {p.expiresOn && <div className="flex justify-between"><dt className="text-fg-muted">Expires</dt><dd className="text-fg">{fmtDay(p.expiresOn)}</dd></div>}
              <div className="flex justify-between"><dt className="flex items-center gap-1 text-fg-muted"><Timer className="size-3.5" />Open now</dt><dd className="text-fg tabular" data-testid="open-seconds">{fmtSeconds(seconds) || 'just opened'}</dd></div>
            </dl>
          </section>
          {p.fileList.length > 0 && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
              <h2 className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><Paperclip className="size-4" /> Attachments</h2>
              <ul className="grid gap-1.5">{p.fileList.map((f) => <li key={f.id}><a href={f.href} className="text-[0.8125rem] font-medium text-accent hover:underline">{f.name}</a> <span className="text-xs text-fg-muted">{Math.ceil(f.size / 1024)} KB</span></li>)}</ul>
            </section>
          )}
          {(p.salaryAreas.length > 0 || p.appraisalParameters.length > 0) && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
              {p.salaryAreas.length > 0 && <><h2 className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><Wallet className="size-4 text-emerald-600" /> Linked to your salary</h2><div className="flex flex-wrap gap-1">{p.salaryAreas.map((a) => <Chip key={a} tone="emerald">{salaryAreaLabel(a)}</Chip>)}</div><Link href="/payslips" className="mt-2 inline-block text-xs font-semibold text-accent">My payslips</Link></>}
              {p.appraisalParameters.length > 0 && <><h2 className="mb-2 mt-3 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><Star className="size-4 text-violet-600" /> Appraisal parameters</h2><div className="flex flex-wrap gap-1">{p.appraisalParameters.map((a) => <Chip key={a} tone="violet">{appraisalParameterLabel(a)}</Chip>)}</div><p className="mt-2 text-xs text-fg-muted">Ratings come only from observations with evidence, never from acknowledging.</p></>}
            </section>
          )}
          <section className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="reader-history">
            <h2 className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><History className="size-4" /> Versions</h2>
            <ol className="grid gap-2">
              {p.versions.map((v) => {
                const mine = p.history.find((h) => h.version === v.version);
                return (
                  <li key={v.version} className="text-[0.8125rem]">
                    <p className="flex items-center gap-1.5 font-semibold text-fg">v{versionLabel(v.version)} <span className="font-normal text-fg-muted">· {fmtDay(v.publishedAt)}</span>{v.freshAck && <Chip tone="sky">Asked to acknowledge</Chip>}</p>
                    {v.changeSummary && <p className="text-xs text-fg-muted">{v.changeSummary}</p>}
                    {mine && <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"><Receipt className="size-3" />You acknowledged on {fmtTime(mine.at)}</p>}
                  </li>
                );
              })}
            </ol>
          </section>
          {p.concerns.length > 0 && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="reader-concerns">
              <h2 className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><MessageCircleQuestion className="size-4" /> My concerns</h2>
              <ul className="grid gap-2">{p.concerns.map((c) => (
                <li key={c.id} className="text-[0.8125rem]"><Chip tone={c.status === 'open' ? 'rose' : 'emerald'}>{c.status}</Chip> <span className="text-xs text-fg-muted">{POLICY_CONCERN_KIND_LABEL[c.kind]}</span><p className="mt-1 text-fg">{c.message}</p>{c.response && <p className="mt-1 rounded-lg bg-bg-subtle p-2 text-xs text-fg"><span className="font-semibold">{c.respondedBy ?? 'HR'}:</span> {c.response}</p>}</li>
              ))}</ul>
            </section>
          )}
        </aside>
      </div>
      <ConcernDialog policy={concern ? { id: p.id, title: p.title, code: p.code } : null} clauses={p.clauses} onClose={() => setConcern(false)} />
    </div>
  );
}
