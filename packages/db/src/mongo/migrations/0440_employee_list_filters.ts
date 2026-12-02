import type { MongoMigration } from '../migrator';

/**
 * Employees list filters (1 December 2026, Kunal).
 *
 * - New collection employee_list_filters, one row per company: the staff status, department and workspace dropdowns of
 *   the Employees list as the Super Workspace set them up. It starts empty: a company without a row uses SampCrew's
 *   defaults (contracts DEFAULT_EMPLOYEE_FILTERS), so nobody's list changes until someone edits the filters.
 * - New Workspace Permissions switch admin.employee_filters (HR Workspace level) in the existing level_permissions
 *   documents; a switch never saved is off.
 * Nothing is rewritten or deleted for anyone. Safe to run again.
 */
export const m0440EmployeeListFilters: MongoMigration = {
  name: '0440_employee_list_filters',
  up: async () => {
    // Schema only: the new collection and its indexes come from the schema sync.
  },
};
