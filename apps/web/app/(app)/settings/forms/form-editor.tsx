'use client';
import {
  builtInFieldType, extraSettings, hasFieldSettings, resolveFieldSettings, settingsInputOf, settingsProblem, type FieldType, type ResolvedFieldSettings,
  EXTRA_FIELD_TYPE_LABEL, EXTRA_FIELD_TYPES, extraKeyFor, FORM_LEVEL_LABEL,
  type ExtraField, type ExtraFieldType, type FormFieldRule, type FormView, type ResolvedFormField,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, cn, Dialog, Field, FormFieldRules, Input, type ManagedFieldRule, Select, Switch, Textarea } from '@crew/ui';
import { ArrowDown, ArrowUp, CheckCircle2, Eye, EyeOff, Info, Loader2, Lock, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FormExtraInputs } from '@/components/form-extras';
import { saveFormAction } from './actions';
import { PermissionTicks, SettingsEditor, TypeBadge } from './field-settings-editor';

/** One built-in field as the editor holds it. */
interface Row {
  key: string;
  builtInLabel: string;
  section: string;
  core: string | null;
  fallback: string | null;
  builtInPlaceholder: string | null;
  /** The type the field has as built (issue #167). */
  builtInType: FieldType;
  rule: FormFieldRule;
}

const ruleOf = (f: ResolvedFormField, order: number): FormFieldRule => ({
  visible: f.visible, required: f.required, deleted: f.deleted, label: f.label === f.builtInLabel ? null : f.label, hint: f.hint, info: f.info, placeholder: f.placeholder, order,
  ...(f.settings ? settingsInputOf(f.settings, builtInFieldType(f.key)) : {}),
});

/** A row's settings with every default filled in (issues #167, #173 item 6). */
const settingsOfRow = (r: Row): ResolvedFieldSettings => resolveFieldSettings(r.key, r.rule, r.builtInType);
/** The rule with new settings, storing only what differs from the defaults. */
const withSettings = (r: Row, s: ResolvedFieldSettings): Partial<FormFieldRule> => {
  const input = settingsInputOf(s, r.builtInType);
  return { type: input.type, options: input.options, defaultValue: input.defaultValue ?? null, validation: input.validation, rules: input.rules, permissions: input.permissions };
};

type Status = 'idle' | 'saving' | 'saved' | 'error';

/**
 * One form, fully in the hands of whoever manages forms (1 December 2026): every field can be renamed, shown or
 * hidden, made required or optional, given its own help line, placeholder and "i" text, moved up or down, deleted and
 * brought back. Fields can be added. Every change saves straight away, and the form shows it at once everywhere.
 * The few fields SampCrew cannot do without say why, instead of silently refusing.
 */
