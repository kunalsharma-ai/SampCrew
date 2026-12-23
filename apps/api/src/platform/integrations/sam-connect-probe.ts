import { safeRequest } from '../../modules/integrations/safe-http';

/**
 * Console > Integrations > SampConnect > Test connection: asks SampConnect who this key belongs to
 * (GET {address}/api/v1/partner/me). Passes only for a live SampCrew partner key.
 */
export async function probeSamConnect(url: string, partnerKey: string, allowPrivate: boolean, portalOrigin: string): Promise<string> {
  let res;
  try {
    res = await safeRequest(
      'GET',
      `${url.replace(/\/+$/, '')}/api/v1/partner/me`,
      undefined,
      {
        authorization: `Bearer ${partnerKey}`,
        accept: 'application/json',
        'user-agent': 'SampCrew/1.0',
      },
      { allowPrivate, timeoutMs: 10_000 },
    );
  } catch (e) {
    throw new Error(`Could not reach SampConnect at ${url}: ${(e as Error).message}`);
  }
  if (res.status === 401) throw new Error('SampConnect does not accept this key. Make a new one in SampConnect Console > Partner links > SampCrew link');
  if (res.status === 404) throw new Error(`${url} answered 404: is this SampConnect's web address, and is it up to date (partner links)?`);
  if (res.status < 200 || res.status >= 300) throw new Error(`SampConnect answered HTTP ${res.status}`);
  let me: {
    product?: string;
    name?: string;
    orgCount?: number;
    origins?: string[];
  };
  try {
    me = JSON.parse(res.body) as typeof me;
  } catch {
    throw new Error(`${url} did not answer like SampConnect does. Check the address`);
  }
  if (me.product !== 'sampcrew') throw new Error(`This key belongs to ${me.name ?? 'another product'}, not SampCrew. Make the SampCrew key in SampConnect Console > Partner links`);
  const framed = (me.origins ?? []).includes(portalOrigin)
    ? `${portalOrigin} may show it inside SampCrew`
    : `${portalOrigin} is not listed under SampCrew addresses in SampConnect yet, so it opens in its own tab until it is added`;
  return `SampConnect accepted the SampCrew key (${me.orgCount ?? 0} organization(s) so far). ${framed}`;
}
