import { ROLE_TAG_STYLE, type RoleTag, type RoleTagKind } from '@crew/contracts';
import { cn } from '@crew/ui';
import { Briefcase, Building2, Crown, Flag, Gem, HeartHandshake, Sparkles, Star, User, Users, type LucideIcon } from 'lucide-react';

/**
 * Role tags (1 December 2026, Kunal): a coloured pill next to a person's name ("Sales Manager", "Director of IT",
 * "HR Manager") so anyone new sees at once who leads what. The kind picks the icon and colour; white text on a deep
 * gradient reads in light, dark and Multicolor themes alike.
 */
export const TAG_ICONS: Record<string, LucideIcon> = {
  crown: Crown, gem: Gem, star: Star, flag: Flag, 'heart-handshake': HeartHandshake, briefcase: Briefcase, users: Users, sparkles: Sparkles, user: User, 'building-2': Building2,
};

/** Gradient, ring and glow of each colour family (shared with the Organization Hierarchy boxes). */
export const TONE_CLASS: Record<string, { pill: string; ring: string; soft: string; dot: string }> = {
  gold: { pill: 'from-amber-500 via-orange-500 to-amber-600', ring: 'ring-amber-400/60', soft: 'from-amber-500/15 to-orange-500/5', dot: 'bg-amber-500' },
  royal: { pill: 'from-fuchsia-600 via-purple-600 to-fuchsia-700', ring: 'ring-fuchsia-400/60', soft: 'from-fuchsia-500/15 to-purple-500/5', dot: 'bg-fuchsia-600' },
  violet: { pill: 'from-violet-600 via-purple-600 to-indigo-600', ring: 'ring-violet-400/60', soft: 'from-violet-500/15 to-indigo-500/5', dot: 'bg-violet-600' },
  indigo: { pill: 'from-indigo-600 via-blue-600 to-indigo-700', ring: 'ring-indigo-400/60', soft: 'from-indigo-500/15 to-blue-500/5', dot: 'bg-indigo-600' },
  rose: { pill: 'from-rose-500 via-pink-600 to-rose-600', ring: 'ring-rose-400/60', soft: 'from-rose-500/15 to-pink-500/5', dot: 'bg-rose-500' },
  sky: { pill: 'from-sky-600 via-blue-600 to-sky-700', ring: 'ring-sky-400/60', soft: 'from-sky-500/15 to-blue-500/5', dot: 'bg-sky-600' },
  teal: { pill: 'from-teal-600 via-cyan-600 to-teal-700', ring: 'ring-teal-400/60', soft: 'from-teal-500/15 to-cyan-500/5', dot: 'bg-teal-600' },
  emerald: { pill: 'from-emerald-600 via-green-600 to-teal-700', ring: 'ring-emerald-400/60', soft: 'from-emerald-500/15 to-teal-500/5', dot: 'bg-emerald-600' },
  amber: { pill: 'from-amber-600 via-orange-600 to-red-600', ring: 'ring-orange-400/60', soft: 'from-orange-500/15 to-amber-500/5', dot: 'bg-orange-600' },
  slate: { pill: 'from-slate-500 via-slate-600 to-slate-700', ring: 'ring-slate-400/60', soft: 'from-slate-500/15 to-slate-500/5', dot: 'bg-slate-500' },
};

export function RoleTagPill({ tag, size = 'sm', className }: { tag: RoleTag & { auto?: string }; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const style = ROLE_TAG_STYLE[tag.kind as RoleTagKind] ?? ROLE_TAG_STYLE.member;
  const Icon = TAG_ICONS[style.icon] ?? User;
  const tone = TONE_CLASS[style.tone] ?? TONE_CLASS.slate!;
  return (
    <span
      data-testid="role-tag"
      data-auto={tag.auto ? 'true' : undefined}
      title={`${tag.label} (${style.label}${tag.auto ? ', from the Organization Hierarchy' : ''})`}
      className={cn(
        'role-tag group/tag relative inline-flex max-w-full shrink-0 items-center gap-1 overflow-hidden whitespace-nowrap rounded-full bg-gradient-to-r font-semibold text-white shadow-sm ring-1 ring-inset ring-white/20',
        tone.pill,
        size === 'xs' && 'px-1.5 py-px text-[0.625rem] leading-4',
        size === 'sm' && 'px-2 py-0.5 text-[0.6875rem] leading-4',
        size === 'md' && 'px-3 py-1 text-xs',
        className,
      )}
    >
      <Icon className={cn('shrink-0 drop-shadow-sm', size === 'md' ? 'size-3.5' : 'size-3')} aria-hidden />
      <span className="truncate">{tag.label}</span>
      {/* A light sweep across the tag on hover. */}
      <span aria-hidden className="role-tag-shine pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/30 opacity-0 group-hover/tag:opacity-100" />
    </span>
  );
}

/** A person's tags in a row (nothing when they have none). */
export function RoleTags({ tags, size = 'sm', max, className }: { tags: RoleTag[] | null | undefined; size?: 'xs' | 'sm' | 'md'; max?: number; className?: string }) {
  if (!tags?.length) return null;
  const shown = max ? tags.slice(0, max) : tags;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1 align-middle', className)} data-testid="role-tags">
      {shown.map((t) => <RoleTagPill key={`${t.kind}-${t.label}`} tag={t} size={size} />)}
      {max && tags.length > max && <span className="text-[0.6875rem] font-medium text-fg-subtle" title={tags.slice(max).map((t) => t.label).join(', ')}>+{tags.length - max}</span>}
    </span>
  );
}

/** A name with its tags beside it, wrapping under it on a narrow screen. */
export function NameWithTags({ name, tags, size = 'xs', className }: { name: React.ReactNode; tags: RoleTag[] | null | undefined; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5', className)}>
      <span>{name}</span>
      <RoleTags tags={tags} size={size} max={2} />
    </span>
  );
}
