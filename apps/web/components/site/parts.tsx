import {
  ArrowRight, BarChart3, Briefcase, Building2, CalendarDays, CircleCheck, Clock, FileText, GraduationCap, Heart, KeyRound, Layers, Lock, MapPin,
  MessageSquare, ShieldCheck, SlidersHorizontal, Smartphone, Target, ToggleRight, User, Users, Wallet, Zap, type LucideIcon,
} from 'lucide-react';
import { headers } from 'next/headers';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { SHOTS, type ShotKey } from '@/lib/site/content';
import { altFor, breadcrumbLd } from '@/lib/site/seo';

const ICONS: Record<string, LucideIcon> = {
  users: Users, clock: Clock, calendar: CalendarDays, briefcase: Briefcase, wallet: Wallet, target: Target, graduation: GraduationCap, check: CircleCheck,
  heart: Heart, chart: BarChart3, file: FileText, user: User, message: MessageSquare, zap: Zap, layers: Layers, key: KeyRound, toggle: ToggleRight,
  building: Building2, pin: MapPin, phone: Smartphone, shield: ShieldCheck, sliders: SlidersHorizontal, lock: Lock,
};

export function Icon({ name, className }: { name: string; className?: string }) {
  const I = ICONS[name] ?? CircleCheck;
  return <I className={className} aria-hidden />;
}

/** Structured data as JSON-LD, with the page's CSP nonce. "<" is escaped so no text can close the script. */
export async function JsonLd({ data }: { data: object | object[] }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: json }} />;
}

/** The SampCrew mark: three people (rose, pink, violet) gathering around a white core, slowly turning. */
export function LogoMark({ size = 64, className, still, uid = 'm' }: { size?: number; className?: string; still?: boolean; uid?: string }) {
  return (
    <svg className={`sx-mark ${className ?? ''}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`sxa-${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FB7185" /><stop offset="1" stopColor="#F472B6" /></linearGradient>
        <linearGradient id={`sxb-${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F472B6" /><stop offset="1" stopColor="#8B5CF6" /></linearGradient>
        <linearGradient id={`sxc-${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8B5CF6" /><stop offset="1" stopColor="#FB7185" /></linearGradient>
      </defs>
      <g className={still ? undefined : 'spin'}>
        <circle className="c" cx="32" cy="21" r="15" fill={`url(#sxa-${uid})`} opacity=".85" />
        <circle className="c" cx="21" cy="41" r="15" fill={`url(#sxb-${uid})`} opacity=".85" />
        <circle className="c" cx="43" cy="41" r="15" fill={`url(#sxc-${uid})`} opacity=".85" />
      </g>
      <circle className={still ? undefined : 'core'} cx="32" cy="34" r="4.5" fill="#fff" />
    </svg>
  );
}

/** A real screenshot in the right sizes (WebP, 960 and 1440 wide), with its width and height so nothing shifts. */
export async function ShotImg({ k, priority, sizes = '(max-width: 1100px) 100vw, 1080px', dataOn, className }: { k: ShotKey; priority?: boolean; sizes?: string; dataOn?: boolean; className?: string }) {
  const s = SHOTS[k];
  const phone = k === 'phoneHome';
  const alt = await altFor(k);
  const srcSet = phone ? `${s.src}-390.webp 390w, ${s.src}-780.webp 780w` : `${s.src}-960.webp 960w, ${s.src}-1440.webp 1440w`;
  return (
    <img
      src={phone ? `${s.src}-780.webp` : `${s.src}-1440.webp`}
      srcSet={srcSet}
      sizes={phone ? '210px' : sizes}
      width={s.width}
      height={s.height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      className={className}
      data-on={dataOn === undefined ? undefined : String(dataOn)}
    />
  );
}

export function BrowserBar({ url = 'sampcrew' }: { url?: string }) {
  return (
    <div className="sx-browser-bar" aria-hidden>
      <span className="sx-dots"><i /><i /><i /></span>
      <span className="sx-url"><Lock />{url}</span>
      <span style={{ width: 42 }} />
    </div>
  );
}

/** A screenshot in a browser window. */
export async function Browser({ k, url, priority, caption }: { k: ShotKey; url?: string; priority?: boolean; caption?: boolean }) {
  return (
    <figure className="sx-browser" style={{ margin: 0 }}>
      <BrowserBar url={url} />
      <div className="sx-shot"><ShotImg k={k} priority={priority} sizes="(max-width: 960px) 100vw, 620px" /></div>
      {caption && <figcaption className="sr-only">{SHOTS[k].caption}</figcaption>}
    </figure>
  );
}

export function Reveal({ children, as: Tag = 'div', kind, i, className, style, id }: { children: ReactNode; as?: 'div' | 'li' | 'section' | 'article' | 'figure'; kind?: 'up' | 'scale' | 'left' | 'right'; i?: number; className?: string; style?: CSSProperties; id?: string }) {
  return <Tag data-rv={kind ?? 'up'} className={className} id={id} style={{ ...style, ...(i ? ({ '--rv-i': i } as CSSProperties) : {}) }}>{children}</Tag>;
}

/** The top of an inner page: breadcrumb (with BreadcrumbList data), eyebrow, the page's one h1 and its lead. */
export async function PageHero({ crumbs, eyebrow, title, lead, children }: { crumbs: { name: string; path: string }[]; eyebrow: string; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  const all = [{ name: 'Home', path: '/' }, ...crumbs];
  return (
    <header className="sx-phero">
      <JsonLd data={breadcrumbLd(all)} />
      <div className="sx-hero-bg" aria-hidden><div className="sx-grid-bg" /><span className="sx-orb sx-orb-1" /><span className="sx-orb sx-orb-2" /></div>
      <div className="sx-wrap">
        <nav aria-label="Breadcrumb">
          <ol className="sx-crumbs">
            {all.map((c, i) => (
              <li key={c.path}>{i === all.length - 1 ? <span aria-current="page">{c.name}</span> : <Link href={c.path}>{c.name}</Link>}</li>
            ))}
          </ol>
        </nav>
        <p className="sx-eyebrow sx-fade-up" style={{ '--d': '0.05s' } as CSSProperties}>{eyebrow}</p>
        <h1 className="sx-h1 sx-fade-up" style={{ marginTop: '1rem', fontSize: 'clamp(2.3rem, 5.4vw, 4.4rem)', '--d': '0.12s' } as CSSProperties}>{title}</h1>
        {lead && <p className="sx-lead sx-fade-up" style={{ '--d': '0.24s' } as CSSProperties}>{lead}</p>}
        {children}
      </div>
    </header>
  );
}

export function Cta({ title = 'Bring every workspace together', lead = 'Tell us about your company. The SampCrew team sets up your workspace and sends your primary administrator their sign-in.' }: { title?: ReactNode; lead?: ReactNode }) {
  return (
    <section className="sx-section" aria-labelledby="cta-title" style={{ paddingTop: 0 }}>
      <div className="sx-wrap">
        <Reveal kind="scale" className="sx-cta">
          <LogoMark size={260} className="sx-cta-mark" uid="cta" />
          <h2 id="cta-title" className="sx-h2">{title}</h2>
          <p className="sx-lead">{lead}</p>
          <div className="sx-actions">
            <Link href="/contact" className="sx-btn sx-btn-primary">Get started <ArrowRight aria-hidden /></Link>
            <Link href="/login" className="sx-btn sx-btn-ghost">Sign in to your workspace</Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function Check() {
  return <CircleCheck aria-hidden />;
}
