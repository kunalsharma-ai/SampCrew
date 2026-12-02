import type { RoleTagDirectory, ShownRoleTag } from '@crew/contracts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useSession } from './session';

/** How often the open app refreshes the leadership tags (promotions and manager changes show without a restart). */
const REFRESH_MS = 5 * 60_000;

type Index = { byEmployee: Map<string, ShownRoleTag[]>; byMembership: Map<string, ShownRoleTag[]>; byName: Map<string, ShownRoleTag[]> };
const empty: Index = { byEmployee: new Map(), byMembership: new Map(), byName: new Map() };
const Ctx = createContext<Index>(empty);

/**
 * Leadership tags for every name on the phone (1 December 2026, Kunal): the one central list the Web Portal uses
 * (GET /org-hierarchy/role-tags), loaded once and shared by every screen, refreshed when the app comes back to the
 * front. Screens find a person by employee id, login id, or a name nobody else in the company has.
 */
export function RoleTagsProvider({ children }: { children: ReactNode }) {
  const { api, status } = useSession();
  const [dir, setDir] = useState<RoleTagDirectory | null>(null);
  const refresh = useCallback(() => {
    if (status !== 'ready') return;
    void api.get<RoleTagDirectory>('/org-hierarchy/role-tags').then(setDir).catch(() => undefined);
  }, [api, status]);
  useEffect(() => {
    if (status !== 'ready') { setDir(null); return; }
    refresh();
    const timer = setInterval(() => AppState.currentState === 'active' && refresh(), REFRESH_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => { clearInterval(timer); sub.remove(); };
  }, [refresh, status]);
  const index = useMemo<Index>(() => {
    if (!dir) return empty;
    const out: Index = { byEmployee: new Map(), byMembership: new Map(), byName: new Map() };
    for (const p of dir.people) {
      out.byEmployee.set(p.employeeId, p.tags);
      if (p.membershipId) out.byMembership.set(p.membershipId, p.tags);
      if (p.nameUnique) out.byName.set(p.name.trim().toLowerCase(), p.tags);
      for (const a of p.aliases) out.byName.set(a.trim().toLowerCase(), p.tags);
    }
    return out;
  }, [dir]);
  return <Ctx.Provider value={index}>{children}</Ctx.Provider>;
}

export type PersonRef = { employeeId?: string | null; membershipId?: string | null; name?: string | null };

export function usePersonTags({ employeeId, membershipId, name }: PersonRef): ShownRoleTag[] {
  const index = useContext(Ctx);
  return (employeeId && index.byEmployee.get(employeeId))
    || (membershipId && index.byMembership.get(membershipId))
    || (name && index.byName.get(name.trim().toLowerCase()))
    || [];
}
