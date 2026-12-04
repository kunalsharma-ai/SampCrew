import { Injectable } from '@nestjs/common';
import { compareAppVersions, type DeviceRegisterInput, type MobileUserRow, mobileUserState, type MobileUsersView } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, usersTable } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const deviceView = (d: Record<string, any>) => ({
  id: d.id, platform: d.platform, appVersion: d.app_version, model: d.model ?? null, osVersion: d.os_version ?? null, pushEnabled: d.push_token != null,
  registeredAt: d.registered_at, lastSeenAt: d.last_seen_at ?? null, lastSyncAt: d.last_sync_at ?? null, revokedAt: d.revoked_at ?? null,
});

/**
 * Phones and tablets signed in to the mobile app. Each device belongs to one workspace membership and is
 * linked to the sign-in that registered it, so signing a device out from the Web Portal also ends that
 * sign-in. Push tokens are kept only while the person allows push.
 */
@Injectable()
export class MobileService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async register(input: DeviceRegisterInput) {
    const actor = requestContext.tenantActor();
    const family = await this.db.platform((tx) => tx.collection('sessions').findOne({ id: actor.sessionId }, { projection: { family_id: 1 } }));
    return this.db.tenant(async (tx) => {
      const devices = tx.collection('mobile_devices');
      const existing = await devices.findOne({ membership_id: actor.membershipId, installation_id: input.installationId });
      const fields = { platform: input.platform, app_version: input.appVersion, model: input.model, os_version: input.osVersion, session_family_id: (family?.family_id as string | undefined) ?? null };
      let id: string;
      if (existing) {
        id = existing.id as string;
        // A device signed out earlier comes back without its old push token.
        await devices.updateOne({ id }, { $set: { ...fields, last_seen_at: new Date(), revoked_at: null, ...(existing.revoked_at ? { push_token: null } : {}) } });
      } else {
        id = (await devices.insert({ membership_id: actor.membershipId, installation_id: input.installationId, ...fields })).id as string;
      }
      if (!existing || existing.revoked_at) {
        await this.audit.record(tx, { action: 'mobile.device_registered', resourceType: 'mobile_device', resourceId: id, metadata: { platform: input.platform, model: input.model, appVersion: input.appVersion } });
      }
      return deviceView((await devices.findOne({ id }))!);
    });
  }

  async list() {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const t = (d: unknown) => (d instanceof Date ? d.getTime() : 0);
      const list = await tx.collection('mobile_devices').find({ membership_id: actor.membershipId });
      // Signed-in devices first (PostgreSQL's "revoked_at nulls first"), each group most recently seen first.
      list.sort((a, b) => (a.revoked_at ? 1 : 0) - (b.revoked_at ? 1 : 0) || t(a.revoked_at) - t(b.revoked_at) || t(b.last_seen_at) - t(a.last_seen_at));
      return list.map(deviceView);
    });
  }

  async setPushToken(id: string, token: string | null) {
    const actor = requestContext.tenantActor();
    return this.db.tenant(async (tx) => {
      const devices = tx.collection('mobile_devices');
      if (!(await devices.exists({ id, membership_id: actor.membershipId, revoked_at: null }))) throw Errors.notFound('Device');
      const now = new Date();
      // A phone has one token. If someone else signed in on it before, they stop getting pushes here.
      if (token) await devices.update({ push_token: token, id: { $ne: id } }, { $set: { push_token: null, push_token_updated_at: now } });
      await devices.updateOne({ id }, { $set: { push_token: token, push_token_updated_at: now, last_seen_at: now } });
      return { pushEnabled: token !== null };
    });
  }

  /** Signs a device out: its sign-in is revoked, its push token removed and its offline queue refused. */
  async revoke(id: string) {
    const actor = requestContext.tenantActor();
    const d = await this.db.tenant(async (tx) => {
      const row = await tx.collection('mobile_devices').findOne({ id, membership_id: actor.membershipId, revoked_at: null });
      if (!row) throw Errors.notFound('Device');
      await tx.collection('mobile_devices').updateOne({ id }, { $set: { revoked_at: new Date(), push_token: null } });
      await this.audit.record(tx, { action: 'mobile.device_signed_out', resourceType: 'mobile_device', resourceId: id });
      return row;
    });
    if (d.session_family_id) {
      await this.db.platform((tx) => tx.collection('sessions').update(
        { family_id: d.session_family_id, user_id: actor.userId, revoked_at: null },
        { $set: { revoked_at: new Date(), revoked_reason: 'device_signed_out' } },
      ));
    }
  }

  /**
   * Mobile app users for the Super Workspace (4 December 2026): who is using the app now, when each person signed in
   * and was last seen, the device, OS and app version, push on or off, and who has not got the app yet.
   */
  async users(now = Date.now()): Promise<MobileUsersView> {
    const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : typeof d === 'string' ? d : null);
    const data = await this.db.tenant(async (tx) => {
      const devices = await tx.collection('mobile_devices').find({});
      const memberships = await tx.collection('memberships').find({ status: 'active' }, { projection: { user_id: 1 } });
      const memberIds = [...new Set([...devices.map((d) => d.membership_id as string), ...memberships.map((m) => m.id as string)])];
      const allMs = await tx.collection('memberships').find({ id: { $in: memberIds } }, { projection: { user_id: 1 } });
      const users = new Map((await (await usersTable(tx)).find({ id: { $in: allMs.map((m) => m.user_id) } }, { projection: { full_name: 1, email: 1 } })).map((u) => [u.id as string, u]));
      const employees = await tx.collection('employees').find({ membership_id: { $in: memberIds } }, { projection: { membership_id: 1, employee_code: 1, current_department_id: 1, first_name: 1, last_name: 1, preferred_name: 1, work_email: 1 } });
      const depts = new Map((await tx.collection('departments').find({ id: { $in: [...new Set(employees.map((e) => e.current_department_id).filter(Boolean))] } }, { projection: { name: 1 } })).map((d) => [d.id as string, d.name as string]));
      const punches = devices.length
        ? await tx.collection('attendance_events').aggregate<{ id: string; at: Date }>([
          { $match: { mobile_device_id: { $in: devices.map((d) => d.id) } } },
          { $group: { _id: '$mobile_device_id', at: { $max: '$captured_at' } } },
        ])
        : [];
      return { devices, memberships, allMs, users, employees, depts, punches };
    });
    // When each sign-in began: the first session of the device's sign-in family.
    const families = [...new Set(data.devices.map((d) => d.session_family_id).filter(Boolean))] as string[];
    const signIns = new Map<string, Date>();
    if (families.length) {
      const sessions = await this.db.platform((tx) => tx.collection('sessions').find({ family_id: { $in: families } }, { projection: { family_id: 1, created_at: 1 } }));
      for (const s of sessions) {
        const f = s.family_id as string;
        const at = s.created_at as Date;
        if (!signIns.has(f) || at < signIns.get(f)!) signIns.set(f, at);
      }
    }
    const userOf = new Map(data.allMs.map((m) => [m.id as string, data.users.get(m.user_id as string)]));
    const empOf = new Map(data.employees.map((e) => [e.membership_id as string, e]));
    const lastPunch = new Map(data.punches.map((p) => [p.id, p.at]));
    const nameOf = (membershipId: string) => {
      const e = empOf.get(membershipId);
      const own = e ? [e.preferred_name || e.first_name, e.last_name].filter(Boolean).join(' ') : '';
      return own || ((userOf.get(membershipId)?.full_name as string | null) ?? null);
    };
    const emailOf = (membershipId: string) => ((userOf.get(membershipId)?.email as string | null) ?? (empOf.get(membershipId)?.work_email as string | null) ?? null);
    const signedIn = data.devices.filter((d) => !d.revoked_at);
    const latest = signedIn.map((d) => d.app_version as string).filter(Boolean).sort(compareAppVersions).at(-1) ?? null;
    const rows: MobileUserRow[] = data.devices.map((d) => {
      const m = d.membership_id as string;
      const e = empOf.get(m);
      return {
        deviceId: d.id as string,
        membershipId: m,
        name: nameOf(m),
        email: emailOf(m),
        employeeCode: (e?.employee_code as string | undefined) ?? null,
        department: e?.current_department_id ? (data.depts.get(e.current_department_id as string) ?? null) : null,
        platform: d.platform as MobileUserRow['platform'],
        model: (d.model as string) || null,
        osVersion: (d.os_version as string) || null,
        appVersion: (d.app_version as string) ?? '',
        outdated: !d.revoked_at && !!latest && compareAppVersions(d.app_version as string, latest) < 0,
        pushEnabled: !d.revoked_at && d.push_token != null,
        state: mobileUserState({ lastSeenAt: (d.last_seen_at as Date | null) ?? null, revokedAt: (d.revoked_at as Date | null) ?? null }, now),
        lastSeenAt: iso(d.last_seen_at),
        signedInAt: iso(d.session_family_id ? signIns.get(d.session_family_id as string) : null) ?? iso(d.registered_at),
        lastSyncAt: iso(d.last_sync_at),
        registeredAt: iso(d.registered_at)!,
        revokedAt: iso(d.revoked_at),
        lastPhonePunchAt: iso(lastPunch.get(d.id as string)),
      };
    });
    const order = { now: 0, today: 1, week: 2, inactive: 3, signed_out: 4 } as const;
    const t = (x: string | null) => (x ? Date.parse(x) : 0);
    rows.sort((a, b) => order[a.state] - order[b.state] || t(b.lastSeenAt) - t(a.lastSeenAt));
    const live = rows.filter((r) => r.state !== 'signed_out');
    const count = (f: (r: MobileUserRow) => boolean) => live.filter(f).length;
    const people = new Set(live.map((r) => r.membershipId));
    const peopleWhere = (f: (r: MobileUserRow) => boolean) => new Set(live.filter(f).map((r) => r.membershipId)).size;
    const active = data.memberships.map((m) => m.id as string);
    const without = active.filter((id) => !people.has(id));
    const versions = new Map<string, number>();
    for (const r of live) versions.set(r.appVersion || 'unknown', (versions.get(r.appVersion || 'unknown') ?? 0) + 1);
    return {
      asOf: new Date(now).toISOString(),
      summary: {
        usingNow: peopleWhere((r) => r.state === 'now'),
        activeToday: peopleWhere((r) => r.state === 'now' || r.state === 'today'),
        activeWeek: peopleWhere((r) => r.state !== 'inactive'),
        inactive: [...people].filter((m) => live.every((r) => r.membershipId !== m || r.state === 'inactive')).length,
        signedInDevices: live.length,
        people: people.size,
        employees: active.length,
        notOnApp: without.length,
        android: count((r) => r.platform === 'android'),
        ios: count((r) => r.platform === 'ios'),
        pushOn: count((r) => r.pushEnabled),
        pushOff: count((r) => !r.pushEnabled),
        latestVersion: latest,
        outdated: count((r) => r.outdated),
      },
      versions: [...versions].map(([version, devices]) => ({ version, devices })).sort((a, b) => compareAppVersions(b.version, a.version)),
      rows,
      notOnApp: without.map((id) => ({ membershipId: id, name: nameOf(id), email: emailOf(id) })).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    };
  }

  /**
   * The open app keeps the live stream open: stamp the device of this sign-in as seen, so the Super Workspace can tell
   * who is using the app now. Never throws.
   */
  async touchDevice(scope: { tenantId: string; userId: string }, membershipId: string, familyId: string): Promise<void> {
    try {
      await this.db.tenant((tx) => tx.collection('mobile_devices').update({ membership_id: membershipId, session_family_id: familyId, revoked_at: null }, { $set: { last_seen_at: new Date() } }), scope);
    } catch {
      // A missed stamp only shows the device as idle until the next heartbeat.
    }
  }
}