export function FormEditor({ view }: { view: FormView }) {
  const router = useRouter();
  const edit = view.canChange;
  const isAddEmployee = view.form.key === 'add_employee';
  const hasExtras = !view.form.entity;
  const [rows, setRows] = useState<Row[]>(() => view.resolved.map((f, i) => ({
    key: f.key, builtInLabel: f.builtInLabel, section: f.section, core: f.core, fallback: f.fallback, builtInPlaceholder: f.builtInPlaceholder, builtInType: builtInFieldType(f.key), rule: ruleOf(f, i),
  })));
  const [extras, setExtras] = useState<ExtraField[]>(view.extras);
  const [domains, setDomains] = useState((view.workEmailDomains ?? []).join(', '));
  const [enforce, setEnforce] = useState(view.enforceWorkEmailDomain ?? false);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<{ kind: 'row'; key: string } | { kind: 'extra'; key: string | null } | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'row' | 'extra'; key: string; label: string } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Saves the whole form as it is now (changes are queued, so the last one always wins). */
  const persist = useCallback((nextRows: Row[], nextExtras: ExtraField[], extra?: { domains: string; enforce: boolean }) => {
    setStatus('saving');
    setError(null);
    const fields: Record<string, FormFieldRule> = {};
    nextRows.forEach((r, i) => { if (!r.core || r.rule.label || r.rule.hint || r.rule.info || r.rule.placeholder || r.rule.order !== i || hasFieldSettings(r.rule)) fields[r.key] = { ...r.rule, order: i, ...(r.core ? { visible: true, required: true, deleted: false } : {}) }; });
    const d = extra ?? { domains, enforce };
    const body: Record<string, unknown> = isAddEmployee
      ? { workEmailDomains: d.domains.split(/[\s,;]+/).map((x) => x.trim().toLowerCase().replace(/^@/, '')).filter(Boolean), enforceWorkEmailDomain: d.enforce, fields }
      : { fields, extras: hasExtras ? nextExtras : [] };
    queue.current = queue.current.then(async () => {
      const r = await saveFormAction(view.form.key, body);
      if (r.ok) { setStatus('saved'); router.refresh(); } else { setStatus('error'); setError(r.message); }
    });
  }, [domains, enforce, hasExtras, isAddEmployee, router, view.form.key]);

  const changeRows = (next: Row[]) => { setRows(next); persist(next, extras); };
  const changeExtras = (next: ExtraField[]) => { setExtras(next); persist(rows, next); };
  const patch = (key: string, p: Partial<FormFieldRule>) => changeRows(rows.map((r) => (r.key === key ? { ...r, rule: { ...r.rule, ...p } } : r)));
  const patchExtra = (key: string, p: Partial<ExtraField>) => changeExtras(extras.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const live = rows.filter((r) => !r.rule.deleted);
  const deleted = rows.filter((r) => r.rule.deleted);
  const liveExtras = extras.filter((x) => !x.deleted);
  const deletedExtras = extras.filter((x) => x.deleted);
  const move = (key: string, d: -1 | 1) => {
    const order = live.map((r) => r.key);
    const i = order.indexOf(key);
    if (i + d < 0 || i + d >= order.length) return;
    [order[i], order[i + d]] = [order[i + d]!, order[i]!];
    changeRows([...order.map((k) => rows.find((r) => r.key === k)!), ...deleted]);
  };
  const moveExtra = (key: string, d: -1 | 1) => {
    const order = liveExtras.map((x) => x.key);
    const i = order.indexOf(key);
    if (i + d < 0 || i + d >= order.length) return;
    [order[i], order[i + d]] = [order[i + d]!, order[i]!];
    changeExtras([...order.map((k) => extras.find((x) => x.key === k)!), ...deletedExtras]);
  };

  const shown = live.filter((r) => r.rule.visible).length + liveExtras.filter((x) => x.visible).length;
  const required = live.filter((r) => r.rule.visible && r.rule.required).length + liveExtras.filter((x) => x.visible && x.required).length;
  const hidden = live.filter((r) => !r.rule.visible).length + liveExtras.filter((x) => !x.visible).length;
  const removed = deleted.length + deletedExtras.length;

  return (
    <div className="grid min-w-0 gap-5" data-testid="form-rules">
      <FormHero view={view} stats={{ shown, required, hidden, removed }} status={status} onPreview={() => setPreview(true)} />
      {error && <Alert tone="danger" title="Not saved">{error}</Alert>}
      {!edit && <Alert tone="info">Only the Super Workspace, or an HR Workspace it handed Form management to, changes forms. This is how the form is set up today.</Alert>}

      {isAddEmployee && (
        <Card>
          <CardHeader title="Work email domain" description="The first domain is shown as the example on Add Employee (name@yourdomain). Turn on the check to refuse work emails outside these domains." />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label="Company domains" hint="Separate several with commas, such as acme.com, acme.in">{(p) => <Input {...p} disabled={!edit} placeholder="yourcompany.com" value={domains} onChange={(e) => setDomains(e.target.value)} data-testid="employee-form-domains" />}</Field>
            {edit && <Button variant="secondary" onClick={() => persist(rows, extras, { domains, enforce })} data-testid="employee-form-domains-save">Save domains</Button>}
            <Checkbox className="sm:col-span-2" label="Only allow these domains" description="Add Employee and imports refuse a work email on any other domain." checked={enforce} disabled={!edit} onChange={(e) => { setEnforce(e.target.checked); persist(rows, extras, { domains, enforce: e.target.checked }); }} />
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Fields on this form"
          description={live.length
            ? 'Tick Required for the fields people must fill in. Switch Shown off to take a field off the form for now, or delete it. Rename a field by typing its new name. Use the arrows to change the order.'
            : 'This form has no fields of its own besides the record itself. Add the fields it should ask for below.'}
        />
        {live.length > 0 && (
          <ol className="grid gap-2 px-3 pb-4 sm:px-5" aria-label={`${view.form.label} fields`}>
            {live.map((r, i) => (
              <FieldRow
                key={r.key}
                row={r}
                index={i}
                count={live.length}
                edit={edit}
                onPatch={(p) => patch(r.key, p)}
                onMove={(d) => move(r.key, d)}
                onDetails={() => setDetails({ kind: 'row', key: r.key })}
                onDelete={() => setConfirmDelete({ kind: 'row', key: r.key, label: r.rule.label || r.builtInLabel })}
              />
            ))}
          </ol>
        )}
      </Card>

      {hasExtras && (
        <Card data-testid="form-extras-card">
          <CardHeader
            title="Added fields"
            description="Fields your company added to this form. They show after the form's own fields, and their answers are kept with each record."
            action={edit ? <Button size="sm" onClick={() => setDetails({ kind: 'extra', key: null })} data-testid="form-add-extra"><Plus className="size-4" aria-hidden /> Add field</Button> : undefined}
          />
          {liveExtras.length ? (
            <ol className="grid gap-2 px-3 pb-4 sm:px-5" aria-label={`${view.form.label} added fields`}>
              {liveExtras.map((x, i) => (
                <ExtraRow
                  key={x.key}
                  field={x}
                  index={i}
                  count={liveExtras.length}
                  edit={edit}
                  onPatch={(p) => patchExtra(x.key, p)}
                  onMove={(d) => moveExtra(x.key, d)}
                  onDetails={() => setDetails({ kind: 'extra', key: x.key })}
                  onDelete={() => setConfirmDelete({ kind: 'extra', key: x.key, label: x.label })}
                />
              ))}
            </ol>
          ) : (
            <div className="mx-5 mb-5 rounded-lg border border-dashed border-border px-4 py-6 text-center text-[0.8125rem] text-fg-muted">
              No added fields yet.{edit ? ' Use Add field for anything else this form should ask, such as a project code or a client name.' : ''}
            </div>
          )}
        </Card>
      )}

      {removed > 0 && (
        <Card data-testid="form-deleted">
          <CardHeader title={`Deleted fields (${removed})`} description="Off this form everywhere. Answers already saved are kept. Bring a field back any time." />
          <ul className="grid gap-2 px-3 pb-4 sm:px-5">
            {deleted.map((r) => (
              <DeletedRow key={r.key} label={r.rule.label || r.builtInLabel} sub={r.section} edit={edit} onRestore={() => changeRows([...live, { ...r, rule: { ...r.rule, deleted: false, visible: true } }, ...deleted.filter((x) => x.key !== r.key)])} />
            ))}
            {deletedExtras.map((x) => (
              <DeletedRow key={x.key} label={x.label} sub={`Added field · ${EXTRA_FIELD_TYPE_LABEL[x.type]}`} edit={edit} onRestore={() => changeExtras([...liveExtras, { ...x, deleted: false, visible: true }, ...deletedExtras.filter((y) => y.key !== x.key)])} />
            ))}
          </ul>
        </Card>
      )}

      {details?.kind === 'row' && (() => {
        const r = rows.find((x) => x.key === details.key)!;
        return <RowDetailsDialog row={r} edit={edit} onClose={() => setDetails(null)} onSave={(p) => { patch(r.key, p); setDetails(null); }} />;
      })()}
      {details?.kind === 'extra' && (
        <ExtraDialog
          field={details.key ? extras.find((x) => x.key === details.key) ?? null : null}
          taken={[...rows.map((r) => r.key), ...extras.map((x) => x.key)]}
          edit={edit}
          onClose={() => setDetails(null)}
          onSave={(f) => { changeExtras(details.key ? extras.map((x) => (x.key === details.key ? f : x)) : [...liveExtras, f, ...deletedExtras]); setDetails(null); }}
        />
      )}
      {confirmDelete && (
        <Dialog
          open
          size="sm"
          onClose={() => setConfirmDelete(null)}
          title={`Delete ${confirmDelete.label}?`}
          description="It comes off this form for everyone straight away. Answers already saved are kept, and you can bring the field back from Deleted fields."
          footer={<>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>Keep it</Button>
            <Button variant="danger" data-testid="form-delete-confirm" onClick={() => {
              const c = confirmDelete;
              setConfirmDelete(null);
              if (c.kind === 'row') changeRows([...live.filter((r) => r.key !== c.key), ...deleted, { ...rows.find((r) => r.key === c.key)!, rule: { ...rows.find((r) => r.key === c.key)!.rule, deleted: true, required: false } }]);
              else changeExtras([...liveExtras.filter((x) => x.key !== c.key), ...deletedExtras, { ...extras.find((x) => x.key === c.key)!, deleted: true, required: false }]);
            }}><Trash2 className="size-4" aria-hidden /> Delete field</Button>
          </>}
        >
          <span />
        </Dialog>
      )}
      {preview && <PreviewDialog title={view.form.label} rows={live} extras={liveExtras.filter((x) => x.visible)} onClose={() => setPreview(false)} />}
    </div>
  );
}

/** The top of the editor: which form, who fills it in, its counts, the save status and the preview. */
function FormHero({ view, stats, status, onPreview }: { view: FormView; stats: { shown: number; required: number; hidden: number; removed: number }; status: Status; onPreview: () => void }) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-accent/30 bg-gradient-to-br from-accent-subtle via-surface to-surface px-5 py-5 shadow-card sm:px-6" data-testid="form-current">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="text-[0.6875rem] font-semibold uppercase tracking-wider text-accent">You are setting up</div>
          <h2 className="mt-1 text-xl font-semibold text-fg">{/form\b/i.test(view.form.label) ? view.form.label : `${view.form.label} form`}</h2>
          <p className="mt-1 max-w-2xl text-[0.8125rem] text-fg-muted">{view.form.where}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {view.form.levels.map((l) => <Badge key={l} tone="accent">{FORM_LEVEL_LABEL[l]}</Badge>)}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SaveStatus status={status} updatedAt={view.updatedAt} updatedBy={view.updatedBy} />
          <Button variant="secondary" size="sm" onClick={onPreview} data-testid="form-preview"><Eye className="size-4" aria-hidden /> Preview form</Button>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['On the form', stats.shown], ['Required', stats.required], ['Hidden', stats.hidden], ['Deleted', stats.removed]].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border bg-surface/80 px-3 py-2">
            <dt className="text-[0.6875rem] text-fg-muted">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums text-fg" data-testid={`form-stat-${String(k).toLowerCase().replace(/\s+/g, '-')}`}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SaveStatus({ status, updatedAt, updatedBy }: { status: Status; updatedAt: string | null; updatedBy: string | null }) {
  if (status === 'saving') return <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted" data-testid="form-save-status"><Loader2 className="size-3.5 animate-spin" aria-hidden /> Saving…</span>;
  if (status === 'saved') return <span className="inline-flex items-center gap-1.5 text-xs text-success" data-testid="form-save-status"><CheckCircle2 className="size-3.5" aria-hidden /> All changes saved</span>;
  if (status === 'error') return <span className="text-xs text-danger" data-testid="form-save-status">Not saved</span>;
  return updatedAt
    ? <span className="text-xs text-fg-subtle" suppressHydrationWarning data-testid="form-save-status">Last changed {new Date(updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{updatedBy ? ` by ${updatedBy}` : ''}</span>
    : <span className="text-xs text-fg-subtle" data-testid="form-save-status">Changes save as you make them</span>;
}

/** Up and down arrows. */
function Mover({ label, index, count, edit, onMove }: { label: string; index: number; count: number; edit: boolean; onMove: (d: -1 | 1) => void }) {
  if (!edit) return <span className="w-7 shrink-0 text-center text-xs tabular-nums text-fg-subtle">{index + 1}</span>;
  return (
    <div className="flex shrink-0 flex-col">
      <button type="button" className="rounded p-0.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="size-3.5" aria-hidden /></button>
      <button type="button" className="rounded p-0.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown className="size-3.5" aria-hidden /></button>
    </div>
  );
}

/** The name, typed straight into the row; saved when you leave the box or press Enter. */
function NameInput({ value, fallback, label, edit, onSave }: { value: string; fallback: string; label: string; edit: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { if (v.trim() !== value.trim()) onSave(v.trim()); };
  return (
    <Input
      aria-label={`Label for ${label}`}
      className="h-8 w-full min-w-0 font-medium"
      maxLength={60}
      disabled={!edit}
      placeholder={fallback}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } }}
    />
  );
}

