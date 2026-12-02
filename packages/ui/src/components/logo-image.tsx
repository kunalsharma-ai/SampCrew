'use client';
import { useEffect, useState, type CSSProperties } from 'react';
import { cn } from '../cn';

/**
 * The animated SampCrew logo, played when the page opens and then laid to rest on the still artwork (1 December
 * 2026). The animated SVG loops forever on its own, and in the menu it made the browser repaint the glass sidebar 60
 * times a second on every page, for as long as SampCrew stayed open: most of the processor time an idle page used.
 * After `restMs` the still logo fades in over the moving one (no jump), and the moving one is removed. With the
 * "Cinematic" motion setting the logo keeps moving, as before.
 */
export function LogoImage({ src, still, alt, width, height, className, style, restMs = 4000 }: { src: string; still: string; alt: string; width: number; height: number; className?: string; style?: CSSProperties; restMs?: number }) {
  const [phase, setPhase] = useState<'moving' | 'fading' | 'still'>('moving');
  useEffect(() => {
    if (document.documentElement.dataset.motion === 'cinematic') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setPhase('still');
      return;
    }
    const a = window.setTimeout(() => setPhase('fading'), restMs);
    const b = window.setTimeout(() => setPhase('still'), restMs + 700);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [restMs]);
  if (phase === 'still') return <img src={still} alt={alt} width={width} height={height} className={className} style={style} />;
  return (
    <span className={cn('relative inline-block', className)} style={{ ...style, lineHeight: 0 }} data-logo-phase={phase}>
      {/* The still logo holds the space; the moving one plays over it, then fades away. */}
      <img src={still} alt="" aria-hidden width={width} height={height} style={{ ...style, opacity: phase === 'fading' ? 1 : 0, transition: 'opacity 600ms ease' }} />
      <img src={src} alt={alt} width={width} height={height} className="absolute inset-0" style={{ ...style, opacity: phase === 'fading' ? 0 : 1, transition: 'opacity 600ms ease' }} />
    </span>
  );
}
