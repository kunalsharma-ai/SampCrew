import type { ExtraField } from '@crew/contracts';
import { View } from 'react-native';
import { DateField } from './calendar';
import { Choice, Field } from './index';

export type ExtraValues = Record<string, string>;

/** Only the added fields that were filled in, as the API takes them (formExtras). */
export const extrasBody = (values: ExtraValues) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== ''));

/** Whether every required added field has a value. */
export const extrasComplete = (extras: readonly ExtraField[], values: ExtraValues) => extras.every((x) => !x.required || (values[x.key] ?? '').trim().length > 0);

/**
 * The fields the Super Workspace added to a form in Form management, drawn on the phone the same way as on the Web
 * Portal: text, long text, number, date, dropdown, yes/no, email, phone and link, each with its name, help line,
 * example text, "i" text and whether it is required.
 */
export function FormExtraInputs({ extras, values, onChange, errors }: { extras: readonly ExtraField[]; values: ExtraValues; onChange: (v: ExtraValues) => void; errors?: Record<string, string> }) {
  if (!extras.length) return null;
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  return (
    <View style={{ gap: 12 }} testID="form-extras">
      {extras.map((f) => {
        const err = errors?.[`formExtras.${f.key}`];
        const common = { label: f.label, required: f.required, info: f.info, error: err, testID: `extra-${f.key}` };
        switch (f.type) {
          case 'date':
            return <DateField key={f.key} {...common} value={values[f.key] ?? ''} onChange={(v) => set(f.key, v)} />;
          case 'dropdown':
            return <Choice key={f.key} label={f.required ? `${f.label} *` : f.label} value={values[f.key] ?? ''} options={f.options.map((o) => ({ value: o, label: o }))} onChange={(v) => set(f.key, v)} />;
          case 'yes_no':
            return <Choice key={f.key} label={f.required ? `${f.label} *` : f.label} value={values[f.key] ?? ''} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} onChange={(v) => set(f.key, v)} />;
          default:
            return (
              <Field
                key={f.key}
                {...common}
                hint={f.hint ?? undefined}
                placeholder={f.placeholder ?? undefined}
                value={values[f.key] ?? ''}
                onChangeText={(v) => set(f.key, v)}
                multiline={f.type === 'long_text'}
                maxLength={f.type === 'long_text' ? 2000 : 300}
                keyboardType={f.type === 'number' ? 'decimal-pad' : f.type === 'email' ? 'email-address' : f.type === 'phone' ? 'phone-pad' : f.type === 'url' ? 'url' : 'default'}
                autoCapitalize={f.type === 'email' || f.type === 'url' ? 'none' : 'sentences'}
              />
            );
        }
      })}
    </View>
  );
}
