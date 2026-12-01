'use client';
import {
  DEFAULT_AUDIENCE, ESTABLISHMENT_LABEL, ESTABLISHMENT_TYPES, INDIAN_STATES, POLICY_APPRAISAL_PARAMETERS, POLICY_CATEGORIES, POLICY_CATEGORY_INFO, POLICY_LEVELS, POLICY_LEVEL_LABEL,
  POLICY_SALARY_AREAS, POLICY_SUBJECTS, POLICY_SUBJECT_LABEL, versionLabel,
  type PolicyAdminDetail, type PolicyAudience, type PolicyClauseInput, type PolicyInput,
} from '@crew/contracts';
import { Alert, Button, Dialog, Field, Input, Switch, Textarea, cn } from '@crew/ui';
import { ArrowDown, ArrowLeft, ArrowUp, Archive, CheckCircle2, ChevronDown, ChevronRight, Eye, Paperclip, Plus, RotateCcw, Send, Trash2, Upload, Users, XCircle } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import {
  createPolicyAction, deletePolicyAction, policyStatusAction, publishPolicyAction, removePolicyFileAction, reviewPolicyAction, savePolicyAction, uploadPolicyFileAction, versionAction,
} from '../../actions';
import { CategoryTile, Chip, fmtDay, fmtTime } from '../../policy-ui';

type Named = { id: string; name: string };
interface Options { departments: Named[]; designations: Named[]; hrWorkspaces: Named[]; employees: Named[] }

const BLANK: PolicyInput = {
  title: '', category: 'non_monetary', subject: 'conduct', description: '', effectiveFrom: null, reviewOn: null, expiresOn: null, priority: 'mandatory', visible: true,
  ackRequired: true, ackDeadline: null, audience: DEFAULT_AUDIENCE, clauses: [], appraisalParameters: [], salaryAreas: [], stateCodes: ['IN'], establishment: 'any',
  legalReference: null, templateKey: null,
};
const newClause = (): PolicyClauseInput => ({ title: '', body: '', mandatory: true, visible: true, ackRequired: true, effectiveFrom: null, audience: null });
const selectClass = 'h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-fg';

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5 shadow-card">
      <header className="mb-4 flex items-start gap-3">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 text-xs font-bold text-white shadow shadow-emerald-500/40">{n}</span>
        <div><h2 className="font-semibold text-fg">{title}</h2>{hint && <p className="text-xs text-fg-muted">{hint}</p>}</div>
      </header>
      {children}
    </section>
  );
}

function Chips({ label, all, chosen, onChange, testId }: { label: string; all: Named[]; chosen: string[]; onChange: (ids: string[]) => void; testId?: string }) {
  const [q, setQ] = useState('');
  if (!all.length) return null;
  const shown = all.filter((x) => chosen.includes(x.id) || !q || x.name.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  return (
    <fieldset className="grid gap-1.5" data-testid={testId}>
      <legend className="mb-1 flex w-full items-center justify-between gap-2 text-xs font-medium text-fg">{label}{all.length > 10 && <Input placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} className="h-7 w-36 text-xs" aria-label={`Find ${label}`} />}</legend>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((x) => {
          const on = chosen.includes(x.id);
          return <button key={x.id} type="button" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((c) => c !== x.id) : [...chosen, x.id])} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:text-fg')}>{x.name}</button>;
        })}
      </div>
    </fieldset>
  );
}

