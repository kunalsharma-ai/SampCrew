'use client';
import type { RoleTagDirectory, ShownRoleTag } from '@crew/contracts';
import { createContext, useContext, useMemo } from 'react';
import { RoleTags } from './role-tags';

/**
 * Leadership tags next to every name (1 December 2026, Kunal): one central list (GET /org-hierarchy/role-tags) is
 * loaded once per page by the app layout, and every screen that shows a person asks it, by employee id, login
 * (membership) id, or, when the screen only has a name, by that name if nobody else in the company has it. So a tag
 * given, taken away or earned through the hierarchy shows the same everywhere on the next page load, and no module
 * keeps its own copy.
 */
type Index = { byEmployee: Map<string, ShownRoleTag[]>; byMembership: Map<string, ShownRoleTag[]>; byName: Map<string, ShownRoleTag[]> };

const Ctx = createContext<Index | null>(null);

export function RoleTagsProvider({ directory, children }: { directory: RoleTagDirectory | null; children: React.ReactNode }) {
  const index = useMemo<Index>(() => {
    const byEmployee = new Map<string, ShownRoleTag[]>();
    const byMembership = new Map<string, ShownRoleTag[]>();
    const byName = new Map<string, ShownRoleTag[]>();
    for (const p of directory?.people ?? []) {
      byEmployee.set(p.employeeId, p.tags);
      if (p.membershipId) byMembership.set(p.membershipId, p.tags);
      if (p.nameUnique) byName.set(p.name.trim().toLowerCase(), p.tags);
      for (const a of p.aliases) byName.set(a.trim().toLowerCase(), p.tags);
    }
    return { byEmployee, byMembership, byName };
  }, [directory]);
  return <Ctx.Provider value={index}>{children}</Ctx.Provider>;
}

export type PersonRef = { employeeId?: string | null; membershipId?: string | null; name?: string | null };

/** A person's tags from the central list, or [] (also outside the app, where there is no list). */
export function usePersonTags({ employeeId, membershipId, name }: PersonRef): ShownRoleTag[] {
  const index = useContext(Ctx);
  if (!index) return [];
  return (employeeId && index.byEmployee.get(employeeId))
    || (membershipId && index.byMembership.get(membershipId))
    || (name && index.byName.get(name.trim().toLowerCase()))
    || [];
}

/** The tags beside a name. Pass the ids the screen has; a name alone works when it is unique in the company. */
export function PersonTags({ size = 'xs', max = 2, className, ...who }: PersonRef & { size?: 'xs' | 'sm' | 'md'; max?: number; className?: string }) {
  const tags = usePersonTags(who);
  return <RoleTags tags={tags} size={size} max={max} className={className} />;
}

/** A name followed by its tags, wrapping under it on a narrow screen. */
export function PersonName({ name, size = 'xs', max = 2, className, employeeId, membershipId, children }: PersonRef & { name: string; size?: 'xs' | 'sm' | 'md'; max?: number; className?: string; children?: React.ReactNode }) {
  const tags = usePersonTags({ employeeId, membershipId, name });
  return (
    <span className={['inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5', className].filter(Boolean).join(' ')}>
      <span className="min-w-0">{children ?? name}</span>
      <RoleTags tags={tags} size={size} max={max} />
    </span>
  );
}
