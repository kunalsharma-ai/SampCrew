'use client';
import { extraSettings, type ExtraField, type FormView } from '@crew/contracts';
import { Field, FormFieldRules, Input, type ManagedFieldRule, Select, Textarea } from '@crew/ui';

export type ExtraValues = Record<string, string>;

/**
 * The fields the Super Workspace added to a form in Form management (1 December 2026), after the form's own fields.
 * Values are sent as `formExtras` with the form; the server checks required ones and the kind of value.
 */
export function FormExtraInputs({ extras, values, onChange, errors = {}, className, level }: {
  extras: readonly ExtraField[]; values: ExtraValues; onChange: (next: ExtraValues) => void; errors?: Record<string, string>; className?: string;
  /** The reader's level, for the fields' Employee / HR view and edit permissions (issue #173 item 6). */
  level?: FormView['viewerLevel'];
}) {
  if (!extras.length) return null;
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  // Issues #167 / #173: each added field's default, validation and permissions.
  const role = level === 'hr' ? 'hr' : level === 'employee' ? 'employee' : null;
  const rules: Record<string, ManagedFieldRule> = Object.fromEntries(extras.map((f) => {
    const settings = extraSettings(f);
    const access = role ? settings.permissions[role] : { view: true, edit: true };
    return [f.key, { visible: access.view, required: f.required && access.edit, hint: f.hint, info: f.info, placeholder: f.placeholder, settings, readOnly: !access.edit }];
  }));
  return (
    <FormFieldRules rules={rules}>
    <div className={className ?? 'grid gap-4 sm:grid-cols-2'} data-testid="form-extras">
      {extras.map((f) => (
        <Field
          key={f.key}
          fieldKey={f.key}
          label={f.label}
          required={f.required}
          hint={f.hint ?? undefined}
          error={errors[`formExtras.${f.key}`] ?? errors[f.key]}
          help={f.info ? { title: f.label, what: f.info } : false}
          className={f.type === 'long_text' ? 'sm:col-span-2' : undefined}
        >
          {(p) => {
            const common = { ...p, name: `extra.${f.key}`, required: f.required, value: values[f.key] ?? '', 'data-extra': f.key };
            if (f.type === 'long_text') return <Textarea {...common} rows={2} maxLength={2000} placeholder={f.placeholder ?? undefined} onChange={(e) => set(f.key, e.target.value)} />;
            if (f.type === 'dropdown' || f.type === 'yes_no') {
              const opts = f.type === 'yes_no' ? [['yes', 'Yes'], ['no', 'No']] : f.options.map((o) => [o, o]);
              return <Select {...common} onChange={(e) => set(f.key, e.target.value)}><option value="">Choose…</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>;
            }
            const type = f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : f.type === 'phone' ? 'tel' : 'text';
            return <Input {...common} type={type} maxLength={f.type === 'short_text' ? 300 : undefined} placeholder={f.placeholder ?? undefined} onChange={(e) => set(f.key, e.target.value)} />;
          }}
        </Field>
      ))}
    </div>
    </FormFieldRules>
  );
}

/** The values to send: only fields that are filled in. */
export const extrasBody = (values: ExtraValues) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== ''));

/** The values typed into a form's added fields, shown on the record. */
export function FormExtraValues({ items, className }: { items: readonly { key: string; label: string; value: string }[] | undefined; className?: string }) {
  if (!items?.length) return null;
  return (
    <dl className={className ?? 'grid gap-x-6 gap-y-2 text-[0.8125rem] sm:grid-cols-2'} data-testid="form-extra-values">
      {items.map((x) => (
        <div key={x.key} className="min-w-0">
          <dt className="text-xs text-fg-muted">{x.label}</dt>
          <dd className="break-words text-fg">{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}
