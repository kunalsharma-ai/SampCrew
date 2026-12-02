'use client';
import type { ThemeChoice } from '@crew/contracts';
import { Moon, Rainbow, Sun } from 'lucide-react';
import { cn } from '../cn';

const CHOICES = [
  { key: 'light', label: 'Light', icon: Sun },
  { key: 'dark', label: 'Dark', icon: Moon },
  { key: 'multicolor', label: 'Multicolor', icon: Rainbow },
] as const;

/**
 * Light / Dark / Multicolor in the header of every workspace and the Console (1 December 2026, Kunal). Each app decides
 * where the choice is kept (the member's saved appearance on the Web Portal, this browser on the Console).
 */
export function ThemeSwitch({ value, onChange, compact = false, className }: {
  value: ThemeChoice; onChange: (choice: ThemeChoice) => void;
  /** On a phone, show only the chosen theme; tapping it moves to the next one (for headers that are already full). */
  compact?: boolean; className?: string;
}) {
  const next = CHOICES[(CHOICES.findIndex((c) => c.key === value) + 1) % CHOICES.length]!;
  const small = () => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 639px)').matches;
  return (
    <div role="radiogroup" aria-label="Theme" data-testid="theme-switch" className={cn('crew-theme-switch flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-surface/80 p-0.5 shadow-card', className)}>
      {CHOICES.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={label}
          title={compact && value === key ? `${label} theme (on a phone, tap for ${next.label})` : `${label} theme`}
          data-choice={key}
          onClick={() => {
            if (value !== key) onChange(key);
            else if (compact && small()) onChange(next.key);
          }}
          className={cn(
            'flex size-7 items-center justify-center rounded-full transition-colors sm:size-8',
            compact && value !== key && 'max-sm:hidden',
            value === key ? (key === 'multicolor' ? 'crew-multicolor-chip text-white' : 'bg-accent text-accent-fg') : 'text-fg-muted hover:bg-bg-subtle hover:text-fg',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
