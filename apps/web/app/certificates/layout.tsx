import type { Metadata } from 'next';

// A certificate check is for whoever holds the certificate: keep it out of search engines.
export const metadata: Metadata = { title: 'Certificate check', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function CertificateLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-gradient-to-b from-accent/10 via-bg to-bg">
      <main className="mx-auto max-w-2xl px-4 py-10 sm:py-16">{children}</main>
      <footer className="mx-auto max-w-2xl px-4 pb-10 text-center text-xs text-fg-subtle">Checked with SampCrew by SAMPLEDGE. Only what the certificate itself shows is listed here.</footer>
    </div>
  );
}
