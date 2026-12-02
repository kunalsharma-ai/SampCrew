import type { MongoMigration } from '../migrator';

/**
 * Organization Hierarchy and role tags (1 December 2026, Kunal).
 *
 * - employees gain role_tags (+ who and when): the tags shown next to a person's name. Missing means no tags.
 * - New collections org_chart_nodes (the tree, one box per row) and org_charts (its title and tagline, one per company).
 *   Both start empty: a company sees an empty hierarchy until its Super Workspace builds one or starts it from the
 *   departments and reporting lines SampCrew already has.
 * - New Workspace Permissions switch admin.hierarchy (HR Workspace level) in the existing level_permissions documents;
 *   a switch never saved is off.
 * Nothing is rewritten or deleted for anyone. Safe to run again.
 */
export const m0410OrgHierarchy: MongoMigration = {
  name: '0410_org_hierarchy',
  up: async () => {
    // Schema only: the new optional columns, collections and indexes come from the schema sync.
  },
};
