import type { MongoMigration } from '../migrator';

/**
 * Sending rules and the activity log email (10 December 2026, Kunal).
 *
 * - comm_settings: one row per company (Super Workspace): "every email from the company connection" and the activity
 *   log email (address, its SMTP connection, instant or summary, kinds of activity, how far it has read).
 * - email_messages.smtp_connection_id: an email that must go through one SMTP connection only (the activity log).
 * - attendance_events index (tenant_id, received_at): the activity log reads new punches in arrival order.
 * Schema only: everything comes from the schema sync. Nothing is switched on until the Super Workspace saves the
 * settings. Safe to run again.
 */
export const m0630ActivityLogEmail: MongoMigration = {
  name: '0630_activity_log_email',
  up: async () => {
    // Schema only.
  },
};
