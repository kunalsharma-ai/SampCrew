import * as React from 'react';
import { type CSSProperties, forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useId } from 'react';
import { builtInFieldType, fieldValueProblem, type ResolvedFieldSettings } from '@crew/contracts';
import { Lock } from 'lucide-react';
import { cn } from '../cn';
import { AutoHelp, type HelpProp } from './help';

export const inputControlClass =
  'w-full rounded-md border border-border bg-surface px-3 text-sm text-fg placeholder:text-fg-subtle shadow-card transition-colors hover:border-border-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/15 disabled:opacity-60 aria-[invalid=true]:border-danger';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(inputControlClass, 'h-9', className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(inputControlClass, 'min-h-20 py-2', className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn(inputControlClass, 'h-9 pr-8 appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat', className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237a7a8c' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} {...props}>
      {children}
    </select>
  );
});

/**
 * A field's rule from Form management (1 December 2026): its own name, shown or not, required or not, help line,
 * placeholder, "i" text and place on the form. A form wraps its fields in <FormFieldRules> and gives each Field its
 * key (`fieldKey`); fields without a rule keep their built-in behaviour.
 */
export interface ManagedFieldRule {
  label?: string | null;
  visible: boolean;
  required: boolean;
  hint?: string | null;
  info?: string | null;
  placeholder?: string | null;
  order?: number | null;
  /**
   * Issues #167 / #173 item 6: the field's type, default, validation and rules. With them the value is checked as people
   * type (the same check as the server's), the default fills an empty field, and a type changed in Form management
   * gives the field the matching input.
   */
  settings?: ResolvedFieldSettings | null;
  /** The reader's level may view but not edit the field: shown disabled, with a lock. */
  readOnly?: boolean;
}

/**
 * Field is also rendered by server components, where React has no context. There the context is absent and Field
 * shows the field as written; Form management rules only apply inside client forms (which is where FormFieldRules is).
 */
const FieldRulesContext = typeof React.createContext === 'function' ? React.createContext<Record<string, ManagedFieldRule> | null>(null) : null;

/** Gives every Field below it (by `fieldKey`) the rules set up for the form in Form management. */
export function FormFieldRules({ rules, children }: { rules: Record<string, ManagedFieldRule> | null | undefined; children: ReactNode }) {
  if (!FieldRulesContext) return <>{children}</>;
  return <FieldRulesContext.Provider value={rules ?? null}>{children}</FieldRulesContext.Provider>;
}

/** The rule of one field from the nearest FormFieldRules, if any. */
export function useFieldRule(fieldKey: string | undefined): ManagedFieldRule | undefined {
  // The same branch on every render in one environment, so the rules of hooks hold.
  const rules = FieldRulesContext ? React.useContext(FieldRulesContext) : null;
  return fieldKey && rules ? rules[fieldKey] : undefined;
}

/**
 * Issue #207 (25 December 2026): errors of a whole form by field, for forms whose fields are plain children (such as
 * the profile's Edit details dialog). Each Field shows the error of its `errorKey` (or `fieldKey`) under itself.
 */
const FieldErrorsContext = typeof React.createContext === 'function' ? React.createContext<Record<string, string> | null>(null) : null;

/** Gives every Field below it its error from `errors`, by `errorKey` or `fieldKey`. */
export function FormFieldErrors({ errors, children }: { errors: Record<string, string> | null | undefined; children: ReactNode }) {
  if (!FieldErrorsContext) return <>{children}</>;
  return <FieldErrorsContext.Provider value={errors ?? null}>{children}</FieldErrorsContext.Provider>;
}

function useFieldError(key: string | undefined): string | undefined {
  const errors = FieldErrorsContext ? React.useContext(FieldErrorsContext) : null;
  return key && errors ? errors[key] : undefined;
}

