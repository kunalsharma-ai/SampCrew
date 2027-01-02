import { Lock, Mail, MapPin, Phone } from 'lucide-react';
import type { Viewport } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { RevealRoot, SiteHeader } from '@/components/site/client';
import { JsonLd } from '@/components/site/parts';
import { websiteConfig } from '@/lib/site/config';
import { BRAND, NAV, RESOURCE_LINKS, SITE_FEATURES } from '@/lib/site/content';
import { organizationLd, softwareLd, websiteLd } from '@/lib/site/seo';
import './site.css';

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#070b1a', colorScheme: 'dark' };

const SOCIAL: { key: 'linkedin' | 'x' | 'youtube' | 'instagram' | 'facebook'; label: string; path: string }[] = [
  { key: 'linkedin', label: 'LinkedIn', path: 'M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.7h.05c.53-1 1.83-2.05 3.77-2.05C20.6 8.65 21 11.2 21 14.5V21h-4v-5.8c0-1.4-.03-3.2-1.95-3.2-1.95 0-2.25 1.52-2.25 3.1V21H9z' },
  { key: 'x', label: 'X', path: 'M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78zm-1.08 16.2h1.7L7.4 4.7H5.58z' },
  { key: 'youtube', label: 'YouTube', path: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.75 15.02V8.98L15.5 12z' },
  { key: 'instagram', label: 'Instagram', path: 'M12 2.2c3.2 0 3.58 0 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s0 3.58-.07 4.85c-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.65.07-4.85.07s-3.58 0-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92C2.17 15.58 2.16 15.2 2.16 12s0-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zm5.2-9.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z' },
  { key: 'facebook', label: 'Facebook', path: 'M14 8.5V6.6c0-.85.2-1.3 1.55-1.3H17.5V2.1A26 26 0 0 0 14.7 2C11.9 2 10 3.7 10 6.8v1.7H7v3.6h3V22h4v-9.9h3.1l.45-3.6z' },
];

/**
 * The public SampCrew website: header, footer, structured data for the organisation, the website and the software,
 * and (only when the SampCrew team set an ID in the Console) Google Analytics 4 or Tag Manager, loaded with the page's
 * nonce. Pages under this layout are public and indexable; the workspaces are not (the middleware marks them noindex).
 */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const cfg = await websiteConfig();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const { ga4Id, gtmId } = cfg.analytics;
  const year = new Date().getFullYear();
  const logo = <img src="/brand/sampcrew-logo-dark-static.svg" alt="SampCrew" width={243} height={64} />;
  return (
    <div className="sx" data-motion-keep>
      <a href="#main" className="sx-skip">Skip to content</a>
      <div className="sx-progress" aria-hidden />
      <JsonLd data={[organizationLd(cfg.contact), websiteLd(), softwareLd()]} />
      {gtmId && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(gtmId)});` }} />}
      {ga4Id && !gtmId && (
        <>
          <script nonce={nonce} async src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`} />
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(ga4Id)},{anonymize_ip:true});` }} />
        </>
      )}
      <SiteHeader nav={NAV} resources={RESOURCE_LINKS} logo={logo} />
      <main id="main">{children}</main>
      <footer className="sx-footer" aria-labelledby="footer-title">
        <h2 id="footer-title" className="sr-only">SampCrew website footer</h2>
        <div className="sx-wrap">
          <div className="sx-foot-grid">
            <div className="sx-foot-brand">
              <Link href="/" aria-label="SampCrew home" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                <img src="/brand/sampcrew-logo-dark-static.svg" alt="SampCrew" width={200} height={53} style={{ height: 44, width: 'auto' }} loading="lazy" />
              </Link>
              <p>{BRAND.name} by {BRAND.company}. {BRAND.tagline} One cloud HR platform for your entire workforce, with one sign-in for every workspace.</p>
              <div className="sx-foot-login">
                <Link href="/login" className="sx-btn sx-btn-primary sx-btn-sm" data-testid="footer-login">Sign in to your workspace</Link>
                <Link href="/contact" className="sx-btn sx-btn-ghost sx-btn-sm">Talk to us</Link>
              </div>
              {SOCIAL.some((s) => cfg.contact[s.key]) && (
                <div className="sx-social">
                  {SOCIAL.filter((s) => cfg.contact[s.key]).map((s) => (
                    <a key={s.key} href={cfg.contact[s.key]} target="_blank" rel="noopener noreferrer me" aria-label={`SampCrew on ${s.label}`}>
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={s.path} /></svg>
                    </a>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h2>Product</h2>
              <ul>
                <li><Link href="/platform">Platform</Link></li>
                <li><Link href="/features">All features</Link></li>
                <li><Link href="/ecosystem">Workspaces</Link></li>
                <li><Link href="/solutions">Solutions</Link></li>
                <li><Link href="/pricing">Pricing</Link></li>
                <li><Link href="/why-sampcrew">Why SampCrew</Link></li>
                <li><Link href="/security">Security</Link></li>
              </ul>
            </div>
            <div>
              <h2>Features</h2>
              <ul>
                {SITE_FEATURES.slice(0, 7).map((f) => <li key={f.slug}><Link href={`/features/${f.slug}`}>{f.name}</Link></li>)}
              </ul>
            </div>
            <div>
              <h2>Resources</h2>
              <ul>
                {RESOURCE_LINKS.map((r) => <li key={r.href}><Link href={r.href}>{r.label}</Link></li>)}
              </ul>
            </div>
            <div>
              <h2>Company</h2>
              <ul>
                <li><Link href="/about">About Us</Link></li>
                <li><Link href="/contact">Contact Us</Link></li>
                <li><Link href="/privacy-policy">Privacy Policy</Link></li>
                <li><Link href="/terms">Terms and Conditions</Link></li>
              </ul>
              {(cfg.contact.email || cfg.contact.phone || cfg.contact.address) && (
                <ul style={{ marginTop: '1.25rem' }}>
                  {cfg.contact.email && <li><a href={`mailto:${cfg.contact.email}`} style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}><Mail size={14} aria-hidden />{cfg.contact.email}</a></li>}
                  {cfg.contact.phone && <li><a href={`tel:${cfg.contact.phone.replace(/[^+\d]/g, '')}`} style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}><Phone size={14} aria-hidden />{cfg.contact.phone}</a></li>}
                  {cfg.contact.address && <li style={{ display: 'flex', gap: '0.4rem', color: '#c5c9e6', fontSize: '0.92rem' }}><MapPin size={14} aria-hidden style={{ marginTop: 4, flexShrink: 0 }} />{cfg.contact.address}</li>}
                </ul>
              )}
            </div>
          </div>
          <div className="sx-foot-bottom">
            <span>© {year} {BRAND.company}. {BRAND.name} and the SampCrew logo are trademarks of {BRAND.company}.</span>
            <span style={{ display: 'inline-flex', gap: '1.25rem', flexWrap: 'wrap' }}>
              <Link href="/sitemap.xml" prefetch={false}>Sitemap</Link>
              {cfg.consoleUrl && (
                <a href={`${cfg.consoleUrl.replace(/\/+$/, '')}/login`} rel="nofollow noopener" className="sx-staff" data-testid="footer-console">
                  <Lock aria-hidden />SampCrew team sign-in (restricted)
                </a>
              )}
            </span>
          </div>
        </div>
      </footer>
      <RevealRoot />
    </div>
  );
}
