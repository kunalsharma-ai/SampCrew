'use client';
import { HELP_ICONS, HELP_KIND_LABEL, HELP_RESOLUTION_LABEL, type HelpArticleKind, type HelpArticleSummary, type HelpCategoryView, type HelpIcon, type HelpQueryStatus, type HelpResolution } from '@crew/contracts';
import { BookOpen, Building2, ChevronRight, CircleHelp, Clock3, Compass, GraduationCap, ListChecks, Newspaper, Pin, PlayCircle, Rocket, Search, Sparkles, Star, Wrench, X } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../cn';
import { Badge, type Tone } from '../surface';
import { useHelpCentre } from './context';

export const KIND_TONE: Record<HelpArticleKind, Tone> = { faq: 'info', guide: 'accent', tutorial: 'success', troubleshooting: 'warning', quickstart: 'ember', feature: 'accent', article: 'neutral' };
export const STATUS_TONE: Record<HelpQueryStatus, Tone> = { open: 'info', under_review: 'accent', in_progress: 'warning', awaiting_user: 'ember', resolved: 'success', closed: 'neutral' };
/** Verified fixes, workarounds and known unresolved issues look different, so nobody mistakes one for another. */
export const RESOLUTION_TONE: Record<HelpResolution, Tone> = { verified: 'success', workaround: 'warning', unresolved: 'danger' };

export function ResolutionBadge({ resolution }: { resolution: HelpResolution }) {
  return <Badge tone={RESOLUTION_TONE[resolution]} data-testid="help-resolution" data-resolution={resolution}>{HELP_RESOLUTION_LABEL[resolution]}</Badge>;
}

const KIND_ICON: Record<HelpArticleKind, typeof BookOpen> = { faq: CircleHelp, guide: BookOpen, tutorial: GraduationCap, troubleshooting: Wrench, quickstart: Rocket, feature: Sparkles, article: Newspaper };

/** Gradient backgrounds for the category tiles, picked from the key so a category keeps its colour. */
const TILE_TONES = [
  'from-indigo-500/20 to-violet-500/5',
  'from-sky-500/20 to-cyan-500/5',
  'from-emerald-500/20 to-teal-500/5',
  'from-amber-500/25 to-orange-500/5',
  'from-rose-500/20 to-pink-500/5',
  'from-fuchsia-500/20 to-purple-500/5',
];
export const tileTone = (key: string) => TILE_TONES[[...key].reduce((n, c) => n + c.charCodeAt(0), 0) % TILE_TONES.length];

export function HelpGlyph({ icon, className }: { icon: HelpIcon | string; className?: string }) {
  return <span aria-hidden className={cn('inline-flex items-center justify-center leading-none', className)}>{HELP_ICONS[icon as HelpIcon] ?? HELP_ICONS.book}</span>;
}

export function KindBadge({ kind }: { kind: HelpArticleKind }) {
  const Icon = KIND_ICON[kind];
  return <Badge tone={KIND_TONE[kind]} className="gap-1"><Icon className="size-3" aria-hidden />{HELP_KIND_LABEL[kind]}</Badge>;
}

/**
 * Article text in a small, safe Markdown: paragraphs separated by a blank line, "## " and "### " headings, "- " bulleted
 * and "1. " numbered lists, "> " notes, tables (| a | b | with a | --- | line), **bold**, [links](https://… or /page),
 * pictures ![alt](https://… or /help-media/…) and "@video https://…" lines (YouTube or Vimeo embedded, other links as a
 * link). Nothing in the text is ever read as HTML.
 */
