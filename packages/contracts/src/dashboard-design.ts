import { z } from 'zod';
import { HOME_COUNT_CARDS, HOME_SECTIONS } from './experience';

/**
 * Dashboard design (1 December 2026, Kunal): the Super Workspace designs the cards of the HR Workspace dashboard and
 * of the Employee Workspace's My Day for the whole company: it removes cards, renames them and picks their colours.
 * An HR Workspace may do the same when the Super Workspace hands it "Dashboard cards" (ADMIN_SWITCHES.dashboards).
 *
 * Everyone can still hide cards for themselves in Settings > Home dashboard; that only narrows what the company design
 * shows, it never brings back a card the company removed.
 */

export const DASHBOARD_LEVELS = ['hr', 'employee'] as const;
export type DashboardLevel = (typeof DASHBOARD_LEVELS)[number];
export const DASHBOARD_LEVEL_LABEL: Record<DashboardLevel, string> = { hr: 'HR Workspace dashboard', employee: 'Employee Workspace (My Day)' };

export interface DashboardCardDef {
  key: string;
  label: string;
  /** Count card (a figure at the top) or section (a panel below). */
  kind: 'count' | 'section';
  /** The colour SampCrew uses when the company picks none. */
  color: string;
  description: string;
}

const HR_COUNT_COLORS: Record<string, string> = { employees: '#0d9488', present: '#16a34a', working: '#0891b2', absent: '#e11d48', leave: '#8b5cf6', late: '#f59e0b', missing: '#ea580c', wfh: '#2563eb' };
const HR_SECTION_COLORS: Record<string, string> = { action_center: '#dc2626', monitoring: '#0891b2', trend: '#4f46e5', calendar: '#0d9488', leave: '#8b5cf6', people: '#2563eb', learning: '#ca8a04', communication: '#db2777', quick_actions: '#475569' };

export const DASHBOARD_CARDS: Record<DashboardLevel, readonly DashboardCardDef[]> = {
  hr: [
    ...HOME_COUNT_CARDS.map((c) => ({ key: c.key, label: c.label, kind: 'count' as const, color: HR_COUNT_COLORS[c.key] ?? '#2563eb', description: 'A figure at the top of the dashboard.' })),
    ...HOME_SECTIONS.map((c) => ({ key: c.key, label: c.label, kind: 'section' as const, color: HR_SECTION_COLORS[c.key] ?? '#2563eb', description: 'A panel below the figures.' })),
  ],
  employee: [
    { key: 'hero', label: 'Today: greeting, clock and check-in', kind: 'section', color: '#2563eb', description: 'The greeting with the live clock and the check-in, break and check-out buttons.' },
    { key: 'today_status', label: "Today's status", kind: 'count', color: '#0891b2', description: 'Check-in time, hours and today’s attendance status.' },
    { key: 'team_mood', label: 'Your department today', kind: 'section', color: '#f97316', description: 'How the colleagues of the department are doing today.' },
    { key: 'attention', label: "Today's attention", kind: 'section', color: '#dc2626', description: 'What needs the person today.' },
    { key: 'month_summary', label: 'This month', kind: 'section', color: '#4f46e5', description: 'Days present, late, on leave and absent this month.' },
    { key: 'calendar', label: 'Attendance calendar', kind: 'section', color: '#0d9488', description: 'The month as a colour calendar.' },
    { key: 'rewards', label: 'Attendance rewards', kind: 'section', color: '#ca8a04', description: 'Attendance rewards set by HR.' },
    { key: 'leave', label: 'Leave', kind: 'section', color: '#8b5cf6', description: 'Leave balances and leave coming up.' },
    { key: 'learning', label: 'My learning', kind: 'section', color: '#16a34a', description: 'Learning assigned, in progress and completed.' },
    { key: 'activity', label: 'Recent activity', kind: 'section', color: '#475569', description: 'What the person did in SampCrew lately.' },
  ],
};

export interface DashboardCardDesign {
  /** Removed from the dashboard for everyone at that level. */
  hidden?: boolean;
  /** The company's own name for the card. */
  label?: string;
  /** The company's own colour (#rrggbb). */
  color?: string;
}

export interface DashboardDesign {
  hr: Record<string, DashboardCardDesign>;
  employee: Record<string, DashboardCardDesign>;
}
export const EMPTY_DASHBOARD_DESIGN: DashboardDesign = { hr: {}, employee: {} };

export interface DashboardDesignView {
  design: DashboardDesign;
  cards: typeof DASHBOARD_CARDS;
  canChange: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

const cardDesign = z.object({
  hidden: z.boolean().optional(),
  label: z.string().trim().min(1).max(40).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour').optional(),
}).strict();

export const dashboardDesignInput = z.object({
  level: z.enum(DASHBOARD_LEVELS),
  cards: z.record(z.string().regex(/^[a-z_]{2,40}$/), cardDesign),
}).strict().superRefine((v, ctx) => {
  const keys = new Set(DASHBOARD_CARDS[v.level].map((c) => c.key));
  for (const k of Object.keys(v.cards)) if (!keys.has(k)) ctx.addIssue({ code: 'custom', path: ['cards', k], message: `Not a card of the ${DASHBOARD_LEVEL_LABEL[v.level]}` });
  if (DASHBOARD_CARDS[v.level].every((c) => v.cards[c.key]?.hidden)) ctx.addIssue({ code: 'custom', path: ['cards'], message: 'Keep at least one card on the dashboard' });
});
export type DashboardDesignInput = z.infer<typeof dashboardDesignInput>;

/** Reads a stored design leniently: unknown cards and bad values are dropped. */
export function normaliseDashboardDesign(raw: unknown): DashboardDesign {
  const out: DashboardDesign = { hr: {}, employee: {} };
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  for (const level of DASHBOARD_LEVELS) {
    const cards = (r[level] && typeof r[level] === 'object' ? r[level] : {}) as Record<string, unknown>;
    for (const def of DASHBOARD_CARDS[level]) {
      const parsed = cardDesign.safeParse(cards[def.key]);
      if (parsed.success && Object.keys(parsed.data).length) out[level][def.key] = parsed.data;
    }
  }
  return out;
}

/** A card as the company designed it: shown or not, its name and its colour. */
export function designedCard(design: DashboardDesign | null | undefined, level: DashboardLevel, key: string): { hidden: boolean; label: string; color: string } {
  const def = DASHBOARD_CARDS[level].find((c) => c.key === key);
  const d = design?.[level]?.[key];
  return { hidden: Boolean(d?.hidden), label: d?.label ?? def?.label ?? key, color: d?.color ?? def?.color ?? '#2563eb' };
}
