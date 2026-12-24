'use client';
import { Switch } from '@crew/ui';
import type { ComponentProps } from 'react';

/** The shared Switch names itself only for screen readers; Email Studio shows the name beside it. */
export function LabeledSwitch(props: ComponentProps<typeof Switch>) {
  return (
    <span className="flex items-center gap-2 text-sm">
      <Switch {...props} />
      <span className={props.disabled ? 'text-fg-muted' : undefined}>{props.label}</span>
    </span>
  );
}
