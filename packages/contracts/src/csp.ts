/**
 * The Content Security Policy for the Web Portal and the Super Admin Console, built per request by their middleware.
 *
 * Scripts run only with this request's nonce. 'strict-dynamic' lets a nonced script load the chunks it needs (Next.js
 * adds the nonce to its own scripts when it sees it in the request's CSP header). No inline event handlers, no
 * `javascript:` URLs, no scripts from any other site. Styles still allow 'unsafe-inline' (React style attributes and
 * the saved theme's stylesheet); CSS cannot run code. Development adds 'unsafe-eval' for hot reload.
 *
 * Learning modules can play audio and video linked from any https site (media cannot run code) and embed the
 * privacy-enhanced YouTube and Vimeo players. Nothing else may be framed.
 */
/** The only outside players a learning module may embed (see embedUrl in learning.ts). */
export const LEARNING_EMBED_ORIGINS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'] as const;

/**
 * Google Analytics 4 / Tag Manager hosts, allowed only on the public website's pages (never in the workspaces), and
 * only used when the SampCrew team sets an ID in the Console. Their scripts load through the nonce ('strict-dynamic').
 */
export const WEBSITE_ANALYTICS_ORIGINS = ['https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com'] as const;

/** `frameSrc`: more addresses the page may show inside it (SampConnect's, from the API); anything not a plain origin is dropped. */
export function contentSecurityPolicy(opts: { nonce: string; dev?: boolean; frameAncestors: "'self'" | "'none'"; frameSrc?: readonly string[]; analytics?: boolean }): string {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(opts.nonce)) throw new Error('CSP nonce must be at least 16 base64 characters');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${opts.nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${opts.analytics ? ` ${WEBSITE_ANALYTICS_ORIGINS.join(' ')}` : ''}`,
    "font-src 'self' data:",
    `connect-src 'self'${opts.analytics ? ` ${WEBSITE_ANALYTICS_ORIGINS.join(' ')}` : ''}`,
    "media-src 'self' blob: https:",
    `frame-src 'self' ${[...LEARNING_EMBED_ORIGINS, ...(opts.frameSrc ?? []).filter((o) => /^https?:\/\/[A-Za-z0-9.:-]+$/.test(o))].join(' ')}`,
    `frame-ancestors ${opts.frameAncestors}`,
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

/** A fresh nonce: 16 random bytes, base64. Works in the Edge runtime (Web Crypto) and in Node. */
export function cspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
