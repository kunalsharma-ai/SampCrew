import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

/** A small OpenID Connect server for tests: one client, and a person who is "signed in" already. Never use it for real. */
export async function createOidcServer(opts: { clientId: string; clientSecret: string; redirectUris: string[] }) {
  const person = { sub: 'p1', email: 'person@example.com', email_verified: true, name: 'Pat Person', sid: 's1' };
  /** fault changes one thing in the ID token, to see that the application notices. */
  const state = { person, fault: null as null | 'nonce' | 'audience' | 'issuer' | 'expired' | 'key', lastHint: null as string | null };
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { redirectUri: string; challenge: string; nonce: string; person: typeof person }>();
  let issuer = '';
  const server = createServer(async (req, res) => {
    const json = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const url = new URL(req.url!, issuer);
    if (url.pathname === '/.well-known/openid-configuration') return json(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, end_session_endpoint: `${issuer}/logout`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] });
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });
    if (url.pathname === '/authorize') {
      const q = Object.fromEntries(url.searchParams);
      if (q.client_id !== opts.clientId || !opts.redirectUris.includes(q.redirect_uri!) || q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge || !q.scope?.split(' ').includes('openid')) return json(400, { error: 'invalid_request' });
      state.lastHint = q.kc_idp_hint ?? null;
      const code = randomBytes(24).toString('base64url');
      codes.set(code, { redirectUri: q.redirect_uri!, challenge: q.code_challenge, nonce: q.nonce ?? '', person: { ...state.person } });
      const back = new URL(q.redirect_uri!);
      back.searchParams.set('code', code);
      if (q.state) back.searchParams.set('state', q.state);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = new URLSearchParams(Buffer.concat(chunks).toString());
      const expected = `Basic ${Buffer.from(`${encodeURIComponent(opts.clientId)}:${encodeURIComponent(opts.clientSecret)}`).toString('base64')}`;
      if (req.headers.authorization !== expected) return json(401, { error: 'invalid_client' });
      const c = codes.get(body.get('code') ?? '');
      codes.delete(body.get('code') ?? '');
      if (!c || c.redirectUri !== body.get('redirect_uri') || createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url') !== c.challenge) return json(400, { error: 'invalid_grant' });
      const f = state.fault, now = Math.floor(Date.now() / 1000);
      const { sub, ...claims } = c.person;
      const idToken = await new SignJWT({ ...claims, nonce: f === 'nonce' ? 'another' : c.nonce }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(sub)
        .setIssuer(f === 'issuer' ? 'https://elsewhere.example.com' : issuer).setAudience(f === 'audience' ? 'another-client' : opts.clientId).setIssuedAt(f === 'expired' ? now - 7200 : now).setExpirationTime(f === 'expired' ? now - 3600 : now + 300)
        .sign(f === 'key' ? other.privateKey : privateKey);
      return json(200, { token_type: 'Bearer', access_token: randomBytes(16).toString('hex'), expires_in: 300, id_token: idToken });
    }
    json(404, { error: 'not_found' });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  /** A back-channel logout token. `more` replaces claims; undefined leaves one out. */
  const logoutToken = (more: Record<string, unknown> = {}, wrongKey = false) => {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: issuer, aud: opts.clientId, iat: now, exp: now + 120, jti: randomBytes(9).toString('hex'), events: { 'http://schemas.openid.net/event/backchannel-logout': {} }, ...more };
    return new SignJWT(JSON.parse(JSON.stringify(claims))).setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: 'logout+jwt' }).sign(wrongKey ? other.privateKey : privateKey);
  };
  return { issuer, state, logoutToken, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
