import { effectiveSections, employeeDefaults, PAGE_ACCESS_CHOICES, removedSectionsFor, type PageAccessKey } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';

/** Every section a page access choice covers. */
const COVERED = new Set(PAGE_ACCESS_CHOICES.flatMap((c) => [...c.sections] as string[]));

/**
 * Page access for one person (issue #86), kept since 30 November 2026 as Employee Workspace sections: the choices left
 * unticked become the person's removed sections (member_module_assignments.removed_sections), next to anything else
 * the Super Workspace added or removed for them (those are not touched). Only the Super Workspace calls this.
 * Nothing is stored for someone without a login. Returns false when there is no login.
 */
export async function setPageAccess(tx: TenantTx, employeeId: string, given: readonly string[], by: string): Promise<boolean> {
  const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { membership_id: 1 } });
  if (!e?.membership_id) return false;
  const removed = removedSectionsFor(given);
  const current = await tx.collection('member_module_assignments').findOne({ membership_id: e.membership_id });
  const keepRemoved = ((current?.removed_sections ?? []) as string[]).filter((k) => !COVERED.has(k));
  const added = ((current?.added_sections ?? []) as string[]).filter((k) => !removed.includes(k));
  const next = { removed_sections: [...new Set([...keepRemoved, ...removed])].sort(), added_sections: added.sort(), updated_by_membership_id: by };
  if (current) {
    await tx.collection('member_module_assignments').updateOne({ id: current.id }, { $set: { ...next, sections_version: ((current.sections_version as number | undefined) ?? 0) + 1 } });
  } else if (removed.length) {
    await tx.collection('member_module_assignments').insert({ membership_id: e.membership_id, withheld_features: [], version: 1, sections_version: 1, ...next });
  }
  return true;
}

/** The choices currently on for a person (all of a choice's sections on), or null without a login. */
export async function pageAccessOf(tx: TenantTx, employeeId: string): Promise<PageAccessKey[] | null> {
  const e = await tx.collection('employees').findOne({ id: employeeId }, { projection: { membership_id: 1 } });
  if (!e?.membership_id) return null;
  const a = await tx.collection('member_module_assignments').findOne({ membership_id: e.membership_id }, { projection: { added_sections: 1, removed_sections: 1 } });
  const company = await tx.collection('workspace_modules').findOne({ key: 'workspace' }, { projection: { employee_default_sections: 1 } });
  const on = new Set(effectiveSections(employeeDefaults(company?.employee_default_sections as string[] | null | undefined), (a?.added_sections ?? []) as string[], (a?.removed_sections ?? []) as string[]));
  return PAGE_ACCESS_CHOICES.filter((c) => c.sections.every((k) => on.has(k))).map((c) => c.key);
}
