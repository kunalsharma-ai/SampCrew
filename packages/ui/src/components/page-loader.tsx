import type { CSSProperties } from 'react';
import { cn } from '../cn';

/** The letters of the word under the mark, split so each one can rise in turn. */
const WORD = ['S', 'a', 'm', 'p', 'C', 'r', 'e', 'w'] as const;

/**
 * The SampCrew loader: the logo's three people circle, gather and glow while a page loads, with the word and a moving
 * bar underneath. It is the one loader for every level (Console, Super, HR and Employee Workspace).
 *
 * - Fast loads do not flash: the loader stays invisible for the first 350 ms (pure CSS, so it also works while the
 *   server is still streaming and before any script has run).
 * - People who ask for less motion get the still logo and a still bar, faded in after the same short wait.
 * - Screen readers hear "Loading" once (role status), not the decorative artwork.
 *
 * `page` sits inside the menu and top bar; `screen` covers the whole window (first load, before the shell exists).
 * No hooks, so it renders from server and client components alike (the apps show it from their PagePending).
 */
export function PageLoader({
  variant = 'page',
  label = 'Loading',
  hint,
  className,
  testId = 'page-loading',
}: {
  variant?: 'page' | 'screen';
  /** What screen readers hear, also shown as the small line under the word. */
  label?: string;
  /** Optional second line, for example "Opening your workspace". */
  hint?: string;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid={testId}
      data-variant={variant}
      className={cn('pl', variant === 'screen' ? 'pl-screen' : 'pl-page', className)}
    >
      <div className="pl-stage" aria-hidden="true">
        <span className="pl-halo" />
        <span className="pl-ripple" style={{ '--i': 0 } as CSSProperties} />
        <span className="pl-ripple" style={{ '--i': 1 } as CSSProperties} />
        <svg className="pl-mark" viewBox="-7 -7 78 78" width="112" height="112" focusable="false">
          <defs>
            <linearGradient id="pl-ga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FB7185" /><stop offset="1" stopColor="#F472B6" /></linearGradient>
            <linearGradient id="pl-gb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F472B6" /><stop offset="1" stopColor="#8B5CF6" /></linearGradient>
            <linearGradient id="pl-gc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8B5CF6" /><stop offset="1" stopColor="#FB7185" /></linearGradient>
            <linearGradient id="pl-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FB7185" /><stop offset=".5" stopColor="#F472B6" /><stop offset="1" stopColor="#8B5CF6" /></linearGradient>
            <linearGradient id="pl-hl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".55" stopColor="#fff" stopOpacity="0" /></linearGradient>
          </defs>
          {/* The orbit: a bright arc chasing round the mark, and a faint track under it. */}
          <circle cx="32" cy="32" r="37" fill="none" stroke="currentColor" strokeOpacity=".08" strokeWidth="2" />
          <circle className="pl-arc" cx="32" cy="32" r="37" fill="none" stroke="url(#pl-ring)" strokeWidth="2.6" strokeLinecap="round" pathLength="100" strokeDasharray="28 72" />
          <g className="pl-spark-orbit"><circle cx="32" cy="-5" r="1.9" fill="#F472B6" /></g>
          <g className="pl-spark-orbit pl-spark-2"><circle cx="32" cy="-5" r="1.4" fill="#8B5CF6" /></g>
          <g className="pl-spin">
            <g className="pl-p pl-p1"><circle cx="32" cy="21" r="15" fill="url(#pl-ga)" opacity=".85" /><circle cx="32" cy="21" r="15" fill="url(#pl-hl)" /></g>
            <g className="pl-p pl-p2"><circle cx="21" cy="41" r="15" fill="url(#pl-gb)" opacity=".85" /><circle cx="21" cy="41" r="15" fill="url(#pl-hl)" /></g>
            <g className="pl-p pl-p3"><circle cx="43" cy="41" r="15" fill="url(#pl-gc)" opacity=".85" /><circle cx="43" cy="41" r="15" fill="url(#pl-hl)" /></g>
          </g>
          <circle className="pl-core" cx="32" cy="34" r="4.5" fill="#fff" />
        </svg>
      </div>
      <div className="pl-word" aria-hidden="true">
        {WORD.map((ch, i) => (
          <span key={i} className={cn('pl-ch', i >= 4 && 'pl-ch-crew')} style={{ '--i': i } as CSSProperties}>{ch}</span>
        ))}
      </div>
      <p className="pl-tag" aria-hidden="true">People, simplified.</p>
      <div className="pl-bar" aria-hidden="true"><span /></div>
      <p className="pl-label">
        {label}
        <span className="pl-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>
      </p>
      {hint && <p className="pl-hint">{hint}</p>}
    </div>
  );
}
