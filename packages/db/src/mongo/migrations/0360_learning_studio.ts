import { randomUUID } from 'node:crypto';
import type { MongoMigration } from '../migrator';

/**
 * The simple Learning studio (1 December 2026, Kunal's "My Learning" redesign).
 *
 * - Courses gain learning objectives, source, priority and the "assessment opens after the learning" switch. Courses
 *   made before keep working as they did: the switch is off for them (new courses have it on by default).
 * - Enrolments gain a plain stage (worked out again by the API on the next change; set here from their status).
 * - Goals gain a source: every existing goal is a manual one.
 * - Certificates already issued get a record with a verification code, so they can be checked on the public page.
 * My Tasks and My Goals entries for enrolments are made by the API (it keeps them in step), not here.
 * Nothing is removed. Safe to run again.
 */
export const m0360LearningStudio: MongoMigration = {
  name: '0360_learning_studio',
  up: async (db) => {
    await db.collection('courses').updateMany({ gate_assessment: { $exists: false } }, { $set: { gate_assessment: false, objectives: [], source_name: null, source_url: null, priority: 'normal' } });
    const stageOf: Record<string, string> = { assigned: 'not_started', in_progress: 'in_progress', completed: 'completed', cancelled: 'cancelled' };
    for (const [status, stage] of Object.entries(stageOf)) {
      await db.collection('course_assignments').updateMany({ status, stage: { $exists: false } }, { $set: { stage } });
    }
    await db.collection('course_assignments').updateMany({ status: 'completed', passed: true, stage: 'completed' }, { $set: { stage: 'passed' } });
    await db.collection('goals').updateMany({ source: { $exists: false } }, { $set: { source: 'manual', course_assignment_id: null } });
    const done = await db.collection('course_assignments').find({ status: 'completed', certificate_no: { $nin: [null, ''] } }).toArray();
    for (const a of done) {
      if (await db.collection('learning_certificates').findOne({ tenant_id: a.tenant_id, course_assignment_id: a._id })) continue;
      const [c, e, t] = await Promise.all([
        db.collection('courses').findOne({ _id: a.course_id }),
        db.collection('employees').findOne({ _id: a.employee_id }),
        db.collection('tenants').findOne({ _id: a.tenant_id }),
      ]);
      const name = e ? [e.preferred_name || e.first_name, e.last_name].filter(Boolean).join(' ') : '';
      const code = `${String(a.certificate_no).replace(/[^A-Za-z0-9]/g, '')}${String(a._id).replace(/-/g, '').slice(0, 12)}`.toUpperCase();
      await db.collection('learning_certificates').insertOne({
        _id: randomUUID() as never, tenant_id: a.tenant_id, certificate_no: a.certificate_no, verify_code: code, course_assignment_id: a._id, course_id: a.course_id,
        employee_id: a.employee_id, employee_name: name, course_title: c?.title ?? '', category: c?.category ?? '', company_name: t?.name ?? '',
        completed_on: a.completed_on, score_percent: a.score_percent ?? null, version: a.version ?? null, issued_at: a.completed_at ?? new Date(), revoked_at: null, revoked_reason: null,
        created_at: new Date(), updated_at: new Date(),
      });
    }
  },
};
