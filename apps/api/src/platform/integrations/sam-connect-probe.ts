import { safeRequest } from '../../modules/integrations/safe-http';

export interface SamConnectProbe {
  /** Plain words for the Console. */
  detail: string;
  /** SampConnect's web address (launch addresses start with it), when it told us. */
  webUrl: string | null;
  /** Whether SampConnect took SampCrew's web addresses (false: an older SampConnect without the route). */
  originsSent: boolean;
}

/** SampConnect's own errors look like {"error":{"code","message"}}; anything else on a 404 means "no such route here". */
function isOwnNotFound(body: string): boolean {
  try {
    return (JSON.parse(body) as { error?: { code?: string } }).error?.code === 'NOT_FOUND';
  } catch {
    return false;
  }
}

/**
 * The SampConnect connection test (Console > SampConnect > Connect, and Test connection), master prompt v2 section 5.1:
 * 1. GET {address}/api/v1/partner/me: is this a live SampCrew key?
 * 2. PUT {address}/api/v1/partner/me/origins with SampCrew's own web address(es), so SampConnect lets SampCrew show it
 *    inside its pages. Nobody types an address in SampConnect any more. An older SampConnect without this route still
 *    connects, and the result names the address to add there by hand.
 */
export async function probeSamConnectFull(url: string, partnerKey: string, allowPrivate: boolean, webOrigins: string[]): Promise<SamConnectProbe> {
  const base = `${url.replace(/\/+$/, '')}/api/v1/partner`;
  const headers = { authorization: `Bearer ${partnerKey}`, accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'SampCrew/1.0' };
  let res;
  try {
    res = await safeRequest('GET', `${base}/me`, undefined, headers, { allowPrivate, timeoutMs: 10_000 });
  } catch (e) {
    throw new Error(`Could not reach SampConnect at ${url}: ${(e as Error).message}`);
  }
  if (res.status === 401) throw new Error('SampConnect refused this connection code. Paste a new one from SampConnect Console > Connected apps.');
  if (res.status === 404 && !isOwnNotFound(res.body)) throw new Error(`${url} does not have SampConnect's partner API: is this the right address, and is SampConnect up to date?`);
  if (res.status < 200 || res.status >= 300) throw new Error(`SampConnect answered HTTP ${res.status}`);
  let me: { product?: string; name?: string; orgCount?: number; origins?: string[]; webUrl?: string | null };
  try {
    me = JSON.parse(res.body) as typeof me;
  } catch {
    throw new Error(`${url} did not answer like SampConnect does. Check the address`);
  }
  if (me.product !== 'sampcrew') throw new Error(`This code belongs to ${me.name ?? 'another app'}, not SampCrew. Copy the code from the SampCrew card in SampConnect Console > Connected apps.`);
  const webUrl = typeof me.webUrl === 'string' && /^https?:\/\//.test(me.webUrl) ? new URL(me.webUrl).origin : null;
  const shown = webOrigins.join(', ');
  let originsSent = false;
  try {
    const put = await safeRequest('PUT', `${base}/me/origins`, JSON.stringify({ origins: webOrigins.slice(0, 5) }), headers, { allowPrivate, timeoutMs: 10_000 });
    originsSent = put.status >= 200 && put.status < 300;
  } catch {
    originsSent = false;
  }
  // An older SampConnect without the route, where someone already listed the address by hand, still works.
  if (!originsSent && webOrigins.every((o) => (me.origins ?? []).includes(o))) originsSent = true;
  const name = me.name ?? 'SampCrew';
  const detail = originsSent
    ? `Connected (${name}). SampConnect now opens inside ${shown}.`
    : `Connected (${name}). Add ${shown} in SampConnect Console > Connected apps > SampCrew > More.`;
  return { detail, webUrl, originsSent };
}

/** Console > Platform services test (older address + key fields): the same test, as one line. */
export async function probeSamConnect(url: string, partnerKey: string, allowPrivate: boolean, portalOrigin: string): Promise<string> {
  return (await probeSamConnectFull(url, partnerKey, allowPrivate, [portalOrigin])).detail;
}

/** SampConnect's web origin from GET /v1/partner/me (for the Web Portal's frame-src), or null when it does not answer. */
export async function samConnectWebOrigin(url: string, partnerKey: string, allowPrivate: boolean): Promise<string | null> {
  try {
    const res = await safeRequest('GET', `${url.replace(/\/+$/, '')}/api/v1/partner/me`, undefined, { authorization: `Bearer ${partnerKey}`, accept: 'application/json', 'user-agent': 'SampCrew/1.0' }, { allowPrivate, timeoutMs: 8_000 });
    if (res.status !== 200) return null;
    const me = JSON.parse(res.body) as { webUrl?: string | null };
    return typeof me.webUrl === 'string' && /^https?:\/\//.test(me.webUrl) ? new URL(me.webUrl).origin : new URL(url).origin;
  } catch {
    return null;
  }
}
