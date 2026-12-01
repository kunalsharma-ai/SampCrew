'use client';
import type { HolidayGreeting, HolidayGreetings } from '@crew/contracts';
import { CalendarHeart, CheckCircle2, Clock, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

/** Fixed positions so the server and the browser draw the same sparkles (no random numbers). */
const FLOATERS = [
  { l: 4, t: 18, s: 1.5, d: 7.5, w: 0 }, { l: 14, t: 70, s: 1.1, d: 9, w: 1.2 }, { l: 27, t: 8, s: 1.3, d: 8.2, w: 2.1 },
  { l: 39, t: 78, s: 0.95, d: 10, w: 0.6 }, { l: 52, t: 12, s: 1.2, d: 7.8, w: 3.1 }, { l: 63, t: 74, s: 1.4, d: 9.4, w: 1.8 },
  { l: 74, t: 20, s: 1.05, d: 8.6, w: 0.3 }, { l: 84, t: 64, s: 1.35, d: 7.2, w: 2.6 }, { l: 93, t: 30, s: 1.15, d: 9.8, w: 1.4 },
  { l: 46, t: 46, s: 0.85, d: 11, w: 4 }, { l: 20, t: 40, s: 0.9, d: 10.5, w: 3.5 }, { l: 88, t: 8, s: 0.9, d: 8.8, w: 2.4 },
];
const CONFETTI = Array.from({ length: 22 }, (_, i) => ({ l: (i * 37) % 100, d: 3.8 + ((i * 7) % 5) * 0.55, w: ((i * 13) % 20) / 4, r: (i * 47) % 360, c: i % 5 }));
const CONFETTI_COLORS = ['#fde047', '#f9a8d4', '#86efac', '#93c5fd', '#fdba74'];

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The festive dashboard greeting (holiday calendar, 1 December 2026): on a holiday or weekend, and the day before as a
 * reminder, a 3D-tilting banner in the occasion's colours with floating emojis and confetti that says no check-in or
 * check-out is needed. Pure CSS animation (no images, no libraries), still when the person prefers reduced motion.
 * Closing it hides it for that day on this browser.
 */
export function HolidayGreetingBanner({ greetings, className }: { greetings: HolidayGreetings | null; className?: string }) {
  const main = greetings?.today ?? greetings?.tomorrow ?? null;
  const next = greetings?.today && greetings.tomorrow ? greetings.tomorrow : null;
  const key = main ? `crew-holiday-greeting:${main.date}:${main.when}` : '';
  const [hidden, setHidden] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      if (key && localStorage.getItem(key) === 'closed') setHidden(true);
    } catch {
      // Storage blocked: the greeting simply shows.
    }
  }, [key]);
  if (!main || hidden) return null;
  const g: HolidayGreeting = main;
  const [c1, c2, c3] = g.theme.colors;
  const style = { '--hg-1': c1, '--hg-2': c2, '--hg-3': c3 } as CSSProperties;
  const close = () => {
    try { localStorage.setItem(key, 'closed'); } catch { /* not kept */ }
    setHidden(true);
  };
  // A gentle 3D tilt that follows the pointer (desktop only; nothing runs while the pointer is away).
  const tilt = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = card.current;
    if (!el || e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--hg-rx', `${(-y * 6).toFixed(2)}deg`);
    el.style.setProperty('--hg-ry', `${(x * 8).toFixed(2)}deg`);
  };
  const untilt = () => {
    card.current?.style.setProperty('--hg-rx', '0deg');
    card.current?.style.setProperty('--hg-ry', '0deg');
  };
  const emojis = g.emojis.length ? g.emojis : ['🎉'];
  return (
    <section
      aria-label={g.when === 'today' ? 'Today is a holiday' : 'Holiday reminder'}
      data-testid="holiday-greeting" data-kind={g.kind} data-when={g.when}
      className={`hg-stage mb-5 ${className ?? ''}`} style={style}
    >
      <div ref={card} className="hg-card" onPointerMove={tilt} onPointerLeave={untilt}>
        <span aria-hidden className="hg-glow hg-glow-a" />
        <span aria-hidden className="hg-glow hg-glow-b" />
        <span aria-hidden className="hg-shine" />
        <span aria-hidden className="hg-confetti-layer">
          {CONFETTI.map((c, i) => <i key={i} style={{ left: `${c.l}%`, animationDuration: `${c.d}s`, animationDelay: `${c.w}s`, background: CONFETTI_COLORS[c.c], rotate: `${c.r}deg` }} />)}
        </span>
        <span aria-hidden className="hg-floaters">
          {FLOATERS.map((f, i) => (
            <span key={i} style={{ left: `${f.l}%`, top: `${f.t}%`, fontSize: `${f.s}rem`, animationDuration: `${f.d}s`, animationDelay: `-${f.w}s` }}>{emojis[(i + 1) % emojis.length]}</span>
          ))}
        </span>
        <div className="hg-content">
          <div aria-hidden className="hg-orb">
            <span className="hg-ring" />
            <span className="hg-ring hg-ring-2" />
            <span className="hg-orb-emoji">{emojis[0]}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="hg-eyebrow">
              {g.when === 'today' ? 'Today' : 'Tomorrow'} · {dayLabel(g.date)}
            </p>
            <h2 className="hg-headline" data-testid="holiday-greeting-headline">{g.headline}</h2>
            <p className="hg-message" data-testid="holiday-greeting-message">{g.message}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {g.checkInNeeded ? (
                <span className="hg-chip"><Clock className="size-3.5" /> Check in as usual</span>
              ) : (
                <span className="hg-chip hg-chip-strong" data-testid="holiday-greeting-no-checkin"><CheckCircle2 className="size-3.5" /> No check-in or check-out {g.when === 'today' ? 'today' : 'tomorrow'}</span>
              )}
              {g.spanDays > 1 && <span className="hg-chip">🗓️ {g.spanDays}-day break</span>}
              {next && <span className="hg-chip">Tomorrow: {next.name} {next.emojis[0]}</span>}
              <Link href={`/holidays?year=${g.date.slice(0, 4)}`} className="hg-chip hg-link"><CalendarHeart className="size-3.5" /> Holiday calendar</Link>
            </div>
          </div>
        </div>
        <button type="button" onClick={close} className="hg-close" aria-label="Hide this greeting for today" data-testid="holiday-greeting-close"><X className="size-4" /></button>
      </div>
    </section>
  );
}
