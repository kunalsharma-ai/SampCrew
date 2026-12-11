import type { MongoMigration } from '../migrator';

/**
 * Supporting files with profile changes (10 December 2026, Kunal).
 *
 * - employee_profiles gets bank_documents: ids of the cancelled cheque and any other bank document in the employee's
 *   documents, kept with the bank details. Address proof files live inside the address itself (proofDocumentIds).
 * Nothing is rewritten or deleted. Safe to run again.
 */
export const m0620ProfileProofs: MongoMigration = {
  name: '0620_profile_proofs',
  up: async () => {
    // Schema only: the new optional column comes from the schema sync.
  },
};