export function HelpBody({ text, className }: { text: string; className?: string }) {
  if (!text.trim()) return null;
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
  return (
    <div className={cn('grid gap-3 text-[14px] leading-relaxed text-fg', className)} data-testid="help-body">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter((l) => l.trim());
        if (!lines.length) return null;
        const first = lines[0]!;
        if (lines.length === 1 && /^@video\s+https:\/\//.test(first)) return <VideoBlock key={i} url={first.replace(/^@video\s+/, '').trim()} />;
        if (lines.length === 1 && /^!\[[^\]]*\]\(([^)\s]+)\)$/.test(first)) {
          const [, alt, src] = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(first)!;
          return safeImage(src!) ? <img key={i} src={src} alt={alt} loading="lazy" className="w-full rounded-xl border border-border" /> : null;
        }
        if (/^###\s/.test(first) && lines.length === 1) return <h3 key={i} className="pt-1 text-[14.5px] font-semibold text-fg">{inline(first.replace(/^###\s+/, ''))}</h3>;
        if (/^##\s/.test(first) && lines.length === 1) return <h2 key={i} className="pt-2 text-[16px] font-semibold text-fg">{inline(first.replace(/^##\s+/, ''))}</h2>;
        if (lines.every((l) => /^\s*>\s?/.test(l))) return <blockquote key={i} className="rounded-r-lg border-l-4 border-accent/60 bg-accent-subtle/40 px-4 py-2 text-[13.5px]">{inline(lines.map((l) => l.replace(/^\s*>\s?/, '')).join('\n'))}</blockquote>;
        if (lines.length >= 2 && lines.every((l) => /^\s*\|.*\|\s*$/.test(l)) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[1]!)) {
          const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
          return (
            <div key={i} className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-bg-subtle"><tr>{cells(first).map((c, j) => <th key={j} className="px-3 py-2 font-semibold">{inline(c)}</th>)}</tr></thead>
                <tbody>{lines.slice(2).map((l, r) => <tr key={r} className="border-t border-border">{cells(l).map((c, j) => <td key={j} className="px-3 py-2 align-top">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (lines.every((l) => /^\s*[-*] /.test(l))) return <ul key={i} className="ml-5 list-disc grid gap-1">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*] /, ''))}</li>)}</ul>;
        if (lines.every((l) => /^\s*\d+[.)] /.test(l))) return <ol key={i} className="ml-5 list-decimal grid gap-1">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+[.)] /, ''))}</li>)}</ol>;
        return <p key={i} className="whitespace-pre-line">{inline(b)}</p>;
      })}
    </div>
  );
}

const safeHref = (h: string) => /^https:\/\//.test(h) || /^\/(?!\/)/.test(h);
const safeImage = (h: string) => /^https:\/\//.test(h) || /^\/help-media\/[0-9a-f-]{36}$/.test(h);

export const videoEmbed = (url: string) => {
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return null;
};

function VideoBlock({ url }: { url: string }) {
  const embed = videoEmbed(url);
  if (embed) return <div className="aspect-video overflow-hidden rounded-xl border border-border" data-testid="help-video-embed"><iframe src={embed} title="Video" className="size-full" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen /></div>;
  return <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-accent hover:underline"><PlayCircle className="size-4" aria-hidden />Watch the video</a>;
}

function inline(s: string): ReactNode {
  // **bold** and [text](link); links only to https:// or a page inside the app.
  const parts = s.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (link && safeHref(link[2]!)) {
      const external = link[2]!.startsWith('https://');
      return <a key={i} href={link[2]} className="font-medium text-accent underline-offset-2 hover:underline" {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{link[1]}</a>;
    }
    return <Fragment key={i}>{p}</Fragment>;
  });
}

const RECENT_KEY = 'crew-help-recent';
/** Searches remembered on this device only (never sent anywhere). */
export function recentSearches(): string[] {
  try { return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]).slice(0, 6); } catch { return []; }
}
export function rememberSearch(q: string) {
  const t = q.trim();
  if (t.length < 2) return;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([t, ...recentSearches().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 6))); } catch {}
}
function forgetSearches() {
  try { localStorage.removeItem(RECENT_KEY); } catch {}
}

/**
 * The search box at the top of every help page: a plain GET form (works before scripts load) with suggestions as you
 * type (titles of articles the person can open, from the server) and their recent searches on this device.
 */