/** The Required tick, Shown switch, "i" and Delete of one field. Wraps under the name on narrow screens. */
function RowControls({ label, required, visible, core, edit, hasInfo, onRequired, onVisible, onDetails, onDelete, perms }: {
  label: string; required: boolean; visible: boolean; core: boolean; edit: boolean; hasInfo: boolean;
  onRequired: (v: boolean) => void; onVisible: (v: boolean) => void; onDetails: () => void; onDelete: () => void;
  /** Employee / HR view and edit ticks (issue #173 item 6), next to Required and Shown. */
  perms?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className={cn('inline-flex items-center gap-2 text-[0.8125rem]', (!edit || core || !visible) && 'opacity-60')}>
        <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" aria-label={`Required: ${label}`} checked={required} disabled={!edit || core || !visible} onChange={(e) => onRequired(e.target.checked)} />
        Required
      </label>
      <span className={cn('inline-flex items-center gap-2 text-[0.8125rem]', (!edit || core) && 'opacity-60')}>
        <Switch checked={visible} onChange={onVisible} label={`Show ${label}`} disabled={!edit || core} />
        {visible ? 'Shown' : 'Hidden'}
      </span>
      {perms}
      <div className="ml-auto flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={onDetails} title="Name, help line, placeholder and the text of the i button">
          {hasInfo ? <Info className="size-4 text-accent" aria-hidden /> : <Pencil className="size-3.5" aria-hidden />}
          <span className="hidden sm:inline">{hasInfo ? 'i text set' : 'Details'}</span><span className="sr-only"> for {label}</span>
        </Button>
        {core
          ? <span className="inline-flex size-8 items-center justify-center text-fg-subtle" title="SampCrew needs this field, so it cannot be deleted" role="img" aria-label={`${label} cannot be deleted`}><Lock className="size-3.5" aria-hidden /></span>
          : edit && <Button size="sm" variant="ghost" className="text-danger hover:text-danger" onClick={onDelete} aria-label={`Delete ${label}`}><Trash2 className="size-3.5" aria-hidden /></Button>}
      </div>
    </div>
  );
}

