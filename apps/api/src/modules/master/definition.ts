import type { ConsoleRoutes } from './console-routes';

/** The words the lists and commands of the Master Console connection are written in. The shapes follow its contract. */
export type Scalar = string | number | boolean | null;
export type Call = ConsoleRoutes['call'];
export type Fields = Record<string, unknown>;
export type ColumnKind = 'text' | 'number' | 'date' | 'status' | 'boolean';
export interface Column { key: string; label: string; kind: ColumnKind }

/** One record, before its version and its commands are worked out. */
export interface Item { id: string; label: string; fields: Fields; client?: { id: string; name: string } | null }
export type Section =
  | { kind: 'facts'; title: string; facts: { label: string; value: Scalar; kind?: ColumnKind }[] }
  | { kind: 'table'; title: string; columns: Column[]; rows: Record<string, Scalar>[] }
  | { kind: 'messages'; title: string; messages: { who: string; at: string; text: string; note?: string }[] };
export interface PageQuery { q?: string; limit: number; offset: number; after?: string }

export interface List {
  resource: string;
  label: string;
  group: string;
  scope: string;
  columns: Column[];
  description?: string;
  /** A list inside a record of this list. Ids of its rows are "<parent id>~<own key>". */
  parent?: string;
  details?: boolean;
  /** Every record at once (searched and paged here), or one page at a time. */
  all?: (call: Call, parent: string) => Promise<Item[]>;
  page?: (call: Call, q: PageQuery) => Promise<{ items: Item[]; total?: number; next?: string | null }>;
  /** One record with everything its changes need. Without it, the record is looked up among all. */
  one?: (call: Call, id: string) => Promise<Item | null>;
  sections?: (call: Call, id: string, item: Item) => Promise<Section[]>;
}

export interface Field {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'multiselect' | 'date';
  required?: boolean;
  help?: string;
  options?: { value: string; label: string }[];
  source?: string;
  min?: number;
  max?: number;
  from?: string;
  /** What is sent when the field is left empty. Without it: nothing for a new record, otherwise '' for text and null for the rest. */
  empty?: unknown;
  /** The text holds several values, one per line or separated by commas. */
  split?: 'lines' | 'commas';
}
export interface CommandContext { id: string; ids: string[]; fields: Fields; call: Call }
export interface Command {
  type: string;
  label: string;
  description?: string;
  scope: string;
  /** The list whose records it changes. Without it, it stands above the list `above`. */
  on?: string;
  above?: string;
  /** A form filled with the record's own values: each field starts as the record's field with the same key. */
  edit?: boolean;
  sensitive?: boolean;
  /** It reaches another system before anything is saved, so it cannot be tried out first. The text says which. */
  external?: string;
  fields?: Field[];
  /** The Console's own route, such as "PATCH /tenants/:id/status". Its parameters are the parts of the record's id. Empty: only `link`. */
  route: string;
  params?: (id: string, ctx: CommandContext) => Record<string, string> | Promise<Record<string, string>>;
  body?: (values: any, ctx: CommandContext) => unknown;
  when?: (fields: any) => boolean;
  /** The change is of no use without email: refused (needed) or only warned about (helps) while email is not set up. */
  mail?: 'needed' | 'helps';
  /** Afterwards the admin with this email gets the Console's own link for choosing a password. */
  link?: (values: any, ctx: CommandContext) => string;
  /** The client a change made, from the route's answer. */
  made?: (answer: any, values: any) => { id: string; name: string } | null;
  /** What changes on the record besides the fields, for the preview. */
  sets?: Record<string, Scalar>;
  warn?: (values: any, ctx: CommandContext) => Promise<string[]>;
}

// ---- writing them down ----------------------------------------------------------------------------------------------

export const words = (s: unknown) => { const t = String(s ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** "key: Label", or "key: Label|kind". */
export const columns = (c: Record<string, string>): Column[] => Object.entries(c).map(([key, v]) => { const [label, kind] = v.split('|'); return { key, label: label!, kind: (kind ?? 'text') as ColumnKind }; });
export const item = (id: string, label: unknown, fields: Fields, client?: Item['client']): Item => ({ id, label: String(label ?? id), fields, client });
export const options = (values: readonly string[], labels?: Record<string, string>) => values.map((value) => ({ value, label: labels?.[value] ?? words(value) }));

type More = Partial<Omit<Field, 'key' | 'label' | 'kind'>>;
const field = (kind: Field['kind']) => (key: string, label: string, more: More = {}): Field => ({ key, label, kind, ...more });
export const text = field('text');
export const area = field('textarea');
export const number = field('number');
export const yes = field('boolean');
export const date = field('date');
export const pick = (key: string, label: string, opts: { value: string; label: string }[], more: More = {}): Field => ({ key, label, kind: 'select', options: opts, ...more });
export const many = (key: string, label: string, opts: { value: string; label: string }[], more: More = {}): Field => ({ key, label, kind: 'multiselect', options: opts, ...more });
export const from = (key: string, label: string, source: string, more: More = {}): Field => ({ key, label, kind: 'select', source, ...more });
export const must = { required: true } as const;
export const reason = area('reason', 'Reason', { required: true, help: 'Kept in the audit log' });

/** A moment typed or shown as "2027-01-31 09:30", in UTC. */
export const moment = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 16).replace('T', ' ') : null);
export const instant = (v: unknown) => {
  if (!v) return null;
  const s = String(v).trim();
  const d = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s) ? `${s.replace(' ', 'T')}:00Z` : s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
};
export const list = (v: unknown) => (Array.isArray(v) ? v.join(',') : '');
export const lines = (v: unknown) => (Array.isArray(v) ? v.join('\n') : '');
export const money = (m: Record<string, string> | null | undefined) => Object.entries(m ?? {}).map(([c, a]) => `${c} ${a}`).join(', ');

/** The typed values of a command's fields, ready for the route: lists as arrays, and "a__b" as b inside a. */
export function valuesOf(c: Command, params: Record<string, Scalar>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of c.fields ?? []) {
    let v: unknown = params[f.key];
    if (v === undefined || v === null || v === '') {
      if (f.kind === 'boolean') v = false;
      else if (f.kind === 'multiselect' || f.split) v = [];
      else if ('empty' in f) v = f.empty;
      else if (c.edit) v = f.kind === 'text' || f.kind === 'textarea' ? '' : null;
      else continue;
    } else if (f.kind === 'multiselect' || f.split === 'commas') v = String(v).split(',').map((x) => x.trim()).filter(Boolean);
    else if (f.split === 'lines') v = String(v).split('\n').map((x) => x.trim()).filter(Boolean);
    if (v === undefined) continue;
    const path = f.key.split('__');
    let at = out;
    for (const p of path.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
    at[path.at(-1)!] = v;
  }
  return out;
}
/** Nested values as "a__b" fields, the other way round. */
export function flat(v: Record<string, unknown>, prefix = ''): Fields {
  return Object.assign({}, ...Object.entries(v).map(([k, x]) => (x && typeof x === 'object' && !Array.isArray(x) ? flat(x as Record<string, unknown>, `${prefix}${k}__`) : { [`${prefix}${k}`]: Array.isArray(x) ? list(x) : x })));
}
