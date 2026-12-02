import type { MongoMigration } from '../migrator';

/**
 * Admin Control Centre (1 December 2026, Kunal): the Super Workspace is the client's super admin.
 *
 * - workspace_modules gains dashboard_design (+ who and when): the HR Workspace and Employee Workspace dashboard cards
 *   the company removed, renamed or coloured. New optional columns; a workspace without them shows SampCrew's design.
 * - Request categories in request_settings gain `deleted` and `color` (read as false / built-in colour when missing),
 *   and the Super Workspace is dropped from the levels that raise requests when settings are read.
 * - New Workspace Permissions switches (admin.requests, admin.dashboards, admin.email_templates) live in the existing
 *   level_permissions documents; a switch never saved is off.
 * Nothing is rewritten or deleted for anyone. Safe to run again.
 */
export const m0400AdminControlCentre: MongoMigration = {
  name: '0400_admin_control_centre',
  up: async () => {
    // Schema only: the new optional columns come from the schema sync.
  },
};
