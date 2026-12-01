import type { MongoMigration } from '../migrator';

/**
 * Full control in Form management (1 December 2026, Kunal).
 *
 * - form_values is a new collection (made by the schema sync): the values of fields added to forms without a record
 *   type of their own (requests, expense claims, helpdesk questions, goals).
 * - Field rules in form_settings gain deleted, info ("i" text) and order. Stored rules without them read as before
 *   (shown, built-in help, built-in order), so nothing is rewritten.
 * - The only lock left on a stored rule is the first name; older settings that tried to hide it were already refused.
 * Nothing is deleted or changed for anyone. Safe to run again.
 */
export const m0380FormFullControl: MongoMigration = {
  name: '0380_form_full_control',
  up: async () => {
    // Schema only: the new collection and its unique index come from the schema sync.
  },
};
