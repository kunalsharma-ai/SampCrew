/**
 * Console admin recovery command: manages SAMPLEDGE Super Admin Console accounts straight in the database, for when
 * nobody can sign in to the console (the only Super admin lost their phone, forgot their password, left, or is
 * locked out). Day-to-day changes belong in Console > Console admins, where another admin makes them.
 *
 *   pnpm db:admin list
 *   pnpm db:admin create --email ops@sampledge.com --name "Asha Rao" [--role super_admin]
 *   pnpm db:admin reset-password --email ops@sampledge.com
 *   pnpm db:admin reset-mfa --email ops@sampledge.com
 *   pnpm db:admin unlock --email ops@sampledge.com
 *   pnpm db:admin set-role --email ops@sampledge.com --role support
 *   pnpm db:admin disable --email ops@sampledge.com
 *   pnpm db:admin enable --email ops@sampledge.com
 *   pnpm db:admin only --email hr@example.com [--name "Full Name"]          (preview: who would be switched off)
 *   pnpm db:admin only --email hr@example.com [--name "Full Name"] --yes    (make it the only admin who can sign in)
 *   pnpm db:admin fresh-start                                                 (preview: what a completely fresh start removes)
 *   pnpm db:admin fresh-start --yes                                           (remove every console admin; the Console shows the setup page)
 *   pnpm db:admin fresh-start --email you@example.com [--name "Full Name"] --yes  (remove every console admin, then create you)
 *
 * In production (infra/deploy):  docker compose run --rm migrate /app/infra/deploy/scripts/admin.sh <command> ...
 *
 * create and reset-password print a one-time temporary password (or take CREW_ADMIN_PASSWORD from the environment);
 * the admin must choose their own at the next sign-in. Two-step sign-in is optional (Console > Settings). Every change
 * signs the admin out everywhere and is written to the platform audit trail as done by "recovery command". The last
 * active Super admin cannot be disabled or demoted. MONGODB_URL must reach the SampCrew database.
 */
import { randomBytes } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { hash } from '@node-rs/argon2';
import { password as passwordRule, PLATFORM_ROLES } from '@crew/contracts';
import type { ClientSession, Db, MongoClient } from 'mongodb';
import { appendAuditEvent, linkAuditChain, Table } from '../src/mongo';
import { connect } from './env';

const COMMANDS = ['list', 'create', 'reset-password', 'reset-mfa', 'unlock', 'set-role', 'disable', 'enable', 'only', 'fresh-start'] as const;
/** Flags that take no value. */
const SWITCHES = new Set(['yes']);
type Command = (typeof COMMANDS)[number];

interface AdminDoc {
  id: string; email: string; full_name: string; role: string; status: 'active' | 'disabled'; mfa_enabled: boolean;
  must_change_password: boolean | null; locked_until: Date | null; last_login_at: Date | null;
}

class UsageError extends Error {}

/** argon2id with the API's parameters (apps/api/src/platform/auth/crypto.ts), so either side can verify the hash. */
const hashPassword = (p: string) => hash(p, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) throw new UsageError(`Unexpected argument "${a}"`);
    const [k, inline] = a.slice(2).split('=', 2);
    if (SWITCHES.has(k!) && inline === undefined) {
      flags[k!] = 'true';
      continue;
    }
    const v = inline ?? rest[++i];
    if (v === undefined || v.startsWith('--')) throw new UsageError(`--${k} needs a value`);
    flags[k!] = v;
  }
  if (!command || !(COMMANDS as readonly string[]).includes(command)) throw new UsageError(command ? `Unknown command "${command}"` : 'Give a command');
  return { command: command as Command, flags };
}

/** A temporary password that passes the console's password rule: 24 random characters plus one of each kind. */
function temporaryPassword(): string {
  for (;;) {
    const p = `${randomBytes(18).toString('base64url')}-a7Q`;
    if (passwordRule.safeParse(p).success) return p;
  }
}

function chosenPassword(): { value: string; generated: boolean } {
  const given = process.env.CREW_ADMIN_PASSWORD;
  if (!given) return { value: temporaryPassword(), generated: true };
  const ok = passwordRule.safeParse(given);
  if (!ok.success) throw new UsageError(`CREW_ADMIN_PASSWORD: ${ok.error.issues[0]!.message}`);
  return { value: given, generated: false };
}

function role(flags: Record<string, string>, fallback?: string): string {
  const r = flags.role ?? fallback;
  if (!r || !(PLATFORM_ROLES as readonly string[]).includes(r)) throw new UsageError(`--role must be one of ${PLATFORM_ROLES.join(', ')}`);
  return r;
}

function email(flags: Record<string, string>): string {
  const e = flags.email?.trim().toLowerCase();
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new UsageError('--email must be an email address');
  return e;
}

