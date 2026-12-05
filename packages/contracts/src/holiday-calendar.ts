import { z } from 'zod';

/**
 * Holiday calendar and dashboard greetings (Kunal, 1 December 2026).
 *
 * One clickable full-year calendar that every level sees (Super, HR and Employee Workspace). The Super Workspace and
 * HR Workspaces click a date to mark a festival, a public or company holiday, a company event or an extra weekend
 * day, and change or remove it later. HR Workspaces mark days while the Super Workspace allows it (on by default);
 * Employee Workspaces mark days only when the Super Workspace turns that on.
 *
 * Marks are stored as work schedule entries (work-schedules.ts) for everyone, so the attendance engine, the leave day
 * count and every calendar follow them: on a holiday or weekend nobody is marked absent or late and leave does not
 * count the day. A company event is shown and greeted, but the day stays a working day.
 *
 * On a holiday or weekend, and the day before as a reminder, every dashboard and My Day (web and phone) shows a
 * festive greeting that fits the occasion and says no check-in or check-out is needed.
 */

export const CALENDAR_MARK_KINDS = ['festival', 'public', 'company', 'event', 'weekend'] as const;
export type CalendarMarkKind = (typeof CALENDAR_MARK_KINDS)[number];

/** What a day on the calendar is: a mark, or the regular weekly off. */
export type CalendarDayKind = CalendarMarkKind | 'weekly_off';

export interface CalendarKindInfo {
  label: string;
  /** Plural, for the legend and counts. */
  plural: string;
  description: string;
  emoji: string;
  /** Background colour of the day on the calendar (works on light and dark). */
  color: string;
  /** Whether people check in on the day. */
  checkIn: boolean;
}

export const CALENDAR_KIND_INFO: Record<CalendarDayKind, CalendarKindInfo> = {
  festival: { label: 'Festival', plural: 'Festivals', description: 'A festival holiday (Diwali, Christmas, Eid, Holi ...). Nobody checks in; leave does not count the day.', emoji: '🪔', color: '#db2777', checkIn: false },
  public: { label: 'Public holiday', plural: 'Public holidays', description: 'A national or public holiday. Nobody checks in; leave does not count the day.', emoji: '🏖️', color: '#dc2626', checkIn: false },
  company: { label: 'Company holiday', plural: 'Company holidays', description: 'A holiday the company gives. Nobody checks in; leave does not count the day.', emoji: '🎊', color: '#7c3aed', checkIn: false },
  event: { label: 'Company event', plural: 'Company events', description: 'A celebration or event (Annual Day, offsite, town hall). Shown and greeted on every dashboard; people check in as usual.', emoji: '🎈', color: '#d97706', checkIn: true },
  weekend: { label: 'Extra weekend day', plural: 'Extra weekend days', description: 'An extra off day (a long weekend or bridge day). Nobody checks in; leave does not count the day.', emoji: '😎', color: '#0891b2', checkIn: false },
  weekly_off: { label: 'Weekend', plural: 'Weekends', description: 'The regular weekly off.', emoji: '🌴', color: '#64748b', checkIn: false },
};

/** The stored work schedule fields of a mark kind. */
export function markToSchedule(kind: CalendarMarkKind): { dayType: 'holiday' | 'weekly_off' | 'event'; holidayKind: 'festival' | 'public' | 'company' | null } {
  if (kind === 'event') return { dayType: 'event', holidayKind: null };
  if (kind === 'weekend') return { dayType: 'weekly_off', holidayKind: null };
  return { dayType: 'holiday', holidayKind: kind };
}

