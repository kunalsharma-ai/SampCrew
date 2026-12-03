import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { cleanEmailHtml, type CommCheck, type CommTestResult, type MailProviderKey } from '@crew/contracts';
import { ImapFlow, type FetchMessageObject } from 'imapflow';
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { logActivity } from './comm-activity';
import { classifyMailError, CommCredentials, imapErrorText, OAuthExpiredError } from './comm-credentials';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** The newest emails fetched the first time a folder is synced (older ones stay on the server). */
const FIRST_SYNC = 50;
/** At most this many new emails per folder in one run; the rest come on the next run. */
const PER_RUN = 200;
/** Flags (read, flagged, answered) and deletions are checked for this many of the latest emails per folder. */
const FLAG_WINDOW = 300;
/** Emails above this size are listed without their body (open them in the mail app). */
const MAX_SOURCE = 15 * 1024 * 1024;
const LEASE_MS = 5 * 60_000;
const MAX_BACKOFF_MIN = 6 * 60;

export const addrList = (a: AddressObject | AddressObject[] | undefined) =>
  (Array.isArray(a) ? a : a ? [a] : []).flatMap((x) => x.value).filter((v) => v.address).map((v) => ({ name: v.name ?? '', address: String(v.address).toLowerCase() }));

const cleanId = (s: string | undefined | null) => (s ? s.trim() : null);
const refsOf = (p: ParsedMail) => (Array.isArray(p.references) ? p.references : p.references ? String(p.references).split(/\s+/) : []).map((r) => r.trim()).filter(Boolean);

export interface SyncSummary { ok: boolean; fetched: number; updated: number; folders: number; message: string; check: CommCheck }

/**
 * IMAP synchronisation (Communication Settings). Every active IMAP connection is synced in the background every
 * sync_frequency_min minutes (and on demand from the screens): new emails of the Inbox and the Sent folder are
 * fetched once (UIDVALIDITY + last UID per folder), parsed, threaded by Message-ID / In-Reply-To / References, and
 * stored for the accounts that use the connection. Read, flagged and answered flags are brought over, and emails
 * removed on the server are marked deleted. A sign-in failure, an expired OAuth sign-in, a rate limit or a full
 * mailbox is recorded with plain words and the connection backs off (up to 6 hours) instead of retrying in a loop.
 *
 * Several API servers can run this together: each connection is taken under a lease (sync_lease_until), so only one
 * server syncs it at a time, and the unique key (account, folder, Message-ID) keeps every email stored once.
 */