const operator = () => {
  let user = 'unknown';
  try {
    user = userInfo().username;
  } catch {
    // No passwd entry (some containers): keep "unknown".
  }
  return `recovery command (${user}@${hostname()})`;
};

export async function run(argv: string[], ctx: { client: MongoClient; db: Db; print: (line: string) => void }): Promise<void> {
  const { client, db, print } = ctx;
  const { command, flags } = parseArgs(argv);

  if (command === 'list') {
    const rows = await db.collection<AdminDoc>('platform_admins').find({}, { sort: { email: 1 } }).toArray();
    if (!rows.length) print('No console admins yet. Create the first with: create --email <address> --name "<full name>"');
    for (const a of rows) {
      const flagsText = [
        a.status === 'disabled' && 'DISABLED',
        a.two_step_login === true && 'two-step sign-in on',
        a.must_change_password && 'temporary password',
        a.locked_until && a.locked_until > new Date() && 'LOCKED',
      ].filter(Boolean).join(', ');
      print(`${a.email.padEnd(36)} ${a.role.padEnd(12)} ${a.full_name}${flagsText ? `  [${flagsText}]` : ''}  last sign-in: ${a.last_login_at?.toISOString() ?? 'never'}`);
    }
    return;
  }

  if (command === 'fresh-start') {
    await freshStart(flags, ctx);
    return;
  }

  const address = email(flags);
  const label = operator();
  let printed: string[] = [];

  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      printed = [];
      const admins = new Table<AdminDoc>(db, 'platform_admins', session, { scope: null });
      const audit = (action: string, id: string, changes: Record<string, unknown>) =>
        appendAuditEvent(db, session, {
          tenant_id: null, actor_type: 'system', actor_id: null, actor_label: label, action, resource_type: 'platform_admin', resource_id: id,
          changes: { email: address, ...changes }, metadata: { via: 'recovery_command' }, ip: null, user_agent: null, request_id: null,
        });

      if (command === 'create') {
        if (await admins.exists({ email: address })) throw new UsageError(`${address} is already a console admin (use reset-password or enable)`);
        const fullName = flags.name?.trim();
        if (!fullName) throw new UsageError('--name is required');
        const r = role(flags, 'super_admin');
        const pw = chosenPassword();
        const row = await admins.insert({ email: address, full_name: fullName, role: r, password_hash: await hashPassword(pw.value), must_change_password: true });
        await audit('platform.admin_created', row.id, { role: r });
        printed.push(`Created ${r} ${address}.`, ...passwordLines(pw));
        return;
      }

      if (command === 'only') {
        // One console admin and nobody else: this address becomes an active Super admin with a temporary password it
        // must replace at the next sign-in, and every other active admin is disabled and signed out. Without --yes it
        // only prints what would change. Disabled admins keep their history; `enable` brings one back.
        const existing = await admins.findOne({ email: address });
        const others = await admins.find({ status: 'active', email: { $ne: address } }, { sort: { email: 1 } });
        if (flags.yes !== 'true') {
          printed.push(
            existing
              ? `${address} would get a new temporary password (must be replaced at the next sign-in), the Super admin role and active status. Two-step sign-in, if on, is kept.`
              : `${address} would be created as a Super admin with a temporary password (must be replaced at the next sign-in).`,
            others.length ? `These ${others.length} console admin(s) would be disabled and signed out:` : 'No other console admin is active, nobody would be disabled.',
            ...others.map((o) => `  ${o.email} (${o.role})`),
            'Nothing was changed. Run the same command again with --yes to do it.',
          );
          return;
        }
        const pw = chosenPassword();
        const passwordHash = await hashPassword(pw.value);
        let id: string;
        if (existing) {
          id = existing.id;
          await admins.updateOne({ id }, { $set: { role: 'super_admin', status: 'active', password_hash: passwordHash, must_change_password: true, failed_login_count: 0, locked_until: null } });
          await signOut(db, session, id);
          await audit('platform.admin_password_reset', id, { role: 'super_admin', status: 'active' });
        } else {
          const fullName = flags.name?.trim() || address.split('@')[0]!;
          const row = await admins.insert({ email: address, full_name: fullName, role: 'super_admin', password_hash: passwordHash, must_change_password: true });
          id = row.id;
          await audit('platform.admin_created', id, { role: 'super_admin' });
        }
        for (const o of others) {
          await admins.updateOne({ id: o.id }, { $set: { status: 'disabled' } });
          await signOut(db, session, o.id);
          await appendAuditEvent(db, session, {
            tenant_id: null, actor_type: 'system', actor_id: null, actor_label: label, action: 'platform.admin_disabled', resource_type: 'platform_admin', resource_id: o.id,
            changes: { email: o.email, status: 'disabled', only_admin: address }, metadata: { via: 'recovery_command' }, ip: null, user_agent: null, request_id: null,
          });
        }
        printed.push(
          `${address} is now the only console admin who can sign in (Super admin).`,
          others.length ? `Disabled and signed out: ${others.map((o) => o.email).join(', ')}. Bring one back with: enable --email <address>` : 'No other console admin was active.',
          ...passwordLines(pw),
          existing?.two_step_login === true ? 'Two-step sign-in is kept: use the same authenticator app.' : 'No authenticator code is asked for. Two-step sign-in can be turned on later in Console > Settings.',
        );
        return;
      }

      const target = await admins.findOne({ email: address });
      if (!target) throw new UsageError(`No console admin with email ${address} (run list)`);

      if (command === 'reset-password') {
        const pw = chosenPassword();
        await admins.updateOne({ id: target.id }, { $set: { password_hash: await hashPassword(pw.value), must_change_password: true, failed_login_count: 0, locked_until: null } });
        await signOut(db, session, target.id);
        await audit('platform.admin_password_reset', target.id, {});
        printed.push(`Password reset for ${address}. They were signed out everywhere.`, ...passwordLines(pw));
      } else if (command === 'reset-mfa') {
        await admins.updateOne({ id: target.id }, { $set: { mfa_enabled: false, two_step_login: false, mfa_secret_enc: null, failed_login_count: 0, locked_until: null } });
        await signOut(db, session, target.id);
        await audit('platform.admin_mfa_reset', target.id, {});
        printed.push(`Two-step sign-in removed for ${address}. They sign in with email and password, and can turn it on again in Console > Settings.`);
      } else if (command === 'unlock') {
        await admins.updateOne({ id: target.id }, { $set: { failed_login_count: 0, locked_until: null } });
        await audit('platform.admin_unlocked', target.id, {});
        printed.push(`${address} can sign in again.`);
      } else if (command === 'enable') {
        if (target.status === 'active') {
          printed.push(`${address} is already active.`);
          return;
        }
        await admins.updateOne({ id: target.id }, { $set: { status: 'active', failed_login_count: 0, locked_until: null } });
        await audit('platform.admin_enabled', target.id, { status: 'active' });
        printed.push(`${address} is active again.`);
      } else if (command === 'disable' || command === 'set-role') {
        const next = command === 'disable' ? { role: target.role, status: 'disabled' as const } : { role: role(flags), status: target.status };
        if (next.role === target.role && next.status === target.status) {
          printed.push(`${address} is already ${command === 'disable' ? 'disabled' : `a ${next.role}`}.`);
          return;
        }
        if (target.role === 'super_admin' && target.status === 'active' && (next.role !== 'super_admin' || next.status !== 'active')) {
          const others = await admins.find({ role: 'super_admin', status: 'active', id: { $ne: target.id } }, { projection: { id: 1 } });
          for (const o of others) await admins.lock({ id: o.id, role: 'super_admin', status: 'active' });
          if (!(await admins.count({ role: 'super_admin', status: 'active', id: { $ne: target.id } }))) {
            throw new UsageError(`${address} is the last active Super admin. Create or promote another one first.`);
          }
        }
        const changes = command === 'disable' ? { status: 'disabled' } : { role: next.role };
        await admins.updateOne({ id: target.id }, { $set: changes });
        await signOut(db, session, target.id);
        await audit(command === 'disable' ? 'platform.admin_disabled' : 'platform.admin_updated', target.id, changes);
        printed.push(command === 'disable' ? `${address} is disabled and was signed out everywhere.` : `${address} is now a ${next.role}. They were signed out everywhere.`);
      }
    });
  } finally {
    await session.endSession();
  }
  await linkAuditChain(client, db, null);
  for (const line of printed) print(line);
}

