'use client';
import {
  HELP_AUDIENCE_LABEL,
  HELP_ORG_KINDS,
  HELP_ORG_PUBLISH_LABEL,
  HELP_RESOLUTIONS,
  HELP_RESOLUTION_LABEL,
  type HelpContentStatus,
  type HelpFaqItem,
  type HelpOrgArticleInput,
  type HelpOrgArticleRow,
  type HelpOrgSettings,
  type HelpTroubleshooting,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, EmptyState, Field, HelpCrumbs, HelpMarkdownEditor, Input, LinesInput, Select, Textarea, buttonClass, cn } from '@crew/ui';
import { BookOpen, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { useDeleteRetry } from '@/components/delete-guard';
import { orgArticleDeleteAction, orgArticleSaveAction, orgArticleStatusAction, orgMediaAction } from '../actions';

export type OrgEditor = Omit<HelpOrgArticleInput, 'action'> & { id: string; slug: string; status: HelpContentStatus; statusLabel: string; reviewNote: string | null; version: number };
type Home = { settings: HelpOrgSettings; articles: HelpOrgArticleRow[]; categories: { id: string; key: string; name: string; parentId: string | null }[] };

const KIND_LABEL: Record<(typeof HELP_ORG_KINDS)[number], string> = { faq: 'FAQ', guide: 'Step-by-step guide', troubleshooting: 'Troubleshooting', article: 'Article' };
const TONE: Record<HelpContentStatus, 'success' | 'neutral' | 'warning' | 'info' | 'ember'> = {
  published: 'success',
  draft: 'neutral',
  pending_review: 'warning',
  scheduled: 'info',
  archived: 'ember',
};
const LEVELS = ['super', 'hr', 'employee'] as const;

function blank(home: Home): OrgEditor {
  return {
    id: '',
    slug: '',
    categoryId: home.categories[0]?.id ?? '',
    kind: 'faq',
    title: '',
    summary: '',
    body: '',
    steps: [],
    audiences: home.settings.levels.includes('employee') ? ['employee'] : [...home.settings.levels],
    feature: null,
    keywords: [],
    notes: '',
    faqs: [],
    troubleshooting: null,
    videoUrl: null,
    pinned: false,
    status: 'draft',
    statusLabel: 'Draft',
    reviewNote: null,
    version: 1,
  };
}

/**
 * Company help content (Super Workspace): articles only this company sees, beside SampCrew's own. The Console Admin
 * team decides per company whether this is on and whether articles need its approval first. Global SampCrew articles
 * are never listed here and cannot be changed from here.
 */
export function CompanyHelpManager({ home, editing }: { home: Home; editing: OrgEditor | null }) {
  const router = useRouter();
  const [form, setForm] = useState<OrgEditor | null>(editing);
  const [note, setNote] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const retryDelete = useDeleteRetry();
  const off = home.settings.publish === 'off';
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, ok: string, after?: () => void) =>
    start(async () => {
      setNote(null);
      const r = await fn();
      if (r.ok) {
        setNote({ tone: 'success', text: ok });
        after?.();
        router.refresh();
      } else setNote({ tone: 'danger', text: r.message ?? 'That did not work' });
    });
  return (
    <div className="grid gap-4" data-testid="company-help">
      <HelpCrumbs items={[{ label: 'Help & Support', href: '/help' }, { label: 'Company help content' }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg">Company help content</h1>
          <p className="mt-1 max-w-2xl text-sm text-fg-muted">
            Write FAQs and guides about how your company uses SampCrew. Only your company sees them, marked "Your company", next to SampCrew's own articles, which you cannot change.
          </p>
        </div>
        {!off && !form && (
          <Button onClick={() => setForm(blank(home))} data-testid="company-help-new">
            <Plus className="size-4" aria-hidden />
            New article
          </Button>
        )}
      </div>
      <Alert tone={off ? 'warning' : 'info'} data-testid="company-help-rule">
        {HELP_ORG_PUBLISH_LABEL[home.settings.publish]}. Levels you may write for: {home.settings.levels.map((l) => HELP_AUDIENCE_LABEL[l]).join(', ')}.
      </Alert>
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
      {form && (
        <Editor
          key={form.id || 'new'}
          home={home}
          initial={form}
          pending={pending}
          onClose={() => {
            setForm(null);
            router.replace('/help/manage');
          }}
          onSave={(input, action) =>
            run(
              () => orgArticleSaveAction(form.id || null, { ...input, action }),
              action === 'draft' ? 'Draft saved.' : home.settings.publish === 'direct' ? 'Published.' : 'Sent to SampCrew for approval.',
              () => setForm(null),
            )
          }
        />
      )}
      <Card className="p-0">
        <ul className="divide-y divide-border" data-testid="company-help-rows">
          {home.articles.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="company-help-row" data-status={a.status}>
              <BookOpen className="size-4 text-fg-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-medium text-fg">{a.title}</span>
                  <Badge tone={TONE[a.status]}>{a.statusLabel}</Badge>
                  <span className="text-[11px] text-fg-subtle">
                    {a.categoryName} · v{a.version} · {a.views} view{a.views === 1 ? '' : 's'}
                  </span>
                </div>
                {a.reviewNote && (
                  <p className="mt-0.5 text-xs text-warning" data-testid="company-help-review-note">
                    SampCrew: {a.reviewNote}
                  </p>
                )}
              </div>
              <div className="flex gap-1">
                {a.status === 'published' && (
                  <Link href={`/help/articles/${a.slug}`} className={buttonClass('ghost', 'sm')}>
                    View
                  </Link>
                )}
                <Button size="sm" variant="ghost" onClick={() => router.push(`/help/manage?edit=${a.id}`)} data-testid="company-help-edit">
                  <Pencil className="size-3.5" aria-hidden />
                  Edit
                </Button>
                {a.status === 'published' && (
                  <Button size="sm" variant="ghost" onClick={() => run(() => orgArticleStatusAction(a.id, 'draft'), 'Unpublished. It is a draft again.')} data-testid="company-help-unpublish">
                    Unpublish
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete ${a.title}`}
                  onClick={() => run(() => retryDelete(() => orgArticleDeleteAction(a.id), a.title), 'Deleted.')}
                  data-testid="company-help-delete"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </div>
            </li>
          ))}
          {!home.articles.length && (
            <li>
              <EmptyState
                icon={<BookOpen className="size-5" />}
                title="No company articles yet"
                description={off ? 'Ask SampCrew to switch on company help content for your company.' : 'Write the first one: a policy FAQ or how your company uses a module.'}
              />
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}

function Editor({
  home,
  initial,
  pending,
  onSave,
  onClose,
}: {
  home: Home;
  initial: OrgEditor;
  pending: boolean;
  onSave: (input: Omit<HelpOrgArticleInput, 'action'>, action: 'draft' | 'submit') => void;
  onClose: () => void;
}) {
  const [f, setF] = useState(initial);
  const set = <K extends keyof OrgEditor>(k: K, v: OrgEditor[K]) => setF((x) => ({ ...x, [k]: v }));
  const trouble: HelpTroubleshooting = f.troubleshooting ?? { symptoms: [], causes: [], resolution: 'verified', contactWhen: '' };
  const input = (): Omit<HelpOrgArticleInput, 'action'> => ({
    categoryId: f.categoryId,
    kind: f.kind,
    title: f.title,
    summary: f.summary,
    body: f.body,
    steps: f.kind === 'guide' ? f.steps : [],
    audiences: f.audiences,
    feature: f.feature,
    keywords: f.keywords,
    notes: f.notes,
    faqs: f.faqs,
    troubleshooting: f.kind === 'troubleshooting' ? trouble : null,
    videoUrl: f.videoUrl || null,
    pinned: f.pinned,
  });
  const submitLabel = home.settings.publish === 'direct' ? 'Publish' : 'Submit for approval';
  return (
    <Card className="grid gap-4 p-5" data-testid="company-help-editor">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-fg">
          {f.id ? `Edit: ${initial.title}` : 'New article'}
          {f.id && (
            <Badge tone={TONE[f.status]} className="ml-2">
              {f.statusLabel}
            </Badge>
          )}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close the editor" className="rounded p-1 text-fg-muted hover:bg-bg-subtle">
          <X className="size-4" />
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Type">
          {(fp) => (
            <Select {...fp} value={f.kind} onChange={(e) => set('kind', e.target.value as OrgEditor['kind'])} data-testid="company-help-kind">
              {HELP_ORG_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Category">
          {(fp) => (
            <Select {...fp} value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)} data-testid="company-help-category">
              {home.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? '— ' : ''}
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium text-fg">Who sees it</legend>
          <div className="flex flex-wrap gap-2 pt-1">
            {LEVELS.filter((l) => home.settings.levels.includes(l)).map((l) => (
              <label key={l} className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={f.audiences.includes(l)}
                  onChange={(e) => set('audiences', e.target.checked ? [...f.audiences, l] : f.audiences.filter((x) => x !== l))}
                  data-testid={`company-help-level-${l}`}
                />
                {HELP_AUDIENCE_LABEL[l]}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <Field label="Title" required>
        {(fp) => <Input {...fp} value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={200} data-testid="company-help-title" />}
      </Field>
      <Field label="Short description">{(fp) => <Input {...fp} value={f.summary} onChange={(e) => set('summary', e.target.value)} maxLength={500} />}</Field>
      <Field label={f.kind === 'faq' ? 'Answer' : 'Text'}>{() => <HelpMarkdownEditor value={f.body} onChange={(v) => set('body', v)} upload={orgMediaAction} />}</Field>
      {f.kind === 'guide' && <Steps steps={f.steps} onChange={(v) => set('steps', v)} />}
      {f.kind === 'troubleshooting' && (
        <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
          <Field label="Symptoms (one per line)">{() => <LinesInput value={trouble.symptoms} onChange={(v) => set('troubleshooting', { ...trouble, symptoms: v })} />}</Field>
          <Field label="Possible causes (one per line)">{() => <LinesInput value={trouble.causes} onChange={(v) => set('troubleshooting', { ...trouble, causes: v })} />}</Field>
          <Field label="How sure is the fix?" hint="Only call it verified when it has been tested.">
            {(fp) => (
              <Select {...fp} value={trouble.resolution} onChange={(e) => set('troubleshooting', { ...trouble, resolution: e.target.value as HelpTroubleshooting['resolution'] })}>
                {HELP_RESOLUTIONS.map((r) => (
                  <option key={r} value={r}>
                    {HELP_RESOLUTION_LABEL[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="When to contact support">
            {(fp) => <Textarea {...fp} value={trouble.contactWhen} onChange={(e) => set('troubleshooting', { ...trouble, contactWhen: e.target.value })} rows={2} />}
          </Field>
        </div>
      )}
      <Faqs faqs={f.faqs} onChange={(v) => set('faqs', v)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Important notes">{(fp) => <Textarea {...fp} value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={2000} />}</Field>
        <Field label="Keywords (one per line)" hint="Words people search for.">
          {() => <LinesInput value={f.keywords} onChange={(v) => set('keywords', v)} rows={2} />}
        </Field>
        <Field label="Video link" hint="An https:// link (YouTube, Vimeo or a video file).">
          {(fp) => <Input {...fp} value={f.videoUrl ?? ''} onChange={(e) => set('videoUrl', e.target.value || null)} />}
        </Field>
        <label className="inline-flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={f.pinned} onChange={(e) => set('pinned', e.target.checked)} />
          Pin at the top of its category
        </label>
      </div>
      <p className="text-xs text-fg-muted">Do not include client names, salaries or other confidential details: everyone at the chosen levels can read it.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onSave(input(), 'submit')} loading={pending} disabled={home.settings.publish === 'off'} data-testid="company-help-submit">
          <Send className="size-4" aria-hidden />
          {submitLabel}
        </Button>
        <Button variant="secondary" onClick={() => onSave(input(), 'draft')} loading={pending} data-testid="company-help-draft">
          Save draft
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

function Steps({ steps, onChange }: { steps: OrgEditor['steps']; onChange: (v: OrgEditor['steps']) => void }) {
  return (
    <fieldset className="grid gap-2" data-testid="company-help-steps">
      <legend className="text-sm font-medium text-fg">Steps</legend>
      {steps.map((s, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[2rem_1fr_1fr_auto]">
          <span className="pt-2 text-xs font-semibold text-fg-muted">{i + 1}.</span>
          <Input value={s.title} placeholder="What to do" aria-label={`Step ${i + 1} title`} onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
          <Input
            value={s.body}
            placeholder="More detail (optional)"
            aria-label={`Step ${i + 1} detail`}
            onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
          />
          <button type="button" onClick={() => onChange(steps.filter((_, j) => j !== i))} aria-label={`Remove step ${i + 1}`} className="rounded p-1 text-fg-subtle hover:text-danger">
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button size="sm" variant="secondary" className="w-fit" onClick={() => onChange([...steps, { title: '', body: '', href: null }])} data-testid="company-help-add-step">
        <Plus className="size-3.5" aria-hidden />
        Add a step
      </Button>
    </fieldset>
  );
}

function Faqs({ faqs, onChange }: { faqs: HelpFaqItem[]; onChange: (v: HelpFaqItem[]) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium text-fg">Related questions</legend>
      {faqs.map((q, i) => (
        <div key={i} className={cn('grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_1fr_auto]')}>
          <Input value={q.question} placeholder="Question" aria-label={`Question ${i + 1}`} onChange={(e) => onChange(faqs.map((x, j) => (j === i ? { ...x, question: e.target.value } : x)))} />
          <Input value={q.answer} placeholder="Answer" aria-label={`Answer ${i + 1}`} onChange={(e) => onChange(faqs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} />
          <button type="button" onClick={() => onChange(faqs.filter((_, j) => j !== i))} aria-label={`Remove question ${i + 1}`} className="rounded p-1 text-fg-subtle hover:text-danger">
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button size="sm" variant="ghost" className="w-fit" onClick={() => onChange([...faqs, { question: '', answer: '' }])}>
        <Plus className="size-3.5" aria-hidden />
        Add a question
      </Button>
    </fieldset>
  );
}
