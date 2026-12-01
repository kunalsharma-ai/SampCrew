import { REQUEST_CENTER_SECTIONS, requestCenterCards, type RequestCenterCard, type RequestCenterIcon } from '@crew/contracts';
import { cn } from '@crew/ui';
import {
  AlarmClock, ArrowRight, Baby, Briefcase, CalendarClock, CalendarHeart, CalendarPlus, ClipboardCheck, HeartPulse, House,
  LogOut, MessageSquarePlus, Palmtree, PlaneTakeoff, Repeat, Siren, SunMedium, Sparkles, Wallet, type LucideIcon,
} from 'lucide-react';
import Link from '@/components/app-link';
import type { CSSProperties } from 'react';
import type { RequestOptions } from './types';

/** The Request Center's cards (rules in @crew/contracts request-center.ts, shared with the phone app), drawn for the Web Portal. */

const ICONS: Record<RequestCenterIcon, LucideIcon> = {
  home: House, early: LogOut, late: AlarmClock, comp_off: CalendarPlus, regularize: ClipboardCheck, on_duty: Briefcase, shift: Repeat,
  casual: Palmtree, planned: PlaneTakeoff, sick: HeartPulse, emergency: Siren, half_day: SunMedium, unpaid: Wallet, baby: Baby,
  leave: CalendarHeart, other: MessageSquarePlus, custom: Sparkles,
};

const hrefOf = (c: RequestCenterCard) => {
  if (c.target.kind === 'request') return `/requests/new?kind=${c.target.categoryKey}`;
  const q = new URLSearchParams();
  if (c.target.leaveTypeId) q.set('type', c.target.leaveTypeId);
  if (c.target.duration) q.set('duration', c.target.duration);
  return q.size ? `/leave/apply?${q}` : '/leave/apply';
};

type Card = RequestCenterCard & { href: string };

function RequestTypeCard({ c }: { c: Card }) {
  const Icon = ICONS[c.icon] ?? CalendarClock;
  return (
    <li>
      <Link
        href={c.href}
        data-testid={`center-card-${c.key}`}
        style={{ '--c': c.color } as CSSProperties}
        className="crew-req-card group relative flex h-full min-h-[10.5rem] flex-col overflow-hidden rounded-2xl border border-border bg-surface p-3 sm:min-h-[11.5rem] sm:p-4 shadow-card outline-none transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:border-[color:var(--c)] hover:shadow-pop focus-visible:ring-2 focus-visible:ring-[color:var(--c)]"
      >
        {/* The category's colour: a top strip, a soft glow and a ring, stronger on hover. */}
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-[var(--c)]" />
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-[var(--c)] opacity-[0.10] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.22]" />
        <span aria-hidden className="pointer-events-none absolute -right-4 -top-4 size-20 rounded-full border-[6px] border-[color:var(--c)] opacity-[0.07] transition-transform duration-500 group-hover:scale-110" />
        <div className="relative flex items-start justify-between gap-3">
          <span className="crew-req-icon inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white sm:size-12 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105">
            <Icon className="size-5 drop-shadow-sm sm:size-6" strokeWidth={2} aria-hidden />
          </span>
          {c.chip && <span className="crew-req-chip mt-0.5 min-w-0 truncate rounded-full px-2 py-0.5 text-[0.625rem] font-semibold sm:text-[0.6875rem]" data-testid="card-chip">{c.chip}</span>}
        </div>
        <h3 className="relative mt-2.5 text-[0.8125rem] font-semibold leading-snug text-fg sm:mt-3 sm:text-[0.9375rem]">{c.title}</h3>
        <p className="relative mt-1 line-clamp-2 text-[0.6875rem] leading-relaxed text-fg-muted sm:text-xs">{c.description}</p>
        <div className="relative mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="hidden min-w-0 items-center gap-1.5 truncate text-[0.6875rem] font-medium text-fg-subtle sm:inline-flex"><span className="size-1.5 rounded-full bg-[var(--c)]" aria-hidden />{c.tag}</span>
          <span className="crew-req-action inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold sm:text-[0.8125rem]">
            {c.action} <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-1" aria-hidden />
          </span>
        </div>
      </Link>
    </li>
  );
}

function Section({ n, id, title, description, cards, accent, cols }: { n: number; id: string; title: string; description: string; cards: Card[]; accent: string; cols: string }) {
  if (!cards.length) return null;
  return (
    <section aria-labelledby={id} className="mb-8" data-testid={`center-section-${id}`}>
      <div className="mb-3 flex items-end gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-card" style={{ background: accent }} aria-hidden>{n}</span>
        <div className="min-w-0">
          <h2 id={id} className="text-[1rem] font-semibold tracking-tight text-fg">{title}</h2>
          <p className="text-xs text-fg-muted">{description}</p>
        </div>
      </div>
      <ul className={cn('grid grid-cols-2 gap-2.5 sm:gap-3', cols)}>{cards.map((c) => <RequestTypeCard key={c.key} c={c} />)}</ul>
    </section>
  );
}

export function RequestCenter({ options }: { options: RequestOptions }) {
  const cards = requestCenterCards(options.categories, options.leaveTypes);
  const withHref = (list: RequestCenterCard[]): Card[] => list.map((c) => ({ ...c, href: hrefOf(c) }));
  const accents = { attendance: 'linear-gradient(135deg,#2563eb,#4f46e5)', leave: 'linear-gradient(135deg,#16a34a,#0d9488)', general: 'linear-gradient(135deg,#3b82f6,#64748b)' };
  const cols = { attendance: 'lg:grid-cols-3 2xl:grid-cols-5', leave: 'lg:grid-cols-3 xl:grid-cols-4', general: 'lg:grid-cols-3 xl:grid-cols-4' };
  let n = 0;
  return (
    <div data-testid="request-center">
      {(['attendance', 'leave', 'general'] as const).map((k) => (
        <Section key={k} n={cards[k].length ? ++n : 0} id={k} title={REQUEST_CENTER_SECTIONS[k].title} description={REQUEST_CENTER_SECTIONS[k].description}
          cards={withHref(cards[k])} accent={accents[k]} cols={cols[k]} />
      ))}
    </div>
  );
}
