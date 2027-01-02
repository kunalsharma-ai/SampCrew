import { HttpException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession, Db } from 'mongodb';
import { requestContext } from '../../platform/context/request-context';
import { ilike, MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { COMMANDS, Refused } from './commands';
import { ConsoleRoutes } from './console-routes';
import { type Call, type Command, type CommandContext, type Item, type List, type Scalar, valuesOf } from './definition';
import { LISTS } from './lists';
import { sourceField } from './manifest';

export interface CommandRequest { id: string; mode: 'preview' | 'execute'; type: string; targetId: string | null; params: Record<string, Scalar>; baseVersion: string | null }
interface Change { field: string; label: string; from: Scalar; to: Scalar }
export interface CommandResult {
  outcome: 'preview' | 'applied' | 'refused' | 'conflict'; message?: string; changes: Change[]; warnings: string[]; version: string | null; client: { id: string; name: string } | null; targetLabel: string | null;
}
const MAX = 4000;
const plain = (v: unknown): Scalar => (v instanceof Date ? v.toISOString() : v === undefined ? null : (v as Scalar));
const cut = (v: unknown): Scalar => (typeof v === 'string' ? v.slice(0, MAX) : plain(v));
const versionOf = (i: Item) => createHash('sha256').update(JSON.stringify(i.fields)).digest('base64url').slice(0, 22);
const same = (a: Scalar, b: Scalar) => (a ?? '') === (b ?? '') || String(a ?? '') === String(b ?? '');
/** Ends a preview once SampCrew's own code has accepted and written everything: the transaction is then undone. */
class PreviewDone extends Error {}
class AlreadyDone extends Error {}

/** The lists, records and changes of the Master Samp Console. What they are is written down in lists.ts and commands.ts. */
@Injectable()
export class MasterConsoleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly routes: ConsoleRoutes,
    private readonly integrations: PlatformIntegrationsService,
    private readonly resets: PasswordResetService,
  ) {}
  private readonly call: Call = (name, input) => this.routes.call(name, input);

  // ---- Reading ------------------------------------------------------------------------------------------------------

  private row(list: List, i: Item) {
    // A text too long to send whole must not fill a form, or saving the form would cut it.
    const whole = Object.fromEntries(Object.entries(i.fields).filter(([, v]) => typeof v !== 'string' || v.length <= MAX));
    const commands = COMMANDS.filter((c) => c.on === list.resource && (!c.when || c.when(i.fields)) && (c.fields ?? []).every((f) => { const k = sourceField(c, f); return !k || k in whole; })).map((c) => c.type);
    return { id: i.id, version: versionOf(i), label: i.label.slice(0, 300), fields: Object.fromEntries(Object.entries(i.fields).map(([k, v]) => [k, cut(v)])), commands };
  }

  async list(list: List, q: { q?: string; after?: string; parent?: string; limit: number }) {
    if (list.parent && !q.parent) throw Errors.badRequest('parent_missing', 'This list stands inside a record');
    if (list.page) {
      const numeric = /^\d{1,7}$/.test(q.after ?? '0');
      const r = await list.page(this.call, { q: q.q, limit: q.limit, after: q.after, offset: numeric ? Number(q.after ?? 0) : 0 });
      const end = Number(q.after ?? 0) + r.items.length;
      return { items: r.items.map((i) => this.row(list, i)), next: r.next !== undefined ? r.next : end < (r.total ?? 0) && r.items.length ? String(end) : null, total: r.total };
    }
    if (q.after && !/^\d{1,7}$/.test(q.after)) throw Errors.badRequest('bad_page', 'Unknown page');
    const from = Number(q.after ?? 0);
    const needle = q.q ? new RegExp(ilike(q.q).$regex, 'i') : null;
    const all = await list.all!(this.call, q.parent ?? '');
    const found = needle ? all.filter((i) => needle.test([i.label, ...Object.values(i.fields)].join('\n'))) : all;
    return { items: found.slice(from, from + q.limit).map((i) => this.row(list, i)), next: from + q.limit < found.length ? String(from + q.limit) : null, total: found.length };
  }

  private async one(list: List, id: string): Promise<Item> {
    const i = list.one ? await list.one(this.call, id) : list.all ? (await list.all(this.call, id.split('~')[0]!)).find((x) => x.id === id) : null;
    if (!i) throw Errors.notFound('Record');
    return i;
  }

  async details(list: List, id: string) {
    const i = await this.one(list, id);
    const labels = new Map(list.columns.map((c) => [c.key, { label: c.label, kind: c.kind }]));
    for (const f of COMMANDS.filter((c) => c.on === list.resource).flatMap((c) => (c.fields ?? []).map((f) => ({ key: sourceField(c, f), f })))) {
      if (f.key && !labels.has(f.key)) labels.set(f.key, { label: f.f.label, kind: f.f.kind === 'number' || f.f.kind === 'date' || f.f.kind === 'boolean' ? f.f.kind : 'text' });
    }
    const facts = [...labels].filter(([k]) => k in i.fields && !/Key$|Id$/.test(k)).slice(0, 60).map(([k, l]) => ({ ...l, value: cut(i.fields[k]) }));
    const more = (await list.sections?.(this.call, id, i)) ?? [];
    return { row: this.row(list, i), sections: [{ kind: 'facts', title: 'Details', facts }, ...more] };
  }

  // ---- Changes ------------------------------------------------------------------------------------------------------

  async command(r: CommandRequest): Promise<CommandResult> {
    const c = COMMANDS.find((x) => x.type === r.type)!;
    const none = { changes: [], warnings: [], version: null, client: null, targetLabel: null };
    const done = await this.saved(r.id);
    if (done) return done;
    const run = { target: null as Item | null, steps: 0 };
    try {
      const list = c.on ? LISTS.find((l) => l.resource === c.on)! : null;
      if (list && !r.targetId) throw new Refused('Choose a record first.');
      run.target = list ? await this.one(list, r.targetId!) : null;
      const t = run.target;
      const version = t && versionOf(t);
      if (r.mode === 'execute' && t && r.baseVersion !== version) return { ...none, outcome: 'conflict', message: 'This record was changed in the meantime. Look at it again before you change it.', version, targetLabel: t.label };
      if (t && c.when && !c.when(t.fields)) throw new Refused('This is not possible in the current state of the record.');

      const known = new Set((c.fields ?? []).map((f) => f.key));
      const unknown = Object.keys(r.params).find((k) => !known.has(k));
      if (unknown) throw new Refused(`Unknown input: ${unknown}`);
      const missing = (c.fields ?? []).filter((f) => f.required && f.kind !== 'boolean' && (r.params[f.key] ?? '') === '').map((f) => f.label);
      if (missing.length) throw new Refused(`Fill in: ${missing.join(', ')}.`);
      const ctx: CommandContext = { id: r.targetId ?? '', ids: (r.targetId ?? '').split('~'), fields: t?.fields ?? {}, call: this.call };
      const values = valuesOf(c, r.params);

      const warnings: string[] = [];
      if (c.mail && !(await this.integrations.email())) {
        if (c.mail === 'needed') throw new Refused('Email is not set up for SampCrew yet, so nothing can be sent. Set it up in the section Email first.');
        warnings.push('Email is not set up for SampCrew yet, so the invitation will not be sent.');
      }
      const result: CommandResult = { ...none, warnings, outcome: r.mode === 'preview' ? 'preview' : 'applied', changes: this.changes(c, t, r.params), version, client: t?.client ?? null, targetLabel: t?.label ?? (Object.values(values).find((v) => typeof v === 'string') as string | undefined)?.slice(0, 300) ?? null };
      if (c.edit && !result.changes.length) throw new Refused('Nothing changes with these values.');
      if (r.mode === 'preview' && c.external) return { ...result, warnings: [...warnings, c.external] };
      // Asked before the change, because a plan's impact compares with the plan as it is now.
      if (r.mode === 'preview' && c.warn) warnings.push(...(await this.guarded(async (_tx, wrote) => { if (wrote) throw new PreviewDone(); }, () => c.warn!(values, ctx))));
      return await this.run(c, r, values, ctx, result, run);
    } catch (e) {
      if (e instanceof AlreadyDone) return (await this.saved(r.id))!;
      const message = refusal(e, c);
      if (!message) throw e;
      return { ...none, outcome: 'refused', message, targetLabel: run.target?.label ?? null, client: run.target?.client ?? null };
    }
  }

  private async run(c: Command, r: CommandRequest, values: Record<string, unknown>, ctx: CommandContext, result: CommandResult, state: { steps: number }): Promise<CommandResult> {
    const nonce = randomUUID();
    const preview = r.mode === 'preview';
    const hook = async (tx: unknown, wrote: boolean) => {
      if (!wrote && !(tx as { auditActions: string[] }).auditActions.length) return;
      if (preview) throw new PreviewDone();
      // In the same transaction as the change: either both are kept or none.
      const { db, session } = tx as { db: Db; session: ClientSession };
      const ledger = db.collection<{ _id: string; command_id: string; nonce: string; result: CommandResult; created_at: Date }>('master_command_results');
      const before = await ledger.findOne({ command_id: r.id }, { session });
      if (before && before.nonce !== nonce) throw new AlreadyDone();
      if (!before) await ledger.insertOne({ _id: randomUUID(), command_id: r.id, nonce, result, created_at: new Date() }, { session });
      state.steps += 1;
    };
    try {
      const answer = await this.guarded(hook, async () => {
        let a: any = null;
        if (c.route) {
          const names = [...c.route.matchAll(/:(\w+)/g)].map((m) => m[1]!);
          const params = c.params ? await c.params(ctx.id, ctx) : Object.fromEntries(names.map((n, i) => [n, ctx.ids[i]!]));
          const body = c.body ? await c.body(values, ctx) : c.fields?.length ? values : undefined;
          a = await this.routes.call(c.route, { params, body });
        }
        if (c.link) await this.resets.request('platform_admin', c.link(values, ctx), 'console');
        return a;
      });
      if (answer?.ok === false) throw new Refused(String(answer.message ?? answer.detail ?? 'This did not work.'));
      if (!state.steps && !c.external) throw new Refused('Nothing changes with these values.');
      const note = typeof answer?.message === 'string' ? answer.message : typeof answer?.detail === 'string' ? answer.detail : undefined;
      const final = { ...result, ...(note ? { message: note.slice(0, 1000) } : {}), client: result.client ?? c.made?.(answer, values) ?? null };
      await this.keep(r.id, nonce, final);
      return final;
    } catch (e) {
      if (e instanceof PreviewDone) return result;
      if (state.steps && !(e instanceof AlreadyDone)) {
        // The first part is saved, so this is not a refusal: say what is missing instead.
        const final = { ...result, warnings: [...result.warnings, `The change was saved, but a later step failed: ${refusal(e, c) ?? 'SampCrew had a problem'}`.slice(0, 500)] };
        await this.keep(r.id, nonce, final);
        return final;
      }
      throw e;
    }
  }

  private async guarded<T>(hook: (tx: unknown, wrote: boolean) => Promise<void>, fn: () => Promise<T>): Promise<T> {
    const ctx = requestContext.get()!;
    ctx.beforeCommit = hook;
    try { return await fn(); } finally { ctx.beforeCommit = undefined; }
  }

  private saved(id: string): Promise<CommandResult | null> {
    return this.db.platform(async (tx) => (await tx.collection<{ result: CommandResult }>('master_command_results').findOne({ command_id: id }))?.result ?? null);
  }
  private async keep(id: string, nonce: string, result: CommandResult) {
    await this.db.platform((tx) => tx.collection('master_command_results').upsert({ command_id: id }, { command_id: id, nonce, result }, { $set: { result } }));
  }

  /** What the person is about to change, in the words of the form. */
  private changes(c: Command, target: Item | null, params: Record<string, Scalar>): Change[] {
    const shown = new Map(LISTS.find((l) => l.resource === c.on)?.columns.map((x) => [x.key, x.label]));
    const out: Change[] = (c.fields ?? []).map((f) => {
      const k = sourceField(c, f);
      const name = (v: unknown) => (f.options ? String(v ?? '').split(',').map((x) => f.options!.find((o) => o.value === x)?.label ?? x).join(', ') : v);
      const to = params[f.key] ?? (f.kind === 'boolean' ? false : null);
      return { field: f.key, label: f.label, from: k ? cut(name(target?.fields[k] ?? null)) : null, to: cut(to === null ? null : name(to)) };
    });
    for (const [k, to] of Object.entries(c.sets ?? {})) out.push({ field: k, label: shown.get(k) ?? { readOnly: 'Read-only', newPassword: 'New password asked for', sessions: 'Signed in on', isPaused: 'Paused' }[k] ?? k, from: cut(target?.fields[k]), to });
    return out.filter((x) => !same(x.from, x.to));
  }
}

/** Our own rules and SampCrew's refusals become a sentence for the person. Anything else is a fault and stays one. */
function refusal(e: unknown, c: Command): string | null {
  if (e instanceof Refused) return e.message;
  const code = (e as { code?: unknown }).code;
  if (code === '23505') return 'Something with the same name, key or address exists already.';
  if (code === '23503' || code === '22P02') return 'One of the chosen records no longer exists.';
  if (!(e instanceof HttpException) || e.getStatus() >= 500) return null;
  const details = (e as { details?: unknown }).details;
  if (!Array.isArray(details)) return e.message;
  const label = (path: string) => (c.fields ?? []).find((f) => f.key === path.replace(/\./g, '__') || f.key.split('__').at(-1) === path.split('.').at(-1))?.label ?? path;
  return [e.message, ...details.slice(0, 8).map((d: { path?: string; message?: string }) => `${label(String(d.path ?? ''))}: ${d.message ?? 'not valid'}`)].join('. ').slice(0, 1000);
}
