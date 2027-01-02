import { HttpException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { effectiveSmtpSecurity } from '@crew/contracts';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { classifyMailError } from '../communication-settings/comm-credentials';
import { clientInvitationOn } from '../platform-admin/platform.service';

const INVITATION = 'client.invitation';
const LABEL = 'Invitation to a new client';
const TEST_SECONDS = 19;

export const emailSaveInput = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({
    host: z.string().max(253), port: z.number().int(), security: z.enum(['tls', 'starttls']), username: z.string().max(254).nullable(), password: z.string().min(1).max(500).optional(),
    fromName: z.string().trim().min(1).max(100), fromEmail: z.string().trim().max(254), replyTo: z.string().trim().max(254).nullable(), automatic: z.record(z.string().max(64), z.boolean()),
  }).strict(),
}).strict();
export const emailTestInput = z.object({ to: z.email().max(200) }).strict();
interface Row { enabled: boolean; settings: Record<string, unknown>; config_hash: string; updated_at: Date; last_test_at: Date | null; last_test_ok: boolean | null; last_test_detail: string | null; last_test_hash: string | null }
const own = (raw: string | null) => classifyMailError(raw ?? '', 'custom').title;
const sender = (from: unknown) => { const [, name, address] = /^(.*?)\s*<([^>]+)>$/.exec(String(from ?? '')) ?? []; return address ? { name: name!.replace(/^"|"$/g, '') || null, address } : { name: null, address: from ? String(from) : null }; };

/**
 * SampCrew's own account email, set up from the Master Samp Console. It reads and writes the same record as Console >
 * Integrations > Email, through the same service, so there is one place only. The password never leaves it.
 */
@Injectable()
export class MasterEmailService {
  constructor(private readonly db: DatabaseService, private readonly integrations: PlatformIntegrationsService, private readonly audit: AuditService) {}

  async status() {
    const saved = await this.db.platform(async (tx) => ({
      row: await tx.collection<Row>('platform_integrations').findOne({ key: 'email' }),
      invitation: await clientInvitationOn(tx),
      recent: await tx.collection<{ created_at: Date; sent_at: Date | null; to_email: string; status: string; last_error: string | null }>('email_messages').find({ client_invitation: true }, { sort: { created_at: -1 }, limit: 20 }),
    }));
    const now = await this.integrations.resolve('email');
    const { row } = saved;
    const s = now.settings as { host?: string; port?: number; security?: 'starttls' | 'tls' | 'none'; username?: string; from?: unknown; replyTo?: string };
    const from = sender(s.from);
    const tested = row?.last_test_at && row.last_test_hash === row.config_hash;
    return {
      version: createHash('sha256').update(JSON.stringify([row?.config_hash ?? null, row?.enabled ?? null, saved.invitation])).digest('base64url').slice(0, 22),
      configured: now.enabled, source: row ? 'saved' : 'none', locked: null,
      host: s.host ?? null, port: s.port ?? null, security: s.port && s.security ? effectiveSmtpSecurity(s.port, s.security) : null,
      username: s.username || null, hasPassword: !!now.secrets.password, fromName: from.name, fromEmail: from.address, replyTo: s.replyTo || null,
      automatic: [{ key: INVITATION, label: LABEL, description: 'One email to the admin of every new workspace, with the link to choose a password. Clients that exist already never get it.', enabled: saved.invitation, fixed: false }],
      lastTest: tested ? { at: new Date(row.last_test_at!).toISOString(), ok: !!row.last_test_ok, message: row.last_test_ok ? `Accepted by ${s.host}` : own(row.last_test_detail) } : null,
      recent: saved.recent.map((m) => ({
        at: new Date(m.sent_at ?? m.created_at).toISOString(), label: LABEL, to: m.to_email, status: m.status === 'sent' || m.status === 'queued' || m.status === 'skipped' ? m.status : m.status === 'cancelled' ? 'skipped' : 'failed',
        detail: !m.last_error ? null : m.status === 'skipped' ? m.last_error.slice(0, 500) : own(m.last_error),
      })),
    };
  }

  async save({ baseVersion, settings: n }: z.infer<typeof emailSaveInput>) {
    const now = await this.status();
    if (now.version !== baseVersion) return { outcome: 'conflict' as const, message: 'The email settings were changed in the meantime.', status: now };
    const refused = (fields: Record<string, string>, message = 'The settings were not saved.') => ({ outcome: 'refused' as const, message, fields, status: now });
    // SampCrew's Console asks for the password again when the server, port or account changes. Here also for the encryption.
    const moved = now.host?.toLowerCase() !== n.host.toLowerCase() || now.port !== n.port || now.security !== n.security || now.username !== n.username;
    if (n.username && !n.password && (!now.hasPassword || moved)) return refused({ password: now.hasPassword ? 'Enter the password again, because the server or account changed' : 'Enter the password' });
    try {
      await this.integrations.save('email', {
        enabled: true, host: n.host, port: n.port, security: n.security, ...(n.username ? { username: n.username } : {}), password: n.username ? n.password ?? '' : null, from: `${n.fromName.replace(/[<>"]/g, '')} <${n.fromEmail}>`, replyTo: n.replyTo ?? '',
      });
    } catch (e) {
      const details = (e as { details?: unknown }).details;
      if (!(e instanceof HttpException) || e.getStatus() >= 500) throw e;
      return refused(Array.isArray(details) ? Object.fromEntries(details.map((d: { path: string; message: string }) => [d.path === 'from' ? 'fromEmail' : d.path || 'host', d.message.slice(0, 300)])) : {}, e.message);
    }
    const wanted = n.automatic[INVITATION];
    if (wanted !== undefined && wanted !== now.automatic[0]!.enabled) {
      await this.db.platform(async (tx) => {
        await tx.collection('platform_settings').upsert({ key: 'clientInvitation' }, { key: 'clientInvitation', value: { enabled: wanted } }, { $set: { value: { enabled: wanted } } });
        await this.audit.record(tx, { tenantId: null, action: 'platform.settings_updated', resourceType: 'platform_settings', resourceId: null, changes: { clientInvitation: { enabled: { from: !wanted, to: wanted } } } });
      });
    }
    return { outcome: 'applied' as const, status: await this.status() };
  }

  async test(to: string) {
    const now = await this.integrations.resolve('email');
    if (!now.settings.host) return { ok: false, message: 'Save the email settings first.', status: await this.status() };
    const late = new Promise<null>((done) => { setTimeout(() => done(null), TEST_SECONDS * 1000).unref(); });
    const r = await Promise.race([this.integrations.test('email', { enabled: now.enabled, ...now.settings }, { sendTo: to }), late]);
    const message = !r ? 'The mail server did not answer in time.' : r.ok ? `${now.settings.host as string} accepted the email to ${to}.` : `${own(r.detail)}.`.replace(/\.\.$/, '.');
    return { ok: !!r?.ok, message, status: await this.status() };
  }
}