/**
 * A completely fresh Console start (Kunal, 21 December 2026): removes every Console admin with their sessions, unread
 * marks and password-reset links, and the old setup code, so nobody who could sign in before can sign in now. Without
 * --email the Console shows the first-run setup page (setup code in the API log). With --email that address is
 * created at once as the only Super admin with a temporary password it replaces at the first sign-in. Companies,
 * workspaces, Console settings and keys, and the audit trail are kept. Without --yes it only prints what it would do.
 */
async function freshStart(flags: Record<string, string>, ctx: { client: MongoClient; db: Db; print: (line: string) => void }) {
  const { client, db, print } = ctx;
  const address = flags.email ? email(flags) : null;
  const label = operator();
  const admins = await db.collection<AdminDoc>('platform_admins').find({}, { sort: { email: 1 } }).toArray();
  // Every console session goes, whoever it belonged to; only open ones are worth counting.
  const sessions = await db.collection('platform_sessions').countDocuments({ revoked_at: null, expires_at: { $gt: new Date() } });
  const resets = await db.collection('password_resets').countDocuments({ account_kind: 'platform_admin' });
  if (flags.yes !== 'true') {
    print(admins.length ? `These ${admins.length} console admin(s) would be removed for good (they can no longer sign in):` : 'There are no console admins to remove.');
    for (const a of admins) print(`  ${a.email} (${a.role}${a.status === 'disabled' ? ', disabled' : ''})`);
    print(`Also removed: ${sessions} open console session(s) (everyone is signed out), ${resets} console password-reset link(s), unread marks, the old setup code.`);
    print('Kept: every company and workspace, their people and data, Console settings and keys, and the audit trail.');
    print(address
      ? `Then ${address} would be created as the only Super admin with a temporary password, replaced at the first sign-in.`
      : 'Then the Console shows the setup page: create your own Super admin there with the setup code from the API log.');
    print('Nothing was changed. Run the same command again with --yes to do it.');
    return;
  }
  const pw = address ? chosenPassword() : null;
  const passwordHash = pw ? await hashPassword(pw.value) : null;
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      await db.collection('platform_sessions').deleteMany({}, { session });
      await db.collection('platform_notification_reads').deleteMany({}, { session });
      await db.collection('password_resets').deleteMany({ account_kind: 'platform_admin' }, { session });
      await db.collection('instance_secrets').deleteMany({ key: 'setup_code' }, { session });
      await db.collection('platform_admins').deleteMany({}, { session });
      await appendAuditEvent(db, session, {
        tenant_id: null, actor_type: 'system', actor_id: null, actor_label: label, action: 'platform.admins_fresh_start', resource_type: 'platform_admin', resource_id: null,
        changes: { removed: admins.map((a) => a.email), created: address }, metadata: { via: 'recovery_command' }, ip: null, user_agent: null, request_id: null,
      });
      if (address) {
        const row = await new Table<AdminDoc>(db, 'platform_admins', session, { scope: null }).insert({
          email: address, full_name: flags.name?.trim() || address.split('@')[0]!, role: 'super_admin', password_hash: passwordHash!, must_change_password: true,
        });
        await appendAuditEvent(db, session, {
          tenant_id: null, actor_type: 'system', actor_id: null, actor_label: label, action: 'platform.admin_created', resource_type: 'platform_admin', resource_id: row.id,
          changes: { email: address, role: 'super_admin' }, metadata: { via: 'recovery_command' }, ip: null, user_agent: null, request_id: null,
        });
      }
    });
  } finally {
    await session.endSession();
  }
  await linkAuditChain(client, db, null);
  print(admins.length ? `Removed ${admins.length} console admin(s): ${admins.map((a) => a.email).join(', ')}. Everyone was signed out.` : 'There were no console admins.');
  if (address) {
    for (const line of [`${address} is now the only console admin (Super admin).`, ...passwordLines(pw!)]) print(line);
    print('Sign in at the Console with that email. No authenticator code is asked for; turn two-step sign-in on later in Console > Settings if you want it.');
  } else {
    print('Open the Console: it shows the setup page. The new setup code is printed in the API log (docker compose logs api | grep "not set up") as soon as the page is opened.');
  }
}

