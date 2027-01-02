'use client';
import { ChevronDown, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

type NavItem = { label: string; href: string };

/** The website's header: glass once the page scrolls, a Resources menu, and a full-screen menu on phones and tablets. */
export function SiteHeader({ nav, resources, logo }: { nav: readonly NavItem[]; resources: readonly NavItem[]; logo: ReactNode }) {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [dd, setDd] = useState(false);
  const ddRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => { setOpen(false); setDd(false); }, [path]);
  useEffect(() => {
    document.documentElement.style.overflow = open ? 'hidden' : '';
    return () => { document.documentElement.style.overflow = ''; };
  }, [open]);
  useEffect(() => {
    if (!dd) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ddRef.current?.contains(e.target as Node)) setDd(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', close); };
  }, [dd]);
  const current = (href: string) => (path === href || path.startsWith(`${href}/`) ? 'page' : undefined);
  return (
    <>
      <header className="sx-header" data-scrolled={scrolled || open} data-testid="site-header">
        <div className="sx-wrap sx-header-in">
          <Link href="/" className="sx-brand" aria-label="SampCrew home">{logo}</Link>
          <nav className="sx-nav" aria-label="Main">
            {nav.filter((n) => n.href !== '/resources').map((n) => <Link key={n.href} href={n.href} aria-current={current(n.href)}>{n.label}</Link>)}
            <div className="sx-dd" data-open={dd} ref={ddRef}>
              <button type="button" aria-expanded={dd} aria-haspopup="true" onClick={() => setDd((v) => !v)}>Resources <ChevronDown aria-hidden /></button>
              <div className="sx-dd-menu" role="menu">
                {resources.map((r) => <Link key={r.href} href={r.href} role="menuitem">{r.label}</Link>)}
              </div>
            </div>
            <Link href="/about" aria-current={current('/about')}>About</Link>
            <Link href="/contact" aria-current={current('/contact')}>Contact</Link>
          </nav>
          <div className="sx-head-cta">
            <Link href="/login" className="sx-btn sx-btn-ghost sx-btn-sm" data-testid="site-login">Sign in</Link>
            <Link href="/contact" className="sx-btn sx-btn-primary sx-btn-sm">Get started</Link>
          </div>
          <button type="button" className="sx-burger" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="sx-mobile" onClick={() => setOpen((v) => !v)} data-testid="site-menu">
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </header>
      <div id="sx-mobile" className="sx-mobile" data-open={open} aria-hidden={!open} inert={!open}>
        <nav aria-label="Mobile">
          <Link href="/">Home</Link>
          {nav.map((n) => <Link key={n.href} href={n.href}>{n.label}</Link>)}
          <Link href="/about">About Us</Link>
          <Link href="/contact">Contact Us</Link>
        </nav>
        <h2>Resources</h2>
        <nav aria-label="Resources">
          {resources.map((r) => <Link key={r.href} href={r.href}>{r.label}</Link>)}
        </nav>
        <div className="sx-mobile-cta">
          <Link href="/login" className="sx-btn sx-btn-ghost">Sign in</Link>
          <Link href="/contact" className="sx-btn sx-btn-primary">Get started</Link>
        </div>
      </div>
    </>
  );
}

/**
 * Scroll reveals. Content is in the page for everyone (crawlers, no JavaScript); only what is still below the fold when
 * the page opens waits, and fades in as it scrolls into view. Nothing waits with reduced motion.
 */
export function RevealRoot() {
  const path = usePathname();
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.sx [data-rv]:not(.rv-in)'));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.classList.add('rv-in');
        el.classList.remove('rv-wait');
        io.unobserve(el);
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    const h = window.innerHeight;
    for (const el of els) {
      if (el.getBoundingClientRect().top > h * 0.92) {
        el.classList.add('rv-wait');
        io.observe(el);
      }
    }
    return () => io.disconnect();
  }, [path]);
  return null;
}

/** Counts up to a real number once it scrolls into view (used only for true facts about the product). */
export function Counter({ to, suffix = '' }: { to: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(to);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setN(0);
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / 1200);
        setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [to]);
  return <span ref={ref}>{n}{suffix}</span>;
}

/**
 * The dashboard showcase: real SampCrew screens in one browser window, switched by tabs. It moves on by itself every
 * few seconds until someone picks a tab, pauses while hovered, and never moves with reduced motion.
 */
export function Showcase({ tabs, images }: { tabs: { label: string; line: string; url: string }[]; images: ReactNode[] }) {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => { setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches); }, []);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!auto || paused || still || !visible) return;
    const t = window.setTimeout(() => setI((v) => (v + 1) % tabs.length), 6000);
    return () => window.clearTimeout(t);
  }, [i, auto, paused, still, visible, tabs.length]);
  const pick = (n: number) => { setAuto(false); setI(n); };
  return (
    <div className="sx-show" ref={rootRef} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} data-testid="showcase">
      <div className="sx-show-tabs" role="tablist" aria-label="SampCrew dashboards" data-paused={paused || !visible}>
        {tabs.map((t, n) => (
          <button
            key={t.label} type="button" role="tab" id={`sx-tab-${n}`} aria-selected={n === i} aria-controls="sx-show-panel"
            tabIndex={n === i ? 0 : -1}
            onClick={() => pick(n)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                const next = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
                pick(next);
                document.getElementById(`sx-tab-${next}`)?.focus();
              }
            }}
          >
            {t.label}
            {n === i && auto && !still && <span className="sx-prog" key={`${i}-${paused}`} style={{ animationPlayState: paused || !visible ? 'paused' : 'running' }} />}
          </button>
        ))}
      </div>
      <div className="sx-show-frame" id="sx-show-panel" role="tabpanel" aria-labelledby={`sx-tab-${i}`}>
        <div className="sx-stage-glow" aria-hidden />
        <div className="sx-browser">
          <div className="sx-browser-bar" aria-hidden>
            <span className="sx-dots"><i /><i /><i /></span>
            <span className="sx-url">{tabs[i]!.url}</span>
            <span style={{ width: 42 }} />
          </div>
          <div className="sx-shot">
            {images.map((img, n) => <div key={n} data-on={n === i} className="sx-show-img" aria-hidden={n !== i}>{img}</div>)}
          </div>
        </div>
        <p className="sx-show-cap" aria-live="polite"><b>{tabs[i]!.label}.</b> {tabs[i]!.line}</p>
      </div>
    </div>
  );
}

