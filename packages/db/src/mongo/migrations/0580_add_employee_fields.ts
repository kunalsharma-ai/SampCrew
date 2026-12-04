import type { Db } from 'mongodb';
import type { MongoMigration } from '../migrator';

/** The added employee fields Kunal asked to take off Add Employee and the import template (issue #147). */
const OFF_ADD_EMPLOYEE = ['hr workplace', 'hr workspace', 'work experience', 'workspace access', 'status', 'employee status', 'employment status'];
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/**
 * Issue #147 (4 December 2026, Kunal): Add Employee and the employee import no longer ask for the date of joining, the
 * HR Workplace, work experience, workspace access or status. They stay on the employee profile to fill in later.
 *
 * - Add Employee form (form_settings employee_create): the joining date is hidden and not required (a person added
 *   without one joins today; HR changes it on the profile). Form management can show it again.
 * - Added employee fields with those names get show_on_add false: they are left off Add Employee and the import
 *   template, never required when a person is added, and kept on the profile with every value.
 * Nothing is deleted. Safe to run again.
 */
export const m0580AddEmployeeFields: MongoMigration = {
  name: '0580_add_employee_fields',
  up: async (db: Db) => {
    const forms = db.collection('form_settings');
    for (const row of await forms.find({ form_key: 'employee_create' }).toArray()) {
      await forms.updateOne({ _id: row._id }, { $set: { 'settings.fields.dateOfJoining.visible': false, 'settings.fields.dateOfJoining.required': false } });
    }
    const fields = db.collection('custom_fields');
    for (const f of await fields.find({ entity: 'employee', show_on_add: { $exists: false } }).toArray()) {
      if (OFF_ADD_EMPLOYEE.includes(norm(f.label))) await fields.updateOne({ _id: f._id }, { $set: { show_on_add: false } });
    }
  },
};
