'use client';
import {
  BOOLEAN_FEATURES,
  HELP_AUDIENCE_LABEL,
  HELP_KIND_LABEL,
  HELP_NOTICE_KINDS,
  HELP_NOTICE_KIND_LABEL,
  HELP_NOTICE_SEVERITIES,
  HELP_NOTICE_STATES,
  HELP_NOTICE_STATE_LABEL,
  HELP_ORG_PUBLISH,
  HELP_ORG_PUBLISH_LABEL,
  HELP_QUERY_STATUSES,
  HELP_QUERY_STATUS_LABEL,
  type HelpAnalytics,
  type HelpArticleKind,
  type HelpAudience,
  type HelpFeedbackRow,
  type HelpNoticeAdminView,
  type HelpNoticeInput,
  type HelpOrgSettingsRow,
  type HelpWalkthroughStep,
  type HelpWalkthroughView,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Input, Select, Stat, Switch, Textarea, buttonClass, cn } from '@crew/ui';
import { ArrowDown, ArrowUp, CheckCircle2, Download, Megaphone, Pencil, PlayCircle, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteNoticeAction, deleteWalkthroughAction, feedbackReviewedAction, noticeUpdateAction, orgSettingsAction, reviewAction, saveNoticeAction, saveWalkthroughAction } from '../help/actions';
import { AudiencePicker } from './manager';

type Run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) => void;
export interface ReviewRow {
  id: string;
  title: string;
  kind: HelpArticleKind;
  audiences: HelpAudience[];
  company: { id: string; name: string };
  author: string | null;
  version: number;
  submittedAt: string | null;
}

