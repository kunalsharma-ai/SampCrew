import type { MongoMigration } from '../migrator';

/**
 * Faster check-in, check-out and breaks (Kunal, 1 December 2026). New indexes in schema.generated.ts, which every
 * migrate run creates before the migrations (syncCollections), for the lookups each punch and each "today" makes:
 *  - attendance_locations (tenant_id, employee_id, kind, captured_at): the person's latest office / home reading.
 *  - device_user_mappings (tenant_id, employee_id): which attendance devices the person is on.
 *  - platform_feature_states (state): the features turned off for everyone, read by every request.
 *  - overtime_claims (tenant_id, employee_id, work_date): the overtime already claimed for the day.
 * No data changes. Safe to run again.
 */
export const m0320SpeedIndexes: MongoMigration = {
  name: '0320_speed_indexes',
  up: async () => {
    // Nothing to rewrite: the indexes come from the schema.
  },
};
