import type { Metadata } from 'next';
import Link from 'next/link';
import { JsonLd, PageHero } from '@/components/site/parts';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = { key: 'privacy' as const, title: 'Privacy Policy', description: 'How SAMPLEDGE handles personal information on the SampCrew website and in enquiries, and how customer data in SampCrew workspaces is protected.' };

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default function PrivacyPage() {
  return (
    <>
      <JsonLd data={webPageLd({ path: '/privacy-policy', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Privacy Policy', path: '/privacy-policy' }]} eyebrow="Legal" title="Privacy Policy" lead="Last updated 2 January 2027." />
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }}>
        <article className="sx-wrap sx-prose">
          <p>This policy explains how SAMPLEDGE (“we”, “us”) handles personal information on the public SampCrew website and when you contact us. Information that client companies keep in their SampCrew workspaces is handled under the agreement with each client company, which controls that data.</p>
          <h2>What we collect on this website</h2>
          <ul>
            <li><strong>Enquiries.</strong> When you use the contact form we receive your name, work email, company, optional phone number, company size, topic and message, the page you sent it from and any campaign tags in the address.</li>
            <li><strong>Technical data.</strong> Our servers record standard request information (such as IP address, browser and time) to keep the service secure and working.</li>
            <li><strong>Analytics.</strong> If analytics are switched on, we use Google Analytics to understand how the website is used. No analytics run on the sign-in page or inside workspaces.</li>
          </ul>
          <h2>How we use it</h2>
          <p>We use enquiry details only to reply to you, arrange demonstrations and discuss SampCrew with your company. We do not sell personal information.</p>
          <h2>How long we keep it</h2>
          <p>We keep enquiries for as long as needed to respond and to follow up on a possible agreement, and delete them when they are no longer needed.</p>
          <h2>Workspace data</h2>
          <p>Inside SampCrew, each client company’s data is isolated, access is controlled by level and permission on the server, and changes are recorded in an audit trail. See <Link href="/security">Security</Link> for details.</p>
          <h2>Your choices</h2>
          <p>You can ask us to access, correct or delete the enquiry information we hold about you by replying to our email or through the <Link href="/contact">contact page</Link>. If you are an employee of a client company, please contact your employer about data in your workspace.</p>
          <h2>Changes</h2>
          <p>We may update this policy. The date at the top shows the latest version.</p>
        </article>
      </section>
    </>
  );
}
