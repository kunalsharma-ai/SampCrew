import type { MongoMigration } from '../migrator';

/**
 * My Salary and automated payslips (1 December 2026, Kunal's spec).
 *
 * salary_policies, employee_salary_profiles, salary_adjustments, salary_cycles and salary_statements are new
 * collections, made by the schema sync. The payslip email template lives in form_settings ('payslip_email'). Nothing
 * existing is changed: a company starts with the default policy (the company slip's rules) until the Super Workspace
 * saves its own. Safe to run again.
 */
export const m0390MySalary: MongoMigration = {
  name: '0390_my_salary',
  up: async () => {},
};
