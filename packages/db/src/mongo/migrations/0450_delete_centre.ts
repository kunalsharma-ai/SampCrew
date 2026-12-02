import type { MongoMigration } from '../migrator';

/**
 * Delete centre and Recently deleted (1 December 2026, Kunal).
 *
 * - New collections delete_batches (one row per password-confirmed delete or bulk delete) and deleted_items (what the
 *   delete removed or changed, so it can be restored for 30 days). Both start empty.
 * - Delete permissions for HR Workspaces stay the delete.<area> switches in level_permissions (Workspace Permissions
 *   and the Admin Control Centre write the same switches); nothing is switched on for anyone.
 * Nothing is rewritten or deleted for anyone. Safe to run again.
 */
export const m0450DeleteCentre: MongoMigration = {
  name: '0450_delete_centre',
  up: async () => {
    // Schema only: the new collections and indexes come from the schema sync.
  },
};
