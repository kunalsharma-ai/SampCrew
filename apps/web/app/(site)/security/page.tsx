import { BadgeCheck, Fingerprint, KeyRound, Lock, ScrollText, Server, ShieldCheck, Timer, UserX } from 'lucide-react';
import type { Metadata } from 'next';
import { Cta, JsonLd, PageHero, Reveal } from '@/components/site/parts';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'security' as const,
  title: 'HR Data Security: Access Control & Audit Trail',
  description: 'How SampCrew protects HR data: company isolation, role-based access checked on the server, optional two-step sign-in and SSO, lockout, session expiry and a tamper-evident audit trail.',
  keywords: ['HR data security', 'secure HR software', 'HR software access control', 'audit trail HR', 'two-factor authentication HR software'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

const ITEMS = [
  { icon: Server, title: 'Company isolation', text: 'Each client company’s data is kept apart, and every query is scoped to the company of the person asking.' },
  { icon: ShieldCheck, title: 'Access checked on the server', text: 'Levels, permissions, feature switches and page access are enforced by the API on every request, not only hidden in the screen.' },
  { icon: Fingerprint, title: 'Two-step sign-in and SSO', text: 'Optional authenticator codes at every level, plus single sign-on (OpenID Connect, SAML) and SCIM provisioning on Enterprise.' },
  { icon: UserX, title: 'Lockout and rate limits', text: 'Repeated failed sign-ins lock the account for a while, and public endpoints are rate limited.' },
  { icon: Timer, title: 'Sessions that end', text: 'Sessions expire, refresh tokens rotate, and reusing an old one ends the whole session.' },
  { icon: KeyRound, title: 'Step-up for sensitive actions', text: 'Payroll and billing ask for a second check before sensitive actions.' },
  { icon: Lock, title: 'Password-protected deletes', text: 'Deleting a record asks for your password and permission from the level above, and deletes can be restored from the recycle bin.' },
  { icon: ScrollText, title: 'Tamper-evident audit trail', text: 'Sign-ins, changes, exports and deletes are recorded in a hash-chained log that shows any edit.' },
  { icon: BadgeCheck, title: 'Private by default', text: 'Workspaces, files and exports are sent with “noindex” and are never listed in search engines. Files are served only to people allowed to see them.' },
];

export default function SecurityPage() {
  return (
    <>
      <JsonLd data={webPageLd({ path: '/security', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Security', path: '/security' }]} eyebrow="Security" title={<>People data deserves <span className="sx-grad">serious protection.</span></>} lead="Security in SampCrew is part of how every request is handled, from sign-in to audit trail." />
      <section className="sx-section" aria-label="Security measures" style={{ paddingTop: 0 }}>
        <div className="sx-wrap">
          <div className="sx-sec-grid" style={{ marginTop: 0 }}>
            {ITEMS.map((it, i) => <Reveal key={it.title} className="sx-sec" i={i % 3}><it.icon aria-hidden /><h2 className="sx-h3" style={{ fontSize: '1.05rem', marginTop: '0.9rem' }}>{it.title}</h2><p>{it.text}</p></Reveal>)}
          </div>
          <Reveal className="sx-note" style={{ marginTop: '2.5rem' }}>SampCrew is built with security controls aligned to common standards. It does not currently hold a SOC 2 or ISO 27001 certification; ask us for our security overview.</Reveal>
        </div>
      </section>
      <Cta title="Questions about security?" lead="Send us your security questionnaire or ask for a walkthrough of access control and the audit trail." />
    </>
  );
}
