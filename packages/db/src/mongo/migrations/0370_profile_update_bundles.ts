import type { MongoMigration } from '../migrator';

/**
 * One profile update for every change (1 December 2026, Kunal): an employee changes several sections of their profile
 * and their photo, presses Submit once, and HR gets one request to approve all, reject all, or decide change by
 * change.
 *
 * - profile_change_requests gain `sections` (every section in the update) and `version`. Older updates hold one
 *   section and stay version 1: their `sections` is that section, and each change gets an id and its section so HR can
 *   decide it on its own. Their submitted data (new_data, new_enc) is left exactly as it was.
 * - New columns (photo, field_decisions, submitted_at) start empty; `draft` and `partly_approved` join the statuses.
 * Nothing is deleted and no profile changes. Safe to run again.
 */
export const m0370ProfileUpdateBundles: MongoMigration = {
  name: '0370_profile_update_bundles',
  up: async (db) => {
    const rows = db.collection('profile_change_requests').find({ $or: [{ sections: { $exists: false } }, { version: { $exists: false } }] });
    for await (const r of rows) {
      const section = (r.section as string | null) ?? null;
      const changes = ((r.changes ?? []) as Record<string, unknown>[]).map((c) => ({
        ...c,
        id: c.id ?? `${section}.${c.field as string}`,
        section: c.section ?? section,
      }));
      await db.collection('profile_change_requests').updateOne(
        { _id: r._id },
        { $set: { sections: section ? [section] : [], version: 1, changes, submitted_at: r.submitted_at ?? r.created_at ?? null } },
      );
    }
  },
};
