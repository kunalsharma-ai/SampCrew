import type { MongoMigration } from '../migrator';

/**
 * Rich announcements (1 December 2026, Kunal): a subject with a summary, a cover picture or designed banner (theme),
 * pictures inside the body, and the option to email it too. Templates (announcement_templates) and email copies
 * (announcement_emails) are new collections made by the schema sync.
 *
 * Announcements made before get an empty summary, the plain banner, no pictures and no email; their wording, files,
 * versions, read receipts and acknowledgements stay as they are. Safe to run again.
 */
export const m0310RichAnnouncements: MongoMigration = {
  name: '0310_rich_announcements',
  up: async (db) => {
    const a = db.collection('announcements');
    await a.updateMany({ summary: { $exists: false } }, { $set: { summary: '' } });
    await a.updateMany({ theme: { $exists: false } }, { $set: { theme: 'none' } });
    await a.updateMany({ image_ids: { $exists: false } }, { $set: { image_ids: [] } });
    await a.updateMany({ send_email: { $exists: false } }, { $set: { send_email: false } });
  },
};
