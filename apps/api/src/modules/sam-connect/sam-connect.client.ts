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
  /** true only when SampCrew itself proved the address (invitation or reset link, sign-in code, single sign-on). */
  emailProved?: boolean;
  title?: string | null;
  /** E.164, or left out. */
  phone?: string;
  /** admin: Super Workspace; member: HR and Employee Workspace; guest: Console admins (no seat, own chats only). */
  role: 'admin' | 'member' | 'guest';
  status: 'active' | 'deactivated' | 'removed';
  /** Guests: open a direct chat with these people (the company's Super Workspace). */
  dmWith?: string[];
  /** What Console allows this company (SampConnect turns them into feature rules). */
  features?: ConnectFeatures;
}

/** Console's switches for a company (SampConnect: PartnerWorkplaceFeatures). */
export interface ConnectFeatures {
  chat: boolean;
  voiceCalls: boolean;
  videoCalls: boolean;
  meetings: boolean;
  fullApp: boolean;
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
      owner: { externalUserId: string; email: string; name: string; emailProved: boolean };
      issueModuleKey: boolean;
      status: 'active' | 'suspended';
      features?: ConnectFeatures;
    },
  ) {
    return this.call<ConnectOrgResult>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}`, partnerKey, body);
  }

  /** Plan name and end dates: SampConnect runs reminder, grace and lock from them (v2 section 9). */
  setPlan(partnerKey: string, externalOrgId: string, body: { planName: string; endsAt: string | null; graceEndsAt?: string | null }) {
    return this.call<unknown>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/plan`, partnerKey, body, 10_000);
  }

  upsertPeople(partnerKey: string, externalOrgId: string, people: ConnectPersonInput[]) {
    return this.call<{ results: ConnectPersonResult[] }>('PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people`, partnerKey, { people }, 60_000);
  }

  signOut(partnerKey: string, externalOrgId: string, externalUserId: string) {
    return this.call<{ ended: number }>('POST', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people/${encodeURIComponent(externalUserId)}/sign-out`, partnerKey);
  }

  /**
   * A one-use launch address. embed: the panel inside SampCrew, `mode: communication` (only SampCrew's chats, messages,
   * teams, calls, contacts, team status and meetings); tab: the whole app. An older SampConnect that answers 400 to
   * `mode` is asked once more without it.
   */
  async launch(
    moduleKey: string,
    externalUserId: string,
    opts: { view: 'embed' | 'tab'; conversationId?: string; withUser?: string; mode?: 'communication' | 'workplace' | 'full'; deviceName?: string },
  ) {
    const body = {
      user: { externalUserId },
      view: opts.view,
      ...(opts.conversationId ? { conversationId: opts.conversationId } : opts.withUser ? { withUser: { externalUserId: opts.withUser } } : {}),
      ...(opts.deviceName ? { deviceName: opts.deviceName } : {}),
    };
    const mode = opts.mode ?? (opts.view === 'embed' ? 'communication' : undefined);
    if (!mode) return this.call<ConnectLaunchTicket>('POST', '/v1/integration/launch', moduleKey, body, 10_000);
    try {
      return await this.call<ConnectLaunchTicket>('POST', '/v1/integration/launch', moduleKey, { ...body, mode }, 10_000);
    } catch (e) {
      if (e instanceof ConnectHttpError && e.status === 400) return this.call<ConnectLaunchTicket>('POST', '/v1/integration/launch', moduleKey, body, 10_000);
      throw e;
    }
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
