import type { MongoMigration } from '../migrator';

/**
 * HR Policies & Compliance (1 December 2026, Kunal).
 *
 * - New collections: hr_policies (the head of each policy), hr_policy_clauses, hr_policy_versions (published versions,
 *   frozen), hr_policy_acknowledgments (one immutable record per person, policy and version), hr_policy_views (how
 *   long a policy was open), hr_policy_concerns, hr_policy_files, hr_policy_observations (appraisal), hr_policy_salary_reviews
 *   and hr_policy_settings. All start empty: a company has no policies until its Super Workspace creates them (from
 *   scratch or from the Indian policy templates).
 * - New Workspace Permissions switches in the existing level_permissions documents: admin.policies, policies.reports and
 *   policies.concerns, all off until the Super Workspace hands them over.
 * - New notification category "HR policies" (kinds hr_policy.*): personal settings saved before keep their values and
 *   the new category starts with the defaults.
 * Nothing is rewritten or deleted for anyone. Safe to run again.
 */
export const m0460HrPolicies: MongoMigration = {
  name: '0460_hr_policies',
  up: async () => {
    // Schema only: the new collections and indexes come from the schema sync.
  },
};