/**
 * Brings the first field with an error into view (issue #207): scrolled to the middle of its dialog or page, focused,
 * and every field with an error briefly ringed, so a required field at the bottom of a long form is not missed when
 * the message shows at the top. Call it after the errors have rendered.
 */
export function revealFieldErrors(root: HTMLElement | null | undefined): number {
  if (!root || typeof window === 'undefined') return 0;
  const wraps = Array.from(new Set(Array.from(root.querySelectorAll<HTMLElement>('[data-field-error], [aria-invalid="true"]')).map((el) => el.closest<HTMLElement>('[data-field]') ?? el)));
  if (!wraps.length) return 0;
  // Fields can be reordered with CSS order (Form management), so the first on screen is the highest one.
  const first = wraps.reduce((a, b) => (b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a));
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  first.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  // The control the field's label points at (a date picker's button too), not the "i" help button beside the label.
  const forId = first.querySelector('label[for]')?.getAttribute('for');
  const control = first.matches('input, select, textarea, button') ? first
    : (forId ? document.getElementById(forId) : null) ?? first.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
  control?.focus({ preventScroll: true });
  for (const w of wraps) {
    w.setAttribute('data-attention', 'true');
    window.setTimeout(() => w.removeAttribute('data-attention'), 2600);
  }
  return wraps.length;
}

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  /** Inline style, such as the CSS order a form gives the field. */
  style?: CSSProperties;
  /** Help for the "i" icon; by default it is looked up by the label in the app's help content. false hides it. */
  help?: HelpProp;
  /** The field's key in Form management: its rule (name, shown, required, help, "i" text, order) then applies. */
  fieldKey?: string;
  /** The key of this field's error in the nearest FormFieldErrors, when it is not the `fieldKey`. */
  errorKey?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; required?: boolean; placeholder?: string }) => ReactNode;
}

/** Label + control + hint/error with correct ARIA wiring. */
export function Field({ label: builtInLabel, hint: builtInHint, error: ownError, required: builtInRequired, className, style, help, fieldKey, errorKey, children }: FieldProps) {
  const id = useId();
  const rule = useFieldRule(fieldKey);
  const error = ownError ?? useFieldError(errorKey ?? fieldKey);
  if (rule && !rule.visible) return null;
  const label = rule?.label || builtInLabel;
  const required = rule ? rule.required : builtInRequired;
  const hint = rule?.hint || builtInHint;
  const helpEntry: HelpProp = rule?.info ? { title: label, what: rule.info } : help;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const ruleProps = rule ? { required: !!required, ...(rule.placeholder ? { placeholder: rule.placeholder } : {}), ...settingsProps(fieldKey, rule) } : {};
  return (
    <div
      className={cn('flex flex-col gap-1.5 rounded-md transition-shadow duration-300 data-[attention=true]:ring-2 data-[attention=true]:ring-danger/40 data-[attention=true]:ring-offset-4 data-[attention=true]:ring-offset-surface', className)}
      style={rule?.order !== undefined && rule?.order !== null ? { ...style, order: rule.order } : style}
      data-field-key={fieldKey}
      data-error-key={errorKey ?? fieldKey}
      data-field=""
    >
      <div className="flex items-center gap-1">
        <label id={`${id}-label`} htmlFor={id} className="text-[0.8125rem] font-medium text-fg">
          {label}
          {required && <span className="text-danger"> *</span>}
        </label>
        <AutoHelp kind="field" text={builtInLabel} help={helpEntry} describedBy={`${id}-label`} />
        {rule?.readOnly && <span className="inline-flex items-center gap-1 text-[0.6875rem] text-fg-subtle" title="You can see this field but not change it (Form management)"><Lock className="size-3" aria-hidden /> Read only</span>}
      </div>
      {/* Always wrapped, so the input is not re-created (and what was typed lost) when the rules arrive after the form opened. */}
      <CheckedControl settings={rule?.settings && !rule.readOnly ? rule.settings : null} label={label} external={error}>
        {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, ...ruleProps })}
      </CheckedControl>
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger" data-field-error="">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

