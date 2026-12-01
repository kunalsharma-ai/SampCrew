import type { MongoMigration } from '../migrator';

/**
 * Add Employee redesign and bulk import (1 December 2026, Kunal's spec).
 *
 * - employee_compensations (salary breakup revisions) and employee_invitations (welcome emails with their delivery
 *   status) are new collections, made by the schema sync.
 * - employees gain office_phone, manager_name, hr_manager_employee_id, hr_manager_name, work_arrangement, invited_at
 *   and invitation_id; none is set on existing people.
 * - shift_templates gain flex_minutes (flexible timings): existing timings are fixed (0).
 * Nothing is deleted or changed for anyone. Safe to run again.
 */
export const m0290AddEmployeeRedesign: MongoMigration = {
  name: '0290_add_employee_redesign',
  up: async (db) => {
    await db.collection('shift_templates').updateMany({ flex_minutes: { $exists: false } }, { $set: { flex_minutes: 0 } });
  },
};
