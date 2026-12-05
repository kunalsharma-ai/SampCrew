'use client';
import {
  CALENDAR_EMOJI_CHOICES, CALENDAR_KIND_INFO, CALENDAR_MARK_KINDS, greetingFor, occasionEmoji,
  type CalendarDay, type CalendarDayKind, type CalendarMark, type CalendarMarkKind, type HolidayCalendarSettings, type HolidayCalendarView,
} from '@crew/contracts';
import { Alert, Button, Card, CardHeader, DatePicker, Dialog, EmptyState, Field, Input, Switch, cn } from '@crew/ui';
import { CalendarHeart, Info, Lock, Pencil, Plus, Settings2, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { removeMarkAction, saveCalendarSettingsAction, saveMarkAction } from './actions';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const fmt = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const SUGGESTIONS = ["New Year's Day", 'Republic Day', 'Holi', 'Good Friday', 'Eid al-Fitr', 'Independence Day', 'Raksha Bandhan', 'Janmashtami', 'Ganesh Chaturthi', 'Gandhi Jayanti', 'Dussehra', 'Diwali', 'Guru Nanak Jayanti', 'Christmas', 'Pongal', 'Onam', 'Annual Day', 'Company offsite', 'Founders Day', 'Long weekend'];
const LEGEND: CalendarDayKind[] = ['festival', 'public', 'company', 'event', 'weekend', 'weekly_off'];

/**
 * The full-year holiday calendar: twelve clickable months, the year's counts, what comes next and the list of marked
 * days. Who may mark sees "Mark a day" and can click any date; everyone else clicks a day to read what it is.
 */
export function HolidayCalendar({ view, focusDate }: { view: HolidayCalendarView; focusDate: string | null }) {
  const byDate = useMemo(() => new Map(view.days.map((d) => [d.date, d])), [view.days]);
  const marks = useMemo(() => new Map(view.marks.map((m) => [m.id, m])), [view.marks]);
  const [editing, setEditing] = useState<{ mark: CalendarMark | null; date: string } | null>(null);
  const [picked, setPicked] = useState<string | null>(focusDate);
  const upcoming = view.days.filter((d) => d.date >= view.today && d.kind !== 'weekly_off');
  const next = upcoming[0] ?? null;
  const special = view.days.filter((d) => d.kind !== 'weekly_off');

  const open = (date: string) => {
    setPicked(date);
    if (!view.canMark) return;
    const day = byDate.get(date);
    const mark = day?.markId ? marks.get(day.markId) ?? null : null;
    if (mark && !mark.canEdit) return;
    // A day from Settings' holiday calendar or a weekend: a new mark on top (it wins for the people it covers).
    setEditing({ mark, date });
  };

  const pickedDay = picked ? byDate.get(picked) ?? null : null;
  const pickedMark = pickedDay?.markId ? marks.get(pickedDay.markId) ?? null : null;

  return (
    <div className="grid gap-5" data-testid="holiday-calendar" data-can-mark={view.canMark ? 'yes' : 'no'}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <NextUp next={next} today={view.today} />
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="This year">
          {LEGEND.map((k) => (
            <div key={k} className="relative overflow-hidden rounded-2xl border border-border bg-surface p-3.5 shadow-card" data-testid={`count-${k}`}>
              <span aria-hidden className="absolute -right-3 -top-3 size-14 rounded-full opacity-15" style={{ background: CALENDAR_KIND_INFO[k].color }} />
              <span className="text-xl" aria-hidden>{CALENDAR_KIND_INFO[k].emoji}</span>
              <div className="mt-1 text-2xl font-bold tabular text-fg">{view.counts[k]}</div>
              <div className="text-[0.6875rem] font-medium text-fg-muted">{CALENDAR_KIND_INFO[k].plural}</div>
            </div>
          ))}
        </section>
      </div>

      {view.canMark ? (
        <Alert tone="info" title="Click any date to mark it">
          Mark a festival, a holiday, a company event or an extra weekend day, and click a marked day to change it. Your marks cover: <b>{view.markScope}</b>. On those days nobody is marked absent or late, and every dashboard shows a greeting.
        </Alert>
      ) : (
        <p className="flex items-center gap-2 text-[0.8125rem] text-fg-muted" data-testid="mark-blocked"><Lock className="size-4" /> {view.markBlockedReason ?? 'Holidays are marked by the Super Workspace and HR Workspaces.'} Click a day to see what it is.</p>
      )}

      <div className="flex flex-wrap items-center gap-2" aria-label="Legend">
        {LEGEND.map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-fg">
            <span className="size-2.5 rounded-full" style={{ background: CALENDAR_KIND_INFO[k].color }} aria-hidden />{CALENDAR_KIND_INFO[k].label}
          </span>
        ))}
        {view.canMark && <Button size="sm" className="ml-auto" onClick={() => setEditing({ mark: null, date: view.today.slice(0, 4) === String(view.year) ? view.today : `${view.year}-01-01` })} data-testid="mark-day"><Plus className="size-4" /> Mark a day</Button>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" data-testid="year-grid">
        {MONTHS.map((name, m) => <Month key={name} year={view.year} month={m} name={name} byDate={byDate} today={view.today} picked={picked} canMark={view.canMark} onPick={open} />)}
      </div>

      {picked && (
        <DayDetail date={picked} day={pickedDay} mark={pickedMark} canMark={view.canMark} onEdit={(mark) => setEditing({ mark, date: picked })} />
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={`Festivals, holidays and events in ${view.year}`} description="Everything marked for the year, with who it covers." />
          {special.length === 0 ? (
            <EmptyState icon={<CalendarHeart className="size-5" />} title={`Nothing marked in ${view.year} yet`} description={view.canMark ? 'Click a date on the calendar to mark the first festival or holiday.' : 'Marked days appear here as soon as they are added.'} />
          ) : (
            <ul className="grid gap-1 px-3 pb-4" data-testid="marked-list">
              {groupRuns(special).map((run) => {
                const mark = run.markId ? marks.get(run.markId) : undefined;
                const past = run.end < view.today;
                return (
                  <li key={`${run.start}-${run.name}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-bg-subtle" data-past={past || undefined} data-testid="marked-day">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `color-mix(in srgb, ${CALENDAR_KIND_INFO[run.kind].color} 16%, transparent)` }} aria-hidden>{run.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.875rem] font-semibold text-fg">{run.name}</span>
                      <span className="text-xs text-fg-muted">{run.start === run.end ? fmt(run.start, { weekday: 'long', day: 'numeric', month: 'long' }) : `${fmt(run.start)} to ${fmt(run.end)}`} · {CALENDAR_KIND_INFO[run.kind].label}{mark && mark.covers !== 'Everyone' ? ` · ${mark.covers}` : ''}{run.source === 'calendar' ? ' · from Settings' : ''}</span>
                    </span>
                    {mark?.canEdit && <Button size="sm" variant="ghost" onClick={() => setEditing({ mark, date: mark.startDate })} aria-label={`Change ${run.name}`} data-testid="edit-mark"><Pencil className="size-4" /></Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader title="Weekends" description="The regular weekly off. An extra weekend day is marked on the calendar." />
            {view.weeklyOffDescription && <p className="px-5 pb-2 text-[0.875rem] font-semibold text-fg" data-testid="weekly-off-description">{view.weeklyOffDescription}{view.weeklyOffSource === 'own' ? ' (your own weekly off)' : ''}</p>}
            <div className="flex flex-wrap gap-2 px-5 pb-5" data-testid="weekly-offs">
              {view.weeklyOffs.length ? [...view.weeklyOffs].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => (
                <span key={d} className="rounded-full bg-bg-subtle px-3 py-1 text-[0.8125rem] font-medium text-fg">🌴 {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}</span>
              )) : <span className="text-[0.8125rem] text-fg-muted">No weekly off</span>}
            </div>
            {view.canManageWeeklyOff && (
              <div className="px-5 pb-5">
                <Link href="/holidays?tab=weekly-off" className="text-[0.8125rem] font-medium text-accent hover:underline" data-testid="manage-weekly-off">Change the weekly off for everyone →</Link>
              </div>
            )}
          </Card>
          {view.canChangeSettings && <SettingsCard settings={view.settings} />}
        </div>
      </div>

      {editing && <MarkDialog key={editing.mark?.id ?? editing.date} mark={editing.mark} date={editing.date} scope={view.markScope} taken={byDate} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Consecutive days of the same mark shown as one line. */
function groupRuns(days: CalendarDay[]) {
  const out: { start: string; end: string; name: string; kind: CalendarDayKind; emoji: string; markId: string | null; source: CalendarDay['source'] }[] = [];
  for (const d of days) {
    const last = out.at(-1);
    if (last && last.name === d.name && last.kind === d.kind && between(last.end, d.date) === 1) last.end = d.date;
    else out.push({ start: d.date, end: d.date, name: d.name, kind: d.kind, emoji: d.emoji, markId: d.markId, source: d.source });
  }
  return out;
}

function NextUp({ next, today }: { next: CalendarDay | null; today: string }) {
  if (!next) {
    return (
      <section className="grid place-items-center rounded-3xl border border-dashed border-border bg-surface p-6 text-center shadow-card" data-testid="next-holiday">
        <p className="text-3xl" aria-hidden>🗓️</p>
        <p className="mt-2 text-[0.9375rem] font-semibold text-fg">No more holidays marked this year</p>
      </section>
    );
  }
  const g = greetingFor(next, 'tomorrow');
  const [c1, c2, c3] = g.theme.colors;
  const days = between(today, next.date);
  return (
    <section className="hg-card p-5" style={{ ['--hg-1' as string]: c1, ['--hg-2' as string]: c2, ['--hg-3' as string]: c3 }} data-testid="next-holiday">
      <span aria-hidden className="hg-glow hg-glow-a" />
      <span aria-hidden className="hg-shine" />
      <div className="relative z-[2] flex items-center gap-4">
        <span className="hg-orb !size-20"><span className="hg-orb-emoji !text-[2.6rem]">{next.emoji}</span></span>
        <div className="min-w-0">
          <p className="hg-eyebrow flex items-center gap-1.5"><Sparkles className="size-3.5" /> Next up</p>
          <p className="mt-1 text-2xl font-extrabold leading-tight">{next.name}</p>
          <p className="mt-1 text-sm text-white/90">{fmt(next.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {CALENDAR_KIND_INFO[next.kind].label}</p>
          <p className="mt-3 inline-flex rounded-full bg-white px-3 py-1 text-xs font-bold" style={{ color: c1 }} data-testid="next-holiday-when">{days === 0 ? 'Today!' : days === 1 ? 'Tomorrow!' : `In ${days} days`}</p>
        </div>
      </div>
    </section>
  );
}

function Month({ year, month, name, byDate, today, picked, canMark, onPick }: { year: number; month: number; name: string; byDate: Map<string, CalendarDay>; today: string; picked: string | null; canMark: boolean; onPick: (d: string) => void }) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const lead = (first + 6) % 7;
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const marked = Array.from({ length: count }, (_, i) => byDate.get(iso(year, month, i + 1))).filter((d) => d && d.kind !== 'weekly_off').length;
  return (
    <section className="rounded-2xl border border-border bg-surface p-3 shadow-card" data-testid={`month-${month + 1}`}>
      <h2 className="mb-2 flex items-center justify-between px-1 text-[0.875rem] font-semibold text-fg">{name}{marked > 0 && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-accent">{marked} special</span>}</h2>
      <div className="grid grid-cols-7 gap-0.5 text-center" role="grid" aria-label={`${name} ${year}`}>
        {WEEK.map((w) => <span key={w} className="pb-1 text-[0.625rem] font-semibold uppercase text-fg-subtle" role="columnheader">{w.slice(0, 2)}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: count }, (_, i) => {
          const date = iso(year, month, i + 1);
          const d = byDate.get(date);
          const info = d ? CALENDAR_KIND_INFO[d.kind] : null;
          const off = d?.kind === 'weekly_off';
          return (
            <button
              key={date} type="button" role="gridcell" onClick={() => onPick(date)} data-date={date} data-kind={d?.kind ?? ''} data-testid="calendar-day"
              title={d ? `${d.name} (${info!.label})` : canMark ? 'Click to mark this day' : undefined}
              aria-label={`${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}${d ? `, ${d.name}` : ''}`}
              className={cn(
                'hc-day relative grid aspect-square place-items-center rounded-lg text-[0.75rem] font-medium tabular outline-none focus-visible:ring-2 focus-visible:ring-accent',
                // Past days are not faded: faded text drops below readable contrast (e2e:contrast).
                d && !off ? 'font-bold text-white shadow-sm' : off ? 'bg-bg-subtle text-fg-muted' : date < today ? 'text-fg-muted hover:bg-bg-subtle' : 'text-fg hover:bg-bg-subtle',
                date === today && 'ring-2 ring-accent ring-offset-1 ring-offset-surface',
                picked === date && 'outline outline-2 outline-fg',
              )}
              // A shade darker than the kind's colour, so white numbers stay readable on amber and cyan too.
              style={d && !off ? { background: `color-mix(in srgb, ${info!.color} 78%, #000)` } : undefined}
            >
              <span>{i + 1}</span>
              {d && !off && <span aria-hidden className="absolute -right-1 -top-1.5 text-[0.75rem] leading-none drop-shadow">{d.emoji}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function DayDetail({ date, day, mark, canMark, onEdit }: { date: string; day: CalendarDay | null; mark: CalendarMark | null; canMark: boolean; onEdit: (m: CalendarMark | null) => void }) {
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="day-detail" aria-live="polite">
      <span className="grid size-12 place-items-center rounded-xl bg-bg-subtle text-2xl" aria-hidden>{day?.emoji ?? '📅'}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{fmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <p className="text-[0.9375rem] font-semibold text-fg">{day ? `${day.name} · ${CALENDAR_KIND_INFO[day.kind].label}` : 'A working day'}</p>
        <p className="text-xs text-fg-muted">{day ? (CALENDAR_KIND_INFO[day.kind].checkIn ? 'A working day: check in as usual.' : 'No check-in or check-out needed.') : 'Check in as usual.'}{mark ? ` Marked by ${mark.createdBy ?? 'someone'}; covers ${mark.covers.toLowerCase() === 'everyone' ? 'everyone' : mark.covers}.` : day?.source === 'calendar' ? ' From the holiday calendar in Settings.' : ''}</p>
      </div>
      {canMark && (!mark || mark.canEdit) && <Button size="sm" variant="secondary" onClick={() => onEdit(mark)} data-testid="day-detail-mark">{mark ? <><Pencil className="size-4" /> Change</> : <><Plus className="size-4" /> Mark this day</>}</Button>}
      {mark && !mark.canEdit && canMark && <span className="inline-flex items-center gap-1 text-xs text-fg-muted"><Info className="size-3.5" /> Marked for more people than you look after</span>}
    </section>
  );
}

function MarkDialog({ mark, date, scope, taken, onClose }: { mark: CalendarMark | null; date: string; scope: string | null; taken: Map<string, CalendarDay>; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [f, setF] = useState({
    kind: (mark?.kind ?? 'festival') as CalendarMarkKind,
    name: mark?.name ?? '',
    startDate: mark?.startDate ?? date,
    endDate: mark?.endDate ?? date,
    emoji: mark && mark.emoji !== occasionEmoji(mark.name, mark.kind) ? mark.emoji : '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const preview = greetingFor({ date: f.startDate, kind: f.kind, name: f.name.trim() || CALENDAR_KIND_INFO[f.kind].label, emoji: f.emoji || null }, 'today', Math.max(1, between(f.startDate, f.endDate) + 1));
  const [c1, c2, c3] = preview.theme.colors;
  const existing = !mark ? taken.get(f.startDate) : undefined;

  const save = () => start(async () => {
    setError(null);
    setFieldErrors({});
    const r = await saveMarkAction(mark?.id ?? null, { kind: f.kind, name: f.name, startDate: f.startDate, endDate: f.endDate || f.startDate, emoji: f.emoji || null });
    if (r.ok) { onClose(); router.refresh(); } else { setError(r.message ?? 'Could not save'); setFieldErrors((r.fieldErrors as Record<string, string>) ?? {}); }
  });
  const remove = () => start(async () => {
    const r = await removeMarkAction(mark!.id);
    if (r.ok) { onClose(); router.refresh(); } else setError(r.message ?? 'Could not remove');
  });

  return (
    <Dialog open onClose={onClose} size="lg" title={mark ? `Change ${mark.name}` : 'Mark a day on the holiday calendar'}
      description={scope ? `Covers: ${scope}.` : undefined}
      footer={<>
        {mark && <Button variant="ghost" onClick={remove} loading={pending} className="mr-auto text-danger" data-delete-area="attendance" data-delete={`"${mark.name}" from the holiday calendar`} data-testid="remove-mark">Remove</Button>}
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={pending} data-testid="save-mark">{mark ? 'Save' : 'Mark'}</Button>
      </>}
    >
      <div className="grid gap-4" data-testid="mark-dialog">
        {error && <Alert tone="danger">{error}</Alert>}
        {existing && existing.kind !== 'weekly_off' && <Alert tone="info">{fmt(f.startDate, { day: 'numeric', month: 'long' })} is already {existing.name}. A new mark replaces it for the people it covers.</Alert>}
        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-medium text-fg">What is the day?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup">
            {CALENDAR_MARK_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={f.kind === k} onClick={() => set('kind', k)} data-testid={`mark-kind-${k}`}
                className={cn('flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center text-xs font-semibold transition-colors', f.kind === k ? 'border-transparent text-white shadow-card' : 'border-border text-fg hover:bg-bg-subtle')}
                style={f.kind === k ? { background: CALENDAR_KIND_INFO[k].color } : undefined}>
                <span className="text-xl" aria-hidden>{CALENDAR_KIND_INFO[k].emoji}</span>{CALENDAR_KIND_INFO[k].label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-fg-muted">{CALENDAR_KIND_INFO[f.kind].description}</p>
        </fieldset>
        <Field label="Name" required error={fieldErrors.name} hint="For example Diwali, Christmas, Annual Day">
          {(p) => <Input {...p} value={f.name} onChange={(e) => set('name', e.target.value)} list="holiday-name-ideas" maxLength={80} placeholder="Diwali" data-testid="mark-name" />}
        </Field>
        <datalist id="holiday-name-ideas">{SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First day" required error={fieldErrors.startDate}>{(p) => <DatePicker {...p} value={f.startDate} onChange={(v) => setF((x) => ({ ...x, startDate: v, endDate: !x.endDate || x.endDate < v ? v : x.endDate }))} data-testid="mark-start" />}</Field>
          <Field label="Last day" error={fieldErrors.endDate} hint="The same as the first for one day">{(p) => <DatePicker {...p} value={f.endDate} min={f.startDate || undefined} onChange={(v) => set('endDate', v)} data-testid="mark-end" />}</Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-medium text-fg">Emoji <span className="font-normal text-fg-muted">(optional: one that fits the name is picked for you)</span></legend>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => set('emoji', '')} aria-pressed={!f.emoji} className={cn('rounded-lg border px-2 py-1 text-xs font-medium', !f.emoji ? 'border-accent bg-accent/10 text-accent' : 'border-border text-fg-muted')} data-testid="emoji-auto">Auto {occasionEmoji(f.name || CALENDAR_KIND_INFO[f.kind].label, f.kind)}</button>
            {CALENDAR_EMOJI_CHOICES.map((e) => (
              <button key={e} type="button" onClick={() => set('emoji', e)} aria-pressed={f.emoji === e} aria-label={`Use ${e}`} className={cn('grid size-8 place-items-center rounded-lg border text-lg', f.emoji === e ? 'border-accent bg-accent/10' : 'border-transparent hover:bg-bg-subtle')}>{e}</button>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="mb-1.5 text-[0.8125rem] font-medium text-fg">Dashboard greeting on the day</p>
          <div className="hg-card p-4" style={{ ['--hg-1' as string]: c1, ['--hg-2' as string]: c2, ['--hg-3' as string]: c3 }} data-testid="mark-preview">
            <span aria-hidden className="hg-shine" />
            <div className="relative z-[2] flex items-center gap-3">
              <span className="text-4xl" aria-hidden>{preview.emojis[0]}</span>
              <div className="min-w-0"><p className="text-base font-extrabold leading-tight">{preview.headline}</p><p className="mt-0.5 text-xs text-white/90">{preview.message}</p></div>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function SettingsCard({ settings }: { settings: HolidayCalendarSettings }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = JSON.stringify(s) !== JSON.stringify(settings);
  const row = (key: keyof HolidayCalendarSettings, title: string, hint: string) => (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <span><span className="block text-[0.8125rem] font-medium text-fg">{title}</span><span className="text-xs text-fg-muted">{hint}</span></span>
      <Switch checked={s[key]} onChange={(v) => setS((x) => ({ ...x, [key]: v }))} label={title} testId={`setting-${key}`} />
    </li>
  );
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><Settings2 className="size-4" /> Who may mark days</span>} description="Only the Super Workspace changes these." />
      <ul className="divide-y divide-border px-5">
        {row('hrMayMark', 'HR Workspaces may mark days', 'HR marks festivals and holidays for the people of its HR Workspace.')}
        {row('employeeMayMark', 'Employee Workspaces may mark days', 'Anyone in the Employee Workspace may mark days for their HR Workspace and change their own marks.')}
        {row('reminderDayBefore', 'Remind the day before', 'Dashboards greet the day before a holiday or the weekend.')}
        {row('weekendGreeting', 'Greet every weekend', 'Show the weekend greeting, not only marked days.')}
      </ul>
      <div className="flex items-center justify-end gap-3 px-5 pb-5 pt-2">
        {note && <span className={cn('text-xs', note.ok ? 'text-success' : 'text-danger')} role="status">{note.text}</span>}
        <Button size="sm" disabled={!changed} loading={pending} data-testid="save-calendar-settings" onClick={() => start(async () => {
          const r = await saveCalendarSettingsAction(s);
          setNote({ ok: r.ok, text: r.ok ? 'Saved' : r.message ?? 'Could not save' });
          if (r.ok) router.refresh();
        })}>Save</Button>
      </div>
    </Card>
  );
}