type Level = { key: string; name: string; audience: string; summary: string; powers: readonly string[]; restricted?: boolean };

/**
 * The ecosystem: the logo's three circles are the three client workspaces (Super, HR, Employee) meeting at one core,
 * the single sign-in. The Console is the dashed ring outside, a separate restricted portal. Pick a part to read about it.
 */
export function Ecosystem({ levels, icons }: { levels: readonly Level[]; icons: Record<string, ReactNode> }) {
  const [on, setOn] = useState('super');
  const level = levels.find((l) => l.key === on) ?? levels[1]!;
  const circles = [
    { key: 'super', cx: 300, cy: 225, fill: 'url(#eco-a)', label: 'Super', sub: 'Workspace' },
    { key: 'hr', cx: 228, cy: 350, fill: 'url(#eco-b)', label: 'HR', sub: 'Workspace' },
    { key: 'employee', cx: 372, cy: 350, fill: 'url(#eco-c)', label: 'Employee', sub: 'Workspace' },
  ];
  const labelPos: Record<string, [number, number]> = { super: [300, 178], hr: [186, 392], employee: [414, 392] };
  return (
    <div className="sx-eco" data-testid="ecosystem">
      <div className="sx-eco-map">
        <svg viewBox="0 0 600 600" role="group" aria-label="SampCrew ecosystem: Console Admin around three client workspaces that share one sign-in">
          <defs>
            <linearGradient id="eco-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FB7185" /><stop offset="1" stopColor="#F472B6" /></linearGradient>
            <linearGradient id="eco-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F472B6" /><stop offset="1" stopColor="#8B5CF6" /></linearGradient>
            <linearGradient id="eco-c" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8B5CF6" /><stop offset="1" stopColor="#FB7185" /></linearGradient>
            <radialGradient id="eco-glow"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
          </defs>
          <g className="sx-eco-btn" role="button" tabIndex={0} aria-pressed={on === 'console'} aria-label="Console Admin" data-on={on === 'console'} onClick={() => setOn('console')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOn('console'); } }}>
            <circle cx="300" cy="300" r="282" fill="transparent" stroke="transparent" strokeWidth="26" />
            <circle className="sx-eco-ring" cx="300" cy="300" r="282" style={on === 'console' ? { stroke: '#F472B6', strokeWidth: 2.5 } : undefined} />
            <g transform="translate(300 30)">
              <rect x="-96" y="-17" width="192" height="34" rx="17" fill="#0c1230" stroke={on === 'console' ? '#F472B6' : 'rgba(255,255,255,.22)'} />
              <text textAnchor="middle" y="5" fontSize="14">Console Admin · separate</text>
            </g>
          </g>
          {circles.map((c) => (
            <g key={c.key} className="sx-eco-btn" role="button" tabIndex={0} aria-pressed={on === c.key} aria-label={`${c.label} ${c.sub}`} data-on={on === c.key} onClick={() => setOn(c.key)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOn(c.key); } }}>
              <circle className="area" cx={c.cx} cy={c.cy} r="128" fill={c.fill} opacity={on === c.key ? 1 : 0.72} style={{ mixBlendMode: 'screen' }} />
              <text x={labelPos[c.key]![0]} y={labelPos[c.key]![1]} textAnchor="middle" fontSize="22">{c.label}</text>
              <text x={labelPos[c.key]![0]} y={labelPos[c.key]![1] + 22} textAnchor="middle" fontSize="13" opacity=".85" style={{ fontWeight: 500 }}>{c.sub}</text>
            </g>
          ))}
          <circle cx="300" cy="308" r="58" fill="url(#eco-glow)" opacity=".35" />
          <circle className="sx-eco-core" cx="300" cy="308" r="30" fill="#fff" />
          <text x="300" y="304" textAnchor="middle" fontSize="11" fill="#2a1f5a" style={{ fontWeight: 700, fontFamily: 'Inter, sans-serif' }}>ONE</text>
          <text x="300" y="318" textAnchor="middle" fontSize="11" fill="#2a1f5a" style={{ fontWeight: 700, fontFamily: 'Inter, sans-serif' }}>SIGN-IN</text>
        </svg>
      </div>
      <div className="sx-eco-panel">
        <div className="sx-eco-tabs" role="tablist" aria-label="Workspace levels">
          {levels.map((l) => <button key={l.key} type="button" role="tab" aria-selected={on === l.key} onClick={() => setOn(l.key)}>{l.name}</button>)}
        </div>
        <div className="sx-eco-body" key={level.key} role="tabpanel">
          {level.restricted ? <span className="sx-badge sx-badge-lock">{icons.lock}Separate, restricted address</span> : <span className="sx-badge">{icons.key}Signs in at the one sign-in page</span>}
          <h3>{level.name}</h3>
          <p><strong style={{ color: '#fff', fontWeight: 600 }}>{level.audience}.</strong> {level.summary}</p>
          <ul>{level.powers.map((p) => <li key={p}>{icons.check}{p}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
