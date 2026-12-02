import type { DashboardDesign, FormKey, FormView } from '@crew/contracts';
import { phoneRules, type PhoneFormRules } from './company-rules';

export { dashboardLevelOf, phoneRules, WIDGET_CARD, widgetDesign, type PhoneFormRules } from './company-rules';
import { useEffect, useMemo, useState } from 'react';
import { useSyncVersion } from './mobile-app';
import { useSession } from './session';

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
  const { api, status } = useSession();
  const sync = useSyncVersion();
  const [design, setDesign] = useState<DashboardDesign | null>(null);
  useEffect(() => {
    if (status !== 'ready') return;
    let live = true;
    void api.get<{ design: DashboardDesign }>('/admin-centre/dashboard-design').then((r) => live && setDesign(r.design)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, status, sync]);
  return design;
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
