import type { ConfirmationEmailStatus } from '@crew/contracts';
import type { MongoService, TenantTx } from '../../platform/database/mongo.service';

/**
 * Copies delivery results of approved-request emails from the mail queue (a platform collection the workspace may only
 * add to) to request_emails: "sent" only once the mail server accepted it, "not sent" when email is not set up,
 * "failed" when the server refused it after the retries. Still queued: stays "sending", with the last error shown.
 */
export async function syncRequestEmails(db: MongoService, tx: TenantTx, requestIds?: string[]) {
  const waiting = await tx.collection('request_emails').find({ status: 'sending', email_message_id: { $ne: null }, ...(requestIds ? { request_id: { $in: requestIds } } : {}) }, { limit: 500 });
  if (!waiting.length) return;
  const messages = await db.platform((p) => p.collection('email_messages').find({ id: { $in: waiting.map((w) => w.email_message_id) } }, { projection: { status: 1, last_error: 1, sent_at: 1 } }));
  const byId = new Map(messages.map((m) => [m.id as string, m]));
  for (const w of waiting) {
    const m = byId.get(w.email_message_id);
    if (!m) continue;
    if (m.status === 'queued') {
      if (m.last_error && m.last_error !== w.error) await tx.collection('request_emails').updateOne({ id: w.id }, { $set: { error: m.last_error } });
      continue;
    }
    const status: ConfirmationEmailStatus = m.status === 'sent' ? 'sent' : m.status === 'skipped' ? 'not_sent' : 'failed';
    await tx.collection('request_emails').updateOne({ id: w.id }, { $set: { status, error: status === 'sent' ? null : ((m.last_error as string | undefined) ?? 'The mail server did not accept the email'), sent_at: m.sent_at ?? null } });
  }
}
