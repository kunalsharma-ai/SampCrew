'use client';
import {
  FIELD_ROLE_LABEL, FIELD_TYPE_BADGE, FIELD_TYPE_LABEL, FIELD_TYPES, fieldValueProblem, MAX_PATTERN_LENGTH, patternProblem, resolveFieldSettings, settingsWarnings, VALIDATION_PRESETS,
  type FieldRole, type FieldType, type ResolvedFieldSettings,
} from '@crew/contracts';
import { Alert, Badge, Button, Checkbox, cn, Field, Input, Select } from '@crew/ui';
import { ArrowDown, ArrowUp, CheckCircle2, KeyRound, Plus, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';

/**
 * Issues #167 and #173 item 6 (16 December 2026): the new parts of a field's Details, added below the existing ones
 * and above "How it looks": Field type with its options, Default value, Validation with presets and a test box, Extra
 * rules and the fixed Field key. Each form keeps its own settings.
 */

const num = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** The small type badge shown next to a field's name on its row. */
export function TypeBadge({ type }: { type: FieldType }) {
  return <Badge tone="neutral" data-testid="field-type-badge">{FIELD_TYPE_BADGE[type]}</Badge>;
}

/** Employee [View] [Edit] and HR [View] [Edit] on a field's row. Edit needs View; someone always keeps Edit. */
export function PermissionTicks({ label, value, edit, locked, onChange }: {
  label: string; value: ResolvedFieldSettings['permissions']; edit: boolean; locked: boolean; onChange: (next: ResolvedFieldSettings['permissions']) => void;
}) {
  const set = (role: FieldRole, part: 'view' | 'edit', on: boolean) => {
    const cur = value[role];
    const next = part === 'view' ? { view: on, edit: on ? cur.edit : false } : { view: on ? true : cur.view, edit: on };
    onChange({ ...value, [role]: next });
  };
  const other = (role: FieldRole): FieldRole => (role === 'employee' ? 'hr' : 'employee');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`field-perms-${label}`}>
      {(['employee', 'hr'] as const).map((role) => {
        // Unticking would leave nobody able to edit the field (Edit, or View which takes Edit with it).
        const last = value[role].edit && !value[other(role)].edit;
        const why = 'At least one of Employee and HR must keep Edit, so someone can still fill this field in. The Super Workspace can always view and edit it.';
        return (
          <span key={role} className="inline-flex items-center gap-1.5 rounded-md border border-border px-1.5 py-0.5 text-[0.75rem]">
            <span className="font-medium text-fg-muted">{FIELD_ROLE_LABEL[role]}</span>
            {(['view', 'edit'] as const).map((part) => {
              const blocked = !edit || (last && (part === 'edit' || part === 'view') && value[role][part]) || (locked && part === 'view' && value[role].view && !value[other(role)].view);
              const tip = part === 'view'
                ? `${FIELD_ROLE_LABEL[role]} Workspace can see this field. Off: the field is hidden from them and the API does not send its value.`
                : `${FIELD_ROLE_LABEL[role]} Workspace can change this field. Off: they see it read-only, with a lock.`;
              return (
                <label key={part} className={cn('inline-flex items-center gap-1', blocked && 'opacity-60')} title={blocked && edit ? why : tip}>
                  <input type="checkbox" className="size-3.5 rounded border-border-strong accent-[var(--accent)]" aria-label={`${FIELD_ROLE_LABEL[role]} ${part}: ${label}`} checked={value[role][part]} disabled={blocked} onChange={(e) => set(role, part, e.target.checked)} data-testid={`perm-${role}-${part}`} />
                  {part === 'view' ? 'View' : 'Edit'}
                </label>
              );
            })}
          </span>
        );
      })}
    </div>
  );
}

