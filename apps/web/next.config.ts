import { join } from 'node:path';
import type { NextConfig } from 'next';

// Container images build with NEXT_OUTPUT=standalone: a self-contained server with only the files it needs.
const standalone = process.env.NEXT_OUTPUT === 'standalone';

// The Content Security Policy is set per request in middleware.ts, because it carries a fresh script nonce.

const config: NextConfig = {
  transpilePackages: ['@crew/ui'],
  poweredByHeader: false,
  ...(standalone ? { output: 'standalone' as const, outputFileTracingRoot: join(__dirname, '../..') } : {}),
  reactStrictMode: true,
  // Uploads go through server actions: employee documents up to 10 MB, CVs up to 5 MB and data import files up to
  // 20 MB, plus form overhead. Learning videos and audio (up to 50 MB) go through the /learning-upload route, so
  // requests passing the middleware may be that large. The API enforces the real per-file limits.
  experimental: { serverActions: { bodySizeLimit: '21mb' }, middlewareClientMaxBodySize: '52mb' },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // SAMEORIGIN (not DENY) so the portal can preview its own PDFs inline; other sites still cannot frame it.
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // Permissions-Policy is set per request in middleware.ts: camera, microphone and screen sharing only for Sam
          // Connect shown inside the portal (its calls), geolocation for punch-in location checks.
        ],
      },
    ];
  },
};

export default config;