const MODULES = BOOLEAN_FEATURES.map((f) => ({ key: f.key, label: f.name }));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
/** <input type="datetime-local"> value from an ISO time, and back. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

function CompanyPicker({ value, onChange, orgs }: { value: string[]; onChange: (v: string[]) => void; orgs: { tenantId: string; name: string }[] }) {
  return (
    <fieldset className="grid gap-1" data-testid="company-picker">
      <legend className="text-sm font-medium text-fg">Companies</legend>
      <span className="text-[11px] text-fg-subtle">None ticked: every company. Tick companies to show it only to them.</span>
      <div className="max-h-36 overflow-auto rounded-lg border border-border p-2">
        {orgs.map((o) => (
          <Checkbox
            key={o.tenantId}
            label={o.name}
            checked={value.includes(o.tenantId)}
            onChange={(e) => onChange(e.target.checked ? [...value, o.tenantId] : value.filter((x) => x !== o.tenantId))}
          />
        ))}
        {!orgs.length && <span className="text-xs text-fg-muted">No companies yet.</span>}
      </div>
    </fieldset>
  );
}

// --------------------------------------------------------------------------------------------- Known issues & maintenance

const blankNotice = (): HelpNoticeInput => ({
  kind: 'issue',
  title: '',
  body: '',
  state: 'investigating',
  severity: 'minor',
  modules: [],
  audiences: ['super', 'hr', 'employee'],
  targetTenantIds: [],
  startsAt: null,
  endsAt: null,
  banner: true,
  published: true,
  notify: false,
  articleSlug: null,
});

export function NoticesTab({ notices, orgs, run, pending }: { notices: HelpNoticeAdminView[]; orgs: { tenantId: string; name: string }[]; run: Run; pending: boolean }) {
  const [edit, setEdit] = useState<{ id: string | null; form: HelpNoticeInput } | null>(null);
  const [update, setUpdate] = useState<{ n: HelpNoticeAdminView; state: string; text: string; notify: boolean } | null>(null);
  const [del, setDel] = useState<HelpNoticeAdminView | null>(null);
  const set = (patch: Partial<HelpNoticeInput>) => setEdit((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));
  return (
    <div className="grid gap-4" data-testid="help-notices-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-fg-muted">
          Known issues, planned maintenance and resolved bugs. Published notices show on System status in Help &amp; Support, as a banner while current (if ticked), and on the public help page when
          Everyone is chosen.
        </p>
        <Button onClick={() => setEdit({ id: null, form: blankNotice() })} data-testid="notice-new">
          <Plus className="size-4" aria-hidden />
          New notice
        </Button>
      </div>
      <Card className="p-0">
        <ul className="divide-y divide-border">
          {notices.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="notice-row">
              <Megaphone className="size-4 text-fg-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-medium">{n.title}</span>
                  <Badge tone="info">{n.kindLabel}</Badge>
                  <Badge tone={n.active ? 'ember' : 'success'}>{n.stateLabel}</Badge>
                  {!n.published && <Badge>Draft</Badge>}
                  {n.banner && n.active && <Badge tone="warning">Banner</Badge>}
                </div>
                <span className="text-[11px] text-fg-subtle">
                  {n.audiences.map((a) => HELP_AUDIENCE_LABEL[a]).join(', ')} ·{' '}
                  {n.targetTenantIds.length ? `${n.targetTenantIds.length} compan${n.targetTenantIds.length === 1 ? 'y' : 'ies'}` : 'every company'} · updated {when(n.updatedAt)}
                </span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setUpdate({ n, state: n.state, text: '', notify: false })} data-testid="notice-post-update">
                Post update
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setEdit({
                    id: n.id,
                    form: {
                      kind: n.kind,
                      title: n.title,
                      body: n.body,
                      state: n.state,
                      severity: n.severity,
                      modules: n.modules,
                      audiences: n.audiences,
                      targetTenantIds: n.targetTenantIds,
                      startsAt: n.startsAt,
                      endsAt: n.endsAt,
                      banner: n.banner,
                      published: n.published,
                      notify: false,
                      articleSlug: n.articleSlug,
                    },
                  })
                }
              >
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </Button>
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(n)} aria-label={`Delete ${n.title}`}>
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            </li>
          ))}
          {!notices.length && (
            <li>
              <EmptyState icon={<Megaphone className="size-5" />} title="No notices" description="Post a known issue or planned maintenance so people know before they ask." />
            </li>
          )}
        </ul>
      </Card>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Edit notice' : 'New notice'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                edit &&
                run(
                  () => saveNoticeAction(edit.id, edit.form),
                  () => setEdit(null),
                )
              }
              data-testid="notice-save"
            >
              Save
            </Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2" data-testid="notice-form">
            <Field label="Type">
              {(p) => (
                <Select
                  {...p}
                  value={edit.form.kind}
                  onChange={(e) =>
                    set({ kind: e.target.value as HelpNoticeInput['kind'], state: e.target.value === 'maintenance' ? 'scheduled' : e.target.value === 'resolved' ? 'resolved' : edit.form.state })
                  }
                  data-testid="notice-kind"
                >
                  {HELP_NOTICE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {HELP_NOTICE_KIND_LABEL[k]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Status">
              {(p) => (
                <Select {...p} value={edit.form.state} onChange={(e) => set({ state: e.target.value as HelpNoticeInput['state'] })} data-testid="notice-state">
                  {HELP_NOTICE_STATES.map((k) => (
                    <option key={k} value={k}>
                      {HELP_NOTICE_STATE_LABEL[k]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Title" required className="sm:col-span-2">
              {(p) => <Input {...p} value={edit.form.title} onChange={(e) => set({ title: e.target.value })} data-testid="notice-title" />}
            </Field>
            <Field label="What is happening" className="sm:col-span-2" hint="What people notice, what to do meanwhile. Only confirmed facts.">
              {(p) => <Textarea {...p} rows={4} value={edit.form.body} onChange={(e) => set({ body: e.target.value })} data-testid="notice-body" />}
            </Field>
            <Field label="Severity">
              {(p) => (
                <Select {...p} value={edit.form.severity} onChange={(e) => set({ severity: e.target.value as HelpNoticeInput['severity'] })}>
                  {HELP_NOTICE_SEVERITIES.map((k) => (
                    <option key={k} value={k}>
                      {k[0]!.toUpperCase() + k.slice(1)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Article with details (slug)" hint="Optional: a troubleshooting article.">
              {(p) => <Input {...p} value={edit.form.articleSlug ?? ''} onChange={(e) => set({ articleSlug: e.target.value || null })} />}
            </Field>
            <Field label="Starts">{(p) => <Input {...p} type="datetime-local" value={toLocal(edit.form.startsAt)} onChange={(e) => set({ startsAt: fromLocal(e.target.value) })} />}</Field>
            <Field label="Ends">{(p) => <Input {...p} type="datetime-local" value={toLocal(edit.form.endsAt)} onChange={(e) => set({ endsAt: fromLocal(e.target.value) })} />}</Field>
            <Field label="Modules affected" className="sm:col-span-2">
              {(p) => (
                <Select {...p} multiple value={edit.form.modules} onChange={(e) => set({ modules: Array.from(e.target.selectedOptions).map((o) => o.value) })} className="h-28">
                  {MODULES.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <AudiencePicker value={edit.form.audiences} onChange={(audiences) => set({ audiences })} />
            <CompanyPicker value={edit.form.targetTenantIds} onChange={(targetTenantIds) => set({ targetTenantIds })} orgs={orgs} />
            <div className="grid gap-2 sm:col-span-2">
              <Switch checked={edit.form.published} onChange={(v) => set({ published: v })} label="Published" />
              <Switch checked={edit.form.banner} onChange={(v) => set({ banner: v })} label="Show as a banner on every page while current" />
              <Switch checked={edit.form.notify} onChange={(v) => set({ notify: v })} label="Send an in-app notification (follows each person's notification settings)" />
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!update}
        onClose={() => setUpdate(null)}
        title="Post an update"
        description={update?.n.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => setUpdate(null)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              disabled={!update || update.text.trim().length < 2}
              onClick={() =>
                update &&
                run(
                  () => noticeUpdateAction(update.n.id, { state: update.state, text: update.text.trim(), notify: update.notify }),
                  () => setUpdate(null),
                )
              }
              data-testid="notice-update-save"
            >
              Post
            </Button>
          </>
        }
      >
        {update && (
          <div className="grid gap-3">
            <Field label="Status now">
              {(p) => (
                <Select {...p} value={update.state} onChange={(e) => setUpdate({ ...update, state: e.target.value })} data-testid="notice-update-state">
                  {HELP_NOTICE_STATES.map((k) => (
                    <option key={k} value={k}>
                      {HELP_NOTICE_STATE_LABEL[k]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Update">{(p) => <Textarea {...p} rows={3} value={update.text} onChange={(e) => setUpdate({ ...update, text: e.target.value })} data-testid="notice-update-text" />}</Field>
            <Switch checked={update.notify} onChange={(v) => setUpdate({ ...update, notify: v })} label="Notify the people it is for" />
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!del}
        onClose={() => setDel(null)}
        title="Delete this notice?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button
              data-delete-area="console"
              data-delete="notice"
              variant="danger"
              loading={pending}
              onClick={() =>
                del &&
                run(
                  () => deleteNoticeAction(del.id),
                  () => setDel(null),
                )
              }
              data-testid="confirm-delete"
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">It disappears from System status and the banner. To keep it as history, set it to Resolved instead.</p>
      </Dialog>
    </div>
  );
}

// --------------------------------------------------------------------------------------------- walkthroughs

type WForm = { key: string; title: string; route: string; feature: string | null; audiences: ('super' | 'hr' | 'employee')[]; steps: HelpWalkthroughStep[]; active: boolean };

export function WalkthroughsTab({ items, run, pending }: { items: HelpWalkthroughView[]; run: Run; pending: boolean }) {
  const [edit, setEdit] = useState<{ id: string | null; builtin: boolean; form: WForm } | null>(null);
  const [del, setDel] = useState<HelpWalkthroughView | null>(null);
  const set = (patch: Partial<WForm>) => setEdit((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));
  const step = (i: number, patch: Partial<HelpWalkthroughStep>) => edit && set({ steps: edit.form.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => {
    if (!edit) return;
    const s = [...edit.form.steps];
    const [x] = s.splice(i, 1);
    s.splice(i + d, 0, x!);
    set({ steps: s });
  };
  return (
    <div className="grid gap-4" data-testid="help-walkthroughs-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-fg-muted">
          Short guided walkthroughs that open the first time someone visits a module. Each step points at a part of the page (its tour name) or shows a card in the middle. Changing the steps shows it
          once more to everyone.
        </p>
        <Button
          onClick={() =>
            setEdit({ id: null, builtin: false, form: { key: '', title: '', route: '/', feature: null, audiences: ['employee'], steps: [{ target: '', title: '', body: '' }], active: true } })
          }
          data-testid="walkthrough-new"
        >
          <Plus className="size-4" aria-hidden />
          New walkthrough
        </Button>
      </div>
      <Card className="p-0">
        <ul className="divide-y divide-border">
          {items.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="walkthrough-row">
              <PlayCircle className="size-4 text-fg-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-medium">{w.title}</span>
                  <code className="text-[11px] text-fg-subtle">{w.route}</code>
                  {w.builtin && <Badge>Built in</Badge>}
                  {!w.active && <Badge tone="warning">Off</Badge>}
                </div>
                <span className="text-[11px] text-fg-subtle">
                  {w.steps.length} steps · v{w.version} · {w.audiences.map((a) => HELP_AUDIENCE_LABEL[a]).join(', ')}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => run(() => saveWalkthroughAction(w.id, { key: w.key, title: w.title, route: w.route, feature: w.feature, audiences: w.audiences, steps: w.steps, active: !w.active }))}
                data-testid="walkthrough-toggle"
              >
                {w.active ? 'Switch off' : 'Switch on'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setEdit({ id: w.id, builtin: w.builtin, form: { key: w.key, title: w.title, route: w.route, feature: w.feature, audiences: w.audiences, steps: w.steps, active: w.active } })
                }
              >
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </Button>
              {!w.builtin && (
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(w)} aria-label={`Delete ${w.title}`}>
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Edit walkthrough' : 'New walkthrough'}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                edit &&
                run(
                  () => saveWalkthroughAction(edit.id, { ...edit.form, feature: edit.form.feature || null }),
                  () => setEdit(null),
                )
              }
              data-testid="walkthrough-save"
            >
              Save
            </Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-3" data-testid="walkthrough-form">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Title">{(p) => <Input {...p} value={edit.form.title} onChange={(e) => set({ title: e.target.value })} />}</Field>
              <Field label="Key" hint="Letters, numbers, dashes.">
                {(p) => <Input {...p} value={edit.form.key} disabled={edit.builtin} onChange={(e) => set({ key: e.target.value })} />}
              </Field>
              <Field label="Page" hint="Such as /leave (and pages under it).">
                {(p) => <Input {...p} value={edit.form.route} onChange={(e) => set({ route: e.target.value })} />}
              </Field>
            </div>
            <Field label="Only while this module is on">
              {(p) => (
                <Select {...p} value={edit.form.feature ?? ''} onChange={(e) => set({ feature: e.target.value || null })}>
                  <option value="">Every plan</option>
                  {MODULES.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <fieldset className="flex flex-wrap gap-3">
              <legend className="mb-1 text-sm font-medium">Levels</legend>
              {(['super', 'hr', 'employee'] as const).map((l) => (
                <Checkbox
                  key={l}
                  label={HELP_AUDIENCE_LABEL[l]}
                  checked={edit.form.audiences.includes(l)}
                  onChange={(e) => set({ audiences: e.target.checked ? [...edit.form.audiences, l] : edit.form.audiences.filter((x) => x !== l) })}
                />
              ))}
            </fieldset>
            <div className="grid gap-2">
              {edit.form.steps.map((s, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-border p-2">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-full bg-accent-subtle text-xs font-semibold text-accent">{i + 1}</span>
                    <Input aria-label={`Step ${i + 1} title`} placeholder="Title" value={s.title} onChange={(e) => step(i, { title: e.target.value })} className="h-8 flex-1" />
                    <Input
                      aria-label={`Step ${i + 1} points at`}
                      placeholder="Points at (tour name, empty: middle)"
                      value={s.target}
                      onChange={(e) => step(i, { target: e.target.value })}
                      className="h-8 w-56"
                    />
                    <Button size="sm" variant="ghost" className="h-7 px-1.5" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-1.5" disabled={i === edit.form.steps.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 px-1.5" onClick={() => set({ steps: edit.form.steps.filter((_, j) => j !== i) })} aria-label="Remove step">
                      <X className="size-3.5" />
                    </Button>
                  </div>
                  <Textarea aria-label={`Step ${i + 1} text`} rows={2} value={s.body} onChange={(e) => step(i, { body: e.target.value })} />
                </div>
              ))}
              <Button size="sm" variant="secondary" className="w-fit" onClick={() => set({ steps: [...edit.form.steps, { target: '', title: '', body: '' }] })}>
                <Plus className="size-3.5" aria-hidden />
                Add step
              </Button>
              <span className="text-[11px] text-fg-subtle">Tour names on every page: page-title, module-help. On Help &amp; Support: help-search, help-cards, help-ask.</span>
            </div>
            <Switch checked={edit.form.active} onChange={(v) => set({ active: v })} label="On" />
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!del}
        onClose={() => setDel(null)}
        title="Delete this walkthrough?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>
              Cancel
            </Button>
            <Button
              data-delete-area="console"
              data-delete="walkthrough"
              variant="danger"
              loading={pending}
              onClick={() =>
                del &&
                run(
                  () => deleteWalkthroughAction(del.id),
                  () => setDel(null),
                )
              }
              data-testid="confirm-delete"
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">People will no longer see it. Switch it off instead to keep it.</p>
      </Dialog>
    </div>
  );
}

// --------------------------------------------------------------------------------------------- companies and approvals

export function OrganizationsTab({ orgs, reviews, run, pending }: { orgs: HelpOrgSettingsRow[]; reviews: ReviewRow[]; run: Run; pending: boolean }) {
  const [reject, setReject] = useState<ReviewRow | null>(null);
  const [note, setNote] = useState('');
  return (
    <div className="grid gap-4" data-testid="help-orgs-tab">
      <Card className="p-0">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Waiting for approval</h2>
          <p className="text-xs text-fg-muted">Company articles sent by a Super Workspace. Approving publishes it for that company only.</p>
        </div>
        <ul className="divide-y divide-border" data-testid="review-rows">
          {reviews.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="review-row">
              <div className="min-w-0 flex-1">
                <span className="text-[13.5px] font-medium">{r.title}</span>
                <span className="block text-[11px] text-fg-subtle">
                  {r.company.name} · {HELP_KIND_LABEL[r.kind]} · for {r.audiences.map((a) => HELP_AUDIENCE_LABEL[a]).join(', ')} · {r.author ?? 'Super Workspace'} · sent {when(r.submittedAt)}
                </span>
              </div>
              <Link href={`/help-content/articles/${r.id}`} className={buttonClass('ghost', 'sm')}>
                Read
              </Link>
              <Button size="sm" onClick={() => run(() => reviewAction(r.id, true, null))} loading={pending} data-testid="review-approve">
                <CheckCircle2 className="size-3.5" aria-hidden />
                Approve
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setReject(r);
                  setNote('');
                }}
                data-testid="review-reject"
              >
                Send back
              </Button>
            </li>
          ))}
          {!reviews.length && <li className="px-4 py-6 text-center text-sm text-fg-muted">Nothing waiting.</li>}
        </ul>
      </Card>
      <Card className="p-0">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Company help content</h2>
          <p className="text-xs text-fg-muted">Whether each company's Super Workspace may write its own help articles, and for which levels. It can never change SampCrew's own articles.</p>
        </div>
        <ul className="divide-y divide-border">
          {orgs.map((o) => (
            <OrgRow key={o.tenantId} o={o} run={run} pending={pending} />
          ))}
        </ul>
      </Card>
      <Dialog
        open={!!reject}
        onClose={() => setReject(null)}
        title="Send back to the company"
        description={reject?.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReject(null)}>
              Cancel
            </Button>
            <Button
              disabled={note.trim().length < 3}
              loading={pending}
              onClick={() =>
                reject &&
                run(
                  () => reviewAction(reject.id, false, note.trim()),
                  () => setReject(null),
                )
              }
              data-testid="review-reject-send"
            >
              Send back
            </Button>
          </>
        }
      >
        <Field label="What needs changing" required>
          {(p) => <Textarea {...p} rows={3} value={note} onChange={(e) => setNote(e.target.value)} data-testid="review-note" />}
        </Field>
      </Dialog>
    </div>
  );
}

function OrgRow({ o, run, pending }: { o: HelpOrgSettingsRow; run: Run; pending: boolean }) {
  const [publish, setPublish] = useState(o.publish);
  const [levels, setLevels] = useState(o.levels);
  const dirty = publish !== o.publish || levels.join() !== o.levels.join();
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="org-row">
      <div className="min-w-0 flex-1">
        <span className="text-[13.5px] font-medium">{o.name}</span>
        <span className="block text-[11px] text-fg-subtle">
          {o.articles} article{o.articles === 1 ? '' : 's'}
          {o.waiting ? ` · ${o.waiting} waiting` : ''}
        </span>
      </div>
      <Select value={publish} onChange={(e) => setPublish(e.target.value as typeof publish)} aria-label={`What ${o.name} may do`} className="h-8 w-auto text-xs" data-testid="org-publish">
        {HELP_ORG_PUBLISH.map((p) => (
          <option key={p} value={p}>
            {HELP_ORG_PUBLISH_LABEL[p]}
          </option>
        ))}
      </Select>
      <span className="flex gap-2">
        {(['super', 'hr', 'employee'] as const).map((l) => (
          <Checkbox
            key={l}
            label={HELP_AUDIENCE_LABEL[l].replace(' Workspace', '')}
            checked={levels.includes(l)}
            disabled={publish === 'off'}
            onChange={(e) => setLevels(e.target.checked ? [...levels, l] : levels.filter((x) => x !== l))}
          />
        ))}
      </span>
      <Button size="sm" disabled={!dirty} loading={pending} onClick={() => run(() => orgSettingsAction(o.tenantId, { publish, levels }))} data-testid="org-save">
        Save
      </Button>
    </li>
  );
}

// --------------------------------------------------------------------------------------------- feedback

export function FeedbackTab({ rows, run, pending }: { rows: HelpFeedbackRow[]; run: Run; pending: boolean }) {
  return (
    <Card className="p-0" data-testid="help-feedback-tab">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">“Was this helpful? No” answers</h2>
        <p className="text-xs text-fg-muted">What readers said was missing or unclear. Fix the article, then mark the answer reviewed.</p>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id} className={cn('flex flex-wrap items-start gap-3 px-4 py-3', r.reviewed && 'opacity-60')} data-testid="feedback-row">
            <div className="min-w-0 flex-1">
              <Link href={`/help/articles/${r.articleSlug}`} className="text-[13.5px] font-medium hover:text-accent">
                {r.articleTitle}
              </Link>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-fg">{r.comment}</p>
              <span className="text-[11px] text-fg-subtle">
                {r.level ? HELP_AUDIENCE_LABEL[r.level] : 'Reader'} · {r.company} · {when(r.at)}
              </span>
            </div>
            <Link href={`/help-content/articles/${r.articleId}`} className={buttonClass('ghost', 'sm')}>
              Edit article
            </Link>
            <Button size="sm" variant="secondary" loading={pending} onClick={() => run(() => feedbackReviewedAction(r.id, !r.reviewed))} data-testid="feedback-reviewed">
              {r.reviewed ? 'Mark not reviewed' : 'Mark reviewed'}
            </Button>
          </li>
        ))}
        {!rows.length && <li className="px-4 py-6 text-center text-sm text-fg-muted">No comments yet.</li>}
      </ul>
    </Card>
  );
}

// --------------------------------------------------------------------------------------------- analytics

export function AnalyticsTab({ a, filters, orgs }: { a: HelpAnalytics; filters: Record<string, string | undefined>; orgs: { tenantId: string; name: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const qs = (extra: Record<string, string> = {}) => new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
  const apply = () => router.push(`/help-content?${qs({ tab: 'analytics' })}`);
  const bar = (rows: { label: string; count: number }[], testId: string) => {
    const max = Math.max(1, ...rows.map((r) => r.count));
    return rows.length ? (
      <ul className="grid gap-1.5" data-testid={testId}>
        {rows.slice(0, 10).map((r) => (
          <li key={r.label} className="grid grid-cols-[9rem_1fr_2.5rem] items-center gap-2 text-xs">
            <span className="truncate text-fg-muted" title={r.label}>
              {r.label}
            </span>
            <span className="h-2 rounded-full bg-bg-subtle">
              <span className="block h-2 rounded-full bg-accent" style={{ width: `${(r.count / max) * 100}%` }} />
            </span>
            <span className="text-right font-medium tabular-nums">{r.count}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-xs text-fg-muted">No records in this range.</p>
    );
  };
  return (
    <div className="grid gap-4" data-testid="help-analytics-tab">
      <Card className="flex flex-wrap items-end gap-2 p-3">
        <Field label="From">
          {(p) => <Input {...p} type="date" value={f.from ?? ''} onChange={(e) => setF({ ...f, from: e.target.value || undefined })} className="h-8" data-testid="analytics-from" />}
        </Field>
        <Field label="To">{(p) => <Input {...p} type="date" value={f.to ?? ''} onChange={(e) => setF({ ...f, to: e.target.value || undefined })} className="h-8" />}</Field>
        <Field label="Company">
          {(p) => (
            <Select {...p} value={f.tenantId ?? ''} onChange={(e) => setF({ ...f, tenantId: e.target.value || undefined })} className="h-8">
              {[
                <option key="" value="">
                  All
                </option>,
                ...orgs.map((o) => (
                  <option key={o.tenantId} value={o.tenantId}>
                    {o.name}
                  </option>
                )),
              ]}
            </Select>
          )}
        </Field>
        <Field label="Level">
          {(p) => (
            <Select {...p} value={f.level ?? ''} onChange={(e) => setF({ ...f, level: e.target.value || undefined })} className="h-8">
              <option value="">All</option>
              {(['super', 'hr', 'employee'] as const).map((l) => (
                <option key={l} value={l}>
                  {HELP_AUDIENCE_LABEL[l]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Module">
          {(p) => (
            <Select {...p} value={f.feature ?? ''} onChange={(e) => setF({ ...f, feature: e.target.value || undefined })} className="h-8">
              <option value="">All</option>
              {MODULES.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Question status">
          {(p) => (
            <Select {...p} value={f.status ?? ''} onChange={(e) => setF({ ...f, status: e.target.value || undefined })} className="h-8">
              <option value="">All</option>
              {HELP_QUERY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {HELP_QUERY_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button size="sm" onClick={apply} data-testid="analytics-apply">
          Apply
        </Button>
        <a href={`/help-analytics-export?${qs()}`} className={buttonClass('secondary', 'sm')} data-testid="analytics-csv">
          <Download className="size-3.5" aria-hidden />
          Export CSV
        </a>
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="analytics-stats">
        <Stat label="Published articles" value={a.content.articles} />
        <Stat label="FAQs" value={a.content.faqs} />
        <Stat label="Troubleshooting records" value={a.content.troubleshooting} />
        <Stat label="Categories" value={a.content.categories} />
        <Stat label="Questions" value={a.queries.total} />
        <Stat label="Pending" value={a.queries.pending} />
        <Stat label="Resolved" value={a.queries.resolved} />
        <Stat label="Average time to resolve" value={a.queries.avgResolutionHours === null ? '—' : `${a.queries.avgResolutionHours} h`} />
        <Stat label="Helpful" value={a.helpfulness.pct === null ? '—' : `${a.helpfulness.pct}%`} />
        <Stat label="Drafts" value={a.content.drafts} />
        <Stat label="Waiting for approval" value={a.content.waitingApproval} />
        <Stat label="Closed" value={a.queries.closed} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Most viewed</h3>
          {bar(
            a.mostViewed.map((x) => ({ label: x.title, count: x.views })),
            'analytics-most-viewed',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Most “not helpful”</h3>
          {bar(
            a.negative.map((x) => ({ label: x.title, count: x.no })),
            'analytics-negative',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Searches</h3>
          {bar(
            a.searches.map((x) => ({ label: x.term, count: x.count })),
            'analytics-searches',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Searches with no results</h3>
          {bar(
            a.noResultSearches.map((x) => ({ label: x.term, count: x.count })),
            'analytics-no-results',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by category</h3>
          {bar(
            a.byCategory.map((x) => ({ label: x.label, count: x.count })),
            'analytics-by-category',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by status</h3>
          {bar(
            HELP_QUERY_STATUSES.map((s) => ({ label: HELP_QUERY_STATUS_LABEL[s], count: a.queries.byStatus[s] ?? 0 })),
            'analytics-by-status',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by level</h3>
          {bar(
            a.byLevel.map((x) => ({ label: x.label, count: x.count })),
            'analytics-by-level',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by company</h3>
          {bar(
            a.byCompany.map((x) => ({ label: x.name, count: x.count })),
            'analytics-by-company',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by module</h3>
          {bar(
            a.byModule.map((x) => ({ label: MODULES.find((m) => m.key === x.feature)?.label ?? x.feature, count: x.count })),
            'analytics-by-module',
          )}
        </Card>
        <Card className="grid gap-2 p-4">
          <h3 className="text-sm font-semibold">Questions by type</h3>
          {bar(
            a.byType.map((x) => ({ label: x.label, count: x.count })),
            'analytics-by-type',
          )}
        </Card>
      </div>
      <p className="text-[11px] text-fg-subtle">Counted from SampCrew's records for the range and filters above. Nothing is estimated.</p>
    </div>
  );
}
