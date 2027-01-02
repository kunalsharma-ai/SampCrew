import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Cta, JsonLd, PageHero, Reveal } from '@/components/site/parts';
import { FAQS } from '@/lib/site/content';
import { faqLd, pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'faq' as const,
  title: 'FAQ: Sign-in, Workspaces, Modules & Security',
  description: 'Answers to common questions about SampCrew HR software: how sign-in works, what each workspace does, modules and plans, the mobile app, payroll, data import and security.',
  keywords: ['HRMS FAQ', 'HR software questions', 'employee portal login help', 'SampCrew questions'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default function FaqPage() {
  return (
    <>
      <JsonLd data={[webPageLd({ path: '/faq', name: SEO.title, description: SEO.description, type: 'FAQPage' }), faqLd(FAQS)]} />
      <PageHero crumbs={[{ name: 'FAQ', path: '/faq' }]} eyebrow="Frequently asked questions" title={<>Answers, <span className="sx-grad">plainly.</span></>} lead="Everything people usually ask us about SampCrew. Cannot find yours? Ask us on the contact page." />
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }} aria-label="Questions and answers">
        <div className="sx-wrap">
          <div className="sx-faq" style={{ marginTop: 0 }}>
            {FAQS.map((f, i) => (
              <Reveal key={f.q} i={i % 3}>
                <details open={i === 0}><summary><h2 style={{ fontSize: '1rem', margin: 0, fontWeight: 600 }}>{f.q}</h2><Plus aria-hidden /></summary><div><p>{f.a}</p></div></details>
              </Reveal>
            ))}
          </div>
          <p className="sx-center" style={{ marginTop: '2rem' }}>More answers in <Link href="/help-and-support" className="sx-link">Help &amp; Support</Link></p>
        </div>
      </section>
      <div className="sx-light"><Cta /></div>
    </>
  );
}