/** Who a policy (or one clause) applies to: workspace levels, then everyone or chosen HR Workspaces, departments, designations and people. */
function AudienceEditor({ value, onChange, options, compact }: { value: PolicyAudience; onChange: (a: PolicyAudience) => void; options: Options; compact?: boolean }) {
  return (
    <div className={cn('grid gap-3', compact && 'rounded-xl bg-bg-subtle/60 p-3')}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Applicable workspace">
        {POLICY_LEVELS.map((l) => {
          const on = value.levels.includes(l);
          return (
            <button key={l} type="button" aria-pressed={on} data-testid={`level-${l}`}
              onClick={() => { const next = on ? value.levels.filter((x) => x !== l) : [...value.levels, l]; if (next.length) onChange({ ...value, levels: next }); }}
              className={cn('rounded-xl border px-3 py-1.5 text-[0.8125rem] font-medium', on ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200' : 'border-border text-fg-muted')}>
              {on ? '✓ ' : ''}{POLICY_LEVEL_LABEL[l]}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onChange({ ...value, all: true })} className={cn('rounded-full border px-3 py-1 text-xs font-medium', value.all ? 'border-transparent bg-fg text-bg' : 'border-border text-fg-muted')} data-testid="audience-all">Everyone at those levels</button>
        <button type="button" onClick={() => onChange({ ...value, all: false })} className={cn('rounded-full border px-3 py-1 text-xs font-medium', !value.all ? 'border-transparent bg-fg text-bg' : 'border-border text-fg-muted')} data-testid="audience-some">Only chosen groups or people</button>
      </div>
      {!value.all && (
        <div className="grid gap-3">
          <Chips label="HR Workspaces (the people they look after)" all={options.hrWorkspaces} chosen={value.hrWorkspaceIds} onChange={(ids) => onChange({ ...value, hrWorkspaceIds: ids })} />
          <Chips label="Departments" all={options.departments} chosen={value.departmentIds} onChange={(ids) => onChange({ ...value, departmentIds: ids })} testId="audience-departments" />
          <Chips label="Designations" all={options.designations} chosen={value.designationIds} onChange={(ids) => onChange({ ...value, designationIds: ids })} />
          <Chips label="Selected people" all={options.employees} chosen={value.employeeIds} onChange={(ids) => onChange({ ...value, employeeIds: ids })} testId="audience-people" />
          <p className="text-xs text-fg-muted">A person matching any one of these is included.</p>
        </div>
      )}
    </div>
  );
}

/**
 * The policy editor (Part 1): every field of a policy and full control of each clause. Saving keeps a draft of the
 * changes; publishing (Super Workspace) freezes them as the next version and asks for a fresh acknowledgment only when
 * the words people acknowledge changed, unless the Super Workspace decides otherwise.
 */
export function PolicyEditor({ detail, isSuper, options }: { detail: PolicyAdminDetail | null; isSuper: boolean; options: Options }) {
  const router = useRouter();
  const withPassword = useDeleteRetry();
  const [form, setForm] = useState<PolicyInput>(detail?.input ?? BLANK);
  const [dirty, setDirty] = useState(false);
  const [openAudience, setOpenAudience] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [publish, setPublish] = useState(false);
  const [pub, setPub] = useState({ changeSummary: '', freshAck: 'auto' as 'auto' | 'yes' | 'no', notify: true });
  const [reviewNote, setReviewNote] = useState('');
  const [versionView, setVersionView] = useState<Awaited<ReturnType<typeof versionAction>> | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof PolicyInput>(k: K, v: PolicyInput[K]) => { setForm((f) => ({ ...f, [k]: v })); setDirty(true); };
  const setClause = (i: number, patch: Partial<PolicyClauseInput>) => set('clauses', form.clauses.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const moveClause = (i: number, by: -1 | 1) => { const list = [...form.clauses]; const j = i + by; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j]!, list[i]!]; set('clauses', list); };
  const show = (r: { ok: boolean; message?: string; fieldErrors?: Record<string, string> }) => {
    setNotice(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message ?? 'Something went wrong.' });
    setErrors(r.ok ? {} : (r.fieldErrors ?? {}));
    if (!r.ok) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const save = () => start(async () => {
    const body = { ...form, rev: detail?.rev };
    const r = detail ? await savePolicyAction(detail.id, body) : await createPolicyAction(body);
    show(r);
    if (r.ok) { setDirty(false); if (!detail && r.data) router.replace(`/hr-policies/manage/${r.data.id}`); else router.refresh(); }
  });
  const toggleIn = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const d = detail;

  return (
    <div className="grid gap-5" data-testid="policy-editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/hr-policies?tab=policies" className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-fg-muted hover:text-fg"><ArrowLeft className="size-4" /> Policies</Link>
        {d && d.version > 0 && <Link href={`/hr-policies/${d.id}`} className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-accent"><Eye className="size-4" /> See it as people do</Link>}
      </div>

      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950 p-5 text-white shadow-pop">
        <span aria-hidden className="absolute -right-12 -top-16 size-56 rounded-full bg-emerald-400/25 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-4">
          <CategoryTile category={form.category} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/70">{d ? `${d.code} · ${d.version ? `published v${versionLabel(d.version)}` : 'never published'}` : 'New policy'}</p>
            <h1 className="mt-1 truncate text-2xl font-bold">{form.title || 'Untitled policy'}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {d && <Chip tone={d.status === 'published' ? 'emerald' : d.status === 'draft' ? 'amber' : 'slate'}>{d.status[0]!.toUpperCase() + d.status.slice(1)}</Chip>}
              {d?.reviewState === 'in_review' && <Chip tone="sky">Waiting for Super Workspace review</Chip>}
              {d?.reviewState === 'approved' && <Chip tone="emerald">Approved for publishing</Chip>}
              {d?.reviewState === 'changes_requested' && <Chip tone="rose">Changes requested</Chip>}
              {(dirty || d?.unpublishedChanges) && <Chip tone="amber">{dirty ? 'Unsaved changes' : 'Saved, not yet published'}</Chip>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} loading={pending} disabled={!form.title.trim()} data-testid="save-policy" className="bg-white text-slate-900 hover:bg-white/90">Save</Button>
            {d && isSuper && <Button onClick={() => setPublish(true)} disabled={dirty || pending} data-testid="publish-policy" className="bg-gradient-to-r from-emerald-400 to-teal-500 text-white">
              <Send className="size-4" /> {d.version ? 'Publish new version' : 'Publish'}
            </Button>}
          </div>
        </div>
      </section>

      {notice && <Alert tone={notice.tone} data-testid="editor-notice">{notice.text}</Alert>}
      {d?.reviewNote && d.reviewState === 'changes_requested' && <Alert tone="warning" title="The Super Workspace asked for changes">{d.reviewNote}</Alert>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-5">
          <Section n={1} title="Policy details">
            <div className="grid gap-4">
              <Field label="Title" required error={errors.title}>{(f) => <Input {...f} value={form.title} onChange={(e) => set('title', e.target.value)} data-testid="policy-title-input" />}</Field>
              <fieldset>
                <legend className="mb-2 text-xs font-medium text-fg">Category</legend>
                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {POLICY_CATEGORIES.map((c) => (
                    <button key={c} type="button" aria-pressed={form.category === c} onClick={() => set('category', c)} data-testid={`category-${c}`}
                      className={cn('flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all', form.category === c ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/25 dark:bg-emerald-500/10' : 'border-border hover:border-border-strong')}>
                      <CategoryTile category={c} size="sm" /><span className="text-xs font-semibold text-fg">{POLICY_CATEGORY_INFO[c].short}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Subject">{(f) => <select {...f} value={form.subject} onChange={(e) => set('subject', e.target.value as PolicyInput['subject'])} className={selectClass}>{POLICY_SUBJECTS.map((s) => <option key={s} value={s}>{POLICY_SUBJECT_LABEL[s]}</option>)}</select>}</Field>
                <Field label="Priority">{(f) => <select {...f} value={form.priority} onChange={(e) => set('priority', e.target.value as PolicyInput['priority'])} className={selectClass}><option value="mandatory">Mandatory</option><option value="optional">Optional</option></select>}</Field>
              </div>
              <Field label="Description">{(f) => <Textarea {...f} rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} />}</Field>
              <Field label="Legal reference (optional)">{(f) => <Input {...f} value={form.legalReference ?? ''} onChange={(e) => set('legalReference', e.target.value || null)} placeholder="e.g. Payment of Gratuity Act, 1972" />}</Field>
            </div>
          </Section>

          <Section n={2} title="Dates and acknowledgment" hint="Showing or hiding the policy takes effect at once. Everything else reaches people when you publish.">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Effective from" error={errors.effectiveFrom}>{(f) => <Input {...f} type="date" value={form.effectiveFrom ?? ''} onChange={(e) => set('effectiveFrom', e.target.value || null)} />}</Field>
              <Field label="Review on" error={errors.reviewOn}>{(f) => <Input {...f} type="date" value={form.reviewOn ?? ''} onChange={(e) => set('reviewOn', e.target.value || null)} />}</Field>
              <Field label="Expires on" error={errors.expiresOn}>{(f) => <Input {...f} type="date" value={form.expiresOn ?? ''} onChange={(e) => set('expiresOn', e.target.value || null)} />}</Field>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Switch checked={form.ackRequired} onChange={(v) => set('ackRequired', v)} label="People must acknowledge it" testId="ack-required" />
              <Switch checked={form.visible} onChange={(v) => set('visible', v)} label="Shown in HR and Employee Workspaces" />
            </div>
            {form.ackRequired && <div className="mt-3 max-w-xs"><Field label="Acknowledge by (deadline)">{(f) => <Input {...f} type="date" value={form.ackDeadline ?? ''} onChange={(e) => set('ackDeadline', e.target.value || null)} data-testid="ack-deadline" />}</Field></div>}
          </Section>

          <Section n={3} title="Who it applies to" hint="Applicable workspace, then everyone or chosen HR Workspaces, departments, designations or people.">
            <AudienceEditor value={form.audience} onChange={(a) => set('audience', a)} options={options} />
          </Section>

          <Section n={4} title={`Clauses (${form.clauses.length})`} hint="Each clause has its own Clause ID and settings. Hidden clauses never appear to anyone.">
            <ol className="grid gap-3" data-testid="clause-list">
              {form.clauses.map((c, i) => (
                <li key={c.id ?? `new-${i}`} className={cn('rounded-xl border p-4', c.visible ? 'border-border' : 'border-dashed border-border-strong bg-bg-subtle/40')} data-testid={`clause-editor-${i}`}>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-md bg-fg text-[0.6875rem] font-bold text-bg">{i + 1}</span>
                    <span className="font-mono text-[0.6875rem] text-fg-muted">{c.id && d?.clauseCodes[c.id] ? d.clauseCodes[c.id] : 'New clause'}</span>
                    {!c.visible && <Chip tone="slate">Hidden</Chip>}
                    <span className="ml-auto flex gap-1">
                      <button type="button" onClick={() => moveClause(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded p-1 text-fg-muted hover:bg-bg-subtle disabled:opacity-30"><ArrowUp className="size-4" /></button>
                      <button type="button" onClick={() => moveClause(i, 1)} disabled={i === form.clauses.length - 1} aria-label="Move down" className="rounded p-1 text-fg-muted hover:bg-bg-subtle disabled:opacity-30"><ArrowDown className="size-4" /></button>
                      <button type="button" onClick={() => set('clauses', form.clauses.filter((_, j) => j !== i))} aria-label="Remove clause" className="rounded p-1 text-fg-muted hover:bg-danger-subtle hover:text-danger" data-testid={`remove-clause-${i}`}><Trash2 className="size-4" /></button>
                    </span>
                  </div>
                  <div className="grid gap-3">
                    <Field label="Clause title" error={errors[`clauses.${i}.title`]}>{(f) => <Input {...f} value={c.title} onChange={(e) => setClause(i, { title: e.target.value })} data-testid={`clause-title-${i}`} />}</Field>
                    <Field label="What it says" error={errors[`clauses.${i}.body`]}>{(f) => <Textarea {...f} rows={3} value={c.body} onChange={(e) => setClause(i, { body: e.target.value })} data-testid={`clause-body-${i}`} />}</Field>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <Switch checked={c.mandatory} onChange={(v) => setClause(i, { mandatory: v })} label="Mandatory" />
                      <Switch checked={c.visible} onChange={(v) => setClause(i, { visible: v })} label="Visible" testId={`clause-visible-${i}`} />
                      <Switch checked={c.ackRequired} onChange={(v) => setClause(i, { ackRequired: v })} label="Needs acknowledgment" />
                      <label className="flex items-center gap-2 text-xs text-fg-muted">From <Input type="date" value={c.effectiveFrom ?? ''} onChange={(e) => setClause(i, { effectiveFrom: e.target.value || null })} className="h-8 w-36 text-xs" /></label>
                    </div>
                    <button type="button" onClick={() => setOpenAudience(openAudience === i ? null : i)} className="inline-flex items-center gap-1 self-start text-xs font-semibold text-accent">
                      {openAudience === i ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}<Users className="size-3.5" />{c.audience ? 'Applies to its own audience' : 'Applies to everyone the policy applies to'}
                    </button>
                    {openAudience === i && (
                      <div className="grid gap-2">
                        <Switch checked={Boolean(c.audience)} onChange={(v) => setClause(i, { audience: v ? { ...form.audience } : null })} label="Give this clause its own audience" />
                        {c.audience && <AudienceEditor value={c.audience} onChange={(a) => setClause(i, { audience: a })} options={options} compact />}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <Button variant="secondary" className="mt-3" onClick={() => set('clauses', [...form.clauses, newClause()])} data-testid="add-clause"><Plus className="size-4" /> Add clause</Button>
          </Section>

          <Section n={5} title="Appraisal and salary links" hint="Appraisal ratings come only from observations with evidence. Salary links open a review when a revision is published; pay never changes by itself.">
            <div className="grid gap-4">
              <fieldset><legend className="mb-1.5 text-xs font-medium text-fg">Appraisal parameters</legend>
                <div className="flex flex-wrap gap-1.5">{POLICY_APPRAISAL_PARAMETERS.map((p) => { const on = form.appraisalParameters.includes(p.key); return <button key={p.key} type="button" aria-pressed={on} onClick={() => set('appraisalParameters', toggleIn(form.appraisalParameters, p.key))} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-violet-500 bg-violet-600 text-white' : 'border-border text-fg-muted')}>{p.label}</button>; })}</div>
              </fieldset>
              <fieldset><legend className="mb-1.5 text-xs font-medium text-fg">Salary areas</legend>
                <div className="flex flex-wrap gap-1.5">{POLICY_SALARY_AREAS.map((p) => { const on = form.salaryAreas.includes(p.key); return <button key={p.key} type="button" aria-pressed={on} onClick={() => set('salaryAreas', toggleIn(form.salaryAreas, p.key))} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-border text-fg-muted')}>{p.label}</button>; })}</div>
              </fieldset>
            </div>
          </Section>

          <Section n={6} title="States and establishment" hint="Where this version of the policy applies. Statutory rules differ by state.">
            <div className="grid gap-4">
              <div className="max-w-xs"><Field label="Establishment type">{(f) => <select {...f} value={form.establishment} onChange={(e) => set('establishment', e.target.value as PolicyInput['establishment'])} className={selectClass}>{ESTABLISHMENT_TYPES.map((x) => <option key={x} value={x}>{ESTABLISHMENT_LABEL[x]}</option>)}</select>}</Field></div>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                {INDIAN_STATES.map(([code, name]) => {
                  const on = form.stateCodes.includes(code);
                  return <button key={code} type="button" aria-pressed={on} onClick={() => set('stateCodes', code === 'IN' ? ['IN'] : on ? (form.stateCodes.filter((x) => x !== code).length ? form.stateCodes.filter((x) => x !== code) : ['IN']) : [...form.stateCodes.filter((x) => x !== 'IN'), code])} className={cn('rounded-full border px-2.5 py-1 text-xs', on ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted')}>{name}</button>;
                })}
              </div>
            </div>
          </Section>
        </div>

        <aside className="grid content-start gap-4">
          {d && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="editor-files">
              <h2 className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg"><Paperclip className="size-4" /> Attachments</h2>
              <ul className="grid gap-1.5">{d.files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 text-[0.8125rem]"><a href={f.href} className="truncate text-accent hover:underline">{f.name}</a>
                  <button type="button" aria-label={`Remove ${f.name}`} className="rounded p-1 text-fg-muted hover:text-danger" onClick={() => start(async () => { show(await withPassword(() => removePolicyFileAction(d.id, f.id), f.name)); router.refresh(); })}><Trash2 className="size-3.5" /></button></li>
              ))}</ul>
              <form className="mt-2" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => { const r = await uploadPolicyFileAction(d.id, fd); show(r); if (r.ok) { if (fileRef.current) fileRef.current.value = ''; router.refresh(); } }); }}>
                <input ref={fileRef} type="file" name="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.txt" className="block w-full text-xs text-fg-muted file:mr-2 file:rounded-md file:border-0 file:bg-bg-subtle file:px-2 file:py-1 file:text-xs file:font-semibold" data-testid="policy-file" />
                <Button type="submit" size="sm" variant="secondary" className="mt-2" loading={pending}><Upload className="size-4" /> Attach</Button>
              </form>
              <p className="mt-1 text-[0.6875rem] text-fg-subtle">PDF or DOCX, up to 15 MB. Attachments reach people at once.</p>
            </section>
          )}

          {d && !isSuper && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
              <h2 className="mb-2 text-[0.8125rem] font-semibold text-fg">Review</h2>
              <p className="mb-2 text-xs text-fg-muted">Only the Super Workspace publishes. Save, then send it for review.</p>
              <Textarea rows={2} placeholder="Note for the Super Workspace (optional)" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
              <Button size="sm" className="mt-2" disabled={dirty || d.reviewState === 'in_review'} loading={pending} onClick={() => start(async () => { const r = await reviewPolicyAction(d.id, 'send', reviewNote); show(r); if (r.ok) router.refresh(); })} data-testid="send-review"><Send className="size-4" /> Send for review</Button>
            </section>
          )}
          {d && isSuper && d.reviewState === 'in_review' && (
            <section className="rounded-2xl border border-sky-500/40 bg-sky-50/50 p-4 shadow-card dark:bg-sky-500/10">
              <h2 className="mb-2 text-[0.8125rem] font-semibold text-fg">An HR Workspace sent this for review</h2>
              <Textarea rows={2} placeholder="Note (needed to ask for changes)" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
              <div className="mt-2 flex gap-2">
                <Button size="sm" loading={pending} onClick={() => start(async () => { const r = await reviewPolicyAction(d.id, 'approve', reviewNote); show(r); if (r.ok) router.refresh(); })}><CheckCircle2 className="size-4" /> Approve</Button>
                <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => { const r = await reviewPolicyAction(d.id, 'request_changes', reviewNote); show(r); if (r.ok) router.refresh(); })}><XCircle className="size-4" /> Ask for changes</Button>
              </div>
            </section>
          )}

          {d && (
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="editor-versions">
              <h2 className="mb-2 text-[0.8125rem] font-semibold text-fg">Versions</h2>
              {d.versions.length ? (
                <ol className="grid gap-2">{d.versions.map((v) => (
                  <li key={v.id}>
                    <button type="button" className="w-full rounded-lg p-2 text-left hover:bg-bg-subtle" onClick={() => start(async () => setVersionView(await versionAction(d.id, v.version)))}>
                      <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg">v{versionLabel(v.version)}{v.freshAck && <Chip tone="sky">Fresh acknowledgment</Chip>}</p>
                      <p className="text-xs text-fg-muted">{fmtTime(v.publishedAt)}{v.publishedBy ? ` · ${v.publishedBy}` : ''}</p>
                      <p className="text-xs text-fg-muted">+{v.added} added · {v.changed} changed · {v.removed} removed</p>
                    </button>
                  </li>
                ))}</ol>
              ) : <p className="text-xs text-fg-muted">Not published yet.</p>}
              {d.updatedBy && <p className="mt-2 text-[0.6875rem] text-fg-subtle">Last saved {fmtTime(d.updatedAt)} by {d.updatedBy}</p>}
            </section>
          )}

          {d && (
            <section className="grid gap-2 rounded-2xl border border-border bg-surface p-4 shadow-card">
              <h2 className="text-[0.8125rem] font-semibold text-fg">More</h2>
              {isSuper && d.status === 'published' && <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => { const r = await policyStatusAction(d.id, 'unpublish'); show(r); router.refresh(); })}><RotateCcw className="size-4" /> Unpublish (back to draft)</Button>}
              {isSuper && d.status !== 'archived' && <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => { const r = await policyStatusAction(d.id, 'archive'); show(r); router.refresh(); })}><Archive className="size-4" /> Archive</Button>}
              {isSuper && d.status === 'archived' && <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => { const r = await policyStatusAction(d.id, 'restore'); show(r); router.refresh(); })}><RotateCcw className="size-4" /> Restore as draft</Button>}
              {(isSuper || d.status === 'draft') && <Button size="sm" variant="danger" loading={pending} data-testid="delete-policy" onClick={() => start(async () => { const r = await withPassword(() => deletePolicyAction(d.id), form.title); show(r); if (r.ok) router.push('/hr-policies?tab=policies'); })}><Trash2 className="size-4" /> Delete</Button>}
              <p className="text-[0.6875rem] text-fg-subtle">Unpublishing, archiving or deleting never removes versions or acknowledgments.</p>
            </section>
          )}
        </aside>
      </div>

      {d && (
        <Dialog open={publish} onClose={() => setPublish(false)} title={d.version ? `Publish version ${versionLabel(d.version + 1)}` : 'Publish version 1.0'} size="lg"
          footer={<><Button variant="ghost" onClick={() => setPublish(false)}>Cancel</Button><Button loading={pending} data-testid="confirm-publish" onClick={() => start(async () => {
            const r = await publishPolicyAction(d.id, pub);
            setPublish(false);
            show(r.ok ? { ok: true, message: r.data?.salaryReview ? 'Published. A salary review was opened for payroll; nobody\'s pay changes by itself.' : 'Published. People it applies to were told.' } : r);
            router.refresh();
          })}>Publish</Button></>}>
          <div className="grid gap-4">
            {d.pendingDiff ? (
              <div className="grid grid-cols-3 gap-2 text-center">
                {([['Added', d.pendingDiff.added.length, 'emerald'], ['Reworded', d.pendingDiff.changed.length, 'sky'], ['Removed', d.pendingDiff.removed.length, 'rose']] as const).map(([l, n, t]) => (
                  <div key={l} className="rounded-xl bg-bg-subtle p-3"><p className="text-xl font-bold tabular text-fg">{n}</p><Chip tone={t}>{l}</Chip></div>
                ))}
              </div>
            ) : <p className="text-[0.8125rem] text-fg-muted">First version: everyone it applies to will be asked to acknowledge it.</p>}
            {d.version > 0 && (
              <Field label="Fresh acknowledgment">
                {(f) => <select {...f} value={pub.freshAck} onChange={(e) => setPub({ ...pub, freshAck: e.target.value as 'auto' | 'yes' | 'no' })} className={selectClass} data-testid="fresh-ack">
                  <option value="auto">Decide from the changes ({d.wouldAskFreshAck ? 'will ask' : 'will not ask'})</option>
                  <option value="yes">Ask everyone to acknowledge again</option>
                  <option value="no">Keep earlier acknowledgments</option>
                </select>}
              </Field>
            )}
            <Field label="What changed (shown to people)">{(f) => <Textarea {...f} rows={3} value={pub.changeSummary} onChange={(e) => setPub({ ...pub, changeSummary: e.target.value })} data-testid="change-summary" />}</Field>
            <Switch checked={pub.notify} onChange={(v) => setPub({ ...pub, notify: v })} label="Tell the people it applies to (bell and email)" />
            {form.salaryAreas.length > 0 && <Alert tone="info">This policy is linked to salary. Publishing opens a salary review for payroll; nobody&apos;s pay changes by itself.</Alert>}
          </div>
        </Dialog>
      )}

      <Dialog open={Boolean(versionView?.ok)} onClose={() => setVersionView(null)} title={versionView?.ok ? `Version ${versionLabel(versionView.data!.version)}` : ''} size="lg">
        {versionView?.ok && versionView.data && (
          <div className="grid gap-3">
            <p className="text-xs text-fg-muted">Published {fmtTime(versionView.data.publishedAt)}{versionView.data.publishedBy ? ` by ${versionView.data.publishedBy}` : ''} · {versionView.data.acknowledgments} acknowledgments of this version</p>
            {versionView.data.changeSummary && <Alert tone="info">{versionView.data.changeSummary}</Alert>}
            <ol className="grid gap-2">
              {versionView.data.snapshot.clauses.map((c) => {
                const added = versionView.data!.diff.added.includes(c.id);
                const changed = versionView.data!.diff.changed.includes(c.id);
                const before = versionView.data!.previous?.clauses.find((x) => x.id === c.id);
                return (
                  <li key={c.id} className={cn('rounded-xl border p-3 text-[0.8125rem]', added ? 'border-emerald-500/50 bg-emerald-50/50 dark:bg-emerald-500/10' : changed ? 'border-sky-500/50 bg-sky-50/50 dark:bg-sky-500/10' : 'border-border')}>
                    <p className="font-semibold text-fg"><span className="font-mono text-[0.6875rem] text-fg-muted">{c.code}</span> {c.title} {added && <Chip tone="emerald">Added</Chip>}{changed && <Chip tone="sky">Changed</Chip>}</p>
                    {changed && before && <p className="mt-1 text-xs text-fg-muted line-through">{before.body}</p>}
                    <p className="mt-1 whitespace-pre-line text-fg">{c.body}</p>
                  </li>
                );
              })}
              {versionView.data.previous?.clauses.filter((c) => versionView.data!.diff.removed.includes(c.id)).map((c) => (
                <li key={c.id} className="rounded-xl border border-rose-500/50 bg-rose-50/50 p-3 text-[0.8125rem] dark:bg-rose-500/10"><p className="font-semibold text-fg line-through">{c.code} {c.title}</p><Chip tone="rose">Removed</Chip></li>
              ))}
            </ol>
            <p className="text-[0.6875rem] text-fg-subtle">Last saved {fmtDay(d?.updatedAt)}</p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
