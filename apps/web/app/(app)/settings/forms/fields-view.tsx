'use client';
import { checkFieldValue, HIRE_FIELD_SECTIONS, FIELD_OPTION_LISTS, MASTER_LIST_INFO, CUSTOM_FIELD_ENTITY_LABEL, CUSTOM_FIELD_TYPE_LABEL, CUSTOM_FIELD_TYPES, type CustomFieldType, OPTION_TYPES } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, cn, Dialog, EmptyState, Field, Input, Select, Switch, Textarea } from '@crew/ui';
import { ArrowDown, ArrowUp, Info, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { saveCustomInfoAction } from './actions';
import { archiveFieldAction, deleteFieldAction, reorderFieldsAction, saveFieldAction } from './field-actions';
import type { FieldHistory, FieldRow } from './types';

type RoleOpt = { key: string; name: string };

/** Where each kind of record shows its custom fields, so HR knows where a new field will appear. */
export const FIELD_PLACES: Record<string, string> = {
  employee: 'The Add Employee form (Additional details step), each employee’s profile (Employees > open a person > Additional details), and the person’s own My profile page, where they can fill in fields marked for employees.',
  asset: 'Each asset’s page (Assets > open an asset > Additional details).',
  bgv_case: 'Each background verification case (Verification > open a case > Additional details).',
  candidate: 'Each candidate’s page (Recruitment > Candidates > open a candidate > Additional details).',
  leave_request: 'The Apply for leave form, and each leave request on the Leave page (My requests > Details), for the employee and for HR.',
  client: 'Each client on Staffing bids.',
};
const ACTION_LABEL: Record<string, string> = {
  'custom_field.created': 'Field added', 'custom_field.updated': 'Field changed', 'custom_field.archived': 'Field archived', 'custom_field.restored': 'Field restored',
  'custom_field.deleted': 'Field deleted', 'custom_field.reordered': 'Order changed',
};

/**
 * The fields added to a record type (custom fields), inside Form management: add, rename, show or hide, require,
 * reorder, archive (delete) and bring back, with the text of each field's "i" button. Those who do not manage forms
 * see them read-only.
 */
export function FieldsView({ fields, roles, history, entity, formKey, readOnly = false }: { fields: FieldRow[]; roles: RoleOpt[]; history: FieldHistory[]; entity: string; formKey: string; readOnly?: boolean }) {
  const [editing, setEditing] = useState<FieldRow | 'new' | null>(null);
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const mine = fields.filter((f) => f.entity === entity);
  const active = mine.filter((f) => !f.archivedAt);
  const archived = mine.filter((f) => f.archivedAt);
  // A refusal names what is wrong (the API's field messages), not only "Some fields need attention".
  const say = (r: { ok: boolean; message?: string; fieldErrors?: Record<string, string> }) => {
    const why = r.ok ? [] : [...new Set(Object.values(r.fieldErrors ?? {}))];
    setFlash({ tone: r.ok ? 'success' : 'danger', text: why.length ? `${r.message ?? 'This change was not saved'}: ${why.join('; ')}` : r.message ?? '' });
  };
  const move = (i: number, d: -1 | 1) => {
    const ids = active.map((f) => f.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    start(async () => say(await reorderFieldsAction(entity, ids)));
  };
  const name = (id: string | null) => fields.find((f) => f.id === id)?.label;
  const names = (keys: string[]) => keys.map((k) => roles.find((r) => r.key === k)?.name ?? k).join(', ');

  return (
    <div className="grid gap-5">
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <Card data-testid="field-places">
        <CardHeader
          title="Added fields"
          description={<>Fields your company added, such as Blood group or T-shirt size. They show on: {FIELD_PLACES[entity]}</>}
          action={readOnly ? undefined : <Button size="sm" onClick={() => setEditing('new')} data-testid="form-add-field"><Plus className="size-4" aria-hidden /> Add field</Button>}
        />
        {active.length ? (
          <ol className="grid gap-2 px-3 pb-4 sm:px-5" aria-label="Custom fields">
            {active.map((f, i) => (
              <li key={f.id} className={cn('flex gap-3 rounded-xl border bg-surface px-3 py-3', f.enabled ? 'border-border' : 'border-dashed border-border bg-bg-subtle/60')} data-testid={`custom-field-${f.key}`}>
                {readOnly ? <span className="w-7 shrink-0 text-center text-xs tabular-nums text-fg-subtle">{i + 1}</span> : (
                  <div className="flex shrink-0 flex-col">
                    <button type="button" className="rounded p-0.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${f.label} up`} disabled={i === 0 || pending} onClick={() => move(i, -1)}><ArrowUp className="size-3.5" aria-hidden /></button>
                    <button type="button" className="rounded p-0.5 text-fg-subtle hover:bg-bg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${f.label} down`} disabled={i === active.length - 1 || pending} onClick={() => move(i, 1)}><ArrowDown className="size-3.5" aria-hidden /></button>
                  </div>
                )}
                <div className="grid min-w-0 flex-1 gap-2 lg:grid-cols-[minmax(12rem,1fr)_auto] lg:items-center">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-fg">{f.label}</div>
                    <div className="mt-0.5 text-xs text-fg-subtle">
                      {CUSTOM_FIELD_TYPE_LABEL[f.type]}{f.section ? ` · ${f.section}` : ''}{f.options.length ? ` · ${f.options.filter((o) => !o.archived).map((o) => o.label).join(', ')}` : ''}
                    </div>
                    <div className="mt-0.5 text-xs text-fg-subtle">
                      {f.viewRoles.length ? `Seen by ${names(f.viewRoles)}` : 'Everyone with the record'}{f.editRoles.length ? ` · changed by ${names(f.editRoles)}` : ''}{f.employeeEditable ? ' · employee can fill in' : ''} · {f.valueCount ?? 0} in use
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className={cn('inline-flex items-center gap-2 text-[0.8125rem]', (readOnly || !f.enabled) && 'opacity-60')}>
                      <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" aria-label={`Require ${f.label}`} data-testid={`custom-require-${f.key}`} checked={f.required} disabled={readOnly || pending || !f.enabled} onChange={(e) => start(async () => say(await saveFieldAction(f.id, { required: e.target.checked })))} />
                      Required
                    </label>
                    <span className={cn('inline-flex items-center gap-2 text-[0.8125rem]', readOnly && 'opacity-60')}>
                      <Switch checked={f.enabled} label={`Show ${f.label}`} testId={`custom-show-${f.key}`} disabled={readOnly || pending} onChange={(v) => start(async () => say(await saveFieldAction(f.id, { enabled: v, ...(v ? {} : { required: false }) })))} />
                      {f.enabled ? 'Shown' : 'Hidden'}
                    </span>
                    {!readOnly && <div className="ml-auto flex items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(f)} aria-label={`Edit ${f.label}`}>{f.info ? <Info className="size-4 text-accent" aria-hidden /> : <Pencil className="size-3.5" aria-hidden />}<span className="hidden sm:inline">Edit</span></Button>
                      <Button data-delete-area="people" data-delete={`custom field ${f.label}`} size="sm" variant="ghost" className="text-danger hover:text-danger" loading={pending} aria-label={`Delete ${f.label}`} onClick={() => start(async () => say(await deleteFieldAction(f.id)))}><Trash2 className="size-3.5" aria-hidden /></Button>
                    </div>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : <CardBody><EmptyState title="No added fields yet" description={readOnly ? 'Nobody has added fields to this form.' : 'Add fields such as Blood group, T-shirt size or Laptop preference.'} /></CardBody>}
      </Card>

      {archived.length > 0 && (
        <Card data-testid="custom-fields-deleted">
          <CardHeader title={`Deleted added fields (${archived.length})`} description="Off every form. Their answers are kept and shown on records that have one. Bring a field back any time." />
          <ul className="grid gap-2 px-3 pb-4 sm:px-5">
            {archived.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border px-4 py-2.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-fg-muted line-through decoration-fg-subtle/60">{f.label}</div>
                  <div className="text-xs text-fg-subtle">{CUSTOM_FIELD_TYPE_LABEL[f.type]} · {f.valueCount === 1 ? '1 answer kept' : `${f.valueCount ?? 0} answers kept`}</div>
                </div>
                {!readOnly && <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => say(await archiveFieldAction(f.id, false)))} aria-label={`Bring back ${f.label}`}><RotateCcw className="size-3.5" aria-hidden /> Bring back</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!readOnly && history.length > 0 && (
        <details className="rounded-xl border border-border bg-surface px-5 py-3 shadow-card">
          <summary className="cursor-pointer text-sm font-medium text-fg">Change log of added fields</summary>
          <ol className="mt-3 grid gap-2">
            {history.slice(0, 50).map((h) => (
              <li key={h.id} className="text-[0.8125rem]"><span className="font-medium">{ACTION_LABEL[h.action] ?? h.action}</span>{name(h.fieldId) ? `: ${name(h.fieldId)}` : ''} <span className="text-xs text-fg-subtle">· {h.by ?? 'SampCrew'} · {new Date(h.at).toLocaleString('en-GB')}</span></li>
            ))}
          </ol>
        </details>
      )}
      {editing && <FieldDialog field={editing === 'new' ? null : editing} entity={entity} formKey={formKey} roles={roles} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); setFlash({ tone: 'success', text: m }); }} />}
    </div>
  );
}

function FieldDialog({ field, entity, formKey, roles, onClose, onSaved }: { field: FieldRow | null; entity: string; formKey: string; roles: RoleOpt[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [info, setInfo] = useState(field?.info ?? '');
  const [type, setTypeRaw] = useState<CustomFieldType>(field?.type ?? 'short_text');
  const [options, setOptions] = useState(field?.options ?? [{ value: '', label: '' }]);
  const [viewRoles, setViewRoles] = useState<string[]>(field?.viewRoles ?? []);
  const [editRoles, setEditRoles] = useState<string[]>(field?.editRoles ?? []);
  const [required, setRequired] = useState(field?.required ?? false);
  const [enabled, setEnabled] = useState(field?.enabled ?? true);
  const [employeeEditable, setEmployeeEditable] = useState(field?.employeeEditable ?? false);
  const [searchable, setSearchable] = useState(field?.searchable ?? false);
  const [importable, setImportable] = useState(field?.importable ?? true);
  const [showOnAdd, setShowOnAdd] = useState(field?.showOnAdd ?? true);
  const [masterList, setMasterList] = useState<string>(field?.config.masterList ?? '');
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const hasOptions = OPTION_TYPES.includes(type);
  const numeric = type === 'number' || type === 'currency' || type === 'decimal';
  const ownOptions = hasOptions && !masterList;
  // A new type starts with no old messages (an error from the previous type would otherwise stay on screen).
  const setType = (t: CustomFieldType) => { setTypeRaw(t); setFe({}); setError(null); };
  const toggle = (list: string[], set: (v: string[]) => void, k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  return (
    <Dialog open onClose={onClose} size="lg" title={field ? `Edit ${field.label}` : `Add a field to ${CUSTOM_FIELD_ENTITY_LABEL[entity as keyof typeof CUSTOM_FIELD_ENTITY_LABEL].toLowerCase()}`}
      description={field && field.valueCount ? `${field.valueCount} records have a value. Renaming or changing the type keeps every value.` : undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="field-form" loading={pending}>Save field</Button></>}>
      <form id="field-form" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const v = (k: string) => String(f.get(k) ?? '').trim();
        const num = (k: string) => (v(k) === '' ? undefined : Number(v(k)));
        const config = Object.fromEntries(Object.entries({ min: numeric ? num('min') : undefined, max: numeric ? num('max') : undefined, maxLength: type === 'short_text' || type === 'long_text' ? num('maxLength') : undefined, currency: type === 'currency' && v('currency') ? v('currency').toUpperCase() : undefined, decimals: type === 'decimal' ? num('decimals') : undefined, masterList: hasOptions && masterList ? masterList : undefined, placeholder: v('placeholder') || undefined }).filter(([, x]) => x !== undefined));
        const rawDefault = v('defaultValue');
        const body: Record<string, unknown> = {
          label: v('label'), type, helpText: v('helpText') || null, required, enabled, section: v('section') || null, viewRoles, editRoles, employeeEditable: entity === 'employee' && employeeEditable, searchable, importable, ...(entity === 'employee' ? { showOnAdd } : {}), config,
          options: ownOptions ? options.filter((o) => o.label.trim()).map((o) => ({ ...o, value: o.value || o.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') })) : [],
          ...(rawDefault ? { defaultValue: numeric ? Number(rawDefault) : type === 'checkbox' ? rawDefault === 'true' : rawDefault } : { defaultValue: null }),
          ...(field ? {} : { entity, ...(v('key') ? { key: v('key') } : {}) }),
        };
        setError(null);
        setFe({});
        // The same checks the API makes, so mistakes show at once and next to the right box.
        const local: Record<string, string> = {};
        if (!v('label')) local.label = 'Enter a label';
        const cfg = config as { min?: number; max?: number; maxLength?: number };
        if (cfg.min !== undefined && cfg.max !== undefined && cfg.min > cfg.max) local.max = 'Must be at least the smallest value';
        if (ownOptions && !options.some((o) => o.label.trim())) local.options = 'Add at least one option';
        if (rawDefault && type !== 'file') {
          const opts = hasOptions ? (body.options as { value: string; label: string }[]) : [];
          const c = checkFieldValue({ type, required: false, options: opts, config: cfg, label: v('label') || 'Default value' }, (body as { defaultValue: unknown }).defaultValue);
          if (!c.ok) local.defaultValue = c.error;
        }
        if (Object.keys(local).length) { setFe(local); setError('Some fields need attention'); return; }
        start(async () => {
          const r = await saveFieldAction(field?.id ?? null, body);
          // The "i" text is kept with the form: saved once the field exists.
          const savedKey = (r.ok ? (r.data as { key?: string } | undefined)?.key : undefined) ?? field?.key;
          if (r.ok && savedKey && info.trim() !== (field?.info ?? '')) {
            const i = await saveCustomInfoAction(formKey, savedKey, info.trim() || null);
            if (!i.ok) { setError(i.message); return; }
          }
          if (r.ok) {
            const mismatched = (r.data as { valuesNotMatchingType?: number } | undefined)?.valuesNotMatchingType;
            onSaved(mismatched ? `${r.message} ${mismatched} existing value${mismatched === 1 ? ' does' : 's do'} not fit the new type: they are kept and shown for correction.` : r.message ?? 'Saved.');
          } else { setError(r.message); setFe(r.fieldErrors ?? {}); }
        });
      }}>
        {error && <div className="sm:col-span-2"><Alert tone="danger">{error}</Alert></div>}
        <Field label="Label" required error={fe.label}>{(p) => <Input {...p} name="label" required maxLength={120} defaultValue={field?.label} placeholder="Blood group" />}</Field>
        <Field label="Field type" error={fe.type}>{(p) => <Select {...p} value={type} onChange={(e) => setType(e.target.value as CustomFieldType)}>{CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{CUSTOM_FIELD_TYPE_LABEL[t]}</option>)}</Select>}</Field>
        {!field && <Field label="Key" hint="Made from the label when empty. It never changes, so exports keep working." error={fe.key}>{(p) => <Input {...p} name="key" pattern="[a-z][a-z0-9_]{1,40}" placeholder="blood_group" />}</Field>}
        <Field label="Section" hint={entity === 'employee' ? 'Where it shows on Add Employee: Personal details, Employment, Department & reporting, Compensation, Documentation or Attendance & access' : 'Groups fields on the form'} error={fe.section}>{(p) => <><Input {...p} name="section" maxLength={80} defaultValue={field?.section ?? ''} list={entity === 'employee' ? 'hire-sections' : undefined} />{entity === 'employee' && <datalist id="hire-sections">{HIRE_FIELD_SECTIONS.map((x) => <option key={x} value={x} />)}</datalist>}</>}</Field>
        <Field label="Help text" error={fe.helpText}>{(p) => <Input {...p} name="helpText" maxLength={300} defaultValue={field?.helpText ?? ''} />}</Field>
        <Field label="Text of the “i” button" hint={`${info.length}/500. What the field is for and how to fill it in.`} className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} maxLength={500} value={info} onChange={(e) => setInfo(e.target.value)} data-testid="custom-field-info" />}</Field>
        <Field label="Placeholder" hint="Example text inside the empty field" error={fe['config.placeholder']}>{(p) => <Input {...p} name="placeholder" maxLength={120} defaultValue={field?.config.placeholder ?? ''} />}</Field>
        {hasOptions && (
          <Field label="Options from" hint="A Master data list keeps the options in one place for every field and import" className="sm:col-span-2">{(p) => (
            <Select {...p} value={masterList} onChange={(e) => setMasterList(e.target.value)}>
              <option value="">This field's own options</option>
              {FIELD_OPTION_LISTS.map((l) => <option key={l} value={l}>Master data: {MASTER_LIST_INFO[l].label}</option>)}
            </Select>
          )}</Field>
        )}
        {ownOptions && (
          <fieldset className="grid gap-2 sm:col-span-2">
            <legend className="mb-1 text-[0.8125rem] font-medium">Options</legend>
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input aria-label={`Option ${i + 1}`} value={o.label} disabled={o.archived} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                {o.value && field ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setOptions(options.map((x, j) => (j === i ? { ...x, archived: !x.archived } : x)))}>{o.archived ? 'Restore' : 'Archive'}</Button>
                ) : <Button type="button" size="sm" variant="ghost" aria-label="Remove option" onClick={() => setOptions(options.filter((_, j) => j !== i))}><Trash2 className="size-3.5" aria-hidden /></Button>}
              </div>
            ))}
            <div><Button type="button" size="sm" variant="secondary" onClick={() => setOptions([...options, { value: '', label: '' }])}>Add option</Button></div>
            {fe.options && <p className="text-xs text-danger">{fe.options}</p>}
            {field && <p className="text-xs text-fg-muted">An option in use is archived instead of removed, so records that hold it keep it.</p>}
          </fieldset>
        )}
        {numeric && <><Field label="Smallest value" error={fe.min}>{(p) => <Input {...p} name="min" type="number" defaultValue={field?.config.min ?? ''} />}</Field><Field label="Largest value" error={fe.max}>{(p) => <Input {...p} name="max" type="number" defaultValue={field?.config.max ?? ''} />}</Field></>}
        {type === 'decimal' && <Field label="Decimal places" hint="1 to 6. Empty: 2.">{(p) => <Input {...p} name="decimals" type="number" min={1} max={6} defaultValue={field?.config.decimals ?? ''} />}</Field>}
        {type === 'currency' && <Field label="Currency" hint="Three letters, such as INR">{(p) => <Input {...p} name="currency" maxLength={3} defaultValue={field?.config.currency ?? ''} className="uppercase" />}</Field>}
        {(type === 'short_text' || type === 'long_text') && <Field label="Maximum length" hint="Characters. Empty: 200 for short text, 5,000 for long text." error={fe['config.maxLength']}>{(p) => <Input {...p} name="maxLength" type="number" min={1} max={10000} defaultValue={field?.config.maxLength ?? ''} />}</Field>}
        {type !== 'file' && <Field label="Default value" hint={type === 'checkbox' ? 'true or false' : hasOptions ? 'The option label as a key, such as o_positive' : numeric ? 'Optional. A number within the smallest and largest value.' : 'Optional.'} error={fe.defaultValue}>{(p) => <Input {...p} name="defaultValue" defaultValue={field?.defaultValue === null || field?.defaultValue === undefined ? '' : String(field.defaultValue)} />}</Field>}
        <div className="grid gap-2 sm:col-span-2">
          <Checkbox label="Required" description="The record cannot be saved without it (the default fills it in when there is one)." checked={required} onChange={(e) => setRequired(e.target.checked)} />
          <Checkbox label="Switched on" description="A switched-off field is hidden from forms; its values are kept." checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <Checkbox label="Searchable" description="Typing a value in the list's search box finds the record." checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
          <Checkbox label="Available during import" description="Offered as a column to fill in Data import and in its templates." checked={importable} onChange={(e) => setImportable(e.target.checked)} />
          {entity === 'employee' && <Checkbox label="Ask on Add Employee" description="Shown when a person is added and in the employee import template. Off: filled in later on the profile, and never needed to add someone." checked={showOnAdd} onChange={(e) => setShowOnAdd(e.target.checked)} />}
          {entity === 'employee' && <Checkbox label="Employees fill it in themselves" description="They can change it on their own profile." checked={employeeEditable} onChange={(e) => setEmployeeEditable(e.target.checked)} />}
        </div>
        <RolePicker label="Who can see it" hint="Workspace access. None ticked: everyone who can see the record." roles={roles.filter((r) => r.key !== 'super_workspace')} picked={viewRoles} onToggle={(k) => toggle(viewRoles, setViewRoles, k)} />
        <RolePicker label="Who can change it" hint="Workspace access. None ticked: everyone who can change the record." roles={roles.filter((r) => r.key !== 'super_workspace')} picked={editRoles} onToggle={(k) => toggle(editRoles, setEditRoles, k)} />
      </form>
    </Dialog>
  );
}

function RolePicker({ label, hint, roles, picked, onToggle }: { label: string; hint: string; roles: RoleOpt[]; picked: string[]; onToggle: (k: string) => void }) {
  return (
    <fieldset className="grid content-start gap-1.5">
      <legend className="text-[0.8125rem] font-medium">{label}</legend>
      <p className="text-xs text-fg-muted">{hint}</p>
      <div className="grid max-h-40 gap-1 overflow-auto rounded-md border border-border p-2">
        {roles.map((r) => <Checkbox key={r.key} label={r.name} checked={picked.includes(r.key)} onChange={() => onToggle(r.key)} />)}
        {!roles.length && <Badge>Access levels are not visible to you</Badge>}
      </div>
    </fieldset>
  );
}
