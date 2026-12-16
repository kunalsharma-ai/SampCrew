'use client';
import type { ExtraField, FormKey, FormView, ResolvedFormField } from '@crew/contracts';
import type { ManagedFieldRule } from '@crew/ui';
import { useEffect, useMemo, useState } from 'react';
import { formViewAction } from '@/app/(app)/custom-field-actions';

export interface FormRules {
  /** Whether the field shows (true until the rules are loaded, and for fields the form does not know). */
  show: (key: string) => boolean;
  required: (key: string) => boolean;
  label: (key: string, builtIn: string) => string;
  hint: (key: string, builtIn?: string) => string | undefined;
  placeholder: (key: string, builtIn?: string) => string | undefined;
  /** The "i" text set in Form management, as the Field's help (undefined: SampCrew's own help). */
  help: (key: string) => { title: string; what: string } | undefined;
  /** The field's place on the form, as a CSS order (fields sharing a grid follow it). */
  order: (key: string) => { order: number } | undefined;
  rules: ResolvedFormField[];
  /** The rules as Field reads them (wrap the form in <FormFieldRules rules={…}>). */
  managed: Record<string, ManagedFieldRule> | null;
  /** The fields added to the form in Form management (forms without a record type of their own). */
  extras: ExtraField[];
  /** The whole form as loaded (null until it arrives). */
  view: FormView | null;
}

/** A form's rules as Field reads them: name, shown, required, help line, "i" text, placeholder and place. */
export function managedRules(resolved: readonly ResolvedFormField[], level?: FormView['viewerLevel']): Record<string, ManagedFieldRule> {
  // Issue #173 item 6: the reader's level (Employee or HR Workspace) may not view or not edit a field; the Super
  // Workspace always can.
  const role = level === 'hr' ? 'hr' : level === 'employee' ? 'employee' : null;
  return Object.fromEntries(resolved.map((r, i) => {
    const access = role && r.settings ? r.settings.permissions[role] : { view: true, edit: true };
    return [r.key, {
      label: r.label !== r.builtInLabel ? r.label : null, visible: r.visible && access.view, required: r.required && access.edit, hint: r.hint, info: r.info, placeholder: r.placeholder, order: i,
      settings: r.settings ?? null, readOnly: !access.edit,
    }];
  }));
}

export function rulesOf(resolved: ResolvedFormField[], view: FormView | null = null): FormRules {
  const by = new Map(resolved.map((r) => [r.key, r]));
  const managed = resolved.length ? managedRules(resolved, view?.viewerLevel) : null;
  return {
    show: (k) => { const m = managed?.[k]; return m ? m.visible : (by.get(k)?.visible ?? true); },
    required: (k) => by.get(k)?.required ?? false,
    label: (k, b) => { const r = by.get(k); return r && r.label !== r.builtInLabel ? r.label : b; },
    hint: (k, b) => by.get(k)?.hint ?? b,
    placeholder: (k, b) => by.get(k)?.placeholder || b,
    help: (k) => { const r = by.get(k); return r?.info ? { title: r.label, what: r.info } : undefined; },
    order: (k) => { const i = resolved.findIndex((r) => r.key === k); return i < 0 ? undefined : { order: i }; },
    rules: resolved,
    managed,
    extras: (view?.extras ?? []).filter((f) => !f.deleted && f.visible),
    view,
  };
}

/**
 * A form's rules from Form management, loaded once the form is on screen (`active` false waits, for forms in a
 * dialog). Until they arrive the form shows its built-in fields as before, so nothing is lost if they cannot be read.
 */
export function useFormRules(key: FormKey | null | undefined, active = true): FormRules {
  const [view, setView] = useState<FormView | null>(null);
  useEffect(() => {
    if (!key || !active) return;
    let live = true;
    void formViewAction(key).then((r) => { if (live && r.ok && r.data) setView(r.data); });
    return () => { live = false; };
  }, [key, active]);
  return useMemo(() => (view && view.form.key === key ? rulesOf(view.resolved, view) : rulesOf([], null)), [view, key]);
}
