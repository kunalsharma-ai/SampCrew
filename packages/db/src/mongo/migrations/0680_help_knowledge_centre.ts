import type { MongoMigration } from '../migrator';

/**
 * Help & Support knowledge centre (23 December 2026, Kunal's master prompt for Help & Support, Knowledge Base, FAQ and
 * customer issue resolution, plus walkthroughs, contextual help and Known Issues & Maintenance).
 *
 * New (from the schema sync): help_article_revisions, help_notices, help_walkthroughs, help_walkthrough_progress,
 * help_org_settings, help_searches, help_article_daily, help_media.
 * Existing rows get the new fields with the values that keep them exactly as they were:
 *  - help_articles: version 1, not featured/pinned/internal, priority normal, no notes or FAQs, every company,
 *    published_at = when it was last changed (published ones only).
 *  - help_activity: feedback not reviewed.
 *  - help_settings: the new welcome line, where the old default was never changed.
 *  - help_queries: type question; open ones queue for a SampConnect conversation (connect_state pending), resolved and
 *    closed ones stay out of SampConnect (off), so old finished queries do not open new conversations.
 * Nothing is deleted. Safe to run again.
 */
export const m0680HelpKnowledgeCentre: MongoMigration = {
  name: '0680_help_knowledge_centre',
  up: async (db) => {
    const arts = db.collection('help_articles');
    await arts.updateMany({ version: { $exists: false } }, { $set: { version: 1 } });
    for (const [field, value] of [['featured', false], ['pinned', false], ['internal', false], ['priority', 'normal'], ['notes', ''], ['notify_on_publish', false], ['faqs', []], ['target_tenant_ids', []]] as const) {
      await arts.updateMany({ [field]: { $exists: false } }, { $set: { [field]: value } });
    }
    for (const a of await arts.find({ status: 'published', published_at: { $exists: false } }, { projection: { _id: 1, updated_at: 1, created_at: 1 } }).toArray()) {
      await arts.updateOne({ _id: a._id }, { $set: { published_at: a.updated_at ?? a.created_at ?? new Date() } });
    }
    await db.collection('help_activity').updateMany({ feedback_reviewed: { $exists: false } }, { $set: { feedback_reviewed: false } });
    const qs = db.collection('help_queries');
    await qs.updateMany({ type: { $exists: false } }, { $set: { type: 'question' } });
    await qs.updateMany({ connect_attempts: { $exists: false } }, { $set: { connect_attempts: 0, connect_members: [] } });
    await qs.updateMany({ connect_state: { $exists: false }, status: { $in: ['resolved', 'closed'] } }, { $set: { connect_state: 'off' } });
    await qs.updateMany({ connect_state: { $exists: false } }, { $set: { connect_state: 'pending', connect_next_at: new Date() } });
    // The welcome line under "How Can We Help You Today?" (only where it was never changed).
    await db
      .collection('help_settings')
      .updateMany(
        { welcome: 'Search guides, FAQs and tutorials, or raise a query and we will get back to you.' },
        { $set: { welcome: 'Explore guides, find answers, resolve common issues, and learn how to make the most of SampCrew.' } },
      );
  },
};
