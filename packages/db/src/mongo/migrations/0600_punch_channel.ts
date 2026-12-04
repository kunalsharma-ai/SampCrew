import type { MongoMigration } from '../migrator';

/**
 * Phone or laptop on every attendance list (4 December 2026, Kunal).
 *
 * - attendance_events gets client_device (phone, tablet, computer) on Web Portal punches, read from the browser.
 *   Punches from before stay as they are: a Web Portal punch without it counts as a laptop / web punch, a phone app
 *   punch is known from its source.
 * Nothing is rewritten or deleted. Safe to run again.
 */
export const m0600PunchChannel: MongoMigration = {
  name: '0600_punch_channel',
  up: async () => {
    // Schema only: the new optional column comes from the schema sync.
  },
};
