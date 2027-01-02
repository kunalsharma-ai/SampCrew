import { levelStylesheet, presetOverlayStylesheet } from '@crew/contracts';
import { MotionBudget } from '@crew/ui';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
// Fonts are served from SampCrew itself (not Google Fonts), so no page view sends visitors' addresses to a third party.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SampCrew Console', template: '%s · SampCrew Console' },
  description: 'SAMPLEDGE internal console for operating SampCrew.',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: '/apple-touch-icon.png',
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// Light or dark, and the neon (default) or classic look, as each SAMPLEDGE admin last chose on this browser.
// Multicolor (the header switch, 1 December 2026) is the bright base with the Multicolor palette and colour wash.
const themeScript = `try{var d=document.documentElement,t=localStorage.getItem('crew-theme'),s=localStorage.getItem('crew-console-style');if(t==='light'||t==='dark')d.dataset.theme=t;if(t==='multicolor'){d.dataset.theme='light';d.dataset.preset='multicolor';d.dataset.backdrop='gradient'}if(s==='classic')d.dataset.style='classic'}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The script nonce for this request (middleware.ts); the Content Security Policy runs no inline script without it.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" data-style="neon" data-backdrop="aurora" data-level="console" suppressHydrationWarning>
      <head>
        {/* The Console's own design system, Command Center: deep navy, graphite, electric blue and cyan. */}
        <style id="crew-level" dangerouslySetInnerHTML={{ __html: levelStylesheet('console') + presetOverlayStylesheet('console', 'multicolor') }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <div className="crew-ambient" aria-hidden />
        {children}
        <MotionBudget />
      </body>
    </html>
  );
}
