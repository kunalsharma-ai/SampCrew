import type { Document } from 'mongodb';
import type { MongoMigration } from '../migrator';

/**
 * Mail setup, SMTP only (16 December 2026, Kunal: "no need for individual mailbox for any individual, only SMTP setup
 * required for sending notification, newsletter or any type of mail category").
 *
 * Nothing is deleted: the old records stay for rollback, they are only switched off (their updated_at says when).
 *  - IMAP connections (receiving, syncing) are switched off: SampCrew no longer reads any mailbox.
 *  - Personal email accounts (sharing 'private', for example the work mailboxes moved from Email connections) are
 *    switched off, and so are their SMTP connections, unless that connection is the company connection or the
 *    Super Workspace picked it for a mail category or the activity log. Shared accounts' SMTP connections stay as
 *    they are: they are now plain SMTP connections of Mail setup.
 *  - Every SMTP connection becomes the Super Workspace's (owner_group 'super'): only it sets up mail now.
 *  - A company with no company connection but exactly one active SMTP connection left gets that one as its company
 *    connection, so its email keeps going out once personal sending accounts are no longer used.
 *  - comm_settings.force_default_sender is no longer read: every email goes out from the company connection (or
 *    its category's connection) now.
 * Safe to run again.
 */
export const m0640SmtpOnly: MongoMigration = {
  name: '0640_smtp_only',
  up: async (db) => {
    const now = new Date();
    const smtp = db.collection<Document>('comm_smtp_connections');
    const marked = { updated_at: now };

    await db.collection('comm_imap_connections').updateMany({ status: { $ne: 'disabled' } }, { $set: { status: 'disabled', ...marked } });

    const keep = new Map<string, Set<string>>();
    for (const s of await db.collection('comm_settings').find({}).toArray()) {
      const ids = new Set<string>(Object.values((s.category_routes as Record<string, string | null> | undefined) ?? {}).filter((x): x is string => Boolean(x)));
      if (s.activity_mail_smtp_id) ids.add(s.activity_mail_smtp_id as string);
      keep.set(s.tenant_id as string, ids);
    }
    const shared = new Set((await db.collection('comm_accounts').find({ sharing: { $ne: 'private' } }, { projection: { smtp_connection_id: 1 } }).toArray()).map((a) => a.smtp_connection_id as string).filter(Boolean));
    for (const a of await db.collection('comm_accounts').find({ sharing: 'private' }).toArray()) {
      if (a.status !== 'disabled') await db.collection('comm_accounts').updateOne({ _id: a._id }, { $set: { status: 'disabled', ...marked } });
      const id = a.smtp_connection_id as string | null;
      if (!id || shared.has(id) || keep.get(a.tenant_id as string)?.has(id)) continue;
      await smtp.updateOne({ _id: id as never, is_default: { $ne: true }, status: 'active' }, { $set: { status: 'disabled', ...marked } });
    }
    await db.collection('comm_access').updateMany({ status: 'active' }, { $set: { status: 'revoked', ...marked } });

    await smtp.updateMany({ owner_group: { $ne: 'super' } }, { $set: { owner_group: 'super' } });

    for (const tenantId of await smtp.distinct('tenant_id')) {
      if (await smtp.findOne({ tenant_id: tenantId, is_default: true, status: 'active' })) continue;
      const active = await smtp.find({ tenant_id: tenantId, status: 'active' }).limit(2).toArray();
      if (active.length === 1) await smtp.updateOne({ _id: active[0]!._id }, { $set: { is_default: true, ...marked } });
    }
  },
};
