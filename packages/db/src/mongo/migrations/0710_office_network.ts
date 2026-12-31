import type { MongoMigration } from '../migrator';

/**
 * Office network check for attendance (29 December 2026, Kunal: "yes" to classifying office attendance by the company's
 * network address as well as latitude / longitude). See packages/contracts/src/office-network.ts.
 *
 * - locations.network_ips: an empty list on every location (no office has its own networks until HR adds them).
 * - work_mode_settings.office_ips: an empty list where a company never had one (issue #86 rows already have it).
 * - attendance_events / attendance_locations: network_match and network_place_name stay absent on old rows (read as
 *   "nothing compared"); old punches keep their classification. attendance_events is append-only and never touched.
 * Nothing existing is rewritten. Safe to run again.
 */
export const m0710OfficeNetwork: MongoMigration = {
  name: '0710_office_network',
  up: async (db) => {
    await db.collection('locations').updateMany({ network_ips: { $exists: false } }, { $set: { network_ips: [] } });
    await db.collection('work_mode_settings').updateMany({ office_ips: { $exists: false } }, { $set: { office_ips: [] } });
  },
};