/** Input attributes from a field's settings: read only, and the matching input when Form management changed the type. */
function settingsProps(fieldKey: string | undefined, rule: ManagedFieldRule): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (rule.readOnly) out.disabled = true;
  const st = rule.settings;
  if (!st) return out;
  if (st.validation.maxLength !== null) out.maxLength = st.validation.maxLength;
  // A type set in Form management (different from the field's own) gives the field the matching input.
  if (fieldKey && st.type !== builtInFieldType(fieldKey)) {
    if (st.type === 'number') Object.assign(out, { type: 'number', inputMode: st.options.allowDecimals ? 'decimal' : 'numeric', step: st.options.allowDecimals ? 'any' : 1, ...(st.options.min !== null ? { min: st.options.min } : {}), ...(st.options.max !== null ? { max: st.options.max } : {}) });
    else if (st.type === 'email') Object.assign(out, { type: 'email', inputMode: 'email' });
    else if (st.type === 'phone') Object.assign(out, { type: 'tel', inputMode: 'tel' });
    else if (st.type === 'date') out.type = 'date';
  }
  if (st.type === 'date') {
    const today = new Date().toISOString().slice(0, 10);
    if (st.options.blockFuture) out.max = today;
    if (st.options.blockPast) out.min = today;
  }
  return out;
}

const nativeSetter = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) =>
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;

/**
 * Checks the value of a field with settings as people leave it (the same check the server runs), shows the message
 * under the field and keeps the browser from sending the form; fills an empty field with its default when it opens.
 */
function CheckedControl({ settings, label, external, children }: { settings: ResolvedFieldSettings | null; label: string; external?: string; children: ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const filled = React.useRef(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const check = (el: EventTarget | null) => {
    if (!settings) return;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return;
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'file' || el.type === 'hidden')) return;
    const p = fieldValueProblem(settings, el.value, label);
    el.setCustomValidity(p ?? '');
    setProblem(p);
  };
  const defaultValue = settings?.defaultValue ?? '';
  React.useEffect(() => {
    // Once, when the form opens or its rules arrive, and only into an empty field (never over what was typed).
    if (!defaultValue || filled.current) return;
    filled.current = true;
    const el = ref.current?.querySelector('input:not([type=hidden]), textarea, select');
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) || el.value) return;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') return;
    nativeSetter(el)?.call(el, defaultValue);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  }, [defaultValue]);
  // Settings switched off (or not loaded yet): clear any earlier message and browser block.
  React.useEffect(() => {
    if (settings || !problem) return;
    const el = ref.current?.querySelector('input, textarea, select');
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) el.setCustomValidity('');
    setProblem(null);
  }, [settings, problem]);
  return (
    <div ref={ref} className="contents" onBlur={(e) => check(e.target)} onInput={(e) => { if (problem) check(e.target); }} onChange={(e) => { if (problem) check(e.target); }}>
      {children}
      {problem && !external && <p className="text-xs text-danger" role="alert" data-testid="field-settings-error">{problem}</p>}
    </div>
  );
}

export function Checkbox({ label, description, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <div className={cn('flex items-start gap-2.5', className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 rounded border-border-strong accent-[var(--accent)]" {...props} />
      <label htmlFor={id} className="text-sm leading-tight">
        <span className="text-fg">{label}</span>
        {description && <span className="block text-xs text-fg-subtle mt-0.5">{description}</span>}
      </label>
    </div>
  );
}

/** An on/off switch (role="switch"). `label` names it for screen readers when no visible label is next to it. */
export function Switch({ checked, onChange, label, disabled, className, testId }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; className?: string; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-3 focus-visible:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'border-success bg-success' : 'border-border-strong bg-bg-subtle',
        className,
      )}
    >
      <span aria-hidden className={cn('inline-block size-3.5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-[2px]')} />
    </button>
  );
}
