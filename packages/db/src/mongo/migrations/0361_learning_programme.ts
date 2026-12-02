import type { MongoMigration } from '../migrator';

/**
 * The full Learning & Development programme (1 December 2026, Kunal's complete L&D spec), on top of 0360.
 *
 * - Courses gain training instructions and an optional expiry date.
 * - Enrolments gain what the assigner chose: start date, mandatory, priority, reminders, tries allowed, a note.
 *   Existing ones are mandatory with reminders on, as they behaved before.
 * - Module assignments keep those options; quiz attempts keep per-question remarks; certificates keep the marks
 *   and subject they were issued with (empty for older ones, which show the percentage as before).
 * Nothing is removed. Safe to run again.
 */
export const m0361LearningProgramme: MongoMigration = {
  name: '0361_learning_programme',
  up: async (db) => {
    await db.collection('courses').updateMany({ instructions: { $exists: false } }, { $set: { instructions: '', expires_on: null } });
    await db.collection('course_assignments').updateMany({ mandatory: { $exists: false } }, { $set: { mandatory: true, reminders_off: false, starts_on: null, priority: null, remind_days: null, max_attempts: null, assign_note: null } });
    await db.collection('learning_audiences').updateMany({ options: { $exists: false } }, { $set: { options: {} } });
    await db.collection('learning_quiz_attempts').updateMany({ remarks: { $exists: false } }, { $set: { remarks: {} } });
    await db.collection('learning_certificates').updateMany({ subject: { $exists: false } }, { $set: { subject: '', marks_earned: null, marks_total: null } });
  },
};
