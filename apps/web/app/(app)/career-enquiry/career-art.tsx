/**
 * Career Enquiry pictures, drawn in SVG so they stay sharp, follow the theme and cost nothing to load: a 3D hero
 * (a glowing globe for the website, a stack of CV cards floating towards a briefcase), small 3D card icons, and an
 * empty-state picture. Decoration only: hidden from screen readers, still when motion is reduced.
 */

export function CareerHero({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 220" className={className} aria-hidden focusable="false">
      <defs>
        <radialGradient id="ce-globe" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#c7d2fe" />
          <stop offset="0.45" stopColor="#6366f1" />
          <stop offset="1" stopColor="#312e81" />
        </radialGradient>
        <linearGradient id="ce-case" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#d97706" />
        </linearGradient>
        <linearGradient id="ce-case-top" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="ce-paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e0e7ff" />
        </linearGradient>
        <filter id="ce-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#1e1b4b" floodOpacity="0.28" />
        </filter>
      </defs>
      {/* floor glow */}
      <ellipse cx="190" cy="198" rx="150" ry="14" fill="#6366f1" opacity="0.12" />
      {/* the website globe with an orbit */}
      <g className="ce-float">
        <circle cx="92" cy="92" r="54" fill="url(#ce-globe)" filter="url(#ce-shadow)" />
        <g fill="none" stroke="#e0e7ff" strokeOpacity="0.55" strokeWidth="1.4">
          <ellipse cx="92" cy="92" rx="54" ry="20" />
          <ellipse cx="92" cy="92" rx="22" ry="54" />
          <path d="M38 92h108M92 38v108" />
        </g>
        <ellipse cx="74" cy="70" rx="16" ry="9" fill="#fff" opacity="0.35" />
        <g className="ce-orbit" style={{ transformOrigin: '92px 92px' }}>
          <circle cx="160" cy="92" r="6" fill="#f472b6" />
          <circle cx="30" cy="70" r="4" fill="#34d399" />
        </g>
      </g>
      {/* a dotted path from the globe to the briefcase */}
      <path d="M140 120 C 180 160, 220 150, 250 128" fill="none" stroke="#818cf8" strokeWidth="2" strokeDasharray="4 6" opacity="0.8" />
      {/* briefcase, drawn as a 3D box */}
      <g filter="url(#ce-shadow)">
        <path d="M232 112h88l10 -10h-88z" fill="url(#ce-case-top)" />
        <rect x="232" y="112" width="88" height="66" rx="8" fill="url(#ce-case)" />
        <path d="M320 112l10 -10v66l-10 10z" fill="#b45309" />
        <rect x="262" y="96" width="28" height="12" rx="4" fill="none" stroke="#92400e" strokeWidth="4" />
        <rect x="232" y="136" width="88" height="6" fill="#92400e" opacity="0.35" />
        <rect x="270" y="132" width="12" height="14" rx="2" fill="#fef3c7" />
      </g>
      {/* CV cards floating in */}
      <g className="ce-float-slow">
        <g transform="translate(196 34) rotate(-8)" filter="url(#ce-shadow)">
          <rect width="64" height="80" rx="8" fill="url(#ce-paper)" />
          <circle cx="18" cy="20" r="9" fill="#a5b4fc" />
          <rect x="32" y="14" width="24" height="5" rx="2.5" fill="#6366f1" />
          <rect x="32" y="23" width="18" height="4" rx="2" fill="#c7d2fe" />
          <rect x="10" y="40" width="44" height="4" rx="2" fill="#c7d2fe" />
          <rect x="10" y="50" width="38" height="4" rx="2" fill="#c7d2fe" />
          <rect x="10" y="60" width="42" height="4" rx="2" fill="#c7d2fe" />
        </g>
      </g>
      <g className="ce-float" style={{ animationDelay: '-2s' }}>
        <g transform="translate(276 20) rotate(10)" filter="url(#ce-shadow)">
          <rect width="54" height="68" rx="7" fill="url(#ce-paper)" />
          <circle cx="15" cy="17" r="7" fill="#f9a8d4" />
          <rect x="26" y="12" width="20" height="4" rx="2" fill="#db2777" />
          <rect x="8" y="34" width="38" height="4" rx="2" fill="#fbcfe8" />
          <rect x="8" y="43" width="30" height="4" rx="2" fill="#fbcfe8" />
          <path d="M34 52l5 5 9 -10" stroke="#10b981" strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>
      </g>
      {/* sparkles */}
      <g fill="#fbbf24">
        <path d="M180 18l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" opacity="0.9" />
        <path d="M340 140l2 4 4 2 -4 2 -2 4 -2 -4 -4 -2 4 -2z" opacity="0.7" />
        <path d="M30 170l2 4 4 2 -4 2 -2 4 -2 -4 -4 -2 4 -2z" opacity="0.6" />
      </g>
    </svg>
  );
}

