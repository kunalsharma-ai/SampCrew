import type { MongoMigration } from '../migrator';

/**
 * Requests, My Approvals, Leave Management and Team Status (30 November 2026, Kunal's spec).
 *
 * - Every request type has its own form: its extra fields (work location, correction, extra hours, remarks) are kept
 *   in staff_requests.details. Older requests get an empty set, and leave requests keep their handover note as it was.
 * - Approved-request emails (request_emails, created by the schema sync) go To one person with others in CC, so
 *   queued emails gain an empty CC list.
 * Nothing else changes: every request, approval, leave record and attendance day stays as it is. Safe to run again.
 */
export const m0280RequestEmailsTeamStatus: MongoMigration = {
  name: '0280_request_emails_team_status',
  up: async (db) => {
    await db.collection('staff_requests').updateMany({ details: { $exists: false } }, { $set: { details: {} } });
    await db.collection('email_messages').updateMany({ cc_emails: { $exists: false } }, { $set: { cc_emails: [] } });
  },
};