export function HelpSearchBox({ q = '', big, placeholder, autoFocus, hidden }: { q?: string; big?: boolean; placeholder?: string; autoFocus?: boolean; hidden?: Record<string, string | undefined> }) {
  const { base, actions, Link, push } = useHelpCentre();
  const [value, setValue] = useState(q);
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [hits, setHits] = useState<{ articles: HelpArticleSummary[]; categories: HelpCategoryView[] }>({ articles: [], categories: [] });
  const [active, setActive] = useState(-1);
  const list = useId();
  const seq = useRef(0);
  useEffect(() => setRecent(recentSearches()), []);
  useEffect(() => {
    const term = value.trim();
    if (!actions.suggest || term.length < 2) { setHits({ articles: [], categories: [] }); return; }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await actions.suggest!(term);
      if (n === seq.current && r.ok && r.data) setHits(r.data);
    }, 180);
    return () => clearTimeout(t);
  }, [value, actions.suggest]);
  const showRecent = !value.trim() && recent.length > 0;
  type Option = { key: string; label: string; href: string; kind?: HelpArticleKind; category?: boolean };
  const options: Option[] = showRecent ? recent.map((r) => ({ key: `r-${r}`, label: r, href: `${base}/search?q=${encodeURIComponent(r)}` })) : [
    ...hits.articles.map((a) => ({ key: a.id, label: a.title, href: `${base}/articles/${a.slug}`, kind: a.kind })),
    ...hits.categories.map((c) => ({ key: c.id, label: c.name, href: `${base}/categories/${c.key}`, category: true })),
  ];
  const visible = open && options.length > 0;
  return (
    <form
      action={`${base}/search`}
      method="get"
      role="search"
      className="relative w-full"
      data-testid="help-search"
      data-tour={big ? 'help-search' : undefined}
      onSubmit={(e) => {
        if (visible && active >= 0 && options[active]) { e.preventDefault(); push(options[active]!.href); setOpen(false); return; }
        rememberSearch(value);
      }}
    >
      {Object.entries(hidden ?? {}).filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Search className={cn('pointer-events-none absolute top-1/2 -translate-y-1/2 text-fg-subtle', big ? 'left-4 size-5' : 'left-3 size-4')} aria-hidden />
      <input
        name="q"
        value={value}
        onChange={(e) => { setValue(e.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!visible) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((x) => (x + 1) % options.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((x) => (x <= 0 ? options.length - 1 : x - 1)); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls={list}
        aria-autocomplete="list"
        aria-label="Search help"
        placeholder={placeholder ?? 'Search articles, FAQs, features, and troubleshooting guides...'}
        className={cn('w-full rounded-xl border border-border bg-surface text-fg shadow-card outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-2 focus:ring-accent/25', big ? 'h-14 pl-12 pr-28 text-[15px]' : 'h-10 pl-9 pr-20 text-sm')}
      />
      <button type="submit" className={cn('absolute top-1/2 -translate-y-1/2 rounded-lg bg-accent font-medium text-accent-fg hover:bg-accent-hover', big ? 'right-2 h-10 px-4 text-sm' : 'right-1.5 h-7 px-3 text-xs')}>Search</button>
      {visible && (
        <div id={list} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-surface text-left shadow-pop" data-testid="help-suggestions">
          {showRecent && (
            <div className="flex items-center justify-between px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
              Recent searches
              <button type="button" onMouseDown={(e) => { e.preventDefault(); forgetSearches(); setRecent([]); }} className="inline-flex items-center gap-0.5 normal-case text-fg-muted hover:text-fg"><X className="size-3" aria-hidden />Clear</button>
            </div>
          )}
          {options.map((o, i) => (
            <Link key={o.key} href={o.href} className={cn('flex items-center gap-2 px-3 py-2 text-[13px] text-fg hover:bg-bg-subtle', i === active && 'bg-bg-subtle')} data-testid="help-suggestion">
              {showRecent ? <Clock3 className="size-3.5 text-fg-subtle" aria-hidden /> : o.category ? <Compass className="size-3.5 text-fg-subtle" aria-hidden /> : <Search className="size-3.5 text-fg-subtle" aria-hidden />}
              <span className="flex-1 truncate">{o.label}</span>
              {o.kind && <span className="text-[11px] text-fg-subtle">{HELP_KIND_LABEL[o.kind]}</span>}
              {o.category && <span className="text-[11px] text-fg-subtle">Category</span>}
            </Link>
          ))}
        </div>
      )}
    </form>
  );
}

export function SectionTitle({ title, action, icon }: { title: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-fg">{icon}{title}</h2>
      {action}
    </div>
  );
}

/** One article as a row: kind, title, summary and what it contains (steps, a video). */
export function ArticleRow({ a, snippet, showCategory = true }: { a: HelpArticleSummary; snippet?: string; showCategory?: boolean }) {
  const { base, Link } = useHelpCentre();
  return (
    <Link href={`${base}/articles/${a.slug}`} className="group flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-bg-subtle" data-testid="help-article-row">
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <KindBadge kind={a.kind} />
          {showCategory && <span className="text-[11px] text-fg-subtle">{a.categoryName}</span>}
          {a.steps > 0 && <span className="inline-flex items-center gap-0.5 text-[11px] text-fg-subtle"><ListChecks className="size-3" aria-hidden />{a.steps} steps</span>}
          {a.hasVideo && <span className="inline-flex items-center gap-0.5 text-[11px] text-fg-subtle"><PlayCircle className="size-3" aria-hidden />Video</span>}
          {a.resolution && <ResolutionBadge resolution={a.resolution} />}
          {a.pinned && <span className="inline-flex items-center gap-0.5 text-[11px] text-accent"><Pin className="size-3" aria-hidden />Pinned</span>}
          {a.featured && <span className="inline-flex items-center gap-0.5 text-[11px] text-accent"><Star className="size-3" aria-hidden />Recommended</span>}
          {a.org && <span className="inline-flex items-center gap-0.5 text-[11px] text-fg-subtle" title="Written by your company"><Building2 className="size-3" aria-hidden />Your company</span>}
        </span>
        <span className="mt-1 block text-[13.5px] font-medium text-fg group-hover:text-accent" data-testid="help-article-title">{a.title}</span>
        {(snippet || a.summary) && <span className="mt-0.5 line-clamp-2 block text-xs text-fg-muted">{snippet || a.summary}</span>}
      </span>
      <ChevronRight className="mt-1 size-4 shrink-0 text-fg-subtle group-hover:text-accent" aria-hidden />
    </Link>
  );
}

/** A category tile: icon on a soft gradient, name, description and how many articles it holds. */
export function CategoryTile({ c }: { c: HelpCategoryView }) {
  const { base, Link } = useHelpCentre();
  return (
    <Link href={`${base}/categories/${c.key}`} className="group flex h-full flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-pop" data-testid="help-category">
      <span className={cn('flex size-11 items-center justify-center rounded-xl bg-gradient-to-br text-[22px]', tileTone(c.key))}><HelpGlyph icon={c.icon} /></span>
      <span className="text-[14px] font-semibold text-fg group-hover:text-accent">{c.name}</span>
      {c.description && <span className="line-clamp-2 text-xs text-fg-muted">{c.description}</span>}
      <span className="mt-auto text-[11px] font-medium text-fg-subtle">{c.count} {c.count === 1 ? 'article' : 'articles'}</span>
    </Link>
  );
}

/** A frequently asked question that opens in place, with a link to the full answer. */
export function FaqItem({ a }: { a: HelpArticleSummary }) {
  const { base, Link } = useHelpCentre();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-border bg-surface" data-testid="help-faq">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <CircleHelp className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="flex-1 text-[13.5px] font-medium text-fg">{a.title}</span>
        <ChevronRight className={cn('size-4 shrink-0 text-fg-subtle transition-transform', open && 'rotate-90')} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-border px-4 py-3 text-[13px] text-fg-muted">
          <p>{a.summary || 'Open the answer to read it in full.'}</p>
          <Link href={`${base}/articles/${a.slug}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Read the full answer <ChevronRight className="size-3" aria-hidden /></Link>
        </div>
      )}
    </div>
  );
}

export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  const { Link } = useHelpCentre();
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-fg-muted">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <ChevronRight className="size-3 text-fg-subtle" aria-hidden />}
          {it.href ? <Link href={it.href} className="hover:text-accent hover:underline">{it.label}</Link> : <span className="text-fg">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export const CompassIcon = Compass;
