import type { MongoMigration } from '../migrator';

/**
 * One-day sign-in with "Remember me", and no authenticator (Kunal, 30 November 2026).
 *
 * - sessions and platform_sessions gain `remember` (keep the cookies when the browser closes); web sessions also gain
 *   `family_expires_at`, the end of the whole sign-in, which refreshing never moves.
 * - Sessions open now are kept and remembered, and a Web Portal or Console sign-in ends at most one day from now
 *   (they used to last up to 30 days or 12 hours). Phone app sessions are not changed.
 * Nothing is deleted. Safe to run again.
 */
export const m0281DaySessions: MongoMigration = {
  name: '0281_day_sessions',
  up: async (db) => {
    const now = new Date();
    const dayFromNow = new Date(now.getTime() + 24 * 3_600_000);
    await db.collection('sessions').updateMany({ remember: { $exists: false } }, { $set: { remember: true } });
    await db.collection('sessions').updateMany({ client: 'web', revoked_at: null, expires_at: { $gt: dayFromNow } }, { $set: { expires_at: dayFromNow } });
    await db.collection('sessions').updateMany({ client: 'web', family_expires_at: { $exists: false } }, [{ $set: { family_expires_at: '$expires_at' } }]);
    await db.collection('platform_sessions').updateMany({ remember: { $exists: false } }, { $set: { remember: true } });
  },
};
