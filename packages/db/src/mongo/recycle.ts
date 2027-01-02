import type { ClientSession, Db, Document } from 'mongodb';
import { ConstraintError, tableSpec } from './engine';
import type { TableSpec } from './schema';
import { TABLES } from './schema.generated';
import { addGuards, removeGuards } from './table';

/**
 * Recently deleted (1 December 2026, Kunal): every password-confirmed delete of a workspace can be put back for
 * RESTORE_WINDOW_DAYS days.
 *
 * While a delete runs, the database layer hands this sink what the delete does, table by table:
 *  - removed: the whole rows it removes (also the rows removed with them through cascades);
 *  - changed: the fields it changes on rows it keeps, as they were before (references cleared, a sign-in suspended,
 *    a form field marked deleted, an employee field cleared);
 *  - inserted: the ids of rows it adds (a settings row created to hold a "deleted" flag).
 * Before the transaction commits they are written to deleted_items under one delete_batches row (one per delete,
 * or per bulk delete), so a delete and its copy commit together or not at all. Files are not removed while the batch
 * can be restored; they go when it is purged.
 *
 * Restoring replays the batch backwards: added rows go, changed fields get their old values, removed rows come back
 * with their own ids. A row whose unique details (a code, a name) were taken by something added after the delete
 * stops the restore with a message, and nothing is changed.
 */
export const RESTORE_WINDOW_DAYS = 30;

/** Tables never copied: the bin itself, the audit trail and delivery queues (restoring them would resend or rewrite history). */
export const RECYCLE_SKIP: ReadonlySet<string> = new Set([
  'deleted_items', 'delete_batches', 'audit_events', 'outbox_events', 'webhook_deliveries', 'access_sync_events', 'access_edit_revisions',
  'sessions', 'platform_sessions', 'master_request_ids', 'master_launch_codes', 'sampledge_logins', 'sampledge_sessions',
]);

export interface RecycleSink {
  removed(table: string, docs: Document[]): void;
  /** `cols`: the top-level fields kept in `docs` (null: the whole row). */
  changed(table: string, docs: Document[], cols: string[] | null): void;
  inserted(table: string, ids: unknown[]): void;
}

export interface RecycledItem {
  seq: number;
  table: string;
  op: 'removed' | 'changed' | 'inserted';
  row_id: unknown;
  /** removed: the whole row. changed: the fields as they were (missing ones in `missing`). */
  doc: Document | null;
  missing: string[] | null;
}

/** Collects what one transaction of a delete did, in order. The first copy of a row's field wins (its oldest value). */
export class RecycleCollector implements RecycleSink {
  readonly items: RecycledItem[] = [];
  private seq = 0;
  private readonly seen = new Set<string>();

  removed(table: string, docs: Document[]) {
    for (const d of docs) this.items.push({ seq: this.seq++, table, op: 'removed', row_id: d._id, doc: d, missing: null });
  }

  changed(table: string, docs: Document[], cols: string[] | null) {
    for (const d of docs) {
      const fields = cols ?? Object.keys(d).filter((k) => k !== '_id');
      const fresh = fields.filter((c) => !this.seen.has(`${table}|${String(d._id)}|${c}`));
      if (!fresh.length) continue;
      for (const c of fresh) this.seen.add(`${table}|${String(d._id)}|${c}`);
      const doc: Document = {};
      const missing: string[] = [];
      for (const c of fresh) {
        if (c in d) doc[c] = d[c];
        else missing.push(c);
      }
      this.items.push({ seq: this.seq++, table, op: 'changed', row_id: d._id, doc, missing: missing.length ? missing : null });
    }
  }

  inserted(table: string, ids: unknown[]) {
    for (const id of ids) this.items.push({ seq: this.seq++, table, op: 'inserted', row_id: id, doc: null, missing: null });
  }
}

/** The stored item as it is kept in deleted_items. */
export interface DeletedItemDoc extends Document {
  _id: string;
  tenant_id: string;
  batch_id: string;
  /** Order across the transactions of the batch: transaction start time, then the order inside it. */
  tx_order: number;
  seq: number;
  table_name: string;
  op: 'removed' | 'changed' | 'inserted';
  row_id: unknown;
  doc: Document | null;
  missing: string[] | null;
  created_at: Date;
}

export class RestoreConflictError extends Error {
  constructor(message: string, readonly table: string) {
    super(message);
    this.name = 'RestoreConflictError';
  }
}

/**
 * Puts a batch back, inside the caller's transaction. Items are undone newest first. Returns how many rows came back,
 * how many had fields put back and how many added rows were removed again.
 */
export async function restoreItems(db: Db, session: ClientSession, tenantId: string, items: DeletedItemDoc[], tables: Record<string, TableSpec> = TABLES) {
  const out = { restored: 0, fieldsRestored: 0, removedAgain: 0, skipped: 0 };
  const ordered = [...items].sort((a, b) => b.tx_order - a.tx_order || b.seq - a.seq);
  for (const it of ordered) {
    if (!tables[it.table_name]) { out.skipped++; continue; }
    const spec = tableSpec(it.table_name, tables);
    const coll = db.collection(it.table_name);
    // Only the workspace's own rows: a row of another workspace (never written by a workspace delete) is left alone.
    const own = (d: Document | null | undefined) => !d || !('tenant_id' in d) || d.tenant_id === tenantId || it.table_name === 'tenants';
    if (it.op === 'inserted') {
      const now = await coll.findOne({ _id: it.row_id as never }, { session });
      if (!now || !own(now)) { out.skipped++; continue; }
      await removeGuards(db, session, it.table_name, spec, [now]);
      await coll.deleteOne({ _id: now._id }, { session });
      out.removedAgain++;
    } else if (it.op === 'changed') {
      const now = await coll.findOne({ _id: it.row_id as never }, { session });
      if (!now || !own(now)) { out.skipped++; continue; }
      const update: Document = {};
      if (it.doc && Object.keys(it.doc).length) update.$set = it.doc;
      if (it.missing?.length) update.$unset = Object.fromEntries(it.missing.map((c) => [c, '']));
      if (!Object.keys(update).length) continue;
      await removeGuards(db, session, it.table_name, spec, [now]);
      await coll.updateOne({ _id: now._id }, update, { session });
      const after = await coll.findOne({ _id: now._id }, { session });
      await guarded(it.table_name, () => addGuards(db, session, it.table_name, spec, [after!]));
      out.fieldsRestored++;
    } else {
      const doc = it.doc!;
      if (!own(doc)) { out.skipped++; continue; }
      if (await coll.findOne({ _id: doc._id }, { session, projection: { _id: 1 } })) { out.skipped++; continue; }
      await guarded(it.table_name, () => addGuards(db, session, it.table_name, spec, [doc]));
      await guarded(it.table_name, () => coll.insertOne(doc, { session }));
      out.restored++;
    }
  }
  return out;
}

async function guarded(table: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    if (err instanceof ConstraintError && err.code === '23505') {
      throw new RestoreConflictError(`Something with the same details was added to ${table.replace(/_/g, ' ')} after the delete. Rename or delete that first, then restore again.`, table);
    }
    if ((err as { code?: number }).code === 11000) {
      throw new RestoreConflictError(`Something with the same details was added to ${table.replace(/_/g, ' ')} after the delete. Rename or delete that first, then restore again.`, table);
    }
    throw err;
  }
}
