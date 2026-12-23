import { safeRequest } from '../integrations/safe-http';

/** What SampConnect's partner API answers (docs/sampcrew-partner.md in the SampConnect repository). */
export interface ConnectOrgResult {
  externalOrgId: string;
  tenantId: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  created: boolean;
  ownerUserId: string;
  moduleKey: { connectApiKey: string; signingSecret: string } | null;
}

export interface ConnectPersonInput {
  externalUserId: string;
  email: string;
  name: string;
  title?: string | null;
  /** guest: only sees the conversations it is added to, never billed (the "SampCrew Support" agent). */
  role: 'admin' | 'member' | 'guest';
  status: 'active' | 'deactivated' | 'removed';
  /** Workplace switches for this person (SampConnect turns them into the person's feature rules). */
  features?: ConnectFeatures;
}

/** Workplace switches (SampConnect: PartnerWorkplaceFeatures). */
export interface ConnectFeatures {
  chat: boolean;
  voiceCalls: boolean;
  videoCalls: boolean;
  meetings: boolean;
  fullApp: boolean;
}

export interface ConnectSender {
  externalUserId: string;
  name: string;
}

/** SampConnect's workplace activity for one person: verified colleagues only (docs/sampcrew-partner.md there). */
export interface ConnectWorkplaceActivity {
  generatedAt: string;
  unread: number;
  chats: {
    conversationId: string;
    kind: 'direct' | 'group' | 'channel';
    name: string | null;
    unread: number;
    muted: boolean;
    mentioned: boolean;
    last: { messageId: string; sender: ConnectSender; at: string; preview: string | null };
  }[];
  calls: { callId: string; conversationId: string; media: 'audio' | 'video'; caller: ConnectSender; startedAt: string; group: boolean }[];
  meetings: {
    meetingId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    organizer: ConnectSender;
    response: 'pending' | 'accepted' | 'tentative' | 'declined';
    status: 'scheduled' | 'cancelled';
    changedAt: string;
  }[];
}

export interface ConnectPersonResult {
  externalUserId: string;
  userId: string | null;
  outcome: 'created' | 'linked' | 'updated' | 'unchanged' | 'deactivated' | 'failed';
  error: string | null;
}

export interface ConnectLaunchTicket {
  code: string;
  expiresAt: string;
  userId: string;
  url: string;
}

/** A Help & Support question's SampConnect conversation (SampConnect docs/sampcrew-partner.md, "Support conversations"). */
export interface ConnectSupportConversation {
  conversationId: string;
  created: boolean;
  added: string[];
  missing: string[];
}

export interface ConnectSupportMessage {
  messageId: string;
  duplicate: boolean;
}

export class ConnectHttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

/** People per partner people call (SampConnect's PARTNER_PEOPLE_BATCH). */
export const CONNECT_PEOPLE_BATCH = 100;

/**
 * SampConnect's partner API (partner key: organizations and people) and launch API (the company's module key). Every
 * call goes through the integrations' safe HTTP client: no private addresses in production, a timeout, and no
 * redirects. Errors carry SampConnect's own message so the Console can show it.
 */
export class SamConnectClient {
  constructor(
    private readonly base: string,
    private readonly allowPrivate: boolean,
  ) {}

  private async call<T>(method: 'GET' | 'PUT' | 'POST', path: string, key: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
    let res;
    try {
      res = await safeRequest(
        method,
        `${this.base}/api${path}`,
        body === undefined ? undefined : JSON.stringify(body),
        {
          authorization: `Bearer ${key}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          'user-agent': 'SampCrew/1.0',
        },
        { allowPrivate: this.allowPrivate, timeoutMs, maxBytes: 1_000_000 },
      );
    } catch (e) {
      throw new ConnectHttpError(`Could not reach SampConnect: ${(e as Error).message}`, null);
    }
    let parsed: unknown = null;
    try {
      parsed = res.body ? JSON.parse(res.body) : null;
    } catch {
      parsed = null;
    }
    if (res.status < 200 || res.status >= 300) {
      const message = (parsed as { message?: string; error?: { message?: string } } | null)?.error?.message ?? (parsed as { message?: string } | null)?.message ?? res.body.slice(0, 200);
      throw new ConnectHttpError(`SampConnect answered HTTP ${res.status}${message ? `: ${message}` : ''}`, res.status);
    }
    return parsed as T;
  }

  upsertOrg(
    partnerKey: string,
    externalOrgId: string,
    body: {
      name: string;
      owner: { externalUserId: string; email: string; name: string };
      issueModuleKey: boolean;
      status: 'active' | 'suspended';
      features?: ConnectFeatures;
    },
  ) {
    return this.call<ConnectOrgResult>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}`, partnerKey, body);
  }

  upsertPeople(partnerKey: string, externalOrgId: string, people: ConnectPersonInput[]) {
    return this.call<{ results: ConnectPersonResult[] }>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people`, partnerKey, { people }, 60_000);
  }

  signOut(partnerKey: string, externalOrgId: string, externalUserId: string) {
    return this.call<{ ended: number }>('POST', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people/${encodeURIComponent(externalUserId)}/sign-out`, partnerKey);
  }

  /** workplace: the organization only (no personal Network, games or social); full: the whole app. */
  launch(moduleKey: string, externalUserId: string, view: 'embed' | 'tab', mode: 'workplace' | 'full', conversationId?: string) {
    return this.call<ConnectLaunchTicket>('POST', '/v1/integration/launch', moduleKey, { user: { externalUserId }, view, mode, ...(conversationId ? { conversationId } : {}) }, 10_000);
  }

  activity(partnerKey: string, externalOrgId: string, externalUserId: string, preview: boolean) {
    return this.call<ConnectWorkplaceActivity>(
      'GET',
      `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people/${encodeURIComponent(externalUserId)}/workplace-activity${preview ? '?preview=1' : ''}`,
      partnerKey,
      undefined,
      8_000,
    );
  }

  /** Makes (or finds) the one conversation for a reference, and adds members. Nobody is ever removed. */
  upsertSupportConversation(
    partnerKey: string,
    externalOrgId: string,
    ref: string,
    body: { title: string; topic?: string; ownerExternalUserId: string; memberExternalUserIds: string[] },
  ) {
    return this.call<ConnectSupportConversation>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/support-conversations/${encodeURIComponent(ref)}`, partnerKey, body);
  }

  /** Posts one message (externalUserId: a member) or notice (null). Sent twice with the same clientMessageId, it posts once. */
  postSupportMessage(partnerKey: string, externalOrgId: string, ref: string, body: { clientMessageId: string; externalUserId: string | null; text: string }) {
    return this.call<ConnectSupportMessage>(
      'POST',
      `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/support-conversations/${encodeURIComponent(ref)}/messages`,
      partnerKey,
      body,
    );
  }
}