function passwordLines(pw: { value: string; generated: boolean }): string[] {
  return pw.generated
    ? [`Temporary password (shown once, share it over a secure channel): ${pw.value}`, 'They must choose a new password at their next sign-in.']
    : ['Password set from CREW_ADMIN_PASSWORD. They must choose a new one at their next sign-in.'];
}

async function signOut(db: Db, session: ClientSession, adminId: string) {
  await new Table(db, 'platform_sessions', session, { scope: null }).update({ admin_id: adminId, revoked_at: null }, { $set: { revoked_at: new Date() } });
}

const USAGE = `Usage: pnpm db:admin <command> [--email <address>] [--name "<full name>"] [--role <role>] [--yes]
Commands: ${COMMANDS.join(', ')}
Roles: ${PLATFORM_ROLES.join(', ')} (create defaults to super_admin)
only --email <address>: preview making that address the only console admin who can sign in; add --yes to do it
fresh-start [--email <address>] [--name "<full name>"]: preview removing every console admin for a fresh start; add --yes to do it`;

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === '--help' || argv[0] === 'help') {
    console.log(USAGE);
    return;
  }
  const { client, db } = connect('crew-admin-recovery');
  await client.connect();
  try {
    await run(argv, { client, db, print: (l) => console.log(l) });
  } finally {
    await client.close();
  }
}

if (process.argv[1] && /platform-admin\.(ts|js)$/.test(process.argv[1])) {
  main().catch((e) => {
    if (e instanceof UsageError) {
      console.error(`${e.message}\n\n${USAGE}`);
      process.exit(2);
    }
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