function FieldRow({ row, index, count, edit, onPatch, onMove, onDetails, onDelete }: {
  row: Row; index: number; count: number; edit: boolean; onPatch: (p: Partial<FormFieldRule>) => void; onMove: (d: -1 | 1) => void; onDetails: () => void; onDelete: () => void;
}) {
  const label = row.rule.label || row.builtInLabel;
  return (
    <li className={cn('flex gap-3 rounded-xl border bg-surface px-3 py-3 transition-colors', row.rule.visible ? 'border-border' : 'border-dashed border-border bg-bg-subtle/60')} data-testid={`form-field-${row.key}`}>
      <Mover label={label} index={index} count={count} edit={edit} onMove={onMove} />
      <div className="grid min-w-0 flex-1 gap-2 lg:grid-cols-[minmax(12rem,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <NameInput value={row.rule.label ?? ''} fallback={row.builtInLabel} label={row.builtInLabel} edit={edit} onSave={(v) => onPatch({ label: v && v !== row.builtInLabel ? v : null })} />
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
            <TypeBadge type={settingsOfRow(row).type} />
            <span>{row.section}</span>
            {row.rule.label && <span>· SampCrew name: {row.builtInLabel}</span>}
            {!row.rule.visible && <span className="inline-flex items-center gap-1 text-warning"><EyeOff className="size-3" aria-hidden /> Hidden from the form</span>}
            {!row.core && row.fallback && <span>· Left empty: {row.fallback.toLowerCase()}</span>}
          </div>
          {row.core && (
            <p className="mt-1.5 flex items-start gap-1.5 rounded-md bg-info-subtle px-2 py-1.5 text-xs text-info" data-testid={`form-core-${row.key}`}>
              <Lock className="mt-0.5 size-3 shrink-0" aria-hidden /><span><span className="font-medium">Needed by SampCrew.</span> {row.core} You can still rename it, move it and write its help.</span>
            </p>
          )}
        </div>
        <RowControls
          label={row.builtInLabel}
          required={row.rule.required}
          visible={row.rule.visible}
          core={!!row.core}
          edit={edit}
          hasInfo={!!row.rule.info}
          onRequired={(v) => onPatch({ required: v })}
          onVisible={(v) => onPatch({ visible: v, required: v ? row.rule.required : false })}
          onDetails={onDetails}
          onDelete={onDelete}
          perms={<PermissionTicks label={row.builtInLabel} value={settingsOfRow(row).permissions} edit={edit} locked={!!row.core} onChange={(p) => onPatch(withSettings(row, { ...settingsOfRow(row), permissions: p }))} />}
        />
      </div>
    </li>
  );
}

