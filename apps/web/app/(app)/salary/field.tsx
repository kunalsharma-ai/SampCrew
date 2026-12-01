import { cn } from '@crew/ui';
import type { ReactNode } from 'react';

/** A labelled control for the salary forms: the label wraps the control, so clicking it focuses the control. */
/** `group`: several controls under one heading (a div, so clicking the heading presses nothing). */
export function Field({ label, hint, required, className, group, children }: { label: string; hint?: string; required?: boolean; className?: string; group?: boolean; children: ReactNode }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-[0.8125rem] font-medium text-fg">{label}{required && <span className="text-danger"> *</span>}</span>
      {children}
      {hint && <span className="text-xs text-fg-subtle">{hint}</span>}
    </Tag>
  );
}
