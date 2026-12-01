import { GRANTABLE_SECTIONS } from '@crew/contracts';
import type { MongoMigration } from '../migrator';

/**
 * Employee Workspace sections (30 November 2026): the Super Workspace gives every Employee Workspace a predefined set
 * of sections and adds or removes one for one person; HR Workspaces no longer choose pages for a new employee.
 *
 * Pages left unticked under "Page access" when someone was registered (issue #86) were kept as withheld pages
 * (member_module_assignments.withheld_features). They become the person's removed sections, so the Super Workspace
 * sees them under Workspaces > Employee Workspaces as "Removed" and can give them back with one click. What each
 * person can open does not change. Modules withheld by an HR Workspace stay where they are. Safe to run again.
 */
export const m0270WorkspaceSections: MongoMigration = {
  name: '0270_workspace_sections',
  up: async (db) => {
    const c = db.collection('member_module_assignments');
    const rows = await c.find({ withheld_features: { $elemMatch: { $regex: '\\.' } } }, { projection: { withheld_features: 1, removed_sections: 1 } }).toArray();
    for (const r of rows) {
      const withheld = new Set((r.withheld_features ?? []) as string[]);
      const removed = GRANTABLE_SECTIONS.filter((s) => s.parts.length && s.parts.every((p) => withheld.has(p))).map((s) => s.key);
      const moved = new Set(GRANTABLE_SECTIONS.filter((s) => removed.includes(s.key)).flatMap((s) => [...s.parts]));
      // Pages from the old page access list that do not make a whole section (team attendance) stay withheld.
      const keep = [...withheld].filter((k) => !moved.has(k)).sort();
      await c.updateOne({ _id: r._id }, { $set: { withheld_features: keep, removed_sections: [...new Set([...((r.removed_sections ?? []) as string[]), ...removed])].sort() } });
    }
    await c.updateMany({ added_sections: { $exists: false } }, { $set: { added_sections: [] } });
    await c.updateMany({ removed_sections: { $exists: false } }, { $set: { removed_sections: [] } });
    await c.updateMany({ sections_version: { $exists: false } }, { $set: { sections_version: 0 } });
  },
};