function ExtraRow({ field, index, count, edit, onPatch, onMove, onDetails, onDelete }: {
  field: ExtraField; index: number; count: number; edit: boolean; onPatch: (p: Partial<ExtraField>) => void; onMove: (d: -1 | 1) => void; onDetails: () => void; onDelete: () => void;
}) {
  return (
    <li className={cn('flex gap-3 rounded-xl border bg-surface px-3 py-3', field.visible ? 'border-border' : 'border-dashed border-border bg-bg-subtle/60')} data-testid={`form-extra-${field.key}`}>
      <Mover label={field.label} index={index} count={count} edit={edit} onMove={onMove} />
      <div className="grid min-w-0 flex-1 gap-2 lg:grid-cols-[minmax(12rem,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <NameInput value={field.label} fallback={field.label} label={field.label} edit={edit} onSave={(v) => v && onPatch({ label: v })} />
          <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-fg-subtle">
            <span>Added field · {EXTRA_FIELD_TYPE_LABEL[field.type]}</span>
            {field.options.length > 0 && <span className="truncate">· {field.options.join(', ')}</span>}
            {!field.visible && <span className="inline-flex items-center gap-1 text-warning"><EyeOff className="size-3" aria-hidden /> Hidden from the form</span>}
          </div>
        </div>
        <RowControls
          label={field.label}
          required={field.required}
          visible={field.visible}
          core={false}
          edit={edit}
          hasInfo={!!field.info}
          onRequired={(v) => onPatch({ required: v })}
          onVisible={(v) => onPatch({ visible: v, required: v ? field.required : false })}
          onDetails={onDetails}
          onDelete={onDelete}
          perms={<PermissionTicks label={field.label} value={extraSettings(field).permissions} edit={edit} locked={false} onChange={(p) => onPatch({ permissions: p })} />}
        />
      </div>
    </li>
  );
}