const TONES: Record<string, [string, string, string]> = {
  indigo: ['#a5b4fc', '#6366f1', '#3730a3'],
  sky: ['#7dd3fc', '#0ea5e9', '#075985'],
  amber: ['#fcd34d', '#f59e0b', '#92400e'],
  violet: ['#c4b5fd', '#8b5cf6', '#5b21b6'],
  teal: ['#5eead4', '#14b8a6', '#115e59'],
  emerald: ['#6ee7b7', '#10b981', '#065f46'],
  green: ['#86efac', '#22c55e', '#166534'],
  rose: ['#fda4af', '#f43f5e', '#9f1239'],
  slate: ['#cbd5e1', '#64748b', '#334155'],
};

/** A small 3D tile behind an icon: a raised, glossy square in the card's colour. */
export function Tile3D({ tone, children }: { tone: keyof typeof TONES | string; children: React.ReactNode }) {
  const [light, mid, dark] = TONES[tone] ?? TONES.indigo!;
  return (
    <span className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-white shadow-[0_8px_16px_-8px_rgb(15_23_42/0.6)] [&_svg]:relative [&_svg]:size-5 [&_svg]:drop-shadow"
      style={{ background: `linear-gradient(145deg, ${light} 0%, ${mid} 55%, ${dark} 100%)`, boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.45), inset 0 -3px 0 ${dark}, 0 8px 16px -8px ${dark}` }} aria-hidden>
      <span className="absolute inset-x-1 top-1 h-1/2 rounded-lg bg-white/20" />
      {children}
    </span>
  );
}

export const CARD_TONES: Record<string, string> = {
  total: 'indigo', new: 'sky', review: 'amber', shortlisted: 'violet', interview_scheduled: 'teal', interview_completed: 'emerald', selected: 'green', rejected: 'rose', on_hold: 'slate',
};

/** The picture for an empty list: an open inbox with a CV card hovering over it. */
export function EmptyInbox({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 110" className={className} aria-hidden focusable="false">
      <ellipse cx="80" cy="100" rx="56" ry="6" fill="#6366f1" opacity="0.12" />
      <path d="M30 60l14 -26h72l14 26v28a6 6 0 0 1 -6 6h-88a6 6 0 0 1 -6 -6z" fill="#e0e7ff" />
      <path d="M30 60h32l6 10h24l6 -10h32v28a6 6 0 0 1 -6 6h-88a6 6 0 0 1 -6 -6z" fill="#a5b4fc" />
      <g className="ce-float">
        <rect x="58" y="8" width="44" height="54" rx="6" fill="#fff" stroke="#c7d2fe" />
        <circle cx="70" cy="22" r="6" fill="#a5b4fc" />
        <rect x="80" y="18" width="16" height="4" rx="2" fill="#6366f1" />
        <rect x="64" y="34" width="32" height="3" rx="1.5" fill="#c7d2fe" />
        <rect x="64" y="42" width="26" height="3" rx="1.5" fill="#c7d2fe" />
      </g>
    </svg>
  );
}

/** Initials in a soft gradient circle, for a candidate without a photo. */
export function Initials({ name, size = 40 }: { name: string; size?: number }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
  const hue = [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-inner"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `linear-gradient(145deg, hsl(${hue} 80% 68%), hsl(${(hue + 40) % 360} 70% 45%))` }} aria-hidden>
      {letters}
    </span>
  );
}
