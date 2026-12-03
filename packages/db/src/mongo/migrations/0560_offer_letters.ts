import type { MongoMigration } from '../migrator';

/**
 * Offer letters and the HR Workspace "Add new assets" switch (3 December 2026, Kunal, items 13 and 14).
 *
 * - New collections offer_letter_templates and offer_letters. Both start empty: the "Standard offer letter" template
 *   is added the first time someone opens offer letters.
 * - Settings > Workspace Permissions gets an Asset Management category for HR Workspace with the switch assets.add. It
 *   reads the value saved before under perm.assets:create, so nothing changes for a workspace that already saved one.
 * Nothing is rewritten or deleted. Safe to run again.
 */
export const m0560OfferLetters: MongoMigration = {
  name: '0560_offer_letters',
  up: async () => {
    // Schema only: the new collections and indexes come from the schema sync.
  },
};
