import type { Db } from 'mongodb';
import type { MongoMigration } from '../migrator';

/**
 * Leave credit every month, quarter or year, carry forward, Super Workspace approval of HR leave types and unpaid
 * leave (3 December 2026, Kunal, items 8, 9, 10, 11 and 17).
 *
 * - leave_types: a monthly credit set before (monthly_credit, issue #83) becomes credit_frequency 'monthly' with the
 *   same days, starting from the same month, so nobody is credited twice or loses a credit. Every existing type is
 *   marked approved (only types an HR Workspace creates from now on wait for the Super Workspace).
 * - leave_status_rules gets the carry forward columns; leave_requests gets unpaid / unpaid_reason. Both start empty:
 *   carry forward is off until HR switches it on, and past applications stay as they were.
 * Safe to run again.
 */
export const m0540LeaveCreditCarry: MongoMigration = {
  name: '0540_leave_credit_carry',
  up: async (db: Db) => {
    const types = db.collection('leave_types');
    for (const t of await types.find({ monthly_credit: { $nin: [null, ''] }, credit_frequency: { $exists: false } }).toArray()) {
      await types.updateOne({ _id: t._id }, { $set: { credit_frequency: 'monthly', credit_days: t.monthly_credit, credit_from: t.monthly_credit_from ?? null } });
    }
    await types.updateMany({ approval_state: { $exists: false } }, { $set: { approval_state: 'approved' } });
  },
};
