import type { MongoMigration } from '../migrator';

/**
 * SampConnect v2 (28 December 2026, Kunal's master prompt "connect any Samp app to SampConnect chat" v2.0, chosen
 * "follow v2 fully"): one connection code, proved emails, Console admins as guests, plan dates, Super Workspace
 * switches per person or team.
 *
 * - sam_connect_orgs: org_version 0 (every company is sent once more, now with emailProved, so SampConnect can join an
 *   existing organization and put old doubles together), guests 0, no plan_hash yet.
 * - sam_connect_people: off false (nobody switched off).
 * - sam_connect_guests (new, platform): from the schema sync.
 * The workplace notice rules and per-level switches of 23 December (sam_connect_orgs.settings,
 * sam_connect_people.notify_prefs) are no longer read; they are left as they were. Nothing is deleted. Safe to run again.
 */
export const m0700SamConnectV2: MongoMigration = {
  name: '0700_sam_connect_v2',
  up: async (db) => {
    const orgs = db.collection('sam_connect_orgs');
    await orgs.updateMany({ org_version: { $exists: false } }, { $set: { org_version: 0 } });
    await orgs.updateMany({ guests: { $exists: false } }, { $set: { guests: 0 } });
    await db.collection('sam_connect_people').updateMany({ off: { $exists: false } }, { $set: { off: false } });
  },
};
