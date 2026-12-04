import type { DashboardDesign, FormKey, FormView } from '@crew/contracts';
import { phoneRules, type PhoneFormRules } from './company-rules';

export { dashboardLevelOf, phoneRules, WIDGET_CARD, widgetDesign, type PhoneFormRules } from './company-rules';
import { useEffect, useMemo, useState } from 'react';
import { useSyncVersion } from './mobile-app';
import { useSession } from './session';
import { kv } from './storage';

/**
 * Settings the Super Workspace makes for the whole company that the phone follows (1 December 2026, Kunal: "the
 * fields I choose, which will be shown into mobile application should follow the same"):
 *
 *   - Form management: each form's fields, renamed, hidden, deleted, required, in order, with their "i" text, and the
 *     fields added to it;
 *   - Admin Control Centre > Dashboard cards: the dashboard's cards removed, renamed or coloured.
 *
 * Both are loaded again whenever the phone notices a change (useSyncVersion, about every 10 seconds while open and
 * at once when the app comes back to the front), so a change shows on every phone without signing out.
 */

/** The company dashboard design (null until it arrives or when it cannot be read: the app's own design is used). */
export function useDashboardDesign(): DashboardDesign | null {
  const { api, status, me } = useSession();
  const sync = useSyncVersion();
  const key = me ? `${DESIGN_CACHE}.${me.membership.id}` : null;
  // The last design this person had on this phone (read at start, before Home is drawn), so Home opens with the
  // company's cards at once instead of the app's own and then changing a moment later.
  const [design, setDesign] = useState<DashboardDesign | null>(() => (key ? designCache.get(key) ?? null : null));
  useEffect(() => {
    if (status !== 'ready') return;
    let live = true;
    void api
      .get<{ design: DashboardDesign }>('/admin-centre/dashboard-design')
      .then((r) => {
        if (!live) return;
        setDesign(r.design);
        if (key) {
          designCache.set(key, r.design);
          void kv.set(key, JSON.stringify(r.design)).catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, status, sync, key]);
  return design;
}

const DESIGN_CACHE = 'crew.dashboardDesign';
const designCache = new Map<string, DashboardDesign>();

/** Reads the saved dashboard design into memory (the app calls this while it starts). */
export async function primeDashboardDesign(membershipId: string): Promise<void> {
  const key = `${DESIGN_CACHE}.${membershipId}`;
  if (designCache.has(key)) return;
  const raw = await kv.get(key).catch(() => null);
  if (!raw) return;
  try {
    designCache.set(key, JSON.parse(raw) as DashboardDesign);
  } catch {
    /* an unreadable copy is ignored */
  }
}

/** A form's rules from Form management, loaded when the form opens and again whenever the company changes them. */
export function useFormRules(key: FormKey | null | undefined): PhoneFormRules {
  const { api, status } = useSession();
  const sync = useSyncVersion();
  const [view, setView] = useState<FormView | null>(null);
  useEffect(() => {
    if (!key || status !== 'ready') return;
    let live = true;
    void api.get<FormView>(`/forms/${key}`).then((v) => live && setView(v)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, status, key, sync]);
  return useMemo(() => (view && view.form.key === key ? phoneRules(view.resolved, view.extras) : phoneRules(null)), [view, key]);
}