/** The mark kind of a stored work schedule entry (null for WFH and special working days, which are not marks). */
export function scheduleToMark(dayType: string, holidayKind: string | null | undefined): CalendarMarkKind | null {
  if (dayType === 'event') return 'event';
  if (dayType === 'weekly_off') return 'weekend';
  if (dayType === 'holiday') return holidayKind === 'festival' || holidayKind === 'public' ? holidayKind : 'company';
  return null;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
/** One mark covers at most this many days (a festival week, a year-end shutdown). */
export const CALENDAR_MARK_MAX_DAYS = 31;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

/** Marking (or changing) a day or a few days on the holiday calendar. */
export const calendarMarkInput = z.object({
  kind: z.enum(CALENDAR_MARK_KINDS),
  name: z.string().trim().min(2, 'Give the day a name of at least 2 characters').max(80),
  startDate: isoDate,
  /** The last day (the same as the first for one day). */
  endDate: isoDate.optional(),
  /** The emoji shown with the day; left empty, one that fits the name is used. */
  emoji: z.string().trim().max(16).nullable().optional(),
}).strict().superRefine((v, ctx) => {
  const end = v.endDate ?? v.startDate;
  if (end < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The last day is before the first' });
  else if (days(v.startDate, end) > CALENDAR_MARK_MAX_DAYS) ctx.addIssue({ code: 'custom', path: ['endDate'], message: `One mark covers at most ${CALENDAR_MARK_MAX_DAYS} days` });
});
export type CalendarMarkInput = z.input<typeof calendarMarkInput>;

export const calendarYearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }).strict();

/** The Super Workspace's choices for the holiday calendar. */
export const holidayCalendarSettingsInput = z.object({
  /** HR Workspaces may mark and change days (on by default). */
  hrMayMark: z.boolean(),
  /** Employee Workspaces may mark and change days (off by default). */
  employeeMayMark: z.boolean(),
  /** Show the greeting the day before a holiday as a reminder. */
  reminderDayBefore: z.boolean(),
  /** Greet the regular weekend too (not only marked days). */
  weekendGreeting: z.boolean(),
}).strict();
export type HolidayCalendarSettings = z.infer<typeof holidayCalendarSettingsInput>;
export const DEFAULT_HOLIDAY_CALENDAR_SETTINGS: HolidayCalendarSettings = { hrMayMark: true, employeeMayMark: false, reminderDayBefore: true, weekendGreeting: true };

/** One marked (or weekly off) day of the calendar, as the viewer sees it. */
export interface CalendarDay {
  date: string;
  kind: CalendarDayKind;
  name: string;
  emoji: string;
  /** Where it comes from: a mark on this calendar, the holiday calendar in Settings, or the weekly offs. */
  source: 'mark' | 'calendar' | 'weekly';
  /** The mark (work schedule entry) id, for marks. */
  markId: string | null;
}

/** A mark (one entry, possibly over several days) as listed on the calendar. */
export interface CalendarMark {
  id: string;
  kind: CalendarMarkKind;
  name: string;
  emoji: string;
  startDate: string;
  endDate: string;
  /** "Everyone", or the HR Workspaces it covers. */
  covers: string;
  canEdit: boolean;
  createdBy: string | null;
  updatedAt: string;
}

export interface HolidayCalendarView {
  year: number;
  today: string;
  /** The weekdays off (0 Sunday to 6 Saturday) of the viewer, or of the company. */
  weeklyOffs: number[];
  /** Issue #156: how the weekly off reads ("Sunday and the 2nd and 4th Saturday") and where it comes from. */
  weeklyOffDescription?: string;
  weeklyOffSource?: 'company' | 'hr_workspace' | 'own' | 'holiday_calendar';
  /** The Super Workspace and HR Workspaces set weekly offs on the Weekly off tab. */
  canManageWeeklyOff?: boolean;
  /** Every holiday, festival, event and weekend day of the year for the viewer (or the company). */
  days: CalendarDay[];
  /** The marks of the year the viewer sees, with whether they may change each one. */
  marks: CalendarMark[];
  settings: HolidayCalendarSettings;
  /** Whether the viewer may mark days, and why not when they may not. */
  canMark: boolean;
  markBlockedReason: string | null;
  /** Who the viewer's new marks cover ("Everyone in the company" or their HR Workspaces). */
  markScope: string | null;
  /** Only the Super Workspace changes the settings. */
  canChangeSettings: boolean;
  counts: Record<CalendarDayKind, number>;
}

// ------------------------------------------------------------------------------------------------ greetings

export type GreetingWhen = 'today' | 'tomorrow';

