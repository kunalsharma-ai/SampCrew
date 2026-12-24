import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { helpTicketId } from '@crew/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { ConnectHttpError } from '../sam-connect/sam-connect.client';
import { SamConnectService } from '../sam-connect/sam-connect.service';
import { queryHandlers } from './help-routing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** The SampConnect account that speaks for the Console Admin team in a company's organization (role guest). */
export const SUPPORT_AGENT_ID = 'sampcrew-support';
export const SUPPORT_AGENT_NAME = 'SampCrew Support';

const TICK_MS = 15_000;
const LEASE_MS = 2 * 60_000;
const PER_TICK = 20;
const NOT_SET_UP_RETRY_MS = 10 * 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;
/** After this many failed tries in a row the question shows "Could not reach SampConnect" (it keeps retrying hourly). */
const FAILED_AFTER = 5;

/**
 * Help & Support conversations live in SampConnect. SampCrew keeps the question (ticket, status, assignment, internal
 * notes) and a copy of what was said before the conversation existed, and this queue carries it across:
 *
 * - a question is saved in SampCrew first, marked pending, so nothing is lost while SampConnect is down;
 * - the worker makes the one conversation for the question (reference = the question's id: never two), adds the asker
 *   and whoever answers it, then sends the description, messages and status notices in order, each with its own
 *   id as SampConnect's clientMessageId (sent twice, it posts once);
 * - internal notes never leave SampCrew;
 * - on failure it backs off (1, 2, 4… minutes, at most an hour) and tries again; nothing is dropped.
 *
 * SampCrew never reads the conversation back: once it exists, replies are written in SampConnect.
 */
