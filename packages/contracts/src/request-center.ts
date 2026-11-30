import type { RequestCategory } from './requests';

/**
 * The Request Center (28 November 2026): every request a person can raise, as colourful cards in three sections.
 * The cards come from what is configured, never from a fixed list: the request categories the Super Workspace switched
 * on for the person's level (Settings > Requests & approvals), the leave types open to them (Leave management), and any
 * category an administrator adds, which shows under General requests with the same card design. The Web Portal and
 * the phone app both draw these cards, each with its own icon set (`icon` names a picture, not a glyph).
 */

export type RequestCenterIcon =
  | 'home' | 'early' | 'late' | 'comp_off' | 'regularize' | 'on_duty' | 'shift' | 'casual' | 'planned' | 'sick' | 'emergency' | 'half_day'
  | 'unpaid' | 'baby' | 'leave' | 'other' | 'custom';

export interface RequestCenterCard {
  /** Stable key for tests and analytics: the category key, or leave-<code>, leave-half-day, leave-other. */
  key: string;
  section: 'attendance' | 'leave' | 'general';
  title: string;
  description: string;
  color: string;
  icon: RequestCenterIcon;
  chip: string | null;
  tag: string;
  action: 'Raise request' | 'Apply now';
  /** What the card opens: a request category, or the leave form (a type, half day, or any type). */
  target: { kind: 'request'; categoryKey: string } | { kind: 'leave'; leaveTypeId?: string; duration?: 'half' };
}

export interface RequestCenterLeaveType {
  id: string; name: string; code: string; color: string; available: string | null; allowHalfDay: boolean; kind: string; paid?: boolean;
}

export const REQUEST_CENTER_SECTIONS = {
  attendance: { title: 'Attendance & work arrangement', description: 'Work from home, leaving early, arriving late, comp off and fixing your attendance.' },
  leave: { title: 'Apply for leave', description: 'Pick the leave you need. Your balance is on each card, and nothing is booked until it is fully approved.' },
  general: { title: 'General requests', description: 'Anything that does not fit above, and request types your company adds.' },
} as const;

/** Each attendance kind's colour and picture, in the order they show. */
const ATTENDANCE: Record<string, { color: string; icon: RequestCenterIcon }> = {
  wfh: { color: '#2563eb', icon: 'home' },
  early_leave: { color: '#f97316', icon: 'early' },
  late_coming: { color: '#9333ea', icon: 'late' },
  comp_off: { color: '#0d9488', icon: 'comp_off' },
  attendance_regularization: { color: '#4f46e5', icon: 'regularize' },
  on_duty: { color: '#0369a1', icon: 'on_duty' },
  shift_change: { color: '#be185d', icon: 'shift' },
};
const ATTENDANCE_ORDER = Object.keys(ATTENDANCE);

/** A leave type's look, from its name and code (the type's own settings decide everything else). */
export function leaveTypeLook(t: Pick<RequestCenterLeaveType, 'name' | 'code' | 'color' | 'paid'>): { color: string; icon: RequestCenterIcon; description: string; order: number } {
  const n = ` ${t.name} ${t.code} `.toLowerCase();
  if (/casual|\scl\s/.test(n)) return { color: '#16a34a', icon: 'casual', description: 'Short leave for personal matters, full day or half day.', order: 1 };
  if (/privilege|earned|permanent|annual|\spl\s|\sel\s|\sal\s/.test(n)) return { color: '#1d4ed8', icon: 'planned', description: 'Planned leave for holidays and time away.', order: 2 };
  if (/sick|medical|\ssl\s/.test(n)) return { color: '#dc2626', icon: 'sick', description: 'When you are unwell. Add a medical note if your policy asks for one.', order: 3 };
  if (/emergency/.test(n)) return { color: '#ea580c', icon: 'emergency', description: 'Urgent or unforeseen personal circumstances. Your approvers are told at once.', order: 4 };
  if (/without pay|unpaid|\slwp\s|\slop\s/.test(n) || t.paid === false) return { color: '#64748b', icon: 'unpaid', description: 'Time off without pay, when your paid leave is used up.', order: 6 };
  if (/maternity/.test(n)) return { color: '#db2777', icon: 'baby', description: 'Before and after childbirth, as your company policy sets out.', order: 7 };
  if (/paternity/.test(n)) return { color: '#0891b2', icon: 'baby', description: 'Time with your new child, as your company policy sets out.', order: 8 };
  return { color: t.color || '#ca8a04', icon: 'leave', description: `Apply for ${t.name.toLowerCase()}.`, order: 9 };
}

