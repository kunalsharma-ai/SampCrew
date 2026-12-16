import { randomUUID } from 'node:crypto';
import { detectMailProvider } from '@crew/contracts';
import type { Document } from 'mongodb';
import type { MongoMigration } from '../migrator';

/**
 * Communication Settings (3 December 2026, Kunal): one central registry for every SMTP and IMAP connection.
 *
 * New collections (from the schema sync): comm_smtp_connections, comm_imap_connections, comm_accounts,
 * comm_allocations, comm_access, comm_delegations, comm_messages, comm_drafts, comm_activity, comm_oauth_apps,
 * comm_oauth_grants. New email_messages fields: comm_account_id, comm_message_id, message_id_header, in_reply_to,
 * references_list, bcc_emails.
 *
 * Data moved into the registry (the old records are kept, untouched, for rollback; nothing reads them any more):
 *  - Settings > Email setup (tenant_mail_settings): one SMTP connection "Company email server" owned by the Super
 *    Workspace, its email account, allocated to the Super Workspace. Switched on, it becomes the company's default
 *    sending account; switched off, the connection is Disabled.
 *  - Email connections (email_connections, PR #109): per employee, one SMTP connection and a private email account
 *    with that employee's full email access and "default sender" (their own emails keep going out from it), owned by
 *    and allocated to the employee's HR group. The encrypted password is copied as it is (same field key); never decrypted here.
 *  - The Workspace Permissions switch "Connect employees' work email" (employees.email_connections) turned on for an
 *    HR group becomes that group's delegation: Manage SMTP, Assign accounts, Change employee permissions, View
 *    activity. The company HR team, which could set up Email setup before (mail:configure), keeps Manage SMTP and
 *    View activity.
 *  - Permission comms:admin is added to the Super Workspace and HR Workspace system roles.
 * Safe to run again: every record carries migrated_from and is skipped when it exists.
 */
/** The mailbox permissions of 3 December 2026 (mailboxes were removed on 16 December 2026, see 0640_smtp_only). */
const MAIL_PERMISSIONS_0500 = ['view_inbox', 'read', 'send', 'reply', 'reply_all', 'forward', 'compose', 'edit_drafts', 'delete', 'download_attachments', 'manage_folders', 'view_sent', 'view_tracking'];