function DeletedRow({ label, sub, edit, onRestore }: { label: string; sub: string; edit: boolean; onRestore: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border px-4 py-2.5" data-testid="form-deleted-row">
      <div className="min-w-0">
        <div className="text-sm font-medium text-fg-muted line-through decoration-fg-subtle/60">{label}</div>
        <div className="text-xs text-fg-subtle">{sub}</div>
      </div>
      {edit && <Button size="sm" variant="secondary" onClick={onRestore} aria-label={`Bring back ${label}`}><RotateCcw className="size-3.5" aria-hidden /> Bring back</Button>}
    </li>
  );
}

/** How the field looks on the form with the text being typed, including its "i" bubble. */
function FieldSample({ rule, label, settings }: { rule: ManagedFieldRule; label: string; settings?: ResolvedFieldSettings }) {
  return (
    <div className="rounded-lg border border-border bg-bg-subtle/50 p-3">
      <div className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-fg-subtle">How it looks</div>
      <FormFieldRules rules={{ sample: { ...rule, visible: true } }}>
        <Field label={label} fieldKey="sample">{(p) => {
          // The type, default and placeholder as people will see them (issue #173 item 6).
          if (!settings) return <Input {...p} readOnly tabIndex={-1} />;
          const value = settings.defaultValue ?? '';
          if (settings.type === 'textarea') return <Textarea {...p} rows={settings.options.rows ?? 3} readOnly tabIndex={-1} value={value} />;
          if (settings.type === 'dropdown') return <Select {...p} tabIndex={-1} value={value} onChange={() => undefined} multiple={settings.options.multiple}><option value="">Choose…</option>{settings.options.choices.map((c) => <option key={c} value={c}>{c}</option>)}</Select>;
          if (settings.type === 'checkbox') return <Checkbox label={rule.placeholder || label} checked={['true', 'yes', '1', 'on'].includes(value.toLowerCase())} readOnly tabIndex={-1} />;
          const type = settings.type === 'number' ? 'number' : settings.type === 'date' ? 'date' : settings.type === 'email' ? 'email' : settings.type === 'phone' ? 'tel' : 'text';
          return <Input {...p} type={type} readOnly tabIndex={-1} value={value} />;
        }}</Field>
      </FormFieldRules>
    </div>
  );
}

