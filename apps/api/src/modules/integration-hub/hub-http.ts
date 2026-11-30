import type { HubProviderDef, HubRequest } from '@crew/contracts';
import { safeRequest, type SafeHttpResult } from '../integrations/safe-http';

/** Every value of a connection, secrets included, while a request is made. Never leaves the API. */
export type Values = Record<string, string>;

const enc = {
  url: (v: string) => encodeURIComponent(v),
  header: (v: string) => v.replace(/[\r\n]/g, ''),
  json: (v: string) => JSON.stringify(v).slice(1, -1),
  form: (v: string) => encodeURIComponent(v),
  raw: (v: string) => v,
};

/**
 * Fills {{field}} placeholders. Inside an address, a value is URL-encoded unless it is itself an address (fields
 * that hold a base URL, which go in as typed, without a trailing slash) or marked {{raw:field}}. {{base64:a:b}}
 * is "a:b" in Base64 for Basic authentication (a part starting with = is literal text).
 */
export function fill(template: string, values: Values, mode: keyof typeof enc, urlFields: ReadonlySet<string> = new Set()): string {
  return template.replace(/\{\{(base64:|raw:)?([A-Za-z0-9_:=]+)\}\}/g, (_m, kind: string | undefined, name: string) => {
    if (kind === 'base64:') {
      const parts = name.split(':').map((p) => (p.startsWith('=') ? p.slice(1) : values[p] ?? ''));
      return Buffer.from(parts.join(':')).toString('base64');
    }
    const v = values[name] ?? '';
    if (kind === 'raw:') return v;
    if (mode === 'url' && urlFields.has(name)) return v.trim().replace(/\/+$/, '');
    return enc[mode](v);
  });
}

export function urlFieldsOf(p: HubProviderDef): Set<string> {
  return new Set(p.fields.filter((f) => f.kind === 'url' || (f.kind === 'secret' && /url|base|webhook/i.test(f.key))).map((f) => f.key));
}

export interface BuiltRequest { method: HubRequest['method']; url: string; headers: Record<string, string>; body?: string }

/** A provider's request template with the connection's values filled in, plus the provider's auth headers. */
export function build(p: HubProviderDef, r: HubRequest, values: Values, withApiAuth: boolean): BuiltRequest {
  const uf = urlFieldsOf(p);
  let target = fill(r.url, values, 'url', uf);
  const headers: Record<string, string> = { 'user-agent': 'SampCrew/1.0', accept: 'application/json' };
  if (withApiAuth && p.api) {
    for (const [k, v] of Object.entries(p.api.headers ?? {})) headers[k] = fill(v, values, 'header');
    const q = Object.entries(p.api.query ?? {});
    if (q.length) {
      const u = new URL(target);
      for (const [k, v] of q) if (!u.searchParams.has(k)) u.searchParams.set(k, fill(v, values, 'raw'));
      target = u.toString();
    }
  }
  for (const [k, v] of Object.entries(r.headers ?? {})) headers[k] = fill(v, values, 'header');
  let body: string | undefined;
  if (r.body !== undefined) {
    body = fill(r.body, values, r.contentType === 'form' ? 'form' : 'json');
    headers['content-type'] = r.contentType === 'form' ? 'application/x-www-form-urlencoded' : r.body.trimStart().startsWith('<') ? 'application/xml' : 'application/json';
  }
  return { method: r.method, url: target, headers, body };
}

/** The custom API connector: everything comes from the company's own values. */
export function customApi(values: Values): { base: string; headers: Record<string, string>; query: Record<string, string> } {
  const headers: Record<string, string> = {};
  const query: Record<string, string> = {};
  const secret = values.secret ?? '';
  const name = (values.authName ?? '').trim();
  switch (values.authType) {
    case 'bearer': headers.Authorization = `Bearer ${secret}`; break;
    case 'header': headers[name || 'X-API-Key'] = secret; break;
    case 'query': query[name || 'api_key'] = secret; break;
    case 'basic': headers.Authorization = `Basic ${Buffer.from(`${values.username ?? ''}:${secret}`).toString('base64')}`; break;
    default: break;
  }
  for (const pair of (values.headers ?? '').split(';')) {
    const i = pair.indexOf(':');
    if (i > 0) {
      const k = pair.slice(0, i).trim();
      if (/^[A-Za-z0-9-]{1,60}$/.test(k) && !/^(host|content-length|connection|transfer-encoding)$/i.test(k)) headers[k] = pair.slice(i + 1).trim().replace(/[\r\n]/g, '');
    }
  }
  return { base: (values.baseUrl ?? '').trim().replace(/\/+$/, ''), headers, query };
}

export interface HubHttpOptions { allowPrivate: boolean; timeoutMs?: number; maxBytes?: number }

export async function send(r: BuiltRequest, opts: HubHttpOptions): Promise<SafeHttpResult> {
  return safeRequest(r.method, r.url, r.body, { ...r.headers, ...(r.body !== undefined ? {} : {}) }, { allowPrivate: opts.allowPrivate, timeoutMs: opts.timeoutMs ?? 10_000, maxBytes: opts.maxBytes ?? 4000 });
}

/** A short, safe description of an answer: never echoes our own secrets back into the log. */
export function describe(res: SafeHttpResult, values: Values): string {
  let body = res.body.replace(/\s+/g, ' ').trim().slice(0, 300);
  for (const v of Object.values(values)) if (v && v.length >= 6) body = body.split(v).join('••••');
  return body ? `HTTP ${res.status}: ${body}` : `HTTP ${res.status}`;
}
