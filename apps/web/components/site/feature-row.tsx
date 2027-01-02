import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { type SiteFeature } from '@/lib/site/content';
import { includedIn, websitePlans } from '@/lib/site/plans';
import { siteUrl } from '@/lib/site/config';
import { BrowserBar, Check, Icon, Reveal, ShotImg } from './parts';

/** Which plans include a feature, as the plans are now, shown as a badge so nothing looks available when it is not. */
export async function PlanBadge({ f }: { f: SiteFeature }) {
  const plans = await websitePlans();
  const a = includedIn(plans, f.featureKeys);
  if (!a) return null;
  return <span className={`sx-badge ${a.names.length === plans!.plans.length ? 'sx-badge-ok' : 'sx-badge-plan'}`}>{a.text}</span>;
}

/** One feature: heading, explanation, key capabilities, a real screenshot and a link to its own page. */
export function FeatureRow({ f, index, headingLevel = 'h2' }: { f: SiteFeature; index: number; headingLevel?: 'h2' | 'h3' }) {
  const H = headingLevel;
  return (
    <article className="sx-row" id={f.slug} aria-labelledby={`${f.slug}-title`}>
      <Reveal kind={index % 2 ? 'right' : 'left'}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span className="sx-ico" data-accent={f.accent}><Icon name={f.icon} /></span>
          <PlanBadge f={f} />
        </div>
        <p className="sx-eyebrow" style={{ marginTop: '1.25rem' }}>{String(index + 1).padStart(2, '0')} · {f.name}</p>
        <H id={`${f.slug}-title`} className="sx-h2" style={{ fontSize: 'clamp(1.7rem, 3.2vw, 2.5rem)' }}>{f.headline}</H>
        <p className="sx-lead">{f.intro}</p>
        <ul className="sx-caps">
          {f.capabilities.map((c) => <li key={c.title}><Check /><div><b>{c.title}</b><span>{c.text}</span></div></li>)}
        </ul>
        {f.note && <p className="sx-note">{f.note}</p>}
        <div className="sx-actions"><Link href={`/features/${f.slug}`} className="sx-btn sx-btn-primary">Explore {f.name} <ArrowRight aria-hidden /></Link></div>
      </Reveal>
      <Reveal kind={index % 2 ? 'left' : 'right'} i={1}>
        <figure className="sx-browser" style={{ margin: 0 }}>
          <BrowserBar url={siteUrl().replace(/^https?:\/\//, '')} />
          <div className="sx-shot"><ShotImg k={f.shot} sizes="(max-width: 960px) 100vw, 620px" /></div>
        </figure>
      </Reveal>
    </article>
  );
}