function RowDetailsDialog({ row, edit, onClose, onSave }: { row: Row; edit: boolean; onClose: () => void; onSave: (p: Partial<FormFieldRule>) => void }) {
  const [label, setLabel] = useState(row.rule.label ?? '');
  const [hint, setHint] = useState(row.rule.hint ?? '');
  const [placeholder, setPlaceholder] = useState(row.rule.placeholder ?? '');
  const [info, setInfo] = useState(row.rule.info ?? '');
  const [settings, setSettings] = useState<ResolvedFieldSettings>(() => settingsOfRow(row));
  const sample: ManagedFieldRule = { label: label.trim() || null, visible: true, required: row.rule.required, hint: hint.trim() || null, placeholder: placeholder.trim() || row.builtInPlaceholder, info: info.trim() || null };
  const problem = settingsProblem(row.key, settingsInputOf(settings, row.builtInType), label.trim() || row.builtInLabel, { locked: !!row.core, builtInType: row.builtInType });
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={`${row.rule.label || row.builtInLabel}: details`}
      description="Everything people see for this field. Leave a box empty to keep SampCrew's own."
      footer={<>
        <Button variant="ghost" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</Button>
        {edit && <Button data-testid="form-details-save" disabled={!!problem} title={problem ?? undefined} onClick={() => onSave({ label: label.trim() && label.trim() !== row.builtInLabel ? label.trim() : null, hint: hint.trim() || null, placeholder: placeholder.trim() || null, info: info.trim() || null, ...withSettings(row, settings) })}>Save field</Button>}
      </>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name on the form" hint={`SampCrew's name: ${row.builtInLabel}`}>{(p) => <Input {...p} maxLength={60} disabled={!edit} placeholder={row.builtInLabel} value={label} onChange={(e) => setLabel(e.target.value)} aria-label={`Name of ${row.builtInLabel}`} />}</Field>
        <Field label="Placeholder" hint="Example text inside the empty field">{(p) => <Input {...p} maxLength={80} disabled={!edit} placeholder={row.builtInPlaceholder ?? 'For example: …'} value={placeholder} onChange={(e) => setPlaceholder(e.target.value)} aria-label={`Placeholder for ${row.builtInLabel}`} />}</Field>
        <Field label="Help line" hint="A short line under the field" className="sm:col-span-2">{(p) => <Input {...p} maxLength={200} disabled={!edit} value={hint} onChange={(e) => setHint(e.target.value)} aria-label={`Help line for ${row.builtInLabel}`} />}</Field>
        <Field label="Text of the “i” button" hint={`${info.length}/500. What the field is for and how to fill it in. Empty: SampCrew's own help.`} className="sm:col-span-2">
          {(p) => <Textarea {...p} rows={3} maxLength={500} disabled={!edit} value={info} onChange={(e) => setInfo(e.target.value)} aria-label={`i text for ${row.builtInLabel}`} data-testid="form-info-text" />}
        </Field>
        <SettingsEditor id={row.key} label={label.trim() || row.builtInLabel} value={settings} builtInType={row.builtInType} locked={!!row.core} edit={edit} onChange={setSettings} />
        {problem && <Alert tone="danger" className="sm:col-span-2" data-testid="field-settings-problem">{problem}</Alert>}
        <div className="sm:col-span-2"><FieldSample rule={sample} label={row.builtInLabel} settings={settings} /></div>
      </div>
    </Dialog>
  );
}

