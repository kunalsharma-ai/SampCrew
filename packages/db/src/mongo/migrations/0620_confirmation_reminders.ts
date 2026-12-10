import type { MongoMigration } from '../migrator';

/**
 * Confirmation after probation (10 December 2026, Kunal).
 *
 * - employees gets confirmation_reminders, confirmation_decision and permanent_notice (all optional).
 * - People already on probation keep their dates; anyone without a Confirmed on date gets none here (HR sets it on
 *   Edit employment details). Nothing is rewritten or deleted. Safe to run again.
 */
export const m0620ConfirmationReminders: MongoMigration = {
  name: '0620_confirmation_reminders',
  up: async () => {
    // Schema only: the new optional columns come from the schema sync.
  },
};
