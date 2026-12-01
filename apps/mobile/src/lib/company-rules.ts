import { type DashboardDesign, type DashboardLevel, designedCard, designLevelOf, type ExtraField, type ResolvedFormField } from '@crew/contracts';

/**
 * The pure part of following the Super Workspace's choices on the phone (see company-settings.ts for the hooks that
 * load them): which dashboard card each Home widget is, and a form's rules as the phone's forms read them.
 */

/** Which company dashboard card each phone Home widget stands for, per dashboard. */
export const WIDGET_CARD: Record<DashboardLevel, Record<string, string>> = {
  employee: {
    'attendance.today': 'hero', 'attendance.summary': 'month_summary', 'attendance.calendar': 'calendar', 'leave.balance': 'leave', 'leave.pending': 'leave',
    'learning.assigned': 'learning', 'tasks.pending': 'attention', 'approvals.pending': 'attention', 'notifications.unread': 'activity',
  },
  hr: {
    'attendance.team': 'monitoring', 'approvals.pending': 'action_center', 'leave.balance': 'leave', 'leave.pending': 'leave', 'learning.assigned': 'learning',
    'announcements.latest': 'communication', 'chat.recent': 'communication',
  },
};

/** The company dashboard a person's phone Home follows: HR Workspace (and Super Workspace) or Employee Workspace. */
export function dashboardLevelOf(levels: Parameters<typeof designLevelOf>[0]): DashboardLevel {
  return designLevelOf(levels) === 'employee' ? 'employee' : 'hr';
}

/** A Home widget as the company designed its card: hidden, its name (null: the app's own) and colour (null: the app's). */
export function widgetDesign(design: DashboardDesign | null, level: DashboardLevel, widget: string): { hidden: boolean; label: string | null; color: string | null } {
  const card = WIDGET_CARD[level][widget];
  if (!design || !card) return { hidden: false, label: null, color: null };
  const d = designedCard(design, level, card);
  const own = design[level]?.[card];
  return { hidden: d.hidden, label: own?.label ?? null, color: own?.color ?? null };
}

export interface PhoneFormRules {
  /** True once the company's rules arrived (until then the form shows its built-in fields). */
  loaded: boolean;
  show(key: string): boolean;
  required(key: string, builtIn?: boolean): boolean;
  label(key: string, builtIn: string): string;
  hint(key: string, builtIn?: string): string | undefined;
  placeholder(key: string, builtIn?: string): string | undefined;
  /** The "i" text set in Form management. */
  info(key: string): string | null;
  /** The fields' order on the form: sort a list of keys with it. */
  order(keys: readonly string[]): string[];
  /** Fields added to the form in Form management, shown and in order. */
  extras: ExtraField[];
}

/** A form's rules as the phone's forms read them (pure: tested in company-settings.spec.ts). */
export function phoneRules(resolved: readonly ResolvedFormField[] | null, extras: readonly ExtraField[] = []): PhoneFormRules {
  const by = new Map((resolved ?? []).map((r) => [r.key, r]));
  return {
    loaded: resolved !== null,
    show: (k) => by.get(k)?.visible ?? true,
    required: (k, b = false) => {
      const r = by.get(k);
      return r ? r.visible && r.required : b;
    },
    label: (k, b) => {
      const r = by.get(k);
      return r && r.label !== r.builtInLabel ? r.label : b;
    },
    hint: (k, b) => by.get(k)?.hint ?? b,
    placeholder: (k, b) => by.get(k)?.placeholder || b,
    info: (k) => by.get(k)?.info ?? null,
    order: (keys) => [...keys].sort((a, b) => (by.get(a)?.order ?? 999) - (by.get(b)?.order ?? 999)),
    extras: extras.filter((f) => !f.deleted && f.visible),
  };
}