/** The editable copy of a field's settings and its problems. */
export function SettingsEditor({ id, label, value, builtInType, locked, edit, typeFixed, onChange }: {
  id: string; label: string; value: ResolvedFieldSettings; builtInType: FieldType; locked: boolean; edit: boolean;
  /** Added fields keep their own "Kind of answer", so their type is chosen there. */
  typeFixed?: boolean;
  onChange: (next: ResolvedFieldSettings) => void;
}) {
  const [sample, setSample] = useState('');
  const [choice, setChoice] = useState('');
  const s = value;
  const patch = (p: Partial<ResolvedFieldSettings>) => onChange({ ...s, ...p });
  const opt = (p: Partial<ResolvedFieldSettings['options']>) => patch({ options: { ...s.options, ...p } });
  const val = (p: Partial<ResolvedFieldSettings['validation']>) => patch({ validation: { ...s.validation, ...p } });
  const rules = (p: Partial<ResolvedFieldSettings['rules']>) => patch({ rules: { ...s.rules, ...p } });
  const patternBad = patternProblem(s.validation.pattern);
  const testResult = sample ? (patternBad ? null : fieldValueProblem({ ...s, rules: { ...s.rules } }, sample, label)) : undefined;
  const warnings = settingsWarnings(s);
  const choices = s.options.choices;
  const moveChoice = (i: number, d: -1 | 1) => {
    const next = [...choices];
    if (i + d < 0 || i + d >= next.length) return;
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    opt({ choices: next });
  };
  const addChoice = () => {
    const c = choice.trim();
    if (!c || choices.some((x) => x.toLowerCase() === c.toLowerCase())) return;
    opt({ choices: [...choices, c] });
    setChoice('');
  };
  return (
    <div className="grid gap-4 sm:col-span-2" data-testid="field-settings">
      <section className="grid gap-3 rounded-lg border border-border p-3" aria-label="Field type">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[0.8125rem] font-semibold text-fg">Field type</h3>
          <TypeBadge type={s.type} />
        </div>
        {!typeFixed && (
          <Field label="Field type" hint={locked ? 'SampCrew needs this field, so its type stays as it is.' : 'How the field is filled in wherever the form is used.'}>
            {(p) => (
              <Select {...p} disabled={!edit || locked} value={s.type} onChange={(e) => patch({ type: e.target.value as FieldType })} data-testid="field-type">
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}{t === builtInType ? ' (as built)' : ''}</option>)}
              </Select>
            )}
          </Field>
        )}
        {s.type === 'dropdown' && !typeFixed && (
          <div className="grid gap-2" data-testid="field-choices">
            <div className="text-[0.8125rem] font-medium text-fg">Options</div>
            {choices.length === 0 && <p className="text-xs text-danger">Add at least one option.</p>}
            <ol className="grid gap-1">
              {choices.map((c, i) => (
                <li key={c} className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-[0.8125rem]">
                  <span className="min-w-0 flex-1 truncate">{c}</span>
                  {edit && <>
                    <button type="button" className="rounded p-0.5 text-fg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${c} up`} disabled={i === 0} onClick={() => moveChoice(i, -1)}><ArrowUp className="size-3.5" aria-hidden /></button>
                    <button type="button" className="rounded p-0.5 text-fg-subtle hover:text-fg disabled:opacity-30" aria-label={`Move ${c} down`} disabled={i === choices.length - 1} onClick={() => moveChoice(i, 1)}><ArrowDown className="size-3.5" aria-hidden /></button>
                    <button type="button" className="rounded p-0.5 text-danger" aria-label={`Delete option ${c}`} onClick={() => opt({ choices: choices.filter((x) => x !== c) })}><Trash2 className="size-3.5" aria-hidden /></button>
                  </>}
                </li>
              ))}
            </ol>
            {edit && (
              <div className="flex gap-2">
                <Input aria-label="New option" placeholder="New option" maxLength={80} value={choice} onChange={(e) => setChoice(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addChoice(); } }} data-testid="field-choice-new" />
                <Button size="sm" variant="secondary" onClick={addChoice} disabled={!choice.trim() || choices.some((x) => x.toLowerCase() === choice.trim().toLowerCase())}><Plus className="size-3.5" aria-hidden /> Add</Button>
              </div>
            )}
            <Checkbox label="Allow multiple selections" checked={s.options.multiple} disabled={!edit} onChange={(e) => opt({ multiple: e.target.checked })} />
          </div>
        )}
        {s.type === 'number' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Min value">{(p) => <Input {...p} type="number" disabled={!edit} value={s.options.min ?? ''} onChange={(e) => opt({ min: num(e.target.value) })} />}</Field>
            <Field label="Max value">{(p) => <Input {...p} type="number" disabled={!edit} value={s.options.max ?? ''} onChange={(e) => opt({ max: num(e.target.value) })} />}</Field>
            <Checkbox className="self-end pb-2" label="Allow decimals" checked={s.options.allowDecimals} disabled={!edit} onChange={(e) => opt({ allowDecimals: e.target.checked })} />
          </div>
        )}
        {s.type === 'date' && (
          <div className="flex flex-wrap gap-4">
            <Checkbox label="Block future dates" description="Useful for Date of birth." checked={s.options.blockFuture} disabled={!edit} onChange={(e) => opt({ blockFuture: e.target.checked })} />
            <Checkbox label="Block past dates" checked={s.options.blockPast} disabled={!edit} onChange={(e) => opt({ blockPast: e.target.checked })} />
          </div>
        )}
        {s.type === 'textarea' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Rows shown">{(p) => <Input {...p} type="number" min={1} max={20} disabled={!edit} value={s.options.rows ?? ''} onChange={(e) => opt({ rows: num(e.target.value) })} />}</Field>
            <Field label="Character limit">{(p) => <Input {...p} type="number" min={1} max={10000} disabled={!edit} value={s.options.maxChars ?? ''} onChange={(e) => opt({ maxChars: num(e.target.value) })} />}</Field>
          </div>
        )}
      </section>

      <Field label="Default value" hint="Fills the field when a form opens, such as India for Country. Empty: no default.">
        {(p) => <Input {...p} maxLength={500} disabled={!edit} value={s.defaultValue ?? ''} onChange={(e) => patch({ defaultValue: e.target.value || null })} data-testid="field-default" />}
      </Field>

      <section className="grid gap-3 rounded-lg border border-border p-3" aria-label="Validation">
        <h3 className="text-[0.8125rem] font-semibold text-fg">Validation <span className="font-normal text-fg-subtle">(optional)</span></h3>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick presets">
          {VALIDATION_PRESETS.map((p) => (
            <button key={p.key} type="button" disabled={!edit} onClick={() => val({ pattern: p.pattern, message: p.message })} data-testid={`preset-${p.key}`}
              className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-50', s.validation.pattern === p.pattern ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:border-accent hover:text-accent')}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Regex pattern" error={patternBad ?? undefined} hint={`At most ${MAX_PATTERN_LENGTH} characters, such as ^[A-Z]{5}[0-9]{4}[A-Z]$`} className="sm:col-span-2">
            {(p) => <Input {...p} className="font-mono" maxLength={MAX_PATTERN_LENGTH} disabled={!edit} value={s.validation.pattern ?? ''} onChange={(e) => val({ pattern: e.target.value || null })} data-testid="field-pattern" />}
          </Field>
          <Field label="Custom error message" hint="Shown under the field when the value does not pass" className="sm:col-span-2">
            {(p) => <Input {...p} maxLength={200} disabled={!edit} value={s.validation.message ?? ''} onChange={(e) => val({ message: e.target.value || null })} data-testid="field-message" />}
          </Field>
          <Field label="Min length">{(p) => <Input {...p} type="number" min={0} disabled={!edit} value={s.validation.minLength ?? ''} onChange={(e) => val({ minLength: num(e.target.value) })} />}</Field>
          <Field label="Max length">{(p) => <Input {...p} type="number" min={1} disabled={!edit} value={s.validation.maxLength ?? ''} onChange={(e) => val({ maxLength: num(e.target.value) })} />}</Field>
        </div>
        <div className="grid gap-1.5 rounded-md bg-bg-subtle/60 p-2.5">
          <Field label="Test your pattern" hint="Type a sample value to see if it passes. Nothing is saved.">
            {(p) => <Input {...p} value={sample} onChange={(e) => setSample(e.target.value)} placeholder="Sample value" data-testid="field-test-input" />}
          </Field>
          {sample && (
            <p className={cn('flex items-center gap-1.5 text-xs', patternBad || testResult ? 'text-danger' : 'text-success')} data-testid="field-test-result" aria-live="polite">
              {patternBad ? <><XCircle className="size-3.5" aria-hidden /> Invalid regex</> : testResult ? <><XCircle className="size-3.5" aria-hidden /> {testResult}</> : <><CheckCircle2 className="size-3.5" aria-hidden /> Matches</>}
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-2 rounded-lg border border-border p-3" aria-label="Extra rules">
        <h3 className="text-[0.8125rem] font-semibold text-fg">Extra rules</h3>
        <Checkbox label="Value must be unique across employees" description="A value someone else already has is refused (spaces and capitals ignored)." checked={s.rules.unique} disabled={!edit} onChange={(e) => rules({ unique: e.target.checked })} data-testid="rule-unique" />
        <Checkbox label="Trim extra spaces before saving" checked={s.rules.trim} disabled={!edit} onChange={(e) => rules({ trim: e.target.checked })} data-testid="rule-trim" />
        <Checkbox label="Lock after first save (only super admin can change)" description="Useful for Employee ID and Joining date." checked={s.rules.lockAfterFirstSave} disabled={!edit} onChange={(e) => rules({ lockAfterFirstSave: e.target.checked })} data-testid="rule-lock" />
        <div className="mt-1 flex items-center gap-2 text-xs text-fg-muted" title="Fixed: renaming the field never changes its key, so saved data, imports and reports keep working.">
          <KeyRound className="size-3.5" aria-hidden /> Field key <code className="rounded bg-bg-subtle px-1.5 py-0.5 font-mono text-fg" data-testid="field-key">{s.key || id}</code> <span className="text-fg-subtle">(fixed)</span>
        </div>
      </section>

      {warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
    </div>
  );
}

/** A field's settings as the editor starts from (resolved, with defaults). */
export const startSettings = (id: string, stored: ResolvedFieldSettings | undefined, builtInType: FieldType) => stored ?? resolveFieldSettings(id, null, builtInType);
