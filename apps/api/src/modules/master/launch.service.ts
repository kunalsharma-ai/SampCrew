import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../platform/audit/audit.service';
import { randomToken, sha256 } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { PlatformAuthService } from '../platform-admin/platform-auth.service';

const SECONDS = 60;
interface CodeRow { id: string; admin_id: string; opened_by: string; expires_at: Date }

/**
 * "Open SampCrew console" in the Master Samp Console: one sign-in, there. The admin account is an existing one that a
 * Master Owner linked to the person. It opens with its own role, and nothing is created here.
 */
@Injectable()
export class MasterLaunchService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly auth: PlatformAuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The address to open. Its code works once, within a minute, and stands after "#" so that no server logs it. */
  async open(adminId: string, by: string) {
    const code = randomToken(32);
    return this.db.platform(async (tx) => {
      await tx.collection('master_launch_codes').delete({ expires_at: { $lt: new Date() } });
      const admin = /^[0-9a-f-]{36}$/i.test(adminId) ? await tx.collection<{ id: string; email: string; status: string }>('platform_admins').findOne({ id: adminId }) : undefined;
      if (!admin) return { outcome: 'refused' as const, message: 'This Console admin no longer exists.' };
      if (admin.status !== 'active') return { outcome: 'refused' as const, message: 'This Console admin is disabled.' };
      await tx.collection('master_launch_codes').insert({ admin_id: admin.id, code_hash: sha256(code), opened_by: by.slice(0, 200), expires_at: new Date(Date.now() + SECONDS * 1000) });
      await this.audit.record(tx, { tenantId: null, action: 'platform.console_opened_from_master', resourceType: 'platform_admin', resourceId: admin.id, metadata: { email: admin.email } });
      return { outcome: 'ready' as const, url: `${this.config.CONSOLE_PUBLIC_URL}/from-master#${code}` };
    });
  }

  /** Trades a code for a session. Every code that does not work gets the same answer. */
  async exchange(code: string) {
    const session = await this.db.platform(async (tx) => {
      const codes = tx.collection<CodeRow>('master_launch_codes');
      const row = await codes.findOne({ code_hash: sha256(code) });
      // Deleting it is what makes it work once: of two requests at the same moment, one deletes nothing.
      if (!row || !(await codes.delete({ id: row.id })) || row.expires_at <= new Date()) return null;
      const ctx = requestContext.get();
      if (ctx) requestContext.setActor({ kind: 'platform_admin', adminId: row.admin_id, role: '', permissions: [], sessionId: '', mfa: true, label: `Master Console: ${row.opened_by}` });
      return this.auth.openFromMaster(tx, row.admin_id, row.opened_by);
    });
    if (!session) throw Errors.unauthorized('This link works once, for one minute.');
    return session;
  }
}
