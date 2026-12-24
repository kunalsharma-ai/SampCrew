import type { MongoMigration } from '../migrator';

/** Email Studio's module and its pages (contracts FEATURES / FEATURE_PARTS). */
const KEYS = ['email_studio', 'email_studio.studio', 'email_studio.mine'];

/**
 * Email Studio (23 December 2026, Kunal): branded templates for every email, automation rules, delivery reports.
 *
 *  - New collections (email_studio_settings, _templates, _template_versions, _branding, _assets, _rules, _events,
 *    _unsubscribes, platform_email_studio, platform_email_templates) and the new email_messages fields come from the
 *    schema sync. email_messages.status may now be "bounced" (a recipient address the mail server refused for good).
 *  - The module is added to the four launch plans by the catalogue sync (as every new module). It is released as
 *    Active in Console > Feature management because SAMPLEDGE asked for it; a choice someone made there is never
 *    changed, and Console can still switch it off for everyone, per plan, or per company.
 *  - Nothing is sent differently until a company opens Email Studio: SampCrew's emails take the Email Studio design
 *    only while the module is on for the company (Console and plan). Safe to run again.
 */
export const m0680EmailStudio: MongoMigration = {
  name: '0680_email_studio',
  up: async (db) => {
    const states = db.collection('platform_feature_states');
    const now = new Date();
    if (!(await states.countDocuments({}, { limit: 1 }))) return;
    for (const key of KEYS) {
      const row = await states.findOne({ key });
      if (!row) await states.insertOne({ _id: crypto.randomUUID() as never, key, state: 'active', reason: null, updated_by: 'migration 0680', created_at: now, updated_at: now });
      else if (row.state === 'pending' && row.updated_by === 'catalogue') await states.updateOne({ _id: row._id }, { $set: { state: 'active', updated_by: 'migration 0680', updated_at: now } });
    }
  },
};
