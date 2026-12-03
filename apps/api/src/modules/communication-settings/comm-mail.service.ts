import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  effectiveMailPermissions, emailDomain, MAIL_PERMISSION_INFO, MAIL_PERMISSIONS,
  type MailAddress, type MailboxSummary, type MailDraftView, type MailFolderView, type MailMessageSummary, type MailMessageView, type MailPermission, type MailSendInput, type MailThreadView,
} from '@crew/contracts';
import { simpleParser } from 'mailparser';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { memberNames } from '../employees/employee-view';
import { logActivity } from './comm-activity';
import { commActor } from './comm-scope';
import { CommSyncService } from './comm-sync.service';
import type { mailDraftInput, mailListQuery } from '@crew/contracts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const ALL = [...MAIL_PERMISSIONS];

interface Mailbox { account: Doc; perms: Set<MailPermission>; readOnly: boolean; via: 'access' | 'super'; access: Doc | null }

/**
 * The Email page: the email accounts a person was given (Communication Settings > access), and what they may do with
 * each. Every action checks the person's own permissions on that account here, on the server, whatever the screen
 * shows: Read-Only Email Access can read, never compose, reply, forward, delete, move or change settings. The Super
 * Workspace may open every account (each opening is logged). A suspended or switched-off account opens for nobody.
 */