/** The festive dashboard greeting for a holiday or weekend (today, or tomorrow as a reminder). */
export interface HolidayGreeting {
  date: string;
  when: GreetingWhen;
  kind: CalendarDayKind;
  name: string;
  /** Emojis for the animation (the first is the big one). */
  emojis: string[];
  headline: string;
  message: string;
  /** Whether people check in on the day (false on holidays and weekends). */
  checkInNeeded: boolean;
  /** Colours of the banner, from the occasion. */
  theme: OccasionTheme;
  /** How many days the break lasts (a long weekend: 3). */
  spanDays: number;
}

export interface HolidayGreetings {
  today: HolidayGreeting | null;
  tomorrow: HolidayGreeting | null;
}

export interface OccasionTheme {
  key: string;
  /** Three gradient stops, dark enough for white text. */
  colors: [string, string, string];
  emojis: string[];
}

/** Festivals and occasions recognised by name, each with its emojis and colours. Order matters (first match wins). */
const OCCASIONS: { key: string; match: RegExp; emojis: string[]; colors: [string, string, string] }[] = [
  { key: 'christmas', match: /christmas|x-?mas|noel/i, emojis: ['🎄', '🎅', '🎁', '⛄', '❄️', '🔔', '✨'], colors: ['#b91c1c', '#15803d', '#14532d'] },
  { key: 'new_year', match: /new\s*year|nye|hogmanay/i, emojis: ['🎆', '🥂', '🎉', '✨', '🎇', '🕛'], colors: ['#1e1b4b', '#6d28d9', '#c026d3'] },
  { key: 'diwali', match: /diwali|deepavali|dipawali|deepawali/i, emojis: ['🪔', '🎆', '✨', '🪅', '🍬', '🌟'], colors: ['#9a3412', '#d97706', '#7c2d12'] },
  { key: 'holi', match: /\bholi\b|dhulandi|dhuleti|rangwali/i, emojis: ['🎨', '🌈', '💦', '🌸', '💛', '💚'], colors: ['#db2777', '#7c3aed', '#0891b2'] },
  { key: 'eid', match: /\beid\b|ramadan|ramzan|bakrid|muharram|id-ul|id ul/i, emojis: ['🌙', '🕌', '⭐', '✨', '🤲', '🍲'], colors: ['#065f46', '#0f766e', '#1e3a8a'] },
  { key: 'independence', match: /independence|republic|gandhi|jayanti|national day|flag/i, emojis: ['🇮🇳', '🎖️', '🕊️', '🎉', '✨'], colors: ['#c2410c', '#1e3a8a', '#15803d'] },
  { key: 'navratri', match: /navratri|durga|dussehra|dasara|vijaya/i, emojis: ['🏹', '🪔', '🌺', '💃', '🔥', '✨'], colors: ['#be123c', '#c2410c', '#7e22ce'] },
  { key: 'ganesh', match: /ganesh|ganpati|vinayak/i, emojis: ['🐘', '🌺', '🪔', '🍬', '✨'], colors: ['#c2410c', '#b91c1c', '#a16207'] },
  { key: 'harvest', match: /pongal|sankranti|lohri|baisakhi|vaisakhi|bihu|onam|harvest/i, emojis: ['🌾', '🪁', '🔥', '🌞', '🍚', '🌸'], colors: ['#a16207', '#15803d', '#c2410c'] },
  { key: 'rakhi', match: /raksha|rakhi|bhai dooj|bhaidooj/i, emojis: ['🧵', '💝', '🍬', '🌸', '✨'], colors: ['#be185d', '#c2410c', '#7c3aed'] },
  { key: 'janmashtami', match: /janmashtami|krishna/i, emojis: ['🦚', '🎶', '🧈', '🌸', '✨'], colors: ['#1e40af', '#0f766e', '#7c3aed'] },
  { key: 'guru', match: /guru|nanak|gurpurab|buddha|mahavir|ram navami|good friday|easter|christ/i, emojis: ['🙏', '🕊️', '🌼', '🕯️', '✨'], colors: ['#92400e', '#b45309', '#1e3a8a'] },
  { key: 'thanksgiving', match: /thanksgiving/i, emojis: ['🦃', '🍂', '🥧', '🌽', '🍁'], colors: ['#9a3412', '#b45309', '#7c2d12'] },
  { key: 'halloween', match: /halloween/i, emojis: ['🎃', '👻', '🦇', '🍬', '🕸️'], colors: ['#c2410c', '#4c1d95', '#111827'] },
  { key: 'labour', match: /labou?r|may day|workers/i, emojis: ['🛠️', '💪', '🎉', '🌻'], colors: ['#b91c1c', '#c2410c', '#1e3a8a'] },
  { key: 'anniversary', match: /anniversary|foundation|founders|birthday/i, emojis: ['🎂', '🥳', '🎈', '🎁', '🎉'], colors: ['#7c3aed', '#db2777', '#d97706'] },
  { key: 'offsite', match: /offsite|off-site|outing|picnic|trip|retreat/i, emojis: ['🚌', '🏕️', '🌄', '🎒', '☀️'], colors: ['#0f766e', '#0891b2', '#15803d'] },
  { key: 'party', match: /party|annual day|celebration|gala|fest|town ?hall|award/i, emojis: ['🎉', '🎤', '🏆', '🍰', '🎈', '🪩'], colors: ['#6d28d9', '#db2777', '#d97706'] },
];