@Injectable()
export class CommSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('CommSync');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly creds: CommCredentials,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true') return;
    this.timer = setInterval(() => void this.runDue().catch((e: Error) => this.logger.error(`IMAP sync tick failed: ${e.message}`)), 20_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Syncs the connections that are due (three at a time). Exposed for tests and a dedicated worker. */
  async runDue(limit = 10): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const due = await this.db.platform((tx) => tx.collection('comm_imap_connections').find(
        { status: 'active', next_sync_at: { $lte: new Date() }, $or: [{ sync_lease_until: null }, { sync_lease_until: { $lt: new Date() } }] },
        { sort: { next_sync_at: 1 }, limit, projection: { tenant_id: 1 } },
      ));
      let done = 0;
      for (let i = 0; i < due.length; i += 3) {
        await Promise.all(due.slice(i, i + 3).map(async (c) => {
          await this.sync(c.tenant_id as string, c.id as string, { reason: 'auto' }).catch((e: Error) => this.logger.warn(`IMAP sync of ${c.id as string}: ${e.message}`));
          done++;
        }));
      }
      return done;
    } finally {
      this.running = false;
    }
  }

  /** Takes the connection's lease; false when another server is syncing it. */
  private async lease(tenantId: string, id: string): Promise<Doc | null> {
    return this.db.tenant(async (tx) => {
      const now = new Date();
      const row = await tx.collection('comm_imap_connections').findOne({ id });
      if (!row) return null;
      if (row.sync_lease_until && new Date(row.sync_lease_until as string) > now) return null;
      const n = await tx.collection('comm_imap_connections').updateOne(
        { id, $or: [{ sync_lease_until: null }, { sync_lease_until: row.sync_lease_until }] },
        { $set: { sync_lease_until: new Date(now.getTime() + LEASE_MS), sync_status: 'syncing' } },
      );
      return n ? row : null;
    }, { tenantId });
  }

  /** Opens a signed-in IMAP session for a saved connection (or unsaved settings with a password, for a test). */
  async open(row: Doc, plainPassword?: string): Promise<ImapFlow> {
    const client = new ImapFlow(await this.creds.imapOptions(row, plainPassword));
    client.on('error', (e: Error) => this.logger.debug(`IMAP ${row.host as string}: ${e.message}`));
    await client.connect();
    return client;
  }

  /** Runs one action on the server with a fresh session (mark read, move, delete, create folder, attachments). */
  async withClient<T>(row: Doc, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    const client = await this.open(row);
    try {
      return await fn(client);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  /** Signs in, lists the folders, reads the quota where the server has one. Nothing is stored here. */
  async test(row: Doc, plainPassword?: string): Promise<CommTestResult> {
    const at = new Date().toISOString();
    try {
      return await this.withClientPlain(row, plainPassword, async (c) => {
        const folders = await c.list();
        const caps = [...(c.capabilities?.keys?.() ?? [])].map(String);
        const status = await c.status('INBOX', { messages: true, unseen: true }).catch(() => null);
        return {
          ok: true,
          message: `Connected. SampCrew signed in to ${row.email as string} and found ${folders.length} folder(s)${status ? `, ${status.messages ?? 0} email(s) in the Inbox` : ''}.`,
          check: { at, ok: true, title: null, fix: null, raw: null, code: null },
          folders: folders.map((f) => f.path),
          capabilities: caps,
        };
      });
    } catch (e) {
      const raw = e instanceof OAuthExpiredError ? e.message : imapErrorText(e);
      const p = classifyMailError(raw, row.provider as MailProviderKey);
      return { ok: false, message: `${p.title}. ${p.fix}`, check: { at, ok: false, title: p.title, fix: p.fix, raw, code: p.code } };
    }
  }

  private async withClientPlain<T>(row: Doc, plainPassword: string | undefined, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    const client = await this.open(row, plainPassword);
    try {
      return await fn(client);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  /** One sync of one connection. Manual syncs wait for a running one rather than starting a second. */
  async sync(tenantId: string, id: string, opts: { reason: 'auto' | 'manual' | 'created'; actor?: { membershipId: string; name: string } } = { reason: 'auto' }): Promise<SyncSummary> {
    const row = await this.lease(tenantId, id);
    const at = new Date().toISOString();
    if (!row) return { ok: false, fetched: 0, updated: 0, folders: 0, message: 'A sync of this connection is already running. Try again in a minute.', check: { at, ok: false, title: 'Already syncing', fix: 'Wait a minute.', raw: null, code: 'busy' } };
    const accounts = await this.db.tenant((tx) => tx.collection('comm_accounts').find({ imap_connection_id: id }), { tenantId });
    let fetched = 0;
    let updated = 0;
    let folderCount = 0;
    let quota: Doc | null = row.quota ?? null;
    let folders: Doc[] = row.folders ?? [];
    let caps: string[] = row.capabilities ?? [];
    let lastReceived: Date | null = row.last_received_at ? new Date(row.last_received_at as string) : null;
    const state: Record<string, { uidvalidity: string; last_uid: number }> = { ...(row.folder_state ?? {}) };
    try {
      await this.withClient(row, async (c) => {
        caps = [...(c.capabilities?.keys?.() ?? [])].map(String);
        const list = await c.list();
        const sent = list.find((f) => f.specialUse === '\\Sent');
        folders = [];
        for (const f of list) {
          if (f.flags?.has('\\Noselect')) continue;
          const s = await c.status(f.path, { messages: true, unseen: true }).catch(() => null) || null;
          folders.push({ path: f.path, specialUse: f.specialUse ?? null, messages: s?.messages ?? 0, unseen: s?.unseen ?? 0 });
        }
        if (caps.includes('QUOTA')) {
          const q = await c.getQuota('INBOX').catch(() => null);
          if (q && typeof q === 'object' && 'storage' in q && q.storage) quota = { usedKb: Math.round((q.storage.usage ?? 0) / 1024), limitKb: q.storage.limit ? Math.round(q.storage.limit / 1024) : null };
        }
        const targets = [{ path: 'INBOX', direction: 'in' as const }, ...(row.sync_sent !== false && sent ? [{ path: sent.path, direction: 'out' as const }] : [])];
        for (const t of targets) {
          folderCount++;
          const r = await this.syncFolder(tenantId, c, row, accounts, t.path, t.direction, state);
          fetched += r.fetched;
          updated += r.updated;
          if (r.lastDate && t.direction === 'in' && (!lastReceived || r.lastDate > lastReceived)) lastReceived = r.lastDate;
        }
      });
      const freq = (row.sync_frequency_min as number) || 15;
      const check: CommCheck = { at, ok: true, title: null, fix: null, raw: null, code: null };
      await this.db.tenant(async (tx) => {
        await tx.collection('comm_imap_connections').updateOne({ id }, { $set: {
          folder_state: state, folders, capabilities: caps, quota, last_check: check, health: 'ok', sync_status: 'idle', sync_failures: 0,
          last_sync_at: new Date(), last_success_at: new Date(), last_received_at: lastReceived, sync_lease_until: null, next_sync_at: new Date(Date.now() + freq * 60_000),
        } });
        const quotaFull = quota && quota.limitKb && quota.usedKb / quota.limitKb >= 0.95;
        if (fetched || opts.reason !== 'auto' || quotaFull) {
          await logActivity(tx, {
            kind: 'imap', event: 'synced', outcome: quotaFull ? 'failed' : 'ok', connection: { id, name: row.name, owner_group: row.owner_group }, account: accounts[0] ? { id: accounts[0].id, email: accounts[0].email, owner_group: accounts[0].owner_group } : null,
            summary: `${opts.reason === 'manual' ? 'Synced now' : 'Synced'}: ${fetched} new email(s), ${updated} updated, ${folderCount} folder(s)${quotaFull ? '. The mailbox is almost full' : ''}`,
            actor: opts.actor ?? null,
          });
        }
      }, { tenantId });
      return { ok: true, fetched, updated, folders: folderCount, message: `Synced: ${fetched} new email(s), ${updated} updated.`, check };
    } catch (e) {
      const raw = e instanceof OAuthExpiredError ? e.message : imapErrorText(e);
      const p = classifyMailError(raw, row.provider as MailProviderKey);
      const failures = ((row.sync_failures as number) ?? 0) + 1;
      const freq = (row.sync_frequency_min as number) || 15;
      const wait = Math.min(freq * 2 ** Math.min(failures, 6), MAX_BACKOFF_MIN);
      const check: CommCheck = { at, ok: false, title: p.title, fix: p.fix, raw, code: p.code };
      await this.db.tenant(async (tx) => {
        await tx.collection('comm_imap_connections').updateOne({ id }, { $set: {
          folder_state: state, last_check: check, health: 'failed', sync_status: 'error', sync_failures: failures, sync_lease_until: null,
          last_sync_at: new Date(), next_sync_at: new Date(Date.now() + wait * 60_000),
        } });
        await logActivity(tx, {
          kind: 'imap', event: 'sync_failed', outcome: 'failed', connection: { id, name: row.name, owner_group: row.owner_group },
          account: accounts[0] ? { id: accounts[0].id, email: accounts[0].email, owner_group: accounts[0].owner_group } : null,
          summary: `Sync failed: ${p.title}. Next try in ${wait} minutes.`, detail: raw, actor: opts.actor ?? null,
        });
      }, { tenantId });
      return { ok: false, fetched, updated, folders: folderCount, message: `${p.title}. ${p.fix}`, check };
    }
  }

  private async syncFolder(
    tenantId: string, c: ImapFlow, conn: Doc, accounts: Doc[], path: string, direction: 'in' | 'out',
    state: Record<string, { uidvalidity: string; last_uid: number }>,
  ): Promise<{ fetched: number; updated: number; lastDate: Date | null }> {
    const lock = await c.getMailboxLock(path, { readOnly: true });
    let fetched = 0;
    let updated = 0;
    let lastDate: Date | null = null;
    try {
      const mailbox = c.mailbox as { uidValidity: bigint | number; exists: number };
      const validity = String(mailbox.uidValidity);
      let st = state[path];
      if (!st || st.uidvalidity !== validity) {
        // A new UIDVALIDITY means the server renumbered the folder: forget the old numbers (the emails stay, matched
        // again by Message-ID when they are fetched).
        const old = st?.uidvalidity;
        if (old && accounts.length) await this.db.tenant((tx) => tx.collection('comm_messages').update({ account_id: { $in: accounts.map((a) => a.id) }, folder: path, uidvalidity: old }, { $set: { uid: null } }), { tenantId });
        st = { uidvalidity: validity, last_uid: 0 };
      }
      if (!accounts.length || !mailbox.exists) {
        state[path] = st;
        return { fetched, updated, lastDate };
      }
      let uids: number[];
      if (st.last_uid === 0) {
        const from = Math.max(1, mailbox.exists - FIRST_SYNC + 1);
        uids = ((await c.search({ seq: `${from}:*` }, { uid: true })) || []) as number[];
      } else {
        uids = (((await c.search({ uid: `${st.last_uid + 1}:*` }, { uid: true })) || []) as number[]).filter((u) => u > st!.last_uid);
      }
      uids.sort((a, b) => a - b);
      const batch = uids.slice(0, PER_RUN);
      if (batch.length) {
        const items: FetchMessageObject[] = [];
        for await (const m of c.fetch(batch.join(','), { uid: true, flags: true, size: true, envelope: true, internalDate: true }, { uid: true })) items.push(m);
        for (const m of items) {
          let source: Buffer | null = null;
          if ((m.size ?? 0) <= MAX_SOURCE) {
            const one = await c.fetchOne(String(m.uid), { source: true }, { uid: true });
            source = one && one.source ? one.source : null;
          }
          const stored = await this.store(tenantId, conn, accounts, path, validity, direction, m, source);
          if (stored === 'new') fetched++;
          else if (stored === 'updated') updated++;
          const d = m.internalDate ? new Date(m.internalDate as Date) : null;
          if (d && (!lastDate || d > lastDate)) lastDate = d;
          st.last_uid = Math.max(st.last_uid, m.uid);
        }
      }
      state[path] = st;
      updated += await this.syncFlags(tenantId, c, accounts, path, validity);
    } finally {
      lock.release();
    }
    return { fetched, updated, lastDate };
  }

  /** Stores one email for every account of the connection: once per account, folder and Message-ID. */
  private async store(tenantId: string, conn: Doc, accounts: Doc[], folder: string, validity: string, direction: 'in' | 'out', m: FetchMessageObject, source: Buffer | null): Promise<'new' | 'updated' | 'same'> {
    const parsed = source ? await simpleParser(source, { skipImageLinks: true, maxHtmlLengthToParse: 2_000_000 }).catch(() => null) : null;
    const env = m.envelope ?? {};
    const messageId = cleanId(parsed?.messageId ?? env.messageId) ?? `<imap-${conn.id as string}-${encodeURIComponent(folder)}-${validity}-${m.uid}@sampcrew.local>`;
    const inReplyTo = cleanId(parsed?.inReplyTo ?? env.inReplyTo);
    const refs = parsed ? refsOf(parsed) : [];
    const flags = m.flags ?? new Set<string>();
    const text = (parsed?.text ?? '').slice(0, 200_000);
    const html = parsed?.html ? cleanEmailHtml(String(parsed.html)).slice(0, 500_000) : null;
    const attachments = (parsed?.attachments ?? []).map((a, index) => ({ index, filename: a.filename ?? `attachment-${index + 1}`, contentType: a.contentType, size: a.size, inline: a.contentDisposition === 'inline' && Boolean(a.cid) }));
    const from = parsed ? addrList(parsed.from)[0] ?? null : env.from?.[0] ? { name: env.from[0].name ?? '', address: String(env.from[0].address ?? '').toLowerCase() } : null;
    const base = {
      folder, uidvalidity: validity, uid: m.uid, message_id_header: messageId, in_reply_to: inReplyTo, references_list: refs.slice(0, 50),
      subject: (parsed?.subject ?? env.subject ?? '').slice(0, 1000), from_addr: from,
      to_addrs: parsed ? addrList(parsed.to) : (env.to ?? []).map((a) => ({ name: a.name ?? '', address: String(a.address ?? '').toLowerCase() })),
      cc_addrs: parsed ? addrList(parsed.cc) : [], reply_to_addrs: parsed ? addrList(parsed.replyTo) : [],
      sent_at: parsed?.date ?? (env.date ? new Date(env.date) : m.internalDate ? new Date(m.internalDate as Date) : new Date()),
      snippet: (source ? text : '(This email is too large to show here. Open it in your mail app.)').replace(/\s+/g, ' ').trim().slice(0, 200),
      text_body: source ? text : '', html_body: html, seen: flags.has('\\Seen'), flagged: flags.has('\\Flagged'), answered: flags.has('\\Answered'), deleted: false,
      has_attachments: attachments.some((a) => !a.inline), attachments, direction,
    };
    let result: 'new' | 'updated' | 'same' = 'same';
    for (const acc of accounts) {
      await this.db.tenant(async (tx) => {
        const existing = await tx.collection('comm_messages').findOne({ account_id: acc.id, folder, message_id_header: messageId });
        if (existing) {
          // Our own sent email found again in the Sent folder: keep it (and its delivery status), add the server's number.
          await tx.collection('comm_messages').updateOne({ id: existing.id }, { $set: { uid: m.uid, uidvalidity: validity, seen: base.seen, flagged: base.flagged, answered: base.answered, deleted: false, ...(existing.direction === 'out' && existing.email_message_id ? {} : { attachments, has_attachments: base.has_attachments }) } });
          if (result === 'same') result = 'updated';
          return;
        }
        const threadKey = await threadKeyFor(tx, acc.id as string, messageId, inReplyTo, refs);
        try {
          await tx.collection('comm_messages').insert({ ...base, account_id: acc.id, thread_key: threadKey });
          result = 'new';
        } catch (e) {
          if (!/duplicate|unique/i.test((e as Error).message)) throw e;
          return;
        }
        // A reply to an email sent from SampCrew: shown in the same thread, and in the activity log.
        if (direction === 'in' && (inReplyTo || refs.length)) {
          const original = await tx.collection('comm_messages').findOne({ account_id: acc.id, direction: 'out', message_id_header: { $in: [inReplyTo, ...refs].filter(Boolean) } }, { projection: { subject: 1, id: 1 } });
          if (original) {
            await tx.collection('comm_messages').updateOne({ id: original.id }, { $set: { answered: true } });
            await logActivity(tx, { kind: 'mail', event: 'reply_received', outcome: 'ok', account: { id: acc.id, email: acc.email, owner_group: acc.owner_group }, summary: `Reply received from ${from?.address ?? 'someone'} to "${String(original.subject ?? '').slice(0, 80)}"` });
          }
        }
      }, { tenantId });
    }
    return result;
  }

  /** Brings over read / flagged / answered for the latest emails, and marks those removed on the server. */
  private async syncFlags(tenantId: string, c: ImapFlow, accounts: Doc[], folder: string, validity: string): Promise<number> {
    let changed = 0;
    for (const acc of accounts) {
      const rows = await this.db.tenant((tx) => tx.collection('comm_messages').find({ account_id: acc.id, folder, uidvalidity: validity, uid: { $ne: null }, deleted: false }, { sort: { uid: -1 }, limit: FLAG_WINDOW, projection: { uid: 1, seen: 1, flagged: 1, answered: 1 } }), { tenantId });
      if (!rows.length) continue;
      const seenOnServer = new Map<number, Set<string>>();
      for await (const m of c.fetch(rows.map((r) => r.uid).join(','), { uid: true, flags: true }, { uid: true })) seenOnServer.set(m.uid, m.flags ?? new Set());
      await this.db.tenant(async (tx) => {
        for (const r of rows) {
          const f = seenOnServer.get(r.uid as number);
          if (!f) {
            await tx.collection('comm_messages').updateOne({ id: r.id }, { $set: { deleted: true } });
            changed++;
            continue;
          }
          const next = { seen: f.has('\\Seen'), flagged: f.has('\\Flagged'), answered: f.has('\\Answered') };
          if (next.seen !== r.seen || next.flagged !== r.flagged || next.answered !== r.answered) {
            await tx.collection('comm_messages').updateOne({ id: r.id }, { $set: next });
            changed++;
          }
        }
      }, { tenantId });
    }
    return changed;
  }
}

/** The conversation an email belongs to: the thread of the email it answers (when stored), else the first reference. */
export async function threadKeyFor(tx: TenantTx, accountId: string, messageId: string, inReplyTo: string | null, refs: string[]): Promise<string> {
  const parents = [inReplyTo, ...refs].filter((x): x is string => Boolean(x));
  if (parents.length) {
    const parent = await tx.collection('comm_messages').findOne({ account_id: accountId, message_id_header: { $in: parents } }, { projection: { thread_key: 1 } });
    if (parent) return parent.thread_key as string;
    return refs[0] ?? inReplyTo ?? messageId;
  }
  // An email others already answered (stored before it, out of order) keeps their thread.
  const child = await tx.collection('comm_messages').findOne({ account_id: accountId, $or: [{ in_reply_to: messageId }, { references_list: messageId }] }, { projection: { thread_key: 1 } });
  return (child?.thread_key as string | undefined) ?? messageId;
}