export const m0500CommunicationSettings: MongoMigration = {
  name: '0500_communication_settings',
  up: async (db) => {
    const now = new Date();
    const smtp = db.collection<Document>('comm_smtp_connections');
    const accounts = db.collection<Document>('comm_accounts');
    const allocations = db.collection<Document>('comm_allocations');
    const access = db.collection<Document>('comm_access');
    const delegations = db.collection<Document>('comm_delegations');
    const activity = db.collection<Document>('comm_activity');
    const counts = new Map<string, { smtp: number; accounts: number }>();
    const count = (tenant: string, k: 'smtp' | 'accounts') => {
      const c = counts.get(tenant) ?? { smtp: 0, accounts: 0 };
      c[k]++;
      counts.set(tenant, c);
    };

    const allocate = async (tenantId: string, accountId: string, group: string) => {
      await allocations.updateOne({ tenant_id: tenantId, account_id: accountId, group_id: group }, { $setOnInsert: { _id: randomUUID() as never, created_at: now, updated_at: now } }, { upsert: true });
    };
    const accountFor = async (tenantId: string, email: string, values: Document) => {
      const existing = await accounts.findOne({ tenant_id: tenantId, email: email.toLowerCase() });
      if (existing) {
        if (!existing.smtp_connection_id) await accounts.updateOne({ _id: existing._id }, { $set: { smtp_connection_id: values.smtp_connection_id, updated_at: now } });
        return existing._id as unknown as string;
      }
      const id = randomUUID();
      await accounts.insertOne({ _id: id as never, tenant_id: tenantId, email: email.toLowerCase(), imap_connection_id: null, status: 'active', created_at: now, updated_at: now, ...values });
      count(tenantId, 'accounts');
      return id;
    };

    // 1. The company's email server.
    for (const row of await db.collection('tenant_mail_settings').find({}).toArray()) {
      const from = `tenant_mail_settings:${row._id as unknown as string}`;
      if (!row.from_address || !row.host || (await smtp.findOne({ migrated_from: from }))) continue;
      const tenantId = row.tenant_id as string;
      const enabled = Boolean(row.enabled);
      const hasDefault = enabled && (await smtp.findOne({ tenant_id: tenantId, is_default: true }));
      const id = randomUUID();
      const test = row.last_test as { at?: string; ok?: boolean; message?: string } | undefined;
      await smtp.insertOne({
        _id: id as never, tenant_id: tenantId, name: 'Company email server', email: String(row.from_address).toLowerCase(), display_name: (row.from_name as string) ?? '',
        provider: detectMailProvider(String(row.from_address)).provider, host: row.host, port: row.port, security: row.security, auth_method: 'password',
        username: (row.username as string | null) ?? '', secrets_enc: (row.secrets_enc as string) ?? '', secret_hint: row.secret_hint ?? null, reply_to: (row.reply_to as string) ?? '',
        owner_group: 'super', status: enabled ? 'active' : 'disabled', health: test ? (test.ok ? 'ok' : 'failed') : 'unknown', is_default: Boolean(enabled && !hasDefault),
        last_check: test?.at ? { at: test.at, ok: Boolean(test.ok), title: test.ok ? null : 'The last test did not work', fix: test.ok ? null : 'Open the connection and press Test.', raw: test.message ?? null } : null,
        last_success_at: test?.ok && test.at ? new Date(test.at) : null, migrated_from: from, created_by: row.updated_by ?? null, created_by_name: row.updated_by_name ?? null, created_at: now, updated_at: now,
      });
      count(tenantId, 'smtp');
      const accountId = await accountFor(tenantId, String(row.from_address), {
        name: 'Company email', display_name: (row.from_name as string) ?? '', provider: detectMailProvider(String(row.from_address)).provider, smtp_connection_id: id,
        sharing: 'shared', owner_group: 'super', migrated_from: from, created_by_name: row.updated_by_name ?? null,
      });
      await allocate(tenantId, accountId, 'super');
    }

    // 2. Every employee's own work mailbox.
    for (const row of await db.collection('email_connections').find({}).toArray()) {
      const from = `email_connections:${row._id as unknown as string}`;
      if (await smtp.findOne({ migrated_from: from })) continue;
      const tenantId = row.tenant_id as string;
      const e = await db.collection('employees').findOne({ tenant_id: tenantId, _id: row.employee_id as never }, { projection: { first_name: 1, last_name: 1, preferred_name: 1, membership_id: 1, hr_workspace_id: 1 } });
      const person = e ? `${(e.preferred_name as string | null) ?? (e.first_name as string)} ${(e.last_name as string | null) ?? ''}`.trim() : '';
      const check = row.last_check as { at?: string; ok?: boolean } | undefined;
      // Managed by the employee's HR group (the Super Workspace manages everything anyway).
      const group = (e?.hr_workspace_id as string | null) ?? 'central';
      const id = randomUUID();
      await smtp.insertOne({
        _id: id as never, tenant_id: tenantId, name: person ? `${person} (work email)` : String(row.email), email: String(row.email).toLowerCase(), display_name: person,
        provider: row.provider, host: row.host, port: row.port, security: row.security, auth_method: 'password', username: row.username ?? String(row.email),
        secrets_enc: (row.secrets_enc as string) ?? '', secret_hint: row.secret_hint ?? null, reply_to: '', owner_group: group, status: 'active',
        health: row.status === 'connected' ? 'ok' : 'failed', is_default: false, last_check: row.last_check ?? null,
        last_success_at: row.status === 'connected' ? (check?.at ? new Date(check.at) : row.connected_at ?? now) : null, last_sent_at: row.last_sent_at ?? null,
        migrated_from: from, created_by: row.connected_by ?? null, created_by_name: row.connected_by_name ?? null, created_at: now, updated_at: now,
      });
      count(tenantId, 'smtp');
      const accountId = await accountFor(tenantId, String(row.email), {
        name: person ? `${person}` : String(row.email), display_name: person, provider: row.provider, smtp_connection_id: id,
        sharing: 'private', owner_group: group, migrated_from: from, created_by: row.connected_by ?? null, created_by_name: row.connected_by_name ?? null,
      });
      await allocate(tenantId, accountId, group);
      if (e?.membership_id) {
        await access.updateOne(
          { tenant_id: tenantId, account_id: accountId, membership_id: e.membership_id },
          { $setOnInsert: {
            _id: randomUUID() as never, permissions: MAIL_PERMISSIONS_0500, read_only: false, is_default_sender: true,
            status: 'active', granted_by: row.connected_by ?? null, granted_by_name: row.connected_by_name ?? null, created_at: now, updated_at: now,
          } },
          { upsert: true },
        );
      }
    }

    // 3. HR groups that could connect employees' email keep that, as a delegation.
    const allOn = { manage_smtp: true, assign_employees: true, change_employee_permissions: true, view_activity: true };
    for (const row of await db.collection('level_permissions').find({ subject_type: 'hr_workspace' }).toArray()) {
      if ((row.permissions as Record<string, unknown> | undefined)?.['employees.email_connections'] !== true) continue;
      await delegations.updateOne(
        { tenant_id: row.tenant_id, group_id: row.subject_id },
        { $setOnInsert: { _id: randomUUID() as never, manage_imap: false, connect_own: false, ...allOn, updated_by_name: 'Moved from Email connections', created_at: now, updated_at: now } },
        { upsert: true },
      );
    }
    for (const t of await db.collection('tenants').find({}, { projection: { _id: 1 } }).toArray()) {
      await delegations.updateOne(
        { tenant_id: t._id, group_id: 'central' },
        { $setOnInsert: { _id: randomUUID() as never, manage_smtp: true, manage_imap: false, connect_own: false, assign_employees: false, change_employee_permissions: false, view_activity: true, updated_by_name: 'Moved from Email setup', created_at: now, updated_at: now } },
        { upsert: true },
      );
    }

    // 4. The new permission on the level roles of existing companies.
    for (const role of await db.collection('roles').find({ key: { $in: ['super_workspace', 'hr_workspace'] }, is_system: true }, { projection: { _id: 1, tenant_id: 1 } }).toArray()) {
      await db.collection('role_permissions').updateOne(
        { role_id: role._id, permission: 'comms:admin' },
        { $setOnInsert: { _id: randomUUID() as never, tenant_id: role.tenant_id, role_id: role._id, permission: 'comms:admin', scope: 'tenant' } },
        { upsert: true },
      );
    }

    for (const [tenantId, c] of counts) {
      await activity.insertOne({
        _id: randomUUID() as never, tenant_id: tenantId, kind: 'config', event: 'migrated', outcome: 'info', groups: ['super'],
        summary: `Moved ${c.smtp} SMTP connection(s) and ${c.accounts} email account(s) from Email setup and Email connections into Communication Settings`,
        detail: JSON.stringify(c), actor_name: 'SampCrew update', created_at: now,
      });
    }
  },
};
