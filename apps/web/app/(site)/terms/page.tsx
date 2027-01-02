import type { Metadata } from 'next';
import Link from 'next/link';
import { JsonLd, PageHero } from '@/components/site/parts';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = { key: 'terms' as const, title: 'Terms and Conditions', description: 'Terms for using the public SampCrew website. Use of SampCrew workspaces is covered by the agreement between SAMPLEDGE and each client company.' };

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default function TermsPage() {
  return (
    <>
      <JsonLd data={webPageLd({ path: '/terms', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Terms and Conditions', path: '/terms' }]} eyebrow="Legal" title="Terms and Conditions" lead="Last updated 2 January 2027." />
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }}>
        <article className="sx-wrap sx-prose">
          <p>These terms apply to the public SampCrew website operated by SAMPLEDGE. Use of SampCrew workspaces by a client company and its people is governed by the agreement between SAMPLEDGE and that company.</p>
          <h2>Using the website</h2>
          <p>You may browse the website and contact us for information about SampCrew. Do not attempt to disrupt the website, access areas you are not authorised to use, or send unlawful or misleading content through our forms.</p>
          <h2>Signing in</h2>
          <p>The sign-in page is for people whose company has given them a SampCrew account. Keep your password private, and tell your administrator if you think someone else has used your account. The Console is for authorised SampCrew staff only.</p>
          <h2>Content</h2>
          <p>Screenshots on this website come from a demo workspace with fictional people and companies. Feature availability depends on the plan agreed with each client company; the website says where a feature depends on a plan or is planned.</p>
          <h2>Intellectual property</h2>
          <p>SampCrew, the SampCrew logo and the website content belong to SAMPLEDGE. You may not copy or reuse them without permission, except for normal browsing and sharing links.</p>
          <h2>No warranties on website content</h2>
          <p>We work to keep the website accurate, but its content is general information and not a contract. The agreement with your company sets out what is provided.</p>
          <h2>Contact</h2>
          <p>Questions about these terms can be sent through the <Link href="/contact">contact page</Link>.</p>
        </article>
      </section>
    </>
  );
}
