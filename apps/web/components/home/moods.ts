import type { TeamStatusView } from '@crew/contracts';

/** A face per kind of day with how many people have it (kept out of the client modules so server pages can call it). */
export interface MoodCount { key: string; emoji: string; label: string; count: number; href?: string }

/** Today's team mood from Team Status (30 November 2026, Kunal): late is a worried face, leaving early a concerned one. */
export function teamMoods(pulse: TeamStatusView | null, mine = false): MoodCount[] | undefined {
  if (!pulse) return undefined;
  const at = (q: string) => `/team-status${q || mine ? '?' : ''}${[q, mine ? 'mine=1' : ''].filter(Boolean).join('&')}`;
  return [
    { key: 'great', emoji: '😄', label: 'on time', count: pulse.highlights.onTime, href: at('status=checked_in') },
    { key: 'late', emoji: '😟', label: 'came in late', count: pulse.highlights.late, href: at('') },
    { key: 'early_out', emoji: '😕', label: 'left early', count: pulse.highlights.earlyOut, href: at('status=checked_out') },
    { key: 'break', emoji: '☕', label: 'on a break', count: pulse.counts.on_break, href: at('status=on_break') },
    { key: 'home', emoji: '🏡', label: 'from home', count: pulse.counts.wfh, href: at('status=wfh') },
    { key: 'leave', emoji: '🌴', label: 'on leave', count: pulse.counts.on_leave, href: at('status=on_leave') },
    { key: 'absent', emoji: '😶', label: 'absent', count: pulse.counts.absent, href: at('status=absent') },
  ].filter((m) => m.count > 0);
}