function ExtraDialog({ field, taken, edit, onClose, onSave }: { field: ExtraField | null; taken: string[]; edit: boolean; onClose: () => void; onSave: (f: ExtraField) => void }) {
  const [label, setLabel] = useState(field?.label ?? '');
  const [type, setType] = useState<ExtraFieldType>(field?.type ?? 'short_text');
  const [options, setOptions] = useState((field?.options ?? []).join('\n'));
  const [required, setRequired] = useState(field?.required ?? false);
  const [hint, setHint] = useState(field?.hint ?? '');
  const [placeholder, setPlaceholder] = useState(field?.placeholder ?? '');
  const [info, setInfo] = useState(field?.info ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const opts = useMemo(() => options.split(/\n|,/).map((o) => o.trim()).filter(Boolean), [options]);
  const [settings, setSettings] = useState<ResolvedFieldSettings>(() => extraSettings(field ?? { key: 'x_new', label: '', type: 'short_text', options: [], required: false, visible: true, deleted: false, hint: null, info: null, placeholder: null }));
  const save = () => {
    if (!label.trim()) return setProblem('Give the field a name');
    if (type === 'dropdown' && !opts.length) return setProblem('Add at least one choice');
    if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return setProblem('Each choice once');
    const input = settingsInputOf(settings, settings.type);
    const extraBits = { defaultValue: input.defaultValue ?? null, validation: input.validation, rules: input.rules, permissions: input.permissions };
    const bad = settingsProblem(field?.key ?? 'x_new', { ...extraBits, type: settings.type, options: type === 'dropdown' ? { choices: opts } : undefined }, label.trim());
    if (bad) return setProblem(bad);
    onSave({
      ...extraBits,
      key: field?.key ?? extraKeyFor(label, taken), label: label.trim(), type, options: type === 'dropdown' ? opts : [], required, visible: field?.visible ?? true, deleted: false,
      hint: hint.trim() || null, info: info.trim() || null, placeholder: placeholder.trim() || null,
    });
  };
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={field ? `${field.label}: details` : 'Add a field'}
      description={field ? 'Change the field. Answers already given are kept.' : 'It shows on the form straight away, after the form’s own fields.'}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</Button>
        {edit && <Button onClick={save} data-testid="form-extra-save">{field ? 'Save field' : 'Add field'}</Button>}
      </>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {problem && <Alert tone="danger" className="sm:col-span-2">{problem}</Alert>}
        <Field label="Field name" required>{(p) => <Input {...p} maxLength={60} disabled={!edit} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Project code" data-testid="form-extra-label" />}</Field>
        <Field label="Kind of answer">{(p) => <Select {...p} disabled={!edit || !!field} value={type} onChange={(e) => setType(e.target.value as ExtraFieldType)} data-testid="form-extra-type">{EXTRA_FIELD_TYPES.map((t) => <option key={t} value={t}>{EXTRA_FIELD_TYPE_LABEL[t]}</option>)}</Select>}</Field>
        {type === 'dropdown' && <Field label="Choices" hint="One per line" className="sm:col-span-2">{(p) => <Textarea {...p} rows={3} disabled={!edit} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={'Option one\nOption two'} data-testid="form-extra-options" />}</Field>}
        <Field label="Help line" hint="A short line under the field">{(p) => <Input {...p} maxLength={200} disabled={!edit} value={hint} onChange={(e) => setHint(e.target.value)} />}</Field>
        <Field label="Placeholder" hint="Example text inside the empty field">{(p) => <Input {...p} maxLength={80} disabled={!edit} value={placeholder} onChange={(e) => setPlaceholder(e.target.value)} />}</Field>
        <Field label="Text of the “i” button" hint={`${info.length}/500`} className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} maxLength={500} disabled={!edit} value={info} onChange={(e) => setInfo(e.target.value)} data-testid="form-extra-info" />}</Field>
        <Checkbox className="sm:col-span-2" label="Required" description="People cannot send the form without it." checked={required} disabled={!edit} onChange={(e) => setRequired(e.target.checked)} data-testid="form-extra-required" />
        <SettingsEditor id={field?.key ?? extraKeyFor(label || 'field', taken)} label={label.trim() || 'New field'} value={{ ...settings, type: EXTRA_TYPE[type], options: { ...settings.options, choices: type === 'dropdown' ? opts : [] } }} builtInType={EXTRA_TYPE[type]} locked={false} edit={edit} typeFixed onChange={setSettings} />
        <div className="sm:col-span-2"><FieldSample rule={{ visible: true, required, hint: hint.trim() || null, placeholder: placeholder.trim() || null, info: info.trim() || null }} label={label.trim() || 'New field'} settings={{ ...settings, type: EXTRA_TYPE[type], options: { ...settings.options, choices: type === 'dropdown' ? opts : [] } }} /></div>
      </div>
    </Dialog>
  );
}

/** An added field's kind of answer as a field type. */
const EXTRA_TYPE: Record<ExtraFieldType, FieldType> = { short_text: 'text', long_text: 'textarea', number: 'number', date: 'date', dropdown: 'dropdown', yes_no: 'checkbox', email: 'email', phone: 'phone', url: 'text' };

/** The form as people will see it, with the rules as they are now. */
function PreviewDialog({ title, rows, extras, onClose }: { title: string; rows: Row[]; extras: ExtraField[]; onClose: () => void }) {
  const rules = Object.fromEntries(rows.map((r, i) => [r.key, { label: r.rule.label, visible: r.rule.visible, required: r.rule.required, hint: r.rule.hint, info: r.rule.info, placeholder: r.rule.placeholder ?? r.builtInPlaceholder, order: i, settings: settingsOfRow(r) }]));
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <Dialog open size="lg" onClose={onClose} title={`${title}: preview`} description="Exactly the fields people see, in this order. Nothing typed here is saved." footer={<Button onClick={onClose}>Close preview</Button>}>
      <div className="grid gap-4" data-testid="form-preview-body">
        <FormFieldRules rules={rules}>
          <div className="grid gap-4 sm:grid-cols-2">
            {rows.map((r) => <Field key={r.key} label={r.builtInLabel} fieldKey={r.key}>{(p) => <Input {...p} />}</Field>)}
          </div>
        </FormFieldRules>
        <FormExtraInputs extras={extras} values={values} onChange={setValues} />
        {!rows.some((r) => r.rule.visible) && !extras.length && <p className="text-[0.8125rem] text-fg-muted">Every field is hidden or deleted.</p>}
      </div>
    </Dialog>
  );
}