@Injectable()
export class CommMailService {
  private readonly logger = new Logger('CommMail');
  private readonly opened = new Map<string, number>();

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
    private readonly sync: CommSyncService,
  ) {}

  private me() {
    const a = requestContext.tenantActor();
    return { membershipId: a.membershipId, name: a.label };
  }

  /** The account and the person's effective permissions on it; 404 when they have none (nothing is disclosed). */
  private async mailbox(tx: TenantTx, accountId: string): Promise<Mailbox> {
    const account = await tx.collection('comm_accounts').findOne({ id: accountId });
    if (!account) throw Errors.notFound('Email account');
    const me = this.me().membershipId;
    const access = await tx.collection('comm_access').findOne({ account_id: accountId, membership_id: me, status: 'active' });
    let box: Mailbox;
    if (access) {
      box = { account, perms: new Set(effectiveMailPermissions(access.permissions ?? [], Boolean(access.read_only))), readOnly: Boolean(access.read_only), via: 'access', access };
    } else {
      const actor = await commActor(tx, me);
      if (actor.level !== 'super') throw Errors.notFound('Email account');
      box = { account, perms: new Set(ALL), readOnly: false, via: 'super', access: null };
    }
    if (account.status !== 'active') throw Errors.forbiddenCode('account_inactive', `${account.email as string} is ${account.status === 'suspended' ? 'suspended' : 'switched off'} in Communication Settings, so nobody can use it right now.`);
    // Account access history: one line per person and account per hour.
    const key = `${account.id as string}:${me}`;
    if ((this.opened.get(key) ?? 0) < Date.now() - 3_600_000) {
      this.opened.set(key, Date.now());
      await logActivity(tx, { kind: 'mail', event: 'mailbox_opened', summary: `${this.me().name} opened ${account.email as string}${box.via === 'super' ? ' (Super Workspace)' : box.readOnly ? ' (read-only)' : ''}`, account: { id: account.id, email: account.email, owner_group: account.owner_group }, actor: this.me() });
    }
    return box;
  }

  private need(box: Mailbox, perm: MailPermission) {
    if (box.perms.has(perm)) return;
    const what = MAIL_PERMISSION_INFO[perm].label;
    throw Errors.forbiddenCode('mail_permission', box.readOnly
      ? `You have Read-Only Email Access to ${box.account.email as string}: ${what} is not allowed.`
      : `Your access to ${box.account.email as string} does not include ${what}. Ask your HR Workspace or Super Workspace.`);
  }

  private async imapRow(tx: TenantTx, box: Mailbox): Promise<Doc | null> {
    if (!box.account.imap_connection_id) return null;
    const row = await tx.collection('comm_imap_connections').findOne({ id: box.account.imap_connection_id });
    return row && row.status === 'active' ? row : null;
  }

  private sentPath(imap: Doc | null): string {
    return ((imap?.folders as Doc[] | undefined) ?? []).find((f) => f.specialUse === '\\Sent')?.path ?? 'Sent';
  }

  private isSentFolder(imap: Doc | null, folder: string) {
    return folder === this.sentPath(imap) || folder === 'Sent';
  }

  mailboxes(): Promise<MailboxSummary[]> {
    return this.db.tenant(async (tx) => {
      const me = this.me().membershipId;
      const actor = await commActor(tx, me);
      const access = await tx.collection('comm_access').find({ membership_id: me, status: 'active' });
      const ids = new Set(access.map((a) => a.account_id as string));
      const accounts = await tx.collection('comm_accounts').find(actor.level === 'super' ? { status: 'active' } : { id: { $in: [...ids] }, status: 'active' }, { sort: { name: 1 } });
      const conns = await tx.collection('comm_imap_connections').find({ id: { $in: accounts.map((a) => a.imap_connection_id).filter(Boolean) } });
      const smtp = await tx.collection('comm_smtp_connections').find({ id: { $in: accounts.map((a) => a.smtp_connection_id).filter(Boolean) } });
      const out: MailboxSummary[] = [];
      for (const a of accounts) {
        const ac = access.find((x) => x.account_id === a.id);
        const perms = ac ? effectiveMailPermissions(ac.permissions ?? [], Boolean(ac.read_only)) : ALL;
        const imap = conns.find((c) => c.id === a.imap_connection_id);
        const s = smtp.find((c) => c.id === a.smtp_connection_id);
        out.push({
          id: a.id, name: a.name, email: a.email, displayName: a.display_name ?? '', permissions: perms, readOnly: Boolean(ac?.read_only), isDefaultSender: Boolean(ac?.is_default_sender),
          canSend: Boolean(s && s.status === 'active'), canReceive: Boolean(imap && imap.status === 'active'),
          unread: perms.includes('view_inbox') ? await tx.collection('comm_messages').count({ account_id: a.id, folder: 'INBOX', seen: false, deleted: false }) : 0,
          lastSyncAt: iso(imap?.last_sync_at), syncProblem: imap?.health === 'failed' ? ((imap.last_check as Doc | null)?.title ?? 'Sync failed') : null,
          via: ac ? 'access' : 'super',
        });
      }
      // People with access first, then the rest the Super Workspace can open.
      return out.sort((x, y) => (x.via === y.via ? x.name.localeCompare(y.name) : x.via === 'access' ? -1 : 1));
    });
  }

  folders(accountId: string): Promise<MailFolderView[]> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      const imap = await this.imapRow(tx, box);
      const serverFolders = ((imap?.folders as Doc[] | undefined) ?? []).map((f) => ({ path: f.path as string, specialUse: (f.specialUse as string | null) ?? null }));
      if (!serverFolders.some((f) => f.path === 'INBOX')) serverFolders.unshift({ path: 'INBOX', specialUse: '\\Inbox' });
      const sent = this.sentPath(imap);
      if (!serverFolders.some((f) => f.path === sent)) serverFolders.push({ path: sent, specialUse: '\\Sent' });
      const counts = await tx.collection('comm_messages').aggregate([
        { $match: { tenant_id: tx.tenantId, account_id: accountId, deleted: false } },
        { $group: { _id: '$folder', total: { $sum: 1 }, unread: { $sum: { $cond: ['$seen', 0, 1] } } } },
      ]);
      return serverFolders
        .filter((f) => (this.isSentFolder(imap, f.path) ? box.perms.has('view_sent') : box.perms.has('view_inbox')))
        .filter((f) => !['\\Junk', '\\All', '\\Archive'].includes(f.specialUse ?? '') || f.specialUse === '\\Archive')
        .map((f) => {
          const c = counts.find((x) => x.id === f.path);
          const name = f.path === 'INBOX' ? 'Inbox' : f.specialUse === '\\Sent' ? 'Sent' : f.specialUse === '\\Trash' ? 'Trash' : f.specialUse === '\\Drafts' ? 'Drafts (in your mail app)' : f.path.split(/[/.]/).pop() ?? f.path;
          return { path: f.path, name, specialUse: f.specialUse, unread: (c?.unread as number | undefined) ?? 0, total: (c?.total as number | undefined) ?? 0 };
        });
    });
  }

  private summary(box: Mailbox, m: Doc, threadCount = 1): MailMessageSummary {
    const canRead = box.perms.has('read');
    return {
      id: m.id, threadKey: m.thread_key, folder: m.folder, from: m.from_addr ?? null, to: m.to_addrs ?? [], subject: m.subject || '(no subject)',
      snippet: canRead ? m.snippet ?? '' : '', date: iso(m.sent_at)!, seen: Boolean(m.seen), flagged: Boolean(m.flagged), answered: Boolean(m.answered),
      hasAttachments: Boolean(m.has_attachments), direction: m.direction, delivery: box.perms.has('view_tracking') ? (m.delivery ?? null) : null, threadCount,
    };
  }

  list(accountId: string, q: z.infer<typeof mailListQuery>): Promise<{ messages: MailMessageSummary[]; next: string | null; folder: string }> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      const imap = await this.imapRow(tx, box);
      const sentFolder = this.isSentFolder(imap, q.folder);
      this.need(box, sentFolder ? 'view_sent' : 'view_inbox');
      const folders = sentFolder ? [...new Set([this.sentPath(imap), 'Sent'])] : [q.folder];
      const filter: Doc = { account_id: accountId, folder: { $in: folders }, deleted: false };
      if (q.unread === 'true') filter.seen = false;
      if (q.before) filter.sent_at = { $lt: new Date(q.before) };
      if (q.q) {
        const re = { $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.$or = [{ subject: re }, { 'from_addr.address': re }, { 'from_addr.name': re }, ...(box.perms.has('read') ? [{ snippet: re }] : [])];
      }
      const rows = await tx.collection('comm_messages').find(filter, { sort: { sent_at: -1 }, limit: q.limit + 1, projection: { text_body: 0, html_body: 0 } });
      const page = rows.slice(0, q.limit);
      const threads = await tx.collection('comm_messages').aggregate([
        { $match: { tenant_id: tx.tenantId, account_id: accountId, deleted: false, thread_key: { $in: page.map((m) => m.thread_key) } } },
        { $group: { _id: '$thread_key', n: { $sum: 1 } } },
      ]);
      return {
        folder: q.folder,
        messages: page.map((m) => this.summary(box, m, (threads.find((t) => t.id === m.thread_key)?.n as number | undefined) ?? 1)),
        next: rows.length > q.limit ? iso(page.at(-1)!.sent_at) : null,
      };
    });
  }

  private async full(tx: TenantTx, box: Mailbox, m: Doc): Promise<MailMessageView> {
    const names = m.sent_by_membership_id ? await memberNames(tx, [m.sent_by_membership_id]) : new Map<string, string | null>();
    return {
      ...this.summary(box, m), cc: m.cc_addrs ?? [], replyTo: m.reply_to_addrs ?? [], text: m.text_body ?? '', html: m.html_body ?? null,
      attachments: ((m.attachments as Doc[] | undefined) ?? []).filter((a) => !a.inline).map((a) => ({ index: a.index, filename: a.filename, contentType: a.contentType, size: a.size })),
      messageIdHeader: m.message_id_header ?? null, sentBy: m.sent_by_membership_id ? names.get(m.sent_by_membership_id) ?? null : null,
      deliveryError: box.perms.has('view_tracking') ? (m.delivery_error ?? null) : null,
    };
  }

  private async messageRow(tx: TenantTx, box: Mailbox, id: string): Promise<Doc> {
    const m = await tx.collection('comm_messages').findOne({ id, account_id: box.account.id, deleted: false });
    if (!m) throw Errors.notFound('Email');
    const imap = await this.imapRow(tx, box);
    this.need(box, this.isSentFolder(imap, m.folder as string) ? 'view_sent' : 'view_inbox');
    return m;
  }

  /** Opens one email: marks it read (in SampCrew and on the server), except for read-only access, which changes nothing. */
  async message(accountId: string, id: string): Promise<MailMessageView> {
    const { view, mark } = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'read');
      const m = await this.messageRow(tx, box, id);
      const mark = !m.seen && !box.readOnly && m.direction === 'in';
      if (mark) await tx.collection('comm_messages').updateOne({ id }, { $set: { seen: true } });
      return { view: await this.full(tx, box, { ...m, seen: m.seen || mark }), mark: mark && m.uid ? { m, imap: await this.imapRow(tx, box) } : null };
    });
    if (mark?.imap) void this.sync.withClient(mark.imap, (c) => this.flagOn(c, mark.m, ['\\Seen'], true)).catch((e: Error) => this.logger.warn(`Mark read on server: ${e.message}`));
    return view;
  }

  thread(accountId: string, threadKey: string): Promise<MailThreadView> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'read');
      const imap = await this.imapRow(tx, box);
      const rows = (await tx.collection('comm_messages').find({ account_id: accountId, thread_key: threadKey, deleted: false }, { sort: { sent_at: 1 } }))
        .filter((m) => (this.isSentFolder(imap, m.folder as string) ? box.perms.has('view_sent') : box.perms.has('view_inbox')));
      if (!rows.length) throw Errors.notFound('Conversation');
      // One email in Inbox and Sent (sent to yourself) shows once.
      const seen = new Set<string>();
      const unique = rows.filter((m) => (m.message_id_header && seen.has(m.message_id_header as string) ? false : (seen.add(m.message_id_header as string), true)));
      return { threadKey, subject: unique[0]!.subject || '(no subject)', messages: await Promise.all(unique.map((m) => this.full(tx, box, m))) };
    });
  }

  private async flagOn(c: import('imapflow').ImapFlow, m: Doc, flags: string[], add: boolean) {
    const lock = await c.getMailboxLock(m.folder as string);
    try {
      if (String((c.mailbox as { uidValidity: bigint }).uidValidity) !== m.uidvalidity) return;
      if (add) await c.messageFlagsAdd(String(m.uid), flags, { uid: true });
      else await c.messageFlagsRemove(String(m.uid), flags, { uid: true });
    } finally {
      lock.release();
    }
  }

  /** Read / unread and flagged: a change to the mailbox, so not with read-only access. */
  async setFlags(accountId: string, id: string, input: { seen?: boolean; flagged?: boolean }): Promise<MailMessageSummary> {
    const { m, imap, box } = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'read');
      if (box.readOnly) throw Errors.forbiddenCode('mail_permission', `You have Read-Only Email Access to ${box.account.email as string}: marking emails read, unread or flagged changes the mailbox and is not allowed.`);
      const m = await this.messageRow(tx, box, id);
      const set: Doc = {};
      if (input.seen !== undefined) set.seen = input.seen;
      if (input.flagged !== undefined) set.flagged = input.flagged;
      await tx.collection('comm_messages').updateOne({ id }, { $set: set });
      return { m: { ...m, ...set }, imap: await this.imapRow(tx, box), box };
    });
    if (imap && m.uid) {
      await this.sync.withClient(imap, async (c) => {
        if (input.seen !== undefined) await this.flagOn(c, m, ['\\Seen'], input.seen);
        if (input.flagged !== undefined) await this.flagOn(c, m, ['\\Flagged'], input.flagged);
      }).catch((e: Error) => this.logger.warn(`Flags on server: ${e.message}`));
    }
    return this.summary(box, m);
  }

  /** Delete: to the provider's Trash where it has one (else flagged deleted and expunged), and gone from SampCrew. */
  async trash(accountId: string, id: string): Promise<{ ok: true; where: 'trash' | 'deleted' | 'local' }> {
    const { m, imap, box } = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'delete');
      const m = await this.messageRow(tx, box, id);
      return { m, imap: await this.imapRow(tx, box), box };
    });
    let where: 'trash' | 'deleted' | 'local' = 'local';
    if (imap && m.uid) {
      where = await this.sync.withClient(imap, async (c) => {
        const trash = (await c.list()).find((f) => f.specialUse === '\\Trash');
        const lock = await c.getMailboxLock(m.folder as string);
        try {
          if (trash && trash.path !== m.folder) {
            await c.messageMove(String(m.uid), trash.path, { uid: true });
            return 'trash' as const;
          }
          await c.messageDelete(String(m.uid), { uid: true });
          return 'deleted' as const;
        } finally {
          lock.release();
        }
      });
    }
    await this.db.tenant(async (tx) => {
      await tx.collection('comm_messages').updateOne({ id }, { $set: { deleted: true } });
      await logActivity(tx, { kind: 'mail', event: 'deleted', summary: `${this.me().name} deleted "${String(m.subject ?? '').slice(0, 80)}" from ${box.account.email as string}${where === 'trash' ? ' (moved to Trash)' : ''}`, account: { id: accountId, email: box.account.email, owner_group: box.account.owner_group }, actor: this.me() });
    });
    return { ok: true, where };
  }

  async createFolder(accountId: string, name: string): Promise<MailFolderView[]> {
    const imap = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'manage_folders');
      const imap = await this.imapRow(tx, box);
      if (!imap) throw Errors.badRequest('no_imap', 'This account has no active IMAP connection, so it has no folders on the server.');
      return imap;
    });
    await this.sync.withClient(imap, async (c) => {
      const created = await c.mailboxCreate(name);
      const folders = (imap.folders as Doc[] | undefined) ?? [];
      if (!folders.some((f) => f.path === created.path)) folders.push({ path: created.path, specialUse: null, messages: 0 });
      await this.db.tenant((tx) => tx.collection('comm_imap_connections').updateOne({ id: imap.id }, { $set: { folders } }));
    });
    return this.folders(accountId);
  }

  async move(accountId: string, id: string, folder: string): Promise<MailMessageSummary> {
    const { m, imap, box } = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'manage_folders');
      const m = await this.messageRow(tx, box, id);
      const imap = await this.imapRow(tx, box);
      if (!imap || !m.uid) throw Errors.badRequest('no_imap', 'Only emails synced from the server can be moved.');
      if (!((imap.folders as Doc[] | undefined) ?? []).some((f) => f.path === folder)) throw Errors.validation([{ path: 'folder', message: 'Choose an existing folder' }]);
      return { m, imap, box };
    });
    const newUid = await this.sync.withClient(imap, async (c) => {
      const lock = await c.getMailboxLock(m.folder as string);
      try {
        const r = await c.messageMove(String(m.uid), folder, { uid: true });
        return r && typeof r === 'object' && r.uidMap ? (r.uidMap.get(m.uid as number) ?? null) : null;
      } finally {
        lock.release();
      }
    });
    const moved = { ...m, folder, uid: newUid, uidvalidity: newUid ? m.uidvalidity : null };
    await this.db.tenant(async (tx) => {
      const clash = await tx.collection('comm_messages').findOne({ account_id: accountId, folder, message_id_header: m.message_id_header });
      if (clash) await tx.collection('comm_messages').delete({ id: clash.id });
      // The new folder's UIDVALIDITY is learnt on its next sync; until then the email is matched by Message-ID.
      await tx.collection('comm_messages').updateOne({ id }, { $set: { folder, uid: newUid, uidvalidity: null } });
      await logActivity(tx, { kind: 'mail', event: 'moved', summary: `${this.me().name} moved "${String(m.subject ?? '').slice(0, 80)}" to ${folder}`, account: { id: accountId, email: box.account.email, owner_group: box.account.owner_group }, actor: this.me() });
    });
    return this.summary(box, moved);
  }

  /** An attachment, fetched from the server when asked (SampCrew does not keep a copy of attachments). */
  async attachment(accountId: string, id: string, index: number): Promise<{ filename: string; contentType: string; content: Buffer }> {
    const { m, imap, box } = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, 'read');
      this.need(box, 'download_attachments');
      const m = await this.messageRow(tx, box, id);
      return { m, imap: await this.imapRow(tx, box), box };
    });
    if (!imap || !m.uid) throw Errors.notFound('Attachment');
    const source = await this.sync.withClient(imap, async (c) => {
      const lock = await c.getMailboxLock(m.folder as string, { readOnly: true });
      try {
        const one = await c.fetchOne(String(m.uid), { source: true }, { uid: true });
        return one && one.source ? one.source : null;
      } finally {
        lock.release();
      }
    });
    if (!source) throw Errors.notFound('Attachment');
    const parsed = await simpleParser(source);
    const a = parsed.attachments[index];
    if (!a) throw Errors.notFound('Attachment');
    await this.db.tenant((tx) => logActivity(tx, { kind: 'mail', event: 'attachment_downloaded', summary: `${this.me().name} downloaded ${a.filename ?? 'an attachment'} from ${box.account.email as string}`, account: { id: accountId, email: box.account.email, owner_group: box.account.owner_group }, actor: this.me() }));
    return { filename: a.filename ?? `attachment-${index + 1}`, contentType: a.contentType || 'application/octet-stream', content: a.content };
  }

  async syncNow(accountId: string) {
    const imap = await this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      if (!box.perms.has('view_inbox') && !box.perms.has('view_sent')) this.need(box, 'view_inbox');
      const imap = await this.imapRow(tx, box);
      if (!imap) throw Errors.badRequest('no_imap', 'This account has no active IMAP connection: it only sends.');
      return imap;
    });
    return this.sync.sync(imap.tenant_id as string, imap.id as string, { reason: 'manual', actor: this.me() });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Drafts
  // ---------------------------------------------------------------------------------------------------------------

  private draftView(d: Doc): MailDraftView {
    return { id: d.id, mode: d.mode, messageId: d.message_id ?? null, to: d.to_list ?? [], cc: d.cc_list ?? [], bcc: d.bcc_list ?? [], subject: d.subject ?? '', text: d.text_body ?? '', updatedAt: iso(d.updated_at)! };
  }

  drafts(accountId: string): Promise<MailDraftView[]> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      if (!box.perms.has('compose') && !box.perms.has('edit_drafts')) this.need(box, 'compose');
      return (await tx.collection('comm_drafts').find({ account_id: accountId, membership_id: this.me().membershipId }, { sort: { updated_at: -1 } })).map((d) => this.draftView(d));
    });
  }

  saveDraft(accountId: string, input: z.infer<typeof mailDraftInput>, draftId?: string): Promise<MailDraftView> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, draftId ? 'edit_drafts' : 'compose');
      // A new email may be drafted with Compose alone (sending it needs Send); a reply or forward needs that action.
      if (input.mode !== 'new') this.need(box, this.modePermission(input.mode));
      const values = { mode: input.mode, message_id: input.messageId ?? null, to_list: input.to, cc_list: input.cc, bcc_list: input.bcc, subject: input.subject, text_body: input.text };
      if (draftId) {
        const d = await tx.collection('comm_drafts').updateAndGet({ id: draftId, account_id: accountId, membership_id: this.me().membershipId }, { $set: values });
        if (!d) throw Errors.notFound('Draft');
        return this.draftView(d);
      }
      return this.draftView(await tx.collection('comm_drafts').insert({ account_id: accountId, membership_id: this.me().membershipId, ...values }));
    });
  }

  discardDraft(accountId: string, draftId: string) {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      if (!box.perms.has('compose') && !box.perms.has('edit_drafts')) this.need(box, 'compose');
      const n = await tx.collection('comm_drafts').delete({ id: draftId, account_id: accountId, membership_id: this.me().membershipId });
      if (!n) throw Errors.notFound('Draft');
      return { deleted: true };
    });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Sending
  // ---------------------------------------------------------------------------------------------------------------

  private modePermission(mode: MailSendInput['mode']): MailPermission {
    return mode === 'new' ? 'send' : mode;
  }

  /**
   * Sends from the account's SMTP connection (queued, sent by the Mailer, retried on passing errors). A reply carries
   * In-Reply-To and References, so it lands in the same conversation for everyone, here and in their mail apps.
   */
  async send(accountId: string, input: MailSendInput): Promise<{ message: MailMessageSummary; queued: true }> {
    return this.db.tenant(async (tx) => {
      const box = await this.mailbox(tx, accountId);
      this.need(box, this.modePermission(input.mode));
      const smtp = box.account.smtp_connection_id ? await tx.collection('comm_smtp_connections').findOne({ id: box.account.smtp_connection_id }) : null;
      if (!smtp || smtp.status !== 'active') throw Errors.badRequest('no_smtp', `${box.account.email as string} cannot send: it has no active SMTP connection. Ask your Super Workspace.`);
      let original: Doc | null = null;
      if (input.mode !== 'new') {
        if (!input.messageId) throw Errors.validation([{ path: 'messageId', message: 'Choose the email to reply to or forward' }]);
        this.need(box, 'read');
        original = await this.messageRow(tx, box, input.messageId);
      }
      const own = String(box.account.email).toLowerCase();
      let to = input.to.map((x) => x.toLowerCase());
      let cc = input.cc.map((x) => x.toLowerCase());
      if (original && (input.mode === 'reply' || input.mode === 'reply_all') && !to.length) {
        const replyTo = (original.reply_to_addrs as MailAddress[] | undefined)?.[0]?.address;
        const back = original.direction === 'out' ? ((original.to_addrs as MailAddress[]) ?? []).map((a) => a.address) : [replyTo ?? (original.from_addr as MailAddress | null)?.address].filter(Boolean) as string[];
        to = back;
        if (input.mode === 'reply_all') cc = [...new Set([...cc, ...((original.to_addrs as MailAddress[]) ?? []).map((a) => a.address), ...((original.cc_addrs as MailAddress[]) ?? []).map((a) => a.address)])].filter((a) => a !== own && !to.includes(a));
      }
      if (input.mode === 'reply' && cc.length && !box.perms.has('reply_all')) this.need(box, 'reply_all');
      if (!to.length) throw Errors.validation([{ path: 'to', message: 'Add at least one recipient' }]);
      const prefix = input.mode === 'forward' ? 'Fwd: ' : input.mode === 'new' ? '' : 'Re: ';
      const baseSubject = String(original?.subject ?? '');
      const subject = input.subject || (original ? (new RegExp(`^${prefix.trim()}`, 'i').test(baseSubject) ? baseSubject : `${prefix}${baseSubject}`) : '(no subject)');
      let text = input.text;
      if (original && input.mode === 'forward') {
        const from = original.from_addr as MailAddress | null;
        text = `${input.text}\n\n---------- Forwarded message ----------\nFrom: ${from ? `${from.name} <${from.address}>` : ''}\nDate: ${new Date(original.sent_at as string).toUTCString()}\nSubject: ${baseSubject}\n\n${original.text_body ?? ''}`;
      } else if (original) {
        const from = original.from_addr as MailAddress | null;
        const quoted = String(original.text_body ?? '').split('\n').slice(0, 200).map((l) => `> ${l}`).join('\n');
        text = `${input.text}\n\nOn ${new Date(original.sent_at as string).toUTCString()}, ${from?.name || from?.address || 'they'} wrote:\n${quoted}`;
      }
      const messageIdHeader = `<${randomUUID()}@${emailDomain(own) || 'sampcrew.local'}>`;
      const refs = original ? [...((original.references_list as string[] | undefined) ?? []), original.message_id_header as string].filter(Boolean).slice(-20) : [];
      const inReplyTo = original && input.mode !== 'forward' ? (original.message_id_header as string | null) : null;
      const imap = await this.imapRow(tx, box);
      const local = await tx.collection('comm_messages').insert({
        account_id: accountId, folder: this.sentPath(imap), message_id_header: messageIdHeader, thread_key: original && input.mode !== 'forward' ? original.thread_key : messageIdHeader,
        in_reply_to: inReplyTo, references_list: input.mode === 'forward' ? [] : refs, subject, from_addr: { name: box.account.display_name ?? '', address: own },
        to_addrs: to.map((a) => ({ name: '', address: a })), cc_addrs: cc.map((a) => ({ name: '', address: a })), sent_at: new Date(),
        snippet: input.text.replace(/\s+/g, ' ').trim().slice(0, 200), text_body: text, seen: true, direction: 'out', sent_by_membership_id: this.me().membershipId, delivery: 'queued',
      });
      const queued = await tx.collection('email_messages').insert({
        tenant_id: tx.tenantId, to_email: to[0]!, cc_emails: [...to.slice(1), ...cc], bcc_emails: input.bcc, subject, text_body: text, template: `comm.${input.mode}`,
        sender_membership_id: this.me().membershipId, comm_account_id: accountId, comm_message_id: local.id, message_id_header: messageIdHeader, in_reply_to: inReplyTo,
        references_list: input.mode === 'forward' ? [] : refs,
      });
      await tx.collection('comm_messages').updateOne({ id: local.id }, { $set: { email_message_id: queued.id } });
      if (original && input.mode !== 'forward') await tx.collection('comm_messages').updateOne({ id: original.id }, { $set: { answered: true } });
      if (input.draftId) await tx.collection('comm_drafts').delete({ id: input.draftId, membership_id: this.me().membershipId });
      await this.audit.record(tx, { action: `comms.mail_${input.mode}`, resourceType: 'comm_account', resourceId: accountId, metadata: { to: to.length, cc: cc.length, bcc: input.bcc.length } });
      await logActivity(tx, { kind: 'mail', event: input.mode === 'new' ? 'compose_sent' : `${input.mode}_sent`, summary: `${this.me().name} ${input.mode === 'new' ? 'sent' : input.mode === 'forward' ? 'forwarded' : 'replied to'} "${subject.slice(0, 80)}" from ${own}`, account: { id: accountId, email: own, owner_group: box.account.owner_group }, actor: this.me() });
      return { message: this.summary(box, { ...local, email_message_id: queued.id }), queued: true as const };
    });
  }
}
