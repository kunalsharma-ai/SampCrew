'use client';
import { CONFIRMATION_STATUS_LABELS, explainMailError, type ConfirmationEmailView, type RequestPerson } from '@crew/contracts';
import { Alert, Avatar, Button, Dialog, Input, Textarea, cn } from '@crew/ui';
import { CheckCircle2, CircleAlert, Clock3, Mail, MailCheck, RotateCw, Search, Send, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { loadConfirmationAction, retryConfirmationAction, searchPeopleAction, sendConfirmationAction, type ConfirmationDraftView } from '../actions';

const STATUS_STYLE: Record<ConfirmationEmailView['status'], { cls: string; icon: typeof Mail }> = {
  sending: { cls: 'bg-warning-subtle text-warning ring-warning/30', icon: Clock3 },
  sent: { cls: 'bg-success-subtle text-success ring-success/30', icon: MailCheck },
  failed: { cls: 'bg-danger-subtle text-danger ring-danger/30', icon: CircleAlert },
  not_sent: { cls: 'bg-bg-subtle text-fg-muted ring-border', icon: CircleAlert },
};

/** "Sent", "Sending", "Failed", "Not sent": the email's delivery as the mail server reported it. */
export function EmailStatusChip({ status, className }: { status: ConfirmationEmailView['status']; className?: string }) {
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ring-1', s.cls, className)} data-testid="email-status" data-status={status}><Icon className="size-3" />{CONFIRMATION_STATUS_LABELS[status]}</span>;
}

/** To or CC: chosen people as chips, and a search over the directory to add more. */
function Recipients({ label, value, onChange, suggested, exclude, testId }: { label: string; value: RequestPerson[]; onChange: (v: RequestPerson[]) => void; suggested: RequestPerson[]; exclude: string[]; testId: string }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<RequestPerson[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { void searchPeopleAction(q).then((r) => setResults(r.ok ? r.data!.items : [])); }, 180);
    return () => clearTimeout(t);
  }, [q, open]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const taken = new Set([...value.map((p) => p.membershipId), ...exclude]);
  const list = (q.trim() ? results : [...suggested, ...results.filter((r) => !suggested.some((s) => s.membershipId === r.membershipId))]).filter((p) => !taken.has(p.membershipId)).slice(0, 8);
  return (
    <div ref={box} className="relative grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-2 border-b border-border py-2" data-testid={testId}>
      <span className="pt-1.5 text-[0.8125rem] font-semibold text-fg-muted">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {value.map((p) => (
          <span key={p.membershipId} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-subtle py-0.5 pl-0.5 pr-2 text-xs font-medium text-fg" data-testid={`${testId}-chip`}>
            <Avatar name={p.name} size={20} />
            <span className="truncate">{p.name}</span>
            {p.roleLabel && <span className="hidden text-[0.625rem] text-fg-muted sm:inline">· {p.roleLabel}</span>}
            <button type="button" onClick={() => onChange(value.filter((x) => x.membershipId !== p.membershipId))} aria-label={`Remove ${p.name} from ${label}`} className="rounded-full p-0.5 hover:bg-border"><X className="size-3" /></button>
          </span>
        ))}
        <span className="relative inline-flex min-w-[10rem] flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 size-3.5 text-fg-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} placeholder="Add someone…" aria-label={`Add to ${label}`}
            className="h-8 w-full rounded-md bg-transparent pl-7 pr-2 text-[0.8125rem] outline-none placeholder:text-fg-subtle focus:bg-bg-subtle" data-testid={`${testId}-search`} />
        </span>
      </div>
      {open && list.length > 0 && (
        <ul className="absolute left-12 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-border bg-surface p-1 shadow-pop" role="listbox">
          {list.map((p) => (
            <li key={p.membershipId}>
              <button type="button" role="option" aria-selected={false} onClick={() => { onChange([...value, p]); setQ(''); setOpen(false); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-bg-subtle" data-testid={`${testId}-option`}>
                <Avatar name={p.name} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-medium text-fg">{p.name}{p.roleLabel ? <span className="text-fg-muted"> · {p.roleLabel}</span> : null}</span>
                  <span className="block truncate text-[0.6875rem] text-fg-muted">{[p.designation, p.department, p.levelLabel].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Email Approved Request (30 November 2026): opens the email for this request type, filled in from the approved
 * request. HR manager in To and reporting manager in CC to start with; the person can change them, the subject and the
 * message. The formal record in the email (employee and request details) comes from SampCrew and cannot be edited.
 * Sending never starts another approval. The email shows as Sent only once the mail server accepted it.
 */
export function EmailApprovalButton({ requestId, latest, size = 'sm', label = 'Email approved request' }: {
  requestId: string; latest?: { id?: string; status: ConfirmationEmailView['status']; error?: string | null; canRetry?: boolean } | null; size?: 'sm' | 'md'; label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ConfirmationDraftView | null>(null);
  const [to, setTo] = useState<RequestPerson[]>([]);
  const [cc, setCc] = useState<RequestPerson[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<ConfirmationEmailView | null>(null);
  const [loading, startLoad] = useTransition();
  const [sending, startSend] = useTransition();
  const [retrying, startRetry] = useTransition();

  const load = () => startLoad(async () => {
    setError(null);
    const r = await loadConfirmationAction(requestId);
    if (!r.ok) { setError(r.message); return; }
    const d = r.data!;
    setData(d);
    setTo(d.to);
    setCc(d.cc);
    setSubject(d.draft.subject);
    setBody(d.draft.body);
  });
  const show = () => { setOpen(true); setSent(null); load(); };

  // While an email is being sent, look again every few seconds until the mail server answered.
  useEffect(() => {
    if (!open || !data?.history.some((h) => h.status === 'sending')) return;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data]);

  const send = () => startSend(async () => {
    if (data?.history[0] && (data.history[0].status === 'sending' || data.history[0].status === 'sent')) return;
    setError(null);
    const r = await sendConfirmationAction(requestId, { toIds: to.map((p) => p.membershipId), ccIds: cc.map((p) => p.membershipId), subject, body });
    if (!r.ok) { setError(r.message); return; }
    setSent(r.data!);
    load();
    router.refresh();
  });
  const retry = (emailId: string) => startRetry(async () => {
    const r = await retryConfirmationAction(requestId, emailId);
    if (!r.ok) setError(r.message);
    load();
    router.refresh();
  });

  // Issue #198: the card follows the email. While it is with the mail server the buttons are off (and the card looks
  // again every few seconds); once Sent it says so and the email does not open again; Failed offers Retry on the card.
  useEffect(() => {
    if (latest?.status !== 'sending') return;
    const t = setTimeout(() => router.refresh(), 8000);
    return () => clearTimeout(t);
  }, [latest, router]);
  const busy = latest?.status === 'sending';
  const done = latest?.status === 'sent';
  const historyBlocks = !!data?.history[0] && (data.history[0].status === 'sending' || data.history[0].status === 'sent');
  const blocked = busy || done || sending || historyBlocks;

  const d = data?.draft;
  return (
    <>
      <span className="inline-flex flex-col items-stretch gap-1.5 lg:items-end" data-testid="email-approval-state" data-status={latest?.status ?? 'none'}>
        {done ? (
          <Button size={size} variant="secondary" disabled data-testid="email-approved-request"><MailCheck className="size-4" /> Email sent</Button>
        ) : busy ? (
          <Button size={size} variant="secondary" disabled data-testid="email-approved-request"><Clock3 className="size-4" /> Sending…</Button>
        ) : (
          <span className="inline-flex flex-wrap gap-2">
            {latest?.canRetry && latest.id && (
              <Button size={size} variant="secondary" loading={retrying} onClick={() => retry(latest.id!)} data-testid="retry-confirmation-card"><RotateCw className="size-4" /> Retry</Button>
            )}
            <Button size={size} onClick={show} data-testid="email-approved-request"><Mail className="size-4" />{label}</Button>
          </span>
        )}
        {latest?.error && (busy || latest.status === 'failed') && (
          <span className="max-w-xs text-[0.6875rem] text-danger lg:text-right" title={latest.error} data-testid="email-approval-error">
            {explainMailError(latest.error, 'custom').title}. {busy ? 'SampCrew keeps trying for a while. ' : ''}The Super Workspace can fix it under Mail setup (press Test on the connection).
          </span>
        )}
        {error && !open && <span className="max-w-xs text-[0.6875rem] text-danger lg:text-right">{error}</span>}
      </span>
      <Dialog open={open} onClose={() => setOpen(false)} size="xl" title={d ? d.title : 'Email approved request'}
        description="A formal record of an approval you already have. It does not start another approval."
        footer={(
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-fg-muted">{data && !data.mailReady ? 'Email delivery is not set up for your company yet: the email will show as Not sent.' : 'Sent from your company’s address. Replies come back to you.'}</span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
              <Button onClick={send} loading={sending} disabled={blocked || !data || !to.length || subject.trim().length < 5 || body.trim().length < 10} data-testid="send-confirmation"><Send className="size-4" /> Send email</Button>
            </div>
          </div>
        )}>
        {!data && loading && <p className="py-8 text-center text-sm text-fg-muted">Preparing your email…</p>}
        {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
        {!sent && historyBlocks && (
          <Alert tone="info" className="mb-3" data-testid="confirmation-blocked">
            {data!.history[0]!.status === 'sent' ? 'This approved request was already emailed and the mail server accepted it.' : 'This approved request is being emailed now. It shows as Sent or Failed once the mail server answers.'}
          </Alert>
        )}
        {sent && (
          <Alert tone={sent.status === 'sent' ? 'success' : 'info'} className="mb-3" title={sent.status === 'sent' ? 'Email sent' : 'Email handed to the mail server'}>
            <span data-testid="confirmation-sent">It shows as Sent below once the mail server accepts it. You can close this window.</span>
          </Alert>
        )}
        {data && d && (
          <div className="grid gap-4" data-testid="confirmation-dialog" data-form-key={d.formKey}>
            <div className="rounded-xl border border-border bg-surface">
              <Recipients label="To" value={to} onChange={setTo} suggested={data.suggested} exclude={cc.map((p) => p.membershipId)} testId="confirmation-to" />
              <Recipients label="CC" value={cc} onChange={setCc} suggested={data.suggested} exclude={to.map((p) => p.membershipId)} testId="confirmation-cc" />
              <label className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2 py-1.5 pl-0">
                <span className="text-[0.8125rem] font-semibold text-fg-muted">Subject</span>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className="border-0 shadow-none focus-visible:ring-0" data-testid="confirmation-subject" />
              </label>
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="grid content-start gap-1.5">
                <span className="text-xs font-semibold text-fg-muted">Your message (you can edit it)</span>
                <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={16} maxLength={5000} className="font-[inherit] text-[0.8125rem] leading-relaxed" data-testid="confirmation-body" />
              </div>
              <div className="grid content-start gap-1.5">
                <span className="text-xs font-semibold text-fg-muted">Formal record attached in the email</span>
                <div className="overflow-hidden rounded-xl border border-border" data-testid="confirmation-record">
                  <div className="px-4 py-3 text-white" style={{ background: d.accent }}>
                    <div className="text-sm font-bold">{d.title}</div>
                    <div className="text-[0.6875rem] opacity-90">Already approved · for records only</div>
                  </div>
                  {d.sections.map((s) => (
                    <div key={s.title} className="px-4 py-3">
                      <div className="mb-1.5 text-[0.625rem] font-bold uppercase tracking-wider" style={{ color: d.accent }}>{s.title}</div>
                      <dl className="grid gap-1 text-xs">
                        {s.rows.map((row) => (
                          <div key={row.label} className="grid grid-cols-[42%_minmax(0,1fr)] gap-2">
                            <dt className="text-fg-muted">{row.label}</dt><dd className="break-words font-medium text-fg">{row.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {data.history.length > 0 && (
              <section aria-label="Emails sent for this request" className="rounded-xl border border-border p-3" data-testid="confirmation-history">
                <h3 className="mb-2 text-xs font-semibold text-fg">Sent before</h3>
                <ul className="grid gap-2">
                  {data.history.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-2 text-xs" data-testid="confirmation-history-row">
                      <EmailStatusChip status={h.status} />
                      <span className="min-w-0 flex-1 truncate text-fg">To {h.to.map((p) => p.name).join(', ')}{h.cc.length ? `, CC ${h.cc.map((p) => p.name).join(', ')}` : ''}</span>
                      <span className="text-fg-subtle">{new Date(h.sentAt ?? h.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      {h.error && h.status === 'not_sent' && <span className="w-full text-[0.6875rem] text-danger">{h.error}</span>}
                      {h.error && (h.status === 'sending' || h.status === 'failed') && (
                        // The mail server's own words (for IT) stay in the tooltip; the line says what happened in plain words.
                        <span className="w-full text-[0.6875rem] text-danger" title={h.error} data-testid="confirmation-history-error">
                          {explainMailError(h.error, 'custom').title}.{' '}
                          {h.status === 'sending' ? 'SampCrew keeps trying for a while; ' : ''}
                          The Super Workspace can fix it under Mail setup (press Test on the connection).
                        </span>
                      )}
                      {h.canRetry && <Button size="sm" variant="secondary" loading={retrying} onClick={() => retry(h.id)} data-testid="retry-confirmation"><RotateCw className="size-3.5" /> Retry</Button>}
                      {h.status === 'sent' && <CheckCircle2 className="size-4 text-success" aria-label="Accepted by the mail server" />}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