const KIND_THEME: Record<CalendarDayKind, { colors: [string, string, string]; emojis: string[] }> = {
  festival: { colors: ['#be185d', '#c2410c', '#7c3aed'], emojis: ['🪔', '🎉', '✨', '🎆', '🌸'] },
  public: { colors: ['#b91c1c', '#c2410c', '#9d174d'], emojis: ['🏖️', '🎉', '☀️', '🍹', '✨'] },
  company: { colors: ['#6d28d9', '#4338ca', '#be185d'], emojis: ['🎊', '🥳', '🎁', '🎉', '✨'] },
  event: { colors: ['#b45309', '#c2410c', '#7c3aed'], emojis: ['🎈', '🎉', '🎤', '🍰', '🪩'] },
  weekend: { colors: ['#0e7490', '#0f766e', '#1d4ed8'], emojis: ['😎', '🏖️', '🌴', '☀️', '🍹'] },
  weekly_off: { colors: ['#0e7490', '#0369a1', '#4338ca'], emojis: ['😎', '🌴', '☀️', '🏖️', '🛋️', '🍿'] },
};

/** The colours and emojis that fit an occasion: from its name first (Christmas, Diwali, Eid ...), else its kind. */
export function occasionTheme(name: string, kind: CalendarDayKind, emoji?: string | null): OccasionTheme {
  const hit = kind === 'weekly_off' ? undefined : OCCASIONS.find((o) => o.match.test(name));
  const base = hit ?? { key: kind, ...KIND_THEME[kind] };
  const own = emoji?.trim();
  const emojis = own ? [own, ...base.emojis.filter((e) => e !== own)] : [...base.emojis];
  return { key: base.key, colors: base.colors, emojis };
}

/** The emoji shown for a day: the one chosen, else the one that fits the name, else the kind's. */
export function occasionEmoji(name: string, kind: CalendarDayKind, emoji?: string | null): string {
  return emoji?.trim() || (kind === 'weekly_off' ? CALENDAR_KIND_INFO.weekly_off.emoji : occasionTheme(name, kind).emojis[0] ?? CALENDAR_KIND_INFO[kind].emoji);
}

/** Emojis offered in the mark dialog. */
export const CALENDAR_EMOJI_CHOICES = ['🎄', '🪔', '🎆', '🎨', '🌙', '🇮🇳', '🌾', '🪁', '🐘', '🏹', '🦚', '🙏', '🎉', '🎊', '🥳', '🎂', '🎈', '🎤', '🏆', '🏖️', '😎', '🌴', '☀️', '🎃', '🦃', '🍰'] as const;

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The words of a greeting. Holidays and weekends say no check-in or check-out is needed; a company event says to
 * check in as usual.
 */
