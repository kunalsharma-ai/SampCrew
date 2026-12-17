import type { MongoMigration } from '../migrator';

/**
 * Feature flow (17 December 2026, Kunal: "full connected synchronization among all workspaces and platform").
 *
 * - platform_feature_labels (new, shared): the Console's own names, descriptions and archive flag for modules and pages.
 * - subscriptions.feature_locks (new, optional): modules and pages the Console locked for one company.
 * - workspace_modules.menu_labels (new, optional): a company's own names for its menu tabs, set by its Super Workspace.
 * All start empty; nothing existing is rewritten or deleted. Safe to run again.
 */
export const m0650FeatureFlow: MongoMigration = {
  name: '0650_feature_flow',
  up: async () => {
    // Schema only: the collection, validators and indexes come from the schema sync.
  },
};