@Injectable()
export class HelpConnectService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('HelpConnect');
  private timer?: NodeJS.Timeout;
  private running = false;
  private again = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly samConnect: SamConnectService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (process.env.CREW_DISABLE_DISPATCHER === 'true') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Something is waiting: run soon (after the caller's transaction has committed). */
  kick() {
    if (process.env.CREW_DISABLE_DISPATCHER === 'true') return;
    setTimeout(() => void this.tick(), 250).unref();
  }

  /** Sends what is due. Returns how many questions were handled. Tests call it directly. */
  async tick(): Promise<number> {
    if (this.running) {
      this.again = true;
      return 0;
    }
    this.running = true;
    let n = 0;
    try {
      do {
        this.again = false;
        for (; n < PER_TICK; n++) {
          const q = await this.claim();
          if (!q) break;
          await this.sync(q).catch((err: Error) => this.log.error(`Help question ${q.id}: ${err.message}`));
        }
      } while (this.again && n < PER_TICK);
    } catch (err) {
      this.log.error(`Help & Support queue: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return n;
  }

  private claim(): Promise<Doc | undefined> {
    return this.db.platform(async (tx) => {
      const qs = tx.collection('help_queries');
      const now = new Date();
      const next = await qs.findOne({ connect_state: { $in: ['pending', 'failed'] }, connect_next_at: { $lte: now } }, { sort: { connect_next_at: 1 } });
      if (!next) return undefined;
      const took = await qs.updateOne({ id: next.id, connect_next_at: next.connect_next_at }, { $set: { connect_next_at: new Date(now.getTime() + LEASE_MS) } });
      return took ? next : undefined;
    });
  }

  private async later(q: Doc, error: string, opts: { notSetUp?: boolean } = {}) {
    // Waiting for SampConnect to be set up is not a failed try.
    const attempts = ((q.connect_attempts as number) ?? 0) + (opts.notSetUp ? 0 : 1);
    const wait = opts.notSetUp ? NOT_SET_UP_RETRY_MS : Math.min(MAX_BACKOFF_MS, 60_000 * 2 ** Math.min(attempts - 1, 10));
    await this.db.platform((tx) =>
      tx.collection('help_queries').updateOne(
        { id: q.id },
        {
          $set: {
            connect_state: !opts.notSetUp && attempts >= FAILED_AFTER ? 'failed' : 'pending',
            connect_error: error.slice(0, 500),
            connect_attempts: attempts,
            connect_next_at: new Date(Date.now() + wait),
          },
        },
      ),
    );
  }

  private supportEmail() {
    const host = new URL(this.config.WEB_PUBLIC_URL).hostname;
    return host.includes('.') && !/^[\d.]+$/.test(host) ? `support@${host}` : 'support@sampcrew.local';
  }

  private async sync(q: Doc) {
    const partner = await this.samConnect.partner();
    if (!partner) return this.later(q, 'SampConnect is not set up yet. The question is kept and goes to SampConnect once it is.', { notSetUp: true });
    if (!(await this.samConnect.readyFor(q.tenant_id))) return this.later(q, "The company's SampConnect is not ready yet (being set up or switched off).", { notSetUp: true });

    // Who belongs in the conversation: the asker, whoever answers at this level (or the one it is assigned to), and the
    // Console Admin team's support account for Console-route questions. Only people whose SampConnect account exists.
    const { people, messages, ticket } = await this.db.platform(async (tx) => {
      const handlers = q.assignee_membership_id ? [q.assignee_membership_id as string] : await queryHandlers(tx, q);
      const ids = [...new Set([q.raised_by_membership_id, ...handlers].filter(Boolean))] as string[];
      const people = await tx.collection('sam_connect_people').find({ tenant_id: q.tenant_id, membership_id: { $in: ids }, status: 'synced' }, { projection: { membership_id: 1, user_id: 1 } });
      const messages = await tx.collection('help_query_messages').find({ query_id: q.id, kind: { $ne: 'note' }, connect_sent_at: null }, { sort: { created_at: 1 } });
      return { people, messages, ticket: helpTicketId(q.number as number) };
    });
    const userOf = new Map(people.map((p) => [p.membership_id as string, p.user_id as string]));
    const owner = q.raised_by_membership_id ? userOf.get(q.raised_by_membership_id) : undefined;
    if (!owner) return this.later(q, "The asker's SampConnect account is not ready yet.");

    const members = new Set([...userOf.values()].filter((u) => u !== owner));
    if (q.route === 'console') {
      members.add(SUPPORT_AGENT_ID);
      if (!((q.connect_members as string[]) ?? []).includes(SUPPORT_AGENT_ID)) {
        try {
          const [r] = (
            await partner.http.upsertPeople(partner.partnerKey, q.tenant_id, [
              { externalUserId: SUPPORT_AGENT_ID, email: this.supportEmail(), name: SUPPORT_AGENT_NAME, title: 'Console Admin team', role: 'guest', status: 'active' },
            ])
          ).results;
          if (r && !r.userId) return this.later(q, `The SampCrew Support account could not be made: ${r.error ?? 'unknown reason'}`);
        } catch (e) {
          return this.later(q, (e as Error).message);
        }
      }
    }

    try {
      const conv = await partner.http.upsertSupportConversation(partner.partnerKey, q.tenant_id, q.id, {
        title: `${ticket} ${q.subject ?? 'Help question'}`.slice(0, 80),
        topic: `Help & Support question ${ticket}`.slice(0, 200),
        ownerExternalUserId: owner,
        memberExternalUserIds: [...members].slice(0, 50),
      });
      const inConversation = new Set([owner, ...members].filter((m) => !conv.missing.includes(m)));
      const first = !q.connect_conversation_id;
      await this.db.platform((tx) =>
        tx.collection('help_queries').updateOne(
          { id: q.id },
          { $set: { connect_conversation_id: conv.conversationId, connect_members: [...new Set([...((q.connect_members as string[]) ?? []), ...inConversation])] } },
        ),
      );
      // The description first, as the asker (its id is the question's own).
      if (first) {
        const files = ((q.file_ids as string[]) ?? []).length;
        await partner.http.postSupportMessage(partner.partnerKey, q.tenant_id, q.id, {
          clientMessageId: q.id,
          externalUserId: owner,
          text: clip(`${q.subject ?? ''}\n\n${q.description ?? ''}${files ? `\n\n(${files} attachment${files === 1 ? '' : 's'} in SampCrew Help & Support, ${ticket})` : ''}`.trim()),
        });
      }
      for (const m of messages) {
        const author = m.author_kind === 'console' ? SUPPORT_AGENT_ID : m.author_membership_id ? userOf.get(m.author_membership_id) : undefined;
        const asMember = m.kind === 'message' && author && inConversation.has(author);
        const files = ((m.file_ids as string[]) ?? []).length;
        const extra = files ? `\n\n(${files} attachment${files === 1 ? '' : 's'} in SampCrew Help & Support, ${ticket})` : '';
        const text = asMember ? `${m.body}${extra}` : m.kind === 'message' ? `${m.author_name ?? 'Someone'}: ${m.body}${extra}` : `${ticket}: ${m.body}`;
        await partner.http.postSupportMessage(partner.partnerKey, q.tenant_id, q.id, { clientMessageId: m.id, externalUserId: asMember ? author! : null, text: clip(text) });
        await this.db.platform((tx) => tx.collection('help_query_messages').updateOne({ id: m.id }, { $set: { connect_sent_at: new Date() } }));
      }
      // Done, unless something new arrived while sending (it set connect_next_at again: leave it pending).
      await this.db.platform(async (tx) => {
        const left = await tx.collection('help_query_messages').count({ query_id: q.id, kind: { $ne: 'note' }, connect_sent_at: null });
        await tx
          .collection('help_queries')
          .updateOne({ id: q.id }, { $set: left ? { connect_error: null, connect_attempts: 0, connect_next_at: new Date() } : { connect_state: 'synced', connect_error: null, connect_attempts: 0, connect_next_at: null } });
      });
    } catch (e) {
      const status = e instanceof ConnectHttpError ? e.status : null;
      if (status === 401) await this.samConnect.markDirty(q.tenant_id, { now: true });
      return this.later(q, (e as Error).message);
    }
  }
}

function clip(text: string) {
  return text.length > 4000 ? `${text.slice(0, 3990)}…` : text;
}