export function greetingFor(day: { date: string; kind: CalendarDayKind; name: string; emoji?: string | null }, when: GreetingWhen, spanDays = 1): HolidayGreeting {
  const info = CALENDAR_KIND_INFO[day.kind];
  const theme = occasionTheme(day.name, day.kind, day.emoji);
  const big = theme.emojis[0] ?? info.emoji;
  const off = !info.checkIn;
  const long = spanDays >= 3 ? ` A ${spanDays}-day break!` : spanDays === 2 ? ' Two days off!' : '';
  let headline: string;
  let message: string;
  if (day.kind === 'weekly_off' || day.kind === 'weekend') {
    const extra = day.kind === 'weekend' ? `${day.name}: ` : '';
    headline = when === 'today' ? `${extra}It's the weekend! ${big}` : `${extra}Weekend starts tomorrow ${big}`;
    message = when === 'today'
      ? `Relax and recharge.${long} No check-in or check-out needed today.`
      : `Wrap up today and enjoy your break.${long} No check-in or check-out needed tomorrow.`;
  } else if (day.kind === 'event') {
    headline = when === 'today' ? `${day.name} is today! ${big}` : `${day.name} is tomorrow! ${big}`;
    message = when === 'today' ? 'Join the celebration. It is a working day, so check in as usual.' : `Get ready for ${longDate(day.date)}. It is a working day, so check in as usual.`;
  } else {
    const happy = day.kind === 'festival' || /christmas|new year|diwali|holi|eid|pongal|onam|navratri|dussehra|lohri|baisakhi|thanksgiving|easter/i.test(day.name);
    headline = when === 'today' ? (happy ? `Happy ${day.name}! ${big}` : `Today is ${day.name}! ${big}`) : `Tomorrow is ${day.name}! ${big}`;
    message = when === 'today'
      ? `Today is a holiday.${long} You don't need to check in or check out. Enjoy your day!`
      : `Tomorrow (${longDate(day.date)}) is a holiday.${long} No check-in or check-out needed tomorrow.`;
  }
  return { date: day.date, when, kind: day.kind, name: day.name, emojis: theme.emojis, headline, message, checkInNeeded: !off, theme, spanDays };
}

/** How many days off in a row start at `date` (a holiday followed by the weekend counts as one break). */
export function breakLength(daysByDate: ReadonlyMap<string, { kind: CalendarDayKind }>, date: string): number {
  let n = 0;
  for (let d = date; ; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) {
    const k = daysByDate.get(d)?.kind;
    if (!k || CALENDAR_KIND_INFO[k].checkIn) break;
    n++;
    if (n > 60) break;
  }
  return n;
}

/**
 * Today's and tomorrow's greetings from the viewer's calendar days. Tomorrow is shown only as a reminder before a
 * day off (or event) that today is not already part of, and only when the settings allow it.
 */
export function greetingsFrom(daysByDate: ReadonlyMap<string, CalendarDay>, today: string, settings: Pick<HolidayCalendarSettings, 'reminderDayBefore' | 'weekendGreeting'>): HolidayGreetings {
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const pick = (d: string) => {
    const day = daysByDate.get(d);
    if (!day) return null;
    if (day.kind === 'weekly_off' && !settings.weekendGreeting) return null;
    return day;
  };
  const t = pick(today);
  const n = pick(tomorrow);
  const todayG = t ? greetingFor(t, 'today', breakLength(daysByDate, today)) : null;
  // The reminder: tomorrow is a different occasion than today (a working day before a holiday, or Friday before the weekend).
  const sameBreak = t && n && !CALENDAR_KIND_INFO[t.kind].checkIn && !CALENDAR_KIND_INFO[n.kind].checkIn && (t.kind === n.kind && t.name === n.name);
  const tomorrowG = n && settings.reminderDayBefore && !sameBreak && !(t && !CALENDAR_KIND_INFO[t.kind].checkIn && n.kind === 'weekly_off')
    ? greetingFor(n, 'tomorrow', breakLength(daysByDate, tomorrow))
    : null;
  return { today: todayG, tomorrow: tomorrowG };
}