const daysLeft = (v: string | null) => {
  if (v === null) return null;
  const n = Number(v);
  return `${n % 1 ? n.toFixed(1) : n} day${n === 1 ? '' : 's'} left`;
};

/** The cards for a person: their switched-on categories and the leave types open to them. */
export function requestCenterCards(categories: RequestCategory[], leaveTypes: RequestCenterLeaveType[]): Record<RequestCenterCard['section'], RequestCenterCard[]> {
  const attendance: RequestCenterCard[] = categories
    .filter((c) => !c.custom && ATTENDANCE[c.kind])
    .sort((a, b) => ATTENDANCE_ORDER.indexOf(a.kind) - ATTENDANCE_ORDER.indexOf(b.kind))
    .map((c) => ({
      key: c.key, section: 'attendance', title: c.label, description: c.description, ...ATTENDANCE[c.kind]!,
      chip: c.timing === 'days' ? 'One or more days' : c.kind === 'attendance_regularization' ? 'Past day' : 'Single day',
      tag: 'Attendance', action: 'Raise request', target: { kind: 'request', categoryKey: c.key },
    }));

  const leaveOn = categories.some((c) => c.kind === 'leave');
  const types = leaveOn ? leaveTypes.filter((t) => t.kind !== 'wfh' && t.kind !== 'comp_off') : [];
  const leave: RequestCenterCard[] = [...types]
    .sort((a, b) => leaveTypeLook(a).order - leaveTypeLook(b).order || a.name.localeCompare(b.name))
    .map((t) => {
      const look = leaveTypeLook(t);
      return {
        key: `leave-${t.code.toLowerCase()}`, section: 'leave', title: t.code && !t.name.includes(`(${t.code})`) ? `${t.name} (${t.code})` : t.name,
        description: look.description, color: look.color, icon: look.icon, chip: daysLeft(t.available) ?? (t.paid === false ? 'Unpaid' : 'Paid'),
        tag: t.paid === false ? 'Unpaid leave' : 'Paid leave', action: 'Apply now', target: { kind: 'leave', leaveTypeId: t.id },
      };
    });
  // Half-Day Leave after the first four when any type allows half days, and Other Leave last.
  if (types.some((t) => t.allowHalfDay)) {
    leave.splice(Math.min(4, leave.length), 0, {
      key: 'leave-half-day', section: 'leave', title: 'Half-Day Leave', description: 'Morning or afternoon off. The duration is worked out for you.',
      color: '#7c3aed', icon: 'half_day', chip: 'First or second half', tag: 'Half day', action: 'Apply now', target: { kind: 'leave', duration: 'half' },
    });
  }
  if (types.length) {
    leave.push({
      key: 'leave-other', section: 'leave', title: 'Other Leave', description: 'Any other leave type your company offers, with its policy shown as you apply.',
      color: '#ca8a04', icon: 'leave', chip: `${types.length} type${types.length === 1 ? '' : 's'}`, tag: 'Leave', action: 'Apply now', target: { kind: 'leave' },
    });
  }

  const general: RequestCenterCard[] = categories
    .filter((c) => c.custom || (!ATTENDANCE[c.kind] && c.kind !== 'leave' && c.kind !== 'leave_cancellation'))
    .sort((a, b) => Number(a.custom) - Number(b.custom))
    .map((c) => ({
      key: c.key, section: 'general', title: c.custom ? c.label : 'Other Requests',
      description: c.custom ? c.description : 'Anything else, in your own words: a title, the details, dates if they matter and documents.',
      color: c.custom ? c.color || '#475569' : '#3b82f6', icon: c.custom ? 'custom' : 'other', chip: c.custom ? 'Added by your company' : 'Flexible',
      tag: 'General', action: 'Raise request', target: { kind: 'request', categoryKey: c.key },
    }));
  return { attendance, leave, general };
}
