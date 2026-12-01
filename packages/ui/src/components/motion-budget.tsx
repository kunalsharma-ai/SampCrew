'use client';
import { useEffect } from 'react';

/**
 * Lets decorative looping animations come to rest (1 December 2026, Kunal: "lot of RAM", "avoid unnecessary animations
 * that affect performance"). Floating orbs, shines, drifting glows and twinkles play when a page opens, then finish the
 * cycle they are in and stop, instead of redrawing the screen 60 times a second for as long as the page stays open.
 * An idle dashboard kept the processor about 10% busy only for these.
 *
 * Nothing is removed or redesigned: each animation still plays as designed for its first seconds, and ends on its
 * own resting frame. Kept running, because they say something: loaders and spinners, live and "pending" pings and the
 * running-break pulse (see KEEP), and anything inside [data-motion-keep]. With the "Cinematic" motion setting every
 * animation keeps playing as before. (The clock's blinking colon rests too: it alone made the browser restyle the
 * page 60 times a second; the clock itself still updates every second.)
 *
 * It works on any CSS animation by name pattern, so animations added later are covered without changes here.
 */
const KEEP = /^(spin|ping|pulse|bounce|crew-sweep|pl-|wm-ping|wi-|ec-ping|ec-fly)/;

function settle() {
  if (document.documentElement.dataset.motion === 'cinematic') return;
  if (typeof document.getAnimations !== 'function') return;
  for (const a of document.getAnimations()) {
    const name = (a as CSSAnimation).animationName;
    if (!name || KEEP.test(name)) continue;
    const effect = a.effect as KeyframeEffect | null;
    if (!effect || effect.getTiming().iterations !== Infinity) continue;
    const target = effect.target as Element | null;
    if (target?.closest?.('[data-motion-keep]')) continue;
    // Finish the cycle in progress; an alternating one finishes on the way back, so it rests where it started.
    const current = Number(effect.getComputedTiming().currentIteration ?? 0);
    const direction = effect.getTiming().direction;
    const odd = direction === 'alternate' || direction === 'alternate-reverse';
    effect.updateTiming({ iterations: odd ? current + (current % 2 === 0 ? 2 : 1) : current + 1 });
  }
}

export function MotionBudget({ afterMs = 6000 }: { afterMs?: number }) {
  useEffect(() => {
    let timer: number | null = null;
    // Once some seconds after the page (or new content on it) appears; never more often than that.
    const schedule = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        settle();
      }, afterMs);
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [afterMs]);
  return null;
}
