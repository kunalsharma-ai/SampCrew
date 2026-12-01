import type { MongoMigration } from '../migrator';

/**
 * Central access sync (1 December 2026, Kunal): every change to what people may use, at any level (Console, Super
 * Workspace, HR Workspace), is recorded and delivered to the workspaces below it in real time.
 *
 * - access_sync_events: one row per change, with its delivery status, retries and the HR Workspaces and people it reached.
 * - access_versions: each workspace's access version (phones reload their access when it moves).
 * - access_edit_revisions: the edit guard of the access editors (two admins saving the same screen).
 * All three start empty and only grow from new changes; nothing existing is rewritten or deleted. Safe to run again.
 */
export const m0420AccessSync: MongoMigration = {
  name: '0420_access_sync',
  up: async () => {
    // Schema only: the collections, validators and indexes come from the schema sync.
  },
};
