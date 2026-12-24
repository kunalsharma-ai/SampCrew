'use client';
import {
  STUDIO_ASSET_KINDS,
  STUDIO_CAPABILITIES,
  STUDIO_CAPABILITY_LABEL,
  STUDIO_CATEGORIES,
  STUDIO_CATEGORY_INFO,
  STUDIO_CONDITION_FIELDS,
  STUDIO_COLOUR_FIELD,
  STUDIO_COLOUR_LABEL,
  STUDIO_COLOUR_PARTS,
  STUDIO_FONTS,
  STUDIO_RECIPIENT_LABEL,
  STUDIO_RECIPIENTS,
  STUDIO_SOCIALS,
  studioDesign,
  studioVariable,
  type StudioAnalyticsView,
  type StudioBrandingInput,
  type StudioBrandingView,
  type StudioCapability,
  type StudioCategory,
  type StudioLibraryEvent,
  type StudioLibraryView,
  type StudioLogRow,
  type StudioRecipient,
  type StudioRuleInput,
  type StudioRuleView,
  type StudioSenderView,
  type StudioTemplateDetail,
  type StudioAccessView,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, Select, Textarea } from '@crew/ui';
import { BarChart3, CheckCircle2, Download, FlaskConical, ImagePlus, Lock, Mail, Pencil, Plus, Search, ShieldCheck, Trash2, Workflow, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import {
  checkDomainAction,
  createTemplateAction,
  decideAction,
  deleteAssetAction,
  deleteRuleAction,
  messageStatusAction,
  saveBrandingAction,
  saveDistributionAction,
  saveRuleAction,
  saveSenderAction,
  testRuleAction,
  togglesAction,
  uploadAssetAction,
  type MessageStatus,
} from './actions';
import { LabeledSwitch } from './labeled-switch';
import { useDeleteRetry } from '@/components/delete-guard';

type Note = { tone: 'success' | 'danger' | 'info'; text: string } | null;
export function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p
      role="status"
      data-testid="studio-note"
      data-tone={note.tone}
      className={note.tone === 'danger' ? 'text-sm text-danger' : note.tone === 'success' ? 'text-sm text-success' : 'text-sm text-fg-muted'}
    >
      {note.text}
    </p>
  );
}
const noteOf = (r: { ok: boolean; message?: string }, fallback = 'Saved.'): Note =>
  r.ok ? { tone: 'success', text: r.message ?? fallback } : { tone: 'danger', text: r.message ?? 'Something went wrong.' };

const AUDIENCE: Record<string, string> = { employee: 'Employee', hr: 'HR Workspace', super: 'Super Workspace', console: 'SAMPLEDGE', candidate: 'Candidate', manager: 'Manager' };
const STATUS_TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral' | 'info'> = {
  sent: 'success',
  failed: 'danger',
  bounced: 'danger',
  skipped: 'warning',
  cancelled: 'warning',
  queued: 'neutral',
};
const STATUS_LABEL: Record<string, string> = { sent: 'Delivered to mail server', failed: 'Failed', bounced: 'Bounced', skipped: 'Not sent', cancelled: 'Cancelled', queued: 'Waiting to send' };
const TEMPLATE_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' | 'info' }> = {
  active: { label: 'Live', tone: 'success' },
  draft: { label: 'Draft', tone: 'neutral' },
  inactive: { label: 'Off', tone: 'warning' },
  pending_approval: { label: 'Waiting for approval', tone: 'info' },
  rejected: { label: 'Sent back', tone: 'danger' },
};

/** A little swatch of a design's colours. */
export function DesignSwatch({ design, className }: { design: string; className?: string }) {
  const d = studioDesign(design as never);
  return (
    <span className={`inline-flex h-5 w-9 shrink-0 overflow-hidden rounded border border-border ${className ?? ''}`} title={d.name} aria-label={`Design: ${d.name}`}>
      <span className="h-full w-1/2" style={{ background: d.pageGradient ?? d.headerBg }} />
      <span className="h-full w-1/4" style={{ background: d.accent }} />
      <span className="h-full w-1/4" style={{ background: d.card }} />
    </span>
  );
}

// =====================================================================================================================
// Library
// =====================================================================================================================

