'use client';
import type { HelpWalkthroughView } from '@crew/contracts';
import { Button } from '@crew/ui';
import { X } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { walkthroughDoneAction, walkthroughForPageAction } from './help/actions';

type Box = { top: number; left: number; width: number; height: number };

/** The element a step points at: a data-tour name, or a CSS selector. Null when it is not on screen. */
function boxOf(target: string): Box | null {
  if (!target) return null;
  let el: HTMLElement | null = null;
  try {
    el = document.querySelector<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`) ?? (/[#.[\s>]/.test(target) ? document.querySelector<HTMLElement>(target) : null);
  } catch {
    el = null;
  }
  if (!el) return null;
  let r = el.getBoundingClientRect();
  if (!r.width && el.firstElementChild) r = el.firstElementChild.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * Module walkthroughs (Help & Support): the first time someone opens a module, a short guided walkthrough points at
 * the page's real controls. The Console Admin team writes and switches them off (Console > Help content >
 * Walkthroughs); each person sees a version once, and can replay it from the module help button or Help & Support >
 * Interactive tutorials (?tour=key). It waits for the first-login tour to end, and stays out of browser automation
 * unless a test asks for it (localStorage crew-tour = on), like the first-login tour.
 */
export function WalkthroughRunner({ firstTourDone }: { firstTourDone: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get('tour');
  const [w, setW] = useState<HelpWalkthroughView | null>(null);
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);

  const load = useCallback(
    async (force: boolean) => {
      let automated = false;
      try {
        automated = Boolean(navigator.webdriver) && localStorage.getItem('crew-tour') !== 'on';
      } catch {}
      if (automated && !force) return;
      const r = await walkthroughForPageAction(pathname);
      if (!r.ok || !r.data?.walkthrough) {
        setW(null);
        return;
      }
      if (r.data.seen && !force) {
        setW(null);
        return;
      }
      setStep(0);
      setW(r.data.walkthrough);
    },
    [pathname],
  );

  useEffect(() => {
    setW(null);
    if (!firstTourDone && !asked) return;
    // Give the page a moment to draw what the steps point at.
    const t = window.setTimeout(() => void load(Boolean(asked)), 600);
    return () => window.clearTimeout(t);
  }, [pathname, asked, firstTourDone, load]);

  useEffect(() => {
    const replay = () => void load(true);
    window.addEventListener('crew-walkthrough-replay', replay);
    return () => window.removeEventListener('crew-walkthrough-replay', replay);
  }, [load]);

  const current = w?.steps[step] ?? null;
  const measure = useCallback(() => setBox(current ? boxOf(current.target) : null), [current]);
  useLayoutEffect(() => {
    if (!current) return;
    measure();
    const el = current.target ? document.querySelector(`[data-tour="${CSS.escape(current.target)}"]`) : null;
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const t = window.setTimeout(measure, 350);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.clearTimeout(t);
    };
  }, [current, measure]);

  if (!w || !current) return null;
  const last = step === w.steps.length - 1;
  const finish = (outcome: 'completed' | 'dismissed') => {
    void walkthroughDoneAction(w.key, w.version, outcome);
    setW(null);
  };

  const W = 320;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let style: React.CSSProperties = { left: Math.max(16, (vw - W) / 2), top: Math.max(16, vh / 2 - 90) };
  if (box) {
    const tall = box.height > vh * 0.6;
    if (tall) style = { left: Math.min(box.left + box.width + 12, vw - W - 16), top: Math.min(Math.max(16, box.top + 80), vh - 220) };
    else style = { left: Math.min(Math.max(16, box.left + box.width / 2 - W / 2), vw - W - 16), top: box.top + box.height + 12 > vh - 200 ? Math.max(16, box.top - 200) : box.top + box.height + 12 };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] print:hidden" data-testid="walkthrough" data-key={w.key}>
      {box && (
        <div
          aria-hidden
          className="absolute rounded-xl ring-2 ring-accent ring-offset-2 ring-offset-bg transition-all duration-200"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.35)' }}
        />
      )}
      {!box && <div aria-hidden className="absolute inset-0 bg-black/35" />}
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="walkthrough-title"
        className="pointer-events-auto absolute w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-surface-raised p-4 shadow-pop animate-fade-in"
        style={style}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-accent">
              {w.title} · {step + 1} of {w.steps.length}
            </div>
            <h2 id="walkthrough-title" className="mt-0.5 text-[0.9375rem] font-semibold">
              {current.title}
            </h2>
          </div>
          <button type="button" onClick={() => finish('dismissed')} className="rounded-md p-1 text-fg-subtle hover:bg-bg-subtle hover:text-fg" aria-label="Close the walkthrough">
            <X className="size-4" />
          </button>
        </div>
        <p className="mt-1.5 text-[0.8125rem] text-fg-muted">{current.body}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-[0.6875rem] text-fg-subtle">Replay it any time from Help</span>
          <span className="flex gap-1.5">
            {step > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setStep(step - 1)} data-testid="walkthrough-back">
                Back
              </Button>
            )}
            {step === 0 && (
              <Button size="sm" variant="secondary" onClick={() => finish('dismissed')} data-testid="walkthrough-skip">
                Skip
              </Button>
            )}
            <Button size="sm" onClick={() => (last ? finish('completed') : setStep(step + 1))} data-testid="walkthrough-next">
              {last ? 'Finish' : 'Next'}
            </Button>
          </span>
        </div>
      </div>
    </div>
  );
}
