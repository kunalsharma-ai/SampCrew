import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Cta, JsonLd, PageHero, Reveal } from '@/components/site/parts';
import { SOLUTIONS } from '@/lib/site/content';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'solutions' as const,
  title: 'HR Software for Growing, Hybrid & Multi-site Teams',
  description: 'How SampCrew fits growing companies, multi-location groups, hybrid and field teams, shift-based operations, staffing firms and HR teams of every size.',
  keywords: ['HR software for small business', 'HR software for multi-location companies', 'hybrid workforce management', 'shift management software', 'HR software for staffing companies'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ ...SEO, image: 'teamStatus' });
}

const LINKS: Record<string, [string, string][]> = {
  growing: [['Employee management', '/features/employee-management'], ['Employee self-service', '/features/employee-self-service']],
  multi: [['Workspaces', '/ecosystem'], ['HR analytics', '/features/hr-analytics-reporting']],
  hybrid: [['Attendance & time tracking', '/features/attendance-time-tracking'], ['Leave & holidays', '/features/leave-holiday-management']],
  shift: [['Attendance & time tracking', '/features/attendance-time-tracking'], ['Workforce planning', '/features/workforce-planning']],
  staffing: [['Recruitment & onboarding', '/features/recruitment-onboarding'], ['Workforce planning', '/features/workforce-planning']],
  'hr-teams': [['Workflow automation', '/features/workflow-automation'], ['Document management', '/features/document-management']],
};

export default function SolutionsPage() {
  return (
    <>
      <JsonLd data={webPageLd({ path: '/solutions', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Solutions', path: '/solutions' }]} eyebrow="Solutions" title={<>Built for the way <span className="sx-grad">your company works.</span></>} lead="SampCrew adapts to your structure with workspaces, feature switches and configurable workflows, not custom code." />
      <section className="sx-section sx-light" aria-label="Solutions" style={{ paddingTop: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap" style={{ display: 'grid', gap: '1.25rem' }}>
          {SOLUTIONS.map((s, i) => (
            <Reveal key={s.key} className="sx-tile" i={i % 2} style={{ padding: 'clamp(1.5rem, 3vw, 2.5rem)' }}>
              <div className="sx-split" style={{ gap: '2rem', alignItems: 'start' }}>
                <div>
                  <p className="sx-eyebrow">{String(i + 1).padStart(2, '0')}</p>
                  <h2 className="sx-h3" style={{ fontSize: 'clamp(1.4rem, 2.4vw, 1.9rem)', marginTop: '0.6rem' }}>{s.title}</h2>
                  <p style={{ fontSize: '1.02rem', marginTop: '0.75rem' }}>{s.text}</p>
                  <p style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', marginTop: '1rem' }}>{(LINKS[s.key] ?? []).map(([l, h]) => <Link key={h} href={h} className="sx-link">{l} <ArrowRight aria-hidden /></Link>)}</p>
                </div>
                <ul className="sx-ticks" style={{ marginTop: 0 }}>{s.points.map((p) => <li key={p}><Check /><div><strong>{p}</strong></div></li>)}</ul>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
      <div className="sx-light"><Cta title="Tell us how your company works" /></div>
    </>
  );
}
