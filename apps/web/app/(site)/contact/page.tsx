import { KeyRound, LifeBuoy, Mail, MapPin, Phone } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { JsonLd, PageHero } from '@/components/site/parts';
import { websiteConfig } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';
import { ContactForm } from './contact-form';

const SEO = {
  key: 'contact' as const,
  title: 'Contact SampCrew: Book a Demo of Our HR Software',
  description: 'Contact the SampCrew team for a demo of our HR management software, plans and pricing, or partnership. We set up your company and send your administrator their sign-in.',
  keywords: ['HR software demo', 'contact SampCrew', 'HRMS pricing', 'book HR software demo'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default async function ContactPage() {
  const { contact } = await websiteConfig();
  return (
    <>
      <JsonLd data={webPageLd({ path: '/contact', name: SEO.title, description: SEO.description, type: 'ContactPage' })} />
      <PageHero crumbs={[{ name: 'Contact Us', path: '/contact' }]} eyebrow="Contact us" title={<>Let’s set up <span className="sx-grad">your workspace.</span></>} lead="Tell us about your company. The SampCrew team will show you the product, agree your plan, register your company and send your primary administrator their sign-in." />
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }} aria-label="Contact form">
        <div className="sx-wrap sx-split" style={{ alignItems: 'start' }}>
          <div>
            <h2 className="sx-h3">What happens next</h2>
            <ol style={{ margin: '1rem 0 0', paddingLeft: '1.2rem', color: 'var(--muted-dark)', display: 'grid', gap: '0.5rem' }}>
              <li>We reply to your email to understand your needs.</li>
              <li>We walk you through the real product.</li>
              <li>We register your company and set your plan in the Console.</li>
              <li>Your administrator signs in at the one SampCrew sign-in page.</li>
            </ol>
            <div className="sx-contact-info">
              {contact.email && <a href={`mailto:${contact.email}`}><Mail aria-hidden /><span><b>Email</b><br />{contact.email}</span></a>}
              {contact.phone && <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}><Phone aria-hidden /><span><b>Phone</b><br />{contact.phone}</span></a>}
              {contact.address && <div><MapPin aria-hidden /><span><b>Office</b><br />{contact.address}</span></div>}
              <Link href="/help-and-support"><LifeBuoy aria-hidden /><span><b>Already a customer?</b><br />Open Help &amp; Support</span></Link>
              <Link href="/login"><KeyRound aria-hidden /><span><b>Sign in</b><br />One sign-in for every workspace</span></Link>
            </div>
          </div>
          <ContactForm />
        </div>
      </section>
    </>
  );
}
