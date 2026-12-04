'use client';
import { Input } from '@crew/ui';
import { Eye, EyeOff, KeyRound, ShieldAlert, Smartphone } from 'lucide-react';
import { useState } from 'react';

/**
 * "Are you sure?" before the phone app changes (Kunal, 4 December 2026: "alert message when somebody change in
 * application and publish it like are you sure ... put your password ... very attractive and attention seeking"). A
 * bold banner says what happens, then the person's own password, which the server checks before it publishes.
 * Colours: white text on dark stops only (each 7:1 or more), so it reads in Light, Dark and Multicolor.
 */
export function PublishGate({ version, changes, password, onPassword, onSubmit }: {
  version: number;
  changes: number;
  password: string;
  onPassword: (v: string) => void;
  onSubmit?: () => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <section aria-label="Confirm with your password" data-testid="publish-gate" className="overflow-hidden rounded-2xl border border-[#9d174d]/40 shadow-lg">
      <div className="relative flex items-start gap-3 bg-gradient-to-r from-[#7c2d12] via-[#9d174d] to-[#5b21b6] px-4 py-3.5 text-white">
        <span className="relative mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-white/20 motion-reduce:animate-none" />
          <ShieldAlert className="relative size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-base font-bold leading-snug">Are you sure you want to publish version {version}?</p>
          <p className="mt-0.5 text-[0.8125rem] leading-snug text-white">
            <Smartphone className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
            {changes === 1 ? 'This change reaches' : changes > 1 ? `These ${changes} changes reach` : 'It reaches'} every phone in your company within a minute.
          </p>
        </div>
      </div>
      <div className="grid gap-1.5 bg-surface px-4 py-3.5">
        <label htmlFor="publish-password" className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-fg">
          <KeyRound className="size-4 text-accent" aria-hidden /> Enter your password to confirm
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="publish-password"
            data-testid="publish-password"
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => onPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && onSubmit) { e.preventDefault(); onSubmit(); } }}
            placeholder="Your SampCrew password"
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? 'Hide password' : 'Show password'}
            aria-pressed={show}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-fg-muted hover:text-fg"
          >
            {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
        <p className="text-xs text-fg-muted">Your password is checked by the server. A wrong password publishes nothing and counts toward the sign-in lock.</p>
      </div>
    </section>
  );
}
