import 'server-only';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';
const LINK = /https?:\/\/[^"'\s)]+?\/api\/v1\/email-links\/(art|asset)\/([A-Za-z0-9._-]+)/g;
const cache = new Map<string, string>();

/**
 * Email previews are shown in a sandboxed frame, which keeps this page's Content Security Policy: pictures may only come
 * from this site or be inline. So the illustrations and uploaded pictures in a preview are fetched here from the API and
 * put inline. Real emails keep their links: an inbox loads them from the API's public address.
 */
export async function inlineEmailImages(html: string): Promise<string> {
  const found = [...new Set([...html.matchAll(LINK)].map((m) => m[0]))];
  const inline = new Map<string, string>();
  for (const url of found) {
    const m = /\/email-links\/(art|asset)\/([A-Za-z0-9._-]+)$/.exec(url);
    if (!m) continue;
    const key = `${m[1]}/${m[2]}`;
    let data = cache.get(key);
    if (!data) {
      const r = await fetch(`${API_URL}/api/v1/email-links/${key}`, { cache: 'no-store' }).catch(() => null);
      const type = r?.headers.get('content-type') ?? '';
      if (!r?.ok || !/^image\/(png|jpeg|gif)/.test(type)) continue;
      data = `data:${type.split(';')[0]};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
      if (m[1] === 'art' && cache.size < 64) cache.set(key, data);
    }
    inline.set(url, data);
  }
  return inline.size ? html.replace(LINK, (u) => inline.get(u) ?? u) : html;
}