export function LibraryTab({ data, category, q: initialQ }: { data: StudioLibraryView; category: string | null; q: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initialQ);
  const [cat, setCat] = useState<StudioCategory | 'all' | 'custom'>((category as StudioCategory) ?? 'all');
  const [only, setOnly] = useState<'all' | 'sending' | 'off' | 'customised'>('all');
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const caps = new Set(data.access.capabilities);
  const counts = useMemo(() => Object.fromEntries(STUDIO_CATEGORIES.map((c) => [c, data.events.filter((e) => e.category === c).length])), [data.events]);
  const events = data.events.filter(
    (e) =>
      (cat === 'all' || e.category === cat) &&
      (only === 'all' || (only === 'sending' ? e.sending : only === 'off' ? !e.sending : !e.template.isSystem)) &&
      (!q || `${e.name} ${e.trigger} ${e.template.subject}`.toLowerCase().includes(q.toLowerCase())),
  );
  const toggle = (e: StudioLibraryEvent, state: 'default' | 'on' | 'off') =>
    start(async () => {
      const r = await togglesAction([{ eventKey: e.key, state }]);
      setNote(
        r.ok
          ? { tone: r.data?.refused ? 'danger' : 'success', text: r.data?.refused ?? `"${e.name}" ${state === 'off' ? 'switched off' : state === 'on' ? 'switched on' : 'back to default'}.` }
          : noteOf(r),
      );
      router.refresh();
    });
  const customise = (e: StudioLibraryEvent) =>
    start(async () => {
      const t = e.template;
      const r = await createTemplateAction({
        name: e.name,
        subject: t.subject,
        preheader: '',
        design: t.design,
        useBrandColours: false,
        blocks: [],
        html: null,
        eventKey: e.key,
        category: e.category,
        sourceId: t.id,
      });
      if (r.ok && r.data) router.push(`/email-studio/templates/${encodeURIComponent(r.data.id)}?from=${encodeURIComponent(t.id)}`);
      else setNote(noteOf(r));
    });
  const totalSending = data.events.filter((e) => e.sending).length;
  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_1fr]">
      <nav aria-label="Email categories" className="space-y-1">
        <button
          type="button"
          onClick={() => setCat('all')}
          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${cat === 'all' ? 'bg-accent-subtle font-medium text-accent' : 'hover:bg-bg-subtle'}`}
          data-testid="studio-cat-all"
        >
          <span>All emails</span>
          <span className="text-xs text-fg-subtle">{data.events.length}</span>
        </button>
        {STUDIO_CATEGORIES.filter((c) => counts[c]).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCat(c)}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${cat === c ? 'bg-accent-subtle font-medium text-accent' : 'hover:bg-bg-subtle'}`}
            data-testid={`studio-cat-${c}`}
          >
            <span className="min-w-0">
              <span className="mr-1.5 inline-grid size-5 place-items-center rounded bg-bg-subtle text-[0.6875rem] font-semibold">{STUDIO_CATEGORY_INFO[c].letter}</span>
              {STUDIO_CATEGORY_INFO[c].label}
            </span>
            <span className="text-xs text-fg-subtle">{counts[c]}</span>
          </button>
        ))}
        {data.custom.length > 0 && (
          <button
            type="button"
            onClick={() => setCat('custom')}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${cat === 'custom' ? 'bg-accent-subtle font-medium text-accent' : 'hover:bg-bg-subtle'}`}
          >
            <span>Custom templates</span>
            <span className="text-xs text-fg-subtle">{data.custom.length}</span>
          </button>
        )}
      </nav>
      <div className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardBody>
              <p className="text-xs text-fg-muted">Emails in the library</p>
              <p className="text-2xl font-semibold" data-testid="studio-count">
                {data.events.length}
              </p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-xs text-fg-muted">Going out now</p>
              <p className="text-2xl font-semibold text-success">{totalSending}</p>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <p className="text-xs text-fg-muted">Your own designs</p>
              <p className="text-2xl font-semibold">{data.events.filter((e) => !e.template.isSystem).length + data.custom.length}</p>
            </CardBody>
          </Card>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-fg-subtle" aria-hidden />
            <Input className="pl-8" placeholder="Search emails: leave, login, payslip…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search emails" data-testid="studio-search" />
          </div>
          <Select className="w-44" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} aria-label="Show">
            <option value="all">All</option>
            <option value="sending">Going out</option>
            <option value="off">Not going out</option>
            <option value="customised">Customised</option>
          </Select>
        </div>
        <NoteLine note={note} />
        {cat === 'custom' ? (
          <ul className="space-y-2">
            {data.custom.map((t) => (
              <li key={t.id}>
                <Card>
                  <CardBody className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <DesignSwatch design={t.design} />
                      <span className="min-w-0">
                        <span className="block font-medium">{t.name}</span>
                        <span className="block truncate text-xs text-fg-muted">{t.subject}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge tone={TEMPLATE_STATUS[t.status]?.tone ?? 'neutral'}>{TEMPLATE_STATUS[t.status]?.label ?? t.status}</Badge>
                      <Link className="text-sm text-accent hover:underline" href={`/email-studio/templates/${encodeURIComponent(t.id)}`}>
                        Open
                      </Link>
                    </span>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        ) : events.length === 0 ? (
          <EmptyState icon={<Mail className="size-6" />} title="No emails match" description="Try another word or category." />
        ) : (
          <ul className="space-y-2" data-testid="studio-events">
            {events.map((e) => (
              <li key={e.key} data-testid="studio-event" data-key={e.key} data-sending={e.sending ? 'yes' : 'no'}>
                <Card>
                  <CardBody className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 gap-3">
                      <DesignSwatch design={e.template.design} className="mt-0.5" />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 font-medium">
                          {e.name}
                          {e.security && (
                            <Badge tone="info">
                              <ShieldCheck className="size-3" aria-hidden /> Security
                            </Badge>
                          )}
                          {!e.template.isSystem && <Badge tone="accent">{e.template.scope === 'hr' ? 'HR Workspace design' : e.template.scope === 'personal' ? 'Personal' : 'Your design'}</Badge>}
                          {!e.template.isSystem && e.template.status !== 'active' && (
                            <Badge tone={TEMPLATE_STATUS[e.template.status]?.tone ?? 'neutral'}>{TEMPLATE_STATUS[e.template.status]?.label}</Badge>
                          )}
                          {e.template.scope === 'console' && <Badge tone="neutral">SAMPLEDGE default</Badge>}
                        </p>
                        <p className="truncate text-xs text-fg-muted">
                          To {AUDIENCE[e.audience] ?? e.audience} · Subject: {e.template.subject}
                        </p>
                        <p className="text-xs text-fg-subtle">{e.trigger}</p>
                        {!e.sending && e.blockedBy && <p className="text-xs text-warning">Not going out: {e.blockedBy}</p>}
                        {(e.sent30d > 0 || e.failed30d > 0) && (
                          <p className="text-xs text-fg-subtle">
                            Last 30 days: {e.sent30d} delivered{e.failed30d ? `, ${e.failed30d} failed` : ''}
                          </p>
                        )}
                        {e.copies.length > 0 && (
                          <p className="text-xs text-fg-subtle">Also: {e.copies.map((c) => `${c.ownerName ?? c.scope} (${TEMPLATE_STATUS[c.status]?.label ?? c.status})`).join(', ')}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {caps.has('toggles') &&
                        (e.security ? (
                          <span className="flex items-center gap-1 text-xs text-fg-muted" title="Security and account emails always go out">
                            <Lock className="size-3.5" aria-hidden /> Always on
                          </span>
                        ) : (
                          <Select
                            className="h-8 w-36 text-xs"
                            value={e.toggle}
                            disabled={pending}
                            onChange={(ev) => toggle(e, ev.target.value as 'default' | 'on' | 'off')}
                            aria-label={`Send "${e.name}"`}
                            data-testid="studio-toggle"
                          >
                            <option value="default">{e.studioSends ? 'Default' : 'As SampCrew decides'}</option>
                            <option value="on">Always send</option>
                            <option value="off">Never send</option>
                          </Select>
                        ))}
                      {e.template.isSystem || (e.template.scope === 'company' && data.access.level !== 'super') ? (
                        <>
                          <Link
                            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[0.8125rem] text-fg-muted hover:bg-bg-subtle"
                            href={`/email-studio/templates/${encodeURIComponent(e.template.id)}`}
                            data-testid="studio-view"
                          >
                            View
                          </Link>
                          {caps.has('create') && (
                            <Button size="sm" variant="secondary" disabled={pending} onClick={() => customise(e)} data-testid="studio-customise">
                              <Pencil className="size-3.5" aria-hidden /> Customise
                            </Button>
                          )}
                        </>
                      ) : (
                        <Link
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-[0.8125rem] hover:bg-bg-subtle"
                          href={`/email-studio/templates/${encodeURIComponent(e.template.id)}`}
                          data-testid="studio-edit"
                        >
                          <Pencil className="size-3.5" aria-hidden /> Edit
                        </Link>
                      )}
                    </div>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// =====================================================================================================================
// Designs
// =====================================================================================================================

export function DesignsTab({ designs, canCreate }: { designs: { key: string; name: string; description: string; html: string }[]; canCreate: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<Note>(null);
  const use = (d: { key: string; name: string }) =>
    start(async () => {
      const r = await createTemplateAction({
        name: `${d.name} template`,
        subject: '{{notice_title}}',
        preheader: '',
        design: d.key as never,
        useBrandColours: false,
        html: null,
        eventKey: null,
        category: 'system',
        sourceId: null,
        blocks: [
          { type: 'hero', art: 'megaphone' },
          { type: 'heading', text: 'Your headline here', size: 'l', align: 'left' },
          { type: 'text', text: 'Hello {{recipient_first_name}},', align: 'left', size: 15 },
          { type: 'message' },
          { type: 'button', label: 'Open SampCrew', url: '{{app_url}}', align: 'left' },
          { type: 'signature' },
        ],
      });
      if (r.ok && r.data) router.push(`/email-studio/templates/${encodeURIComponent(r.data.id)}`);
      else setNote(noteOf(r));
    });
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        Twelve designs, each with its own colours, header, typography and buttons. The 3D-style illustrations were drawn for SampCrew. Every email works in Outlook, Gmail and phone mail apps, and
        switches to one column on a phone.
      </p>
      <NoteLine note={note} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="studio-designs">
        {designs.map((d) => (
          <Card key={d.key} data-testid="studio-design" data-key={d.key}>
            <div className="h-[22rem] overflow-hidden rounded-t-xl border-b border-border bg-bg-subtle">
              <iframe title={d.name} srcDoc={d.html} sandbox="" className="pointer-events-none h-[44rem] w-[200%] origin-top-left scale-50 border-0" loading="lazy" />
            </div>
            <CardBody className="space-y-2">
              <p className="flex items-center gap-2 font-medium">
                <DesignSwatch design={d.key} /> {d.name}
              </p>
              <p className="text-xs text-fg-muted">{d.description}</p>
              {canCreate && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => use(d)}>
                  <Plus className="size-3.5" aria-hidden /> New template in this design
                </Button>
              )}
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}

// =====================================================================================================================
// Automation rules
// =====================================================================================================================

const EMPTY_RULE: StudioRuleInput = {
  name: '',
  eventKey: '',
  enabled: true,
  sender: 'super',
  recipients: ['subject'],
  emails: [],
  templateRef: '',
  conditions: [],
  delayMinutes: 0,
  repeatEveryHours: 0,
  repeatTimes: 0,
};

export function AutomationTab({ rules, library }: { rules: StudioRuleView[]; library: StudioLibraryView }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; form: StudioRuleInput } | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const [testing, setTesting] = useState<{ rule: StudioRuleView; to: string; result: string | null; statuses: MessageStatus[] } | null>(null);
  const triggerable = library.events.filter((e) => e.hasTrigger);
  const templates = [...library.events.map((e) => ({ id: `event:${e.key}`, name: `${e.name} (its own template)` })), ...library.custom.map((t) => ({ id: t.id, name: `${t.name} (custom)` }))];
  const save = () =>
    editing &&
    start(async () => {
      const r = await saveRuleAction(editing.id, editing.form);
      setNote(noteOf(r));
      if (r.ok) {
        setEditing(null);
        router.refresh();
      }
    });
  const flip = (rule: StudioRuleView) =>
    start(async () => {
      const r = await saveRuleAction(rule.id, {
        name: rule.name,
        eventKey: rule.eventKey,
        enabled: !rule.enabled,
        sender: rule.sender,
        recipients: rule.recipients,
        emails: rule.emails,
        templateRef: rule.templateRef,
        conditions: rule.conditions as StudioRuleInput['conditions'],
        delayMinutes: rule.delayMinutes,
        repeatEveryHours: rule.repeatEveryHours,
        repeatTimes: rule.repeatTimes,
      });
      setNote(r.ok ? { tone: 'success', text: rule.enabled ? 'Rule paused.' : 'Rule switched on.' } : noteOf(r));
      router.refresh();
    });
  const retryDelete = useDeleteRetry();
  const remove = (rule: StudioRuleView) =>
    start(async () => {
      const r = await retryDelete(() => deleteRuleAction(rule.id), 'this automation rule');
      setNote(noteOf(r));
      router.refresh();
    });
  const runTest = () =>
    testing &&
    start(async () => {
      const r = await testRuleAction(testing.rule.id, testing.to);
      if (!r.ok) return setTesting({ ...testing, result: r.message });
      if (!r.data?.ids.length) return setTesting({ ...testing, result: r.data?.note ?? 'Nothing was sent.' });
      setTesting({ ...testing, result: 'Queued. Checking the real delivery…' });
      for (let i = 0; i < 12; i++) {
        await new Promise((res) => setTimeout(res, 2500));
        const s = await messageStatusAction(r.data.ids);
        if (s.ok && s.data) {
          setTesting((t) => (t ? { ...t, statuses: s.data! } : t));
          if (s.data.every((m) => m.status !== 'queued')) break;
        }
      }
      setTesting((t) => (t ? { ...t, result: null } : t));
    });
  const f = editing?.form;
  const set = (patch: Partial<StudioRuleInput>) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-sm text-fg-muted">
          A rule sends a template when something happens in SampCrew: a check-in, an approved leave, a sign-in from a new device, a birthday. It runs within a minute, never sends the same email twice,
          and retries failed sends.
        </p>
        <Button onClick={() => setEditing({ id: null, form: { ...EMPTY_RULE, sender: library.access.level === 'hr' ? 'hr' : 'super' } })} data-testid="rule-new">
          <Plus className="size-4" aria-hidden /> New rule
        </Button>
      </div>
      <NoteLine note={note} />
      {rules.length === 0 ? (
        <EmptyState icon={<Workflow className="size-6" />} title="No automation rules yet" description="Create one to email managers, HR or any address when something happens." />
      ) : (
        <ul className="space-y-2" data-testid="rule-list">
          {rules.map((r) => (
            <li key={r.id} data-testid="rule-row" data-id={r.id}>
              <Card>
                <CardBody className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      {r.name} <Badge tone={r.enabled ? 'success' : 'neutral'}>{r.enabled ? 'On' : 'Paused'}</Badge>
                    </p>
                    <p className="text-xs text-fg-muted">
                      When: {r.eventName} · Sends: {r.templateName} · To: {r.recipients.map((x) => (x === 'emails' ? r.emails.join(', ') : STUDIO_RECIPIENT_LABEL[x])).join(', ')}
                    </p>
                    <p className="text-xs text-fg-subtle">
                      {r.conditions.length ? `Only when ${r.conditions.map((c) => `${studioVariable(c.field)?.description ?? c.field} ${c.op.replace('_', ' ')} "${c.value}"`).join(' and ')}. ` : ''}
                      {r.delayMinutes ? `${r.delayMinutes} minutes later. ` : 'At once. '}
                      {r.repeatTimes ? `Then ${r.repeatTimes} reminder(s) every ${r.repeatEveryHours} h.` : ''}
                    </p>
                    <p className="text-xs text-fg-subtle" data-testid="rule-stats">
                      Ran {r.stats.fired} times · {r.stats.sent} delivered · {r.stats.failed} failed{r.stats.lastAt ? ` · last ${new Date(r.stats.lastAt).toLocaleString()}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <LabeledSwitch checked={r.enabled} onChange={() => flip(r)} label="On" disabled={pending} />
                    <Button size="sm" variant="secondary" onClick={() => setTesting({ rule: r, to: '', result: null, statuses: [] })}>
                      <FlaskConical className="size-3.5" aria-hidden /> Test
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEditing({
                          id: r.id,
                          form: {
                            name: r.name,
                            eventKey: r.eventKey,
                            enabled: r.enabled,
                            sender: r.sender,
                            recipients: r.recipients,
                            emails: r.emails,
                            templateRef: r.templateRef,
                            conditions: r.conditions as StudioRuleInput['conditions'],
                            delayMinutes: r.delayMinutes,
                            repeatEveryHours: r.repeatEveryHours,
                            repeatTimes: r.repeatTimes,
                          },
                        })
                      }
                    >
                      <Pencil className="size-3.5" aria-hidden /> Edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(r)} aria-label={`Delete ${r.name}`}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit rule' : 'New automation rule'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending} data-testid="rule-save">
              Save rule
            </Button>
          </>
        }
      >
        {f && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              {(p) => <Input {...p} value={f.name} onChange={(e) => set({ name: e.target.value })} data-testid="rule-name" />}
            </Field>
            <Field label="When this happens">
              {(p) => (
                <Select {...p} value={f.eventKey} onChange={(e) => set({ eventKey: e.target.value, templateRef: f.templateRef || `event:${e.target.value}` })} data-testid="rule-event">
                  <option value="">Choose an activity</option>
                  {STUDIO_CATEGORIES.map(
                    (c) =>
                      triggerable.some((e) => e.category === c) && (
                        <optgroup key={c} label={STUDIO_CATEGORY_INFO[c].label}>
                          {triggerable
                            .filter((e) => e.category === c)
                            .map((e) => (
                              <option key={e.key} value={e.key}>
                                {e.name}
                              </option>
                            ))}
                        </optgroup>
                      ),
                  )}
                </Select>
              )}
            </Field>
            <Field label="Send this template">
              {(p) => (
                <Select {...p} value={f.templateRef} onChange={(e) => set({ templateRef: e.target.value })} data-testid="rule-template">
                  <option value="">Choose a template</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="To" className="sm:col-span-2">
              {() => (
                <>
                  <div className="flex flex-wrap gap-3">
                    {STUDIO_RECIPIENTS.filter((x) => library.access.level === 'super' || x !== 'super').map((x) => (
                      <Checkbox
                        key={x}
                        label={STUDIO_RECIPIENT_LABEL[x]}
                        checked={f.recipients.includes(x)}
                        onChange={(e) => set({ recipients: e.target.checked ? [...f.recipients, x] : (f.recipients.filter((y) => y !== x) as StudioRecipient[]) })}
                      />
                    ))}
                  </div>
                </>
              )}
            </Field>
            {f.recipients.includes('emails') && (
              <Field label="Email addresses (comma separated)" className="sm:col-span-2">
                {(p) => <Input {...p} value={f.emails.join(', ')} onChange={(e) => set({ emails: e.target.value.split(/[,;\s]+/).filter(Boolean) })} data-testid="rule-emails" />}
              </Field>
            )}
            <Field label="Only when (optional)" className="sm:col-span-2">
              {() => (
                <>
                  <div className="space-y-2">
                    {f.conditions.map((c, i) => (
                      <div key={i} className="flex gap-2">
                        <Select value={c.field} onChange={(e) => set({ conditions: f.conditions.map((x, j) => (j === i ? { ...x, field: e.target.value as never } : x)) })}>
                          {STUDIO_CONDITION_FIELDS.map((k) => (
                            <option key={k} value={k}>
                              {studioVariable(k)?.description ?? k}
                            </option>
                          ))}
                        </Select>
                        <Select className="w-32" value={c.op} onChange={(e) => set({ conditions: f.conditions.map((x, j) => (j === i ? { ...x, op: e.target.value as never } : x)) })}>
                          <option value="is">is</option>
                          <option value="is_not">is not</option>
                          <option value="contains">contains</option>
                        </Select>
                        <Input value={c.value} onChange={(e) => set({ conditions: f.conditions.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
                        <Button variant="ghost" size="sm" onClick={() => set({ conditions: f.conditions.filter((_, j) => j !== i) })} aria-label="Remove condition">
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </div>
                    ))}
                    <Button size="sm" variant="secondary" onClick={() => set({ conditions: [...f.conditions, { field: 'department_name', op: 'is', value: '' }] })}>
                      <Plus className="size-3.5" aria-hidden /> Add condition
                    </Button>
                  </div>
                </>
              )}
            </Field>
            <Field label="Send after (minutes)" hint="0: at once">
              {(p) => <Input {...p} type="number" min={0} value={f.delayMinutes} onChange={(e) => set({ delayMinutes: Number(e.target.value) || 0 })} />}
            </Field>
            <Field label="Reminders" hint="Extra sends after the first">
              {(p) => <Input {...p} type="number" min={0} max={10} value={f.repeatTimes} onChange={(e) => set({ repeatTimes: Number(e.target.value) || 0 })} />}
            </Field>
            {f.repeatTimes > 0 && (
              <Field label="Hours between reminders">
                {(p) => <Input {...p} type="number" min={1} value={f.repeatEveryHours} onChange={(e) => set({ repeatEveryHours: Number(e.target.value) || 0 })} />}
              </Field>
            )}
            <Field label="Sent by">
              {(p) => (
                <Select {...p} value={f.sender} onChange={(e) => set({ sender: e.target.value as 'super' | 'hr' })} disabled={library.access.level !== 'super'}>
                  <option value="super">Super Workspace</option>
                  <option value="hr">HR Workspace</option>
                </Select>
              )}
            </Field>
            <div className="sm:col-span-2">
              <LabeledSwitch checked={f.enabled} onChange={(v) => set({ enabled: v })} label="Rule is on" />
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!testing}
        onClose={() => setTesting(null)}
        title={`Test "${testing?.rule.name ?? ''}"`}
        description="Runs the rule once as if its activity happened to you, and emails the result to one address through your real mail route."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTesting(null)}>
              Close
            </Button>
            <Button onClick={runTest} loading={pending} disabled={!testing?.to}>
              Send test
            </Button>
          </>
        }
      >
        {testing && (
          <div className="space-y-3">
            <Field label="Send to">{(p) => <Input {...p} type="email" value={testing.to} onChange={(e) => setTesting({ ...testing, to: e.target.value })} data-testid="rule-test-to" />}</Field>
            {testing.result && <p className="text-sm text-fg-muted">{testing.result}</p>}
            <DeliveryList rows={testing.statuses} />
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Real delivery status of emails just queued: what the mail server answered. */
export function DeliveryList({ rows }: { rows: MessageStatus[] }) {
  if (!rows.length) return null;
  return (
    <ul className="space-y-1.5 text-sm" data-testid="delivery-status">
      {rows.map((m) => (
        <li key={m.id} className="rounded-lg border border-border px-3 py-2" data-status={m.status}>
          <span className="flex items-center gap-2">
            {m.status === 'sent' ? (
              <CheckCircle2 className="size-4 text-success" aria-hidden />
            ) : m.status === 'queued' ? (
              <Mail className="size-4 text-fg-subtle" aria-hidden />
            ) : (
              <XCircle className="size-4 text-danger" aria-hidden />
            )}
            <span className="font-medium">{m.to}</span> <Badge tone={STATUS_TONE[m.status] ?? 'neutral'}>{STATUS_LABEL[m.status] ?? m.status}</Badge>
          </span>
          {m.from && <span className="block text-xs text-fg-muted">From {m.from}</span>}
          {m.error && <span className="block text-xs text-danger">{m.error}</span>}
        </li>
      ))}
    </ul>
  );
}

// =====================================================================================================================
// Branding
// =====================================================================================================================

const ASSET_LABEL: Record<string, string> = {
  logo: 'Logo',
  header: 'Header image',
  banner: 'Banner',
  footer: 'Footer image',
  signature: 'Signature image',
  letterhead: 'Letterhead',
  image: 'Picture for emails',
};
const ASSET_FIELD: Partial<Record<string, keyof StudioBrandingInput>> = {
  logo: 'logoAssetId',
  header: 'headerAssetId',
  banner: 'bannerAssetId',
  footer: 'footerAssetId',
  signature: 'signatureAssetId',
  letterhead: 'letterheadAssetId',
};

export function BrandingTab({ data }: { data: StudioBrandingView }) {
  const router = useRouter();
  const [form, setForm] = useState<StudioBrandingInput>(data.input as StudioBrandingInput);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<StudioBrandingInput>) => setForm((f) => ({ ...f, ...patch }));
  const save = () =>
    start(async () => {
      const r = await saveBrandingAction(form);
      setNote(noteOf(r));
      router.refresh();
    });
  const upload = (kind: string, file: File | undefined) =>
    file &&
    start(async () => {
      const fd = new FormData();
      fd.set('file', file);
      const r = await uploadAssetAction(kind, fd);
      if (r.ok && r.data) {
        const field = ASSET_FIELD[kind];
        if (field) set({ [field]: r.data.id } as Partial<StudioBrandingInput>);
        setNote({ tone: 'success', text: `${ASSET_LABEL[kind]} uploaded (${r.data.width}×${r.data.height}). Save to use it.` });
        router.refresh();
      } else setNote(noteOf(r));
    });
  const retryDelete = useDeleteRetry();
  const remove = (id: string) =>
    start(async () => {
      const r = await retryDelete(() => deleteAssetAction(id), 'this picture');
      setNote(noteOf(r));
      router.refresh();
    });
  const assetUrl = (id: string | null) => data.assets.find((a) => a.id === id)?.url ?? null;
  const disabled = !data.canEdit;
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        {data.inherited && data.scope === 'hr' && <Alert tone="info">Your emails use the company branding until you save your own here.</Alert>}
        {!data.canEdit && <Alert tone="info">Your emails use the branding of your Super Workspace. You can see it here but not change it.</Alert>}
        <Card>
          <CardHeader title="Company identity" description="Shown in the header and footer of every email." />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Company name">{(p) => <Input {...p} disabled={disabled} value={form.companyName} onChange={(e) => set({ companyName: e.target.value })} data-testid="brand-name" />}</Field>
            <Field label="Tagline">{(p) => <Input {...p} disabled={disabled} value={form.tagline} onChange={(e) => set({ tagline: e.target.value })} />}</Field>
            <Field label="Website">{(p) => <Input {...p} disabled={disabled} value={form.website} placeholder="https://" onChange={(e) => set({ website: e.target.value })} />}</Field>
            <Field label="Contact email">{(p) => <Input {...p} disabled={disabled} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />}</Field>
            <Field label="Phone">{(p) => <Input {...p} disabled={disabled} value={form.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
            <Field label="Registration details" hint="CIN, GSTIN…">
              {(p) => <Input {...p} disabled={disabled} value={form.registration} onChange={(e) => set({ registration: e.target.value })} />}
            </Field>
            <Field label="Address" className="sm:col-span-2">
              {(p) => <Textarea {...p} disabled={disabled} rows={2} value={form.address} onChange={(e) => set({ address: e.target.value })} />}
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Colours and type" description="Used by designs where you tick “Use brand colours”." />
          <CardBody className="grid gap-3 sm:grid-cols-3">
            <Field label="Primary colour">
              {() => (
                <>
                  <div className="flex gap-2">
                    <input
                      type="color"
                      disabled={disabled}
                      value={form.primary ?? '#1f5fbf'}
                      onChange={(e) => set({ primary: e.target.value })}
                      className="h-9 w-12 rounded border border-border"
                      aria-label="Primary colour"
                    />
                    <Input disabled={disabled} value={form.primary ?? ''} placeholder="#1F5FBF" onChange={(e) => set({ primary: e.target.value || null })} />
                  </div>
                </>
              )}
            </Field>
            <Field label="Secondary colour">
              {() => (
                <>
                  <div className="flex gap-2">
                    <input
                      type="color"
                      disabled={disabled}
                      value={form.secondary ?? '#14213d'}
                      onChange={(e) => set({ secondary: e.target.value })}
                      className="h-9 w-12 rounded border border-border"
                      aria-label="Secondary colour"
                    />
                    <Input disabled={disabled} value={form.secondary ?? ''} onChange={(e) => set({ secondary: e.target.value || null })} />
                  </div>
                </>
              )}
            </Field>
            <Field label="Typography">
              {(p) => (
                <Select {...p} disabled={disabled} value={form.font ?? ''} onChange={(e) => set({ font: (e.target.value || null) as StudioBrandingInput['font'] })}>
                  <option value="">The design’s own</option>
                  {STUDIO_FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f[0]!.toUpperCase() + f.slice(1)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </CardBody>
        </Card>
        <Card data-testid="brand-colours">
          <CardHeader
            title="Colours of each part"
            description="Pick a colour for any part of every email, whichever design a template uses. Leave a part on the design’s own colour."
            action={!disabled && STUDIO_COLOUR_PARTS.some((k) => form[STUDIO_COLOUR_FIELD[k]]) ? (
              <Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(STUDIO_COLOUR_PARTS.map((k) => [STUDIO_COLOUR_FIELD[k], null])) as Partial<StudioBrandingInput>)} data-testid="brand-colours-reset">
                Reset to the design’s colours
              </Button>
            ) : undefined}
          />
          <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STUDIO_COLOUR_PARTS.map((k) => {
              const field = STUDIO_COLOUR_FIELD[k];
              const value = form[field] as string | null;
              return (
                <div key={k} className="grid gap-1" data-testid={`brand-colour-${k}`}>
                  <span className="text-[0.8125rem] font-medium text-fg">{STUDIO_COLOUR_LABEL[k]}</span>
                  <span className="flex items-center gap-2">
                    <input type="color" disabled={disabled} aria-label={`${STUDIO_COLOUR_LABEL[k]} colour`} value={value ?? '#ffffff'} onChange={(e) => set({ [field]: e.target.value } as Partial<StudioBrandingInput>)} className="h-8 w-10 cursor-pointer rounded border border-border bg-surface p-0.5" />
                    <span className="text-xs tabular text-fg-muted">{value ?? 'Design’s own'}</span>
                    {value && !disabled && (
                      <button type="button" className="text-xs text-accent hover:underline" onClick={() => set({ [field]: null } as Partial<StudioBrandingInput>)} aria-label={`Use the design’s ${STUDIO_COLOUR_LABEL[k].toLowerCase()} colour`}>Clear</button>
                    )}
                  </span>
                </div>
              );
            })}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Pictures" description="PNG, JPEG or GIF up to 2 MB. Logos look best as a transparent PNG about 300 pixels wide." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            {STUDIO_ASSET_KINDS.filter((k) => k !== 'image').map((k) => {
              const field = ASSET_FIELD[k]!;
              const url = assetUrl(form[field] as string | null);
              return (
                <div key={k} className="rounded-xl border border-border p-3" data-testid={`brand-asset-${k}`}>
                  <p className="mb-2 text-sm font-medium">{ASSET_LABEL[k]}</p>
                  <div className="mb-2 grid h-24 place-items-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#e5e7eb_0_25%,#fff_0_50%)] bg-[length:16px_16px]">
                    {url ? <img src={url} alt={ASSET_LABEL[k]} className="max-h-24 max-w-full object-contain" /> : <span className="text-xs text-fg-subtle">None</span>}
                  </div>
                  {!disabled && (
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-[0.8125rem] hover:bg-bg-subtle">
                        <ImagePlus className="size-3.5" aria-hidden /> {url ? 'Replace' : 'Upload'}
                        <input type="file" accept="image/png,image/jpeg,image/gif" className="sr-only" onChange={(e) => upload(k, e.target.files?.[0])} data-testid={`brand-upload-${k}`} />
                      </label>
                      {url && (
                        <Button size="sm" variant="ghost" onClick={() => set({ [field]: null } as Partial<StudioBrandingInput>)}>
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <Field label="Logo width (pixels)">
              {(p) => (
                <Input
                  {...p}
                  disabled={disabled}
                  type="number"
                  min={40}
                  max={320}
                  value={form.logoWidth}
                  onChange={(e) => set({ logoWidth: Math.min(320, Math.max(40, Number(e.target.value) || 140)) })}
                />
              )}
            </Field>
            <Field label="Logo position">
              {(p) => (
                <Select {...p} disabled={disabled} value={form.logoAlign} onChange={(e) => set({ logoAlign: e.target.value as 'left' })}>
                  <option value="left">Left</option>
                  <option value="center">Centre</option>
                  <option value="right">Right</option>
                </Select>
              )}
            </Field>
            <Field label="Header" className="sm:col-span-2">
              {(p) => (
                <Select {...p} disabled={disabled} value={form.headerMode} onChange={(e) => set({ headerMode: e.target.value as 'design' })}>
                  <option value="design">The design’s header with my logo</option>
                  <option value="image">My header image</option>
                  <option value="letterhead">My letterhead</option>
                </Select>
              )}
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Signature, footer and social links" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Signature" className="sm:col-span-2" hint="Used by the Signature block">
              {(p) => <Textarea {...p} disabled={disabled} rows={3} value={form.signatureText} onChange={(e) => set({ signatureText: e.target.value })} />}
            </Field>
            <Field label="Footer text" className="sm:col-span-2">
              {(p) => <Textarea {...p} disabled={disabled} rows={2} value={form.footerText} onChange={(e) => set({ footerText: e.target.value })} />}
            </Field>
            <Field label="Disclaimer or confidentiality note" className="sm:col-span-2" hint="Small print under the footer of every email. Leave empty for none.">
              {(p) => <Textarea {...p} disabled={disabled} rows={2} maxLength={1000} value={form.disclaimer} onChange={(e) => set({ disclaimer: e.target.value })} data-testid="brand-disclaimer" />}
            </Field>
            {STUDIO_SOCIALS.map((s) => (
              <Field key={s} label={s === 'x' ? 'X (Twitter)' : s[0]!.toUpperCase() + s.slice(1)}>
                {(p) => <Input {...p} disabled={disabled} value={form.socials[s]} placeholder="https://" onChange={(e) => set({ socials: { ...form.socials, [s]: e.target.value } })} />}
              </Field>
            ))}
          </CardBody>
        </Card>
        <NoteLine note={note} />
        {!disabled && (
          <Button onClick={save} loading={pending} data-testid="brand-save">
            Save branding
          </Button>
        )}
      </div>
      <Card className="h-fit xl:sticky xl:top-4">
        <CardHeader title="How it looks" description="The header and footer as saved." />
        <CardBody className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-border">
            <div
              className="flex items-center gap-3 p-4"
              style={{ background: data.brand.colours?.header ?? data.brand.primary ?? '#14213d', justifyContent: data.brand.logoAlign === 'center' ? 'center' : data.brand.logoAlign === 'right' ? 'flex-end' : 'flex-start' }}
            >
              {data.brand.logoUrl ? (
                <img src={data.brand.logoUrl} alt="Logo" style={{ width: Math.min(data.brand.logoWidth, 200) }} />
              ) : (
                <span className="font-semibold text-white">{data.brand.companyName || 'Your company'}</span>
              )}
            </div>
            <div className="space-y-1 bg-white p-4 text-xs text-gray-500">
              <p className="font-medium text-gray-700">{data.brand.companyName}</p>
              {data.brand.tagline && <p>{data.brand.tagline}</p>}
              {data.brand.address && <p>{data.brand.address}</p>}
              {data.brand.footerText && <p>{data.brand.footerText}</p>}
            </div>
          </div>
          {data.assets.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-fg-muted">Uploaded pictures</p>
              <ul className="space-y-1">
                {data.assets.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <img src={a.url} alt="" className="size-8 rounded object-contain" />
                      <span className="truncate">
                        {ASSET_LABEL[a.kind] ?? a.kind}: {a.name}
                      </span>
                    </span>
                    {!disabled && (
                      <Button size="sm" variant="ghost" onClick={() => remove(a.id)} aria-label={`Delete ${a.name}`}>
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// =====================================================================================================================
// Sender
// =====================================================================================================================

export function SenderTab({ rows, access }: { rows: StudioSenderView[]; access: StudioAccessView }) {
  const router = useRouter();
  const [forms, setForms] = useState(rows);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const [domain, setDomain] = useState(rows[0]?.domain ?? null);
  const canEdit = (level: string) => access.level === 'super' || (access.capabilities.includes('sender') && level === access.level);
  const save = (r: StudioSenderView) =>
    start(async () => {
      const res = await saveSenderAction({ level: r.level, fromName: r.fromName, replyTo: r.replyTo, signature: r.signature });
      setNote(noteOf(res));
      router.refresh();
    });
  const check = () =>
    start(async () => {
      const res = await checkDomainAction();
      if (res.ok && res.data) setDomain({ ...res.data, checkedAt: new Date().toISOString() });
      else setNote(noteOf(res));
    });
  const LEVEL: Record<string, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };
  const tone = (v: string) => (v.startsWith('ok') ? 'success' : 'danger');
  return (
    <div className="space-y-5">
      {access.level === 'super' && rows[0] && (
        <Card>
          <CardHeader title="Sending address and domain" description="Emails go out through Mail setup. The SMTP details are kept there and never shown here." />
          <CardBody className="space-y-3 text-sm">
            <p>
              Address: <span className="font-medium">{rows[0].sendingAddress ?? 'SampCrew’s own server'}</span> · {rows[0].route}
            </p>
            {rows[0].sendingAddress && (
              <Button size="sm" variant="secondary" onClick={check} loading={pending} data-testid="domain-check">
                <ShieldCheck className="size-3.5" aria-hidden /> Check SPF, DKIM and DMARC
              </Button>
            )}
            {domain && (
              <div className="space-y-2" data-testid="domain-result">
                <p className="flex flex-wrap gap-2">
                  {domain.name}: <Badge tone={tone(domain.spf)}>SPF {domain.spf}</Badge>
                  <Badge tone={tone(domain.dkim)}>DKIM {domain.dkim}</Badge>
                  <Badge tone={tone(domain.dmarc)}>DMARC {domain.dmarc}</Badge>
                </p>
                {domain.notes.map((n) => (
                  <p key={n} className="text-xs text-fg-muted">
                    {n}
                  </p>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      )}
      {forms.map((r, i) => (
        <Card key={r.level}>
          <CardHeader title={`Emails sent by the ${LEVEL[r.level]}`} description="The name people see, where replies go and the signature." />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Sender name">
              {(p) => (
                <Input
                  {...p}
                  disabled={!canEdit(r.level)}
                  value={r.fromName}
                  placeholder="Acme HR"
                  onChange={(e) => setForms(forms.map((x, j) => (j === i ? { ...x, fromName: e.target.value } : x)))}
                  data-testid={`sender-name-${r.level}`}
                />
              )}
            </Field>
            <Field label="Replies go to">
              {(p) => <Input {...p} disabled={!canEdit(r.level)} type="email" value={r.replyTo} onChange={(e) => setForms(forms.map((x, j) => (j === i ? { ...x, replyTo: e.target.value } : x)))} />}
            </Field>
            <Field label="Signature" className="sm:col-span-2">
              {(p) => (
                <Textarea {...p} disabled={!canEdit(r.level)} rows={3} value={r.signature} onChange={(e) => setForms(forms.map((x, j) => (j === i ? { ...x, signature: e.target.value } : x)))} />
              )}
            </Field>
            {canEdit(r.level) && (
              <div>
                <Button size="sm" onClick={() => save(forms[i]!)} loading={pending}>
                  Save
                </Button>
              </div>
            )}
          </CardBody>
        </Card>
      ))}
      <NoteLine note={note} />
    </div>
  );
}

// =====================================================================================================================
// Analytics & logs
// =====================================================================================================================

export function AnalyticsTab({
  analytics: a,
  logs,
  query,
  filters,
}: {
  analytics: StudioAnalyticsView;
  logs: { rows: StudioLogRow[]; total: number; page: number; pages: number };
  query: string;
  filters: { from: string; to: string; status: string; category: string; q: string };
}) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const apply = () => router.push(`/email-studio?tab=analytics&${new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()}`);
  const max = Math.max(1, ...a.byDay.map((d) => d.sent + d.failed));
  const tile = (label: string, value: string | number, tone?: string) => (
    <Card>
      <CardBody>
        <p className="text-xs text-fg-muted">{label}</p>
        <p className={`text-2xl font-semibold ${tone ?? ''}`}>{value}</p>
      </CardBody>
    </Card>
  );
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="flex flex-wrap items-end gap-2">
          <Field label="From">{(p) => <Input {...p} type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />}</Field>
          <Field label="To">{(p) => <Input {...p} type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />}</Field>
          <Field label="Status">
            {(p) => (
              <Select {...p} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                <option value="">Any</option>
                {['sent', 'failed', 'bounced', 'skipped', 'queued', ...(a.trackingOn ? ['opened', 'clicked'] : [])].map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s] ?? s[0]!.toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Category">
            {(p) => (
              <Select {...p} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                <option value="">Any</option>
                {STUDIO_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {STUDIO_CATEGORY_INFO[c].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Search">{(p) => <Input {...p} value={f.q} placeholder="Address or subject" onChange={(e) => setF({ ...f, q: e.target.value })} />}</Field>
          <Button onClick={apply}>Apply</Button>
          <a
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm hover:bg-bg-subtle"
            href={`/email-studio/export?format=csv&${query}`}
            data-testid="log-export-csv"
          >
            <Download className="size-4" aria-hidden /> CSV
          </a>
          <a className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm hover:bg-bg-subtle" href={`/email-studio/export?format=xlsx&${query}`}>
            <Download className="size-4" aria-hidden /> Excel
          </a>
        </CardBody>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="studio-totals">
        {tile('Total', a.totals.total)}
        {tile('Delivered', a.totals.sent, 'text-success')}
        {tile('Failed', a.totals.failed, a.totals.failed ? 'text-danger' : '')}
        {tile('Bounced', a.totals.bounced, a.totals.bounced ? 'text-danger' : '')}
        {tile('Waiting', a.totals.queued)}
        {tile(a.trackingOn ? 'Opened' : 'Opens', a.trackingOn ? `${a.totals.opened}${a.totals.openRate !== null ? ` (${a.totals.openRate}%)` : ''}` : 'Tracking off')}
      </div>
      <p className="text-xs text-fg-subtle">
        “Delivered” means the receiving mail server accepted the email. Bounces the server reports at once are counted; bounces that arrive later by email are not.{' '}
        {a.trackingOn ? 'Opens count when the recipient’s mail app loads pictures.' : 'Open and click tracking is off (HR & Employee access tab).'}
      </p>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="By day" />
          <CardBody>
            {a.byDay.length === 0 ? (
              <p className="text-sm text-fg-muted">No emails in this period.</p>
            ) : (
              <div className="flex h-40 items-end gap-1" role="img" aria-label="Emails per day">
                {a.byDay.map((d) => (
                  <div key={d.date} className="flex flex-1 flex-col justify-end" title={`${d.date}: ${d.sent} delivered, ${d.failed} failed`}>
                    <div className="rounded-t bg-danger/70" style={{ height: `${(d.failed / max) * 100}%` }} />
                    <div className="bg-accent" style={{ height: `${(d.sent / max) * 100}%`, minHeight: d.sent ? 2 : 0 }} />
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By template" />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {a.byTemplate.slice(0, 8).map((t) => (
                <li key={t.eventKey} className="flex justify-between gap-2">
                  <span className="truncate">{t.name}</span>
                  <span className="shrink-0 text-fg-muted">
                    {t.sent} · <span className={t.failed ? 'text-danger' : ''}>{t.failed} failed</span>
                  </span>
                </li>
              ))}
            </ul>
            {!a.byTemplate.length && <p className="text-sm text-fg-muted">Nothing yet.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By category and workspace" />
          <CardBody className="space-y-3 text-sm">
            <ul className="space-y-1">
              {a.byCategory.map((c) => (
                <li key={c.category} className="flex justify-between">
                  <span>{c.label}</span>
                  <span className="text-fg-muted">
                    {c.sent} · {c.failed} failed
                  </span>
                </li>
              ))}
            </ul>
            <ul className="space-y-1 border-t border-border pt-2">
              {a.byWorkspace.map((w) => (
                <li key={w.id} className="flex justify-between">
                  <span>{w.name}</span>
                  <span className="text-fg-muted">
                    {w.sent} · {w.failed} failed
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Automation rules" />
          <CardBody>
            {a.rules.length === 0 ? (
              <p className="text-sm text-fg-muted">No rules.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {a.rules.map((r) => (
                  <li key={r.id} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="text-fg-muted">
                      ran {r.fired} · {r.sent} delivered · {r.failed} failed
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title={`Delivery log (${logs.total})`} description="Every email with its real status and the mail server’s answer when it failed." />
        <CardBody className="overflow-x-auto">
          {logs.rows.length === 0 ? (
            <EmptyState icon={<BarChart3 className="size-6" />} title="No emails in this period" />
          ) : (
            <table className="w-full text-sm" data-testid="studio-log">
              <thead>
                <tr className="text-left text-xs text-fg-muted">
                  <th className="py-2 pr-3">When</th>
                  <th className="pr-3">To</th>
                  <th className="pr-3">Email</th>
                  <th className="pr-3">Status</th>
                  <th>Opens / clicks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.rows.map((r) => (
                  <tr key={r.id} data-testid="studio-log-row" data-status={r.status}>
                    <td className="py-2 pr-3 text-xs text-fg-muted whitespace-nowrap">{new Date(r.at).toLocaleString()}</td>
                    <td className="pr-3">{r.to}</td>
                    <td className="pr-3">
                      <span className="block">{r.subject}</span>
                      <span className="text-xs text-fg-subtle">
                        {r.eventName ?? r.template}
                        {r.ruleId ? ' · automation rule' : ''}
                        {r.from ? ` · from ${r.from}` : ''}
                      </span>
                      {r.error && <span className="block text-xs text-danger">{r.error}</span>}
                    </td>
                    <td className="pr-3">
                      <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{STATUS_LABEL[r.status] ?? r.status}</Badge>
                    </td>
                    <td className="text-xs text-fg-muted">
                      {r.opens} / {r.clicks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {logs.pages > 1 && (
            <div className="mt-3 flex gap-2 text-sm">
              {logs.page > 1 && (
                <Link
                  className="text-accent"
                  href={`/email-studio?tab=analytics&${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(query)), page: String(logs.page - 1) }).toString()}`}
                >
                  Newer
                </Link>
              )}
              <span className="text-fg-muted">
                Page {logs.page} of {logs.pages}
              </span>
              {logs.page < logs.pages && (
                <Link
                  className="text-accent"
                  href={`/email-studio?tab=analytics&${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(query)), page: String(logs.page + 1) }).toString()}`}
                >
                  Older
                </Link>
              )}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// =====================================================================================================================
// HR & Employee access (Super Workspace)
// =====================================================================================================================

type Distribution = {
  hr: { capabilities: StudioCapability[]; categories: StudioCategory[] };
  employee: { capabilities: StudioCapability[]; categories: StudioCategory[] };
  approvalRequired: boolean;
  tracking: boolean;
  ceilings: { hr: StudioCapability[]; employee: StudioCapability[] };
  allowTransfer: { hr: boolean; employee: boolean };
};

export function AccessTab({ data }: { data: Distribution }) {
  const router = useRouter();
  const [d, setD] = useState(data);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await saveDistributionAction({ hr: d.hr, employee: d.employee, approvalRequired: d.approvalRequired, tracking: d.tracking });
      setNote(
        r.ok
          ? { tone: r.data?.dropped.length ? 'info' : 'success', text: r.data?.dropped.length ? `Saved. SAMPLEDGE does not allow: ${r.data.dropped.join(', ')}.` : (r.message ?? 'Saved.') }
          : noteOf(r),
      );
      router.refresh();
    });
  const level = (lvl: 'hr' | 'employee', title: string) => {
    const allowed = new Set(d.ceilings[lvl]);
    const mayTransfer = d.allowTransfer[lvl];
    return (
      <Card data-testid={`access-${lvl}`}>
        <CardHeader
          title={title}
          description={
            mayTransfer
              ? 'Tick what this level may do. Anything SAMPLEDGE does not allow is locked.'
              : 'SAMPLEDGE does not let your company hand Email Studio to this level. It only sees its own delivery log.'
          }
        />
        <CardBody className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {STUDIO_CAPABILITIES.map((c) => {
              const locked = c !== 'logs' && (!mayTransfer || !allowed.has(c));
              return (
                <Checkbox
                  key={c}
                  disabled={locked}
                  checked={d[lvl].capabilities.includes(c)}
                  label={
                    <span className="flex items-center gap-1">
                      {STUDIO_CAPABILITY_LABEL[c].name}
                      {locked && <Lock className="size-3 text-fg-subtle" aria-label="Not allowed by SAMPLEDGE" />}
                    </span>
                  }
                  description={STUDIO_CAPABILITY_LABEL[c].hint}
                  onChange={(e) => setD({ ...d, [lvl]: { ...d[lvl], capabilities: e.target.checked ? [...d[lvl].capabilities, c] : d[lvl].capabilities.filter((x) => x !== c) } })}
                  data-testid={`access-${lvl}-${c}`}
                />
              );
            })}
          </div>
          <div>
            <p className="mb-1 text-sm font-medium">Kinds of email</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {STUDIO_CATEGORIES.map((c) => (
                <Checkbox
                  key={c}
                  label={STUDIO_CATEGORY_INFO[c].label}
                  checked={d[lvl].categories.includes(c)}
                  onChange={(e) => setD({ ...d, [lvl]: { ...d[lvl], categories: e.target.checked ? [...d[lvl].categories, c] : d[lvl].categories.filter((x) => x !== c) } })}
                />
              ))}
            </div>
          </div>
        </CardBody>
      </Card>
    );
  };
  return (
    <div className="space-y-5">
      <p className="text-sm text-fg-muted">
        The HR and Employee Workspaces get their own copies: what they change applies to their people only and never changes your templates. Take a capability away and their copies stay, unused, until
        you hand it back. Employees never get administrative or company-wide emails.
      </p>
      {level('hr', 'HR Workspace')}
      {level('employee', 'Employee Workspace')}
      <Card>
        <CardBody className="space-y-3">
          <LabeledSwitch
            checked={d.approvalRequired}
            onChange={(v) => setD({ ...d, approvalRequired: v })}
            label="Templates made by the HR or Employee Workspace need my approval before they go live"
            testId="access-approval"
          />
          <LabeledSwitch
            checked={d.tracking}
            onChange={(v) => setD({ ...d, tracking: v })}
            label="Record opens and clicks (a tracking picture and tracked links; never in security emails)"
            testId="access-tracking"
          />
        </CardBody>
      </Card>
      <NoteLine note={note} />
      <Button onClick={save} loading={pending} data-testid="access-save">
        Save
      </Button>
    </div>
  );
}

// =====================================================================================================================
// Approvals (Super Workspace)
// =====================================================================================================================

export function ApprovalsTab({ rows }: { rows: StudioTemplateDetail[] }) {
  const router = useRouter();
  const [note, setNote] = useState<Note>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const decide = (id: string, approve: boolean) =>
    start(async () => {
      const r = await decideAction(id, approve, notes[id] || undefined);
      setNote(noteOf(r));
      router.refresh();
    });
  if (!rows.length) return <EmptyState icon={<CheckCircle2 className="size-6" />} title="Nothing waiting" description="Templates the HR and Employee Workspaces send for approval show up here." />;
  return (
    <div className="space-y-3">
      <NoteLine note={note} />
      {rows.map((t) => (
        <Card key={t.id} data-testid="approval-row">
          <CardBody className="space-y-2">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <DesignSwatch design={t.pending?.design ?? t.design} /> {t.pending?.name ?? t.name} <Badge tone="info">{t.ownerName ?? (t.scope === 'hr' ? 'HR Workspace' : 'Employee')}</Badge>
            </p>
            <p className="text-sm text-fg-muted">
              Subject: {t.pending?.subject ?? t.subject}
              {t.pending?.submittedBy ? ` · sent by ${t.pending.submittedBy}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link className="text-sm text-accent hover:underline" href={`/email-studio/templates/${encodeURIComponent(t.id)}`}>
                Open and preview
              </Link>
              <Input className="max-w-sm" placeholder="Note (optional)" value={notes[t.id] ?? ''} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} />
              <Button size="sm" onClick={() => decide(t.id, true)} loading={pending} data-testid="approval-approve">
                Approve
              </Button>
              <Button size="sm" variant="secondary" onClick={() => decide(t.id, false)} disabled={pending}>
                Send back
              </Button>
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
