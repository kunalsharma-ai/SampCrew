'use client';
import {
  HELP_ARTICLE_KINDS, HELP_AUDIENCE_LABEL, HELP_KIND_PLURAL, HELP_RESOLUTION_LABEL,
  type HelpArticleKind, type HelpArticleSummary, type HelpArticleView, type HelpCategoryView, type HelpHome, type HelpNoticeView, type HelpSearchResult, type HelpWalkthroughView,
} from '@crew/contracts';
import {
  Activity, ArrowRight, BookOpen, Building2, CheckCircle2, Circle, CircleHelp, Clock3, ExternalLink, Flame, GraduationCap, Inbox, Info, LifeBuoy, ListChecks, MessageSquarePlus,
  MessagesSquare, PlayCircle, Newspaper, Pin, Rocket, Sparkles, Star, ThumbsDown, ThumbsUp, Ticket, UserRound, Wrench,
} from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
import { cn } from '../../cn';
import { buttonClass } from '../button';
import { Alert, Badge, Card, EmptyState, type Tone } from '../surface';
import { useHelpCentre } from './context';
import { ArticleRow, CategoryTile, Crumbs, FaqItem, HelpBody, HelpGlyph, HelpSearchBox, KindBadge, ResolutionBadge, SectionTitle, tileTone, videoEmbed } from './parts';

const KIND_ICON: Record<HelpArticleKind, typeof BookOpen> = { faq: CircleHelp, guide: BookOpen, tutorial: GraduationCap, troubleshooting: Wrench, quickstart: Rocket, feature: Sparkles, article: Newspaper };

type Card8 = { label: string; href: string; icon: typeof BookOpen; hint: string; testid: string; badge?: number; tone: string };

/** The landing header: the question, the supporting line, the big search and the eight cards. */
function Hero({ home }: { home: HelpHome }) {
  const { base, queriesBase, inboxBase, Link } = useHelpCentre();
  const cards: Card8[] = [
    { label: 'Getting Started', href: `${base}/categories/getting-started`, icon: Rocket, hint: 'Your first days, step by step', testid: 'card-getting-started', tone: 'from-indigo-500/15' },
    { label: 'User Guides', href: `${base}/search?kind=guide`, icon: BookOpen, hint: `${home.counts.guide ?? 0} step-by-step guides`, testid: 'quick-guides', tone: 'from-sky-500/15' },
    { label: 'FAQs', href: `${base}/search?kind=faq`, icon: CircleHelp, hint: `${home.counts.faq ?? 0} answers`, testid: 'quick-faqs', tone: 'from-emerald-500/15' },
    { label: 'Troubleshooting', href: `${base}/search?kind=troubleshooting`, icon: Wrench, hint: `${home.extra?.troubleshooting ?? 0} fixes and workarounds`, testid: 'card-troubleshooting', tone: 'from-amber-500/20' },
    { label: 'Video Tutorials', href: `${base}/search?video=1`, icon: PlayCircle, hint: home.extra?.videos ? `${home.extra.videos} with video` : 'Watch and learn', testid: 'card-videos', tone: 'from-rose-500/15' },
    { label: "What's New", href: `${base}/categories/whats-new`, icon: Sparkles, hint: home.extra?.whatsNew ? `${home.extra.whatsNew} updates` : 'Product updates', testid: 'card-whats-new', tone: 'from-fuchsia-500/15' },
  ];
  if (home.queries.raise) {
    cards.push({ label: 'Submit a Question', href: `${queriesBase}/new`, icon: MessageSquarePlus, hint: 'Continues in SampConnect', testid: 'quick-raise', tone: 'from-violet-500/15' });
    cards.push({ label: 'My Support Requests', href: queriesBase, icon: Ticket, hint: home.queries.open ? `${home.queries.open} open` : 'Track their status', testid: 'card-my-requests', badge: home.queries.open, tone: 'from-teal-500/15' });
  }
  if (home.queries.inbox) cards.push({ label: 'Questions inbox', href: inboxBase, icon: Inbox, hint: home.queries.waiting ? `${home.queries.waiting} waiting for an answer` : 'Answer questions', testid: 'quick-inbox', badge: home.queries.waiting, tone: 'from-orange-500/15' });
  return (
    <section className="crew-help-hero relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-accent/15 via-surface to-fuchsia-500/10 px-5 py-9 sm:px-10 sm:py-12" data-testid="help-hero">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-accent/20 blur-3xl motion-safe:animate-pulse" />
      <div aria-hidden className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-fuchsia-500/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-4 text-center">
        <Badge tone="accent" className="gap-1"><LifeBuoy className="size-3" aria-hidden />Help &amp; Support · {home.levelLabel}</Badge>
        <h1 className="text-[1.75rem] font-semibold tracking-tight text-fg sm:text-[2.25rem]">How Can We Help You Today?</h1>
        <p className="max-w-xl text-[15px] text-fg-muted" data-testid="help-welcome">{home.welcome || 'Explore guides, find answers, resolve common issues, and learn how to make the most of SampCrew.'}</p>
        <HelpSearchBox big />
      </div>
      <div className="relative mx-auto mt-8 grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-4" data-tour="help-cards" data-testid="help-cards">
        {cards.map((q) => (
          <Link key={q.label} href={q.href} data-testid={q.testid} className={cn('group relative flex flex-col items-start gap-1.5 rounded-2xl border border-border bg-gradient-to-br to-surface p-4 text-left shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-pop motion-reduce:transform-none', q.tone)}>
            <span className="flex size-10 items-center justify-center rounded-xl bg-surface text-accent shadow-card"><q.icon className="size-5" aria-hidden /></span>
            <span className="text-[14px] font-semibold text-fg group-hover:text-accent">{q.label}</span>
            <span className="text-[11.5px] text-fg-muted">{q.hint}</span>
            {!!q.badge && <span className="absolute right-3 top-3 rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-accent-fg">{q.badge}</span>}
          </Link>
        ))}
      </div>
    </section>
  );
}

function ArticleList({ items, empty }: { items: HelpArticleSummary[]; empty?: string }) {
  if (!items.length) return empty ? <p className="px-3 py-2 text-xs text-fg-muted">{empty}</p> : null;
  return <div className="grid">{items.map((a) => <ArticleRow key={a.id} a={a} />)}</div>;
}

const NOTICE_TONE: Record<string, Tone> = { issue: 'warning', maintenance: 'info', resolved: 'success', info: 'accent' };

/** Known issues and maintenance (System status): what is going on, what state it is in, its latest update. */
export function HelpNoticeCard({ n, compact }: { n: HelpNoticeView; compact?: boolean }) {
  const { base, Link } = useHelpCentre();
  const latest = n.updates[0];
  return (
    <div className={cn('rounded-xl border bg-surface p-4', n.active ? (n.severity === 'critical' ? 'border-danger/50' : n.severity === 'major' ? 'border-warning/50' : 'border-border') : 'border-border opacity-90')} data-testid="help-notice" data-kind={n.kind} data-active={n.active ? 'true' : 'false'}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={NOTICE_TONE[n.kind] ?? 'neutral'}>{n.kindLabel}</Badge>
        <Badge tone={n.active ? 'ember' : 'success'}>{n.stateLabel}</Badge>
        {n.severity !== 'minor' && n.active && <Badge tone={n.severity === 'critical' ? 'danger' : 'warning'}>{n.severity === 'critical' ? 'Critical' : 'Major'}</Badge>}
        <span className="ml-auto text-[11px] text-fg-subtle">Updated {new Date(n.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
      </div>
      <h3 className="mt-2 text-[14px] font-semibold text-fg">{n.title}</h3>
      {n.body && !compact && <p className="mt-1 whitespace-pre-line text-[13px] text-fg-muted">{n.body}</p>}
      {(n.startsAt || n.endsAt) && <p className="mt-1 text-xs text-fg-muted">{n.startsAt ? `From ${new Date(n.startsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}{n.endsAt ? ` until ${new Date(n.endsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</p>}
      {latest && compact && <p className="mt-1 text-xs text-fg-muted">{latest.text}</p>}
      {!compact && n.updates.length > 0 && (
        <ol className="mt-3 grid gap-2 border-l-2 border-border pl-4" data-testid="help-notice-updates">
          {n.updates.map((u, i) => <li key={i} className="text-xs"><span className="font-semibold text-fg">{u.stateLabel}</span> <span className="text-fg-subtle">· {new Date(u.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span><p className="text-fg-muted">{u.text}</p></li>)}
        </ol>
      )}
      {n.articleSlug && <Link href={`${base}/articles/${n.articleSlug}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Details and workaround <ArrowRight className="size-3" aria-hidden /></Link>}
    </div>
  );
}

/** The help centre's landing page. */
export function HelpHomeView({ home }: { home: HelpHome }) {
  const { base, queriesBase, inboxBase, Link } = useHelpCentre();
  const top = home.categories.filter((c) => !c.parentId);
  const notices = (home.notices ?? []).filter((n) => n.active);
  // Walkthroughs run inside the workspaces (the Console's help centre shares one address for queries and the inbox).
  const walkthroughs = queriesBase !== inboxBase;
  return (
    <div className="grid gap-9" data-testid="help-home" data-level={home.level}>
      <Hero home={home} />

      {notices.length > 0 && (
        <section data-testid="help-home-notices">
          <SectionTitle title="System status" icon={<Activity className="size-4 text-accent" aria-hidden />} action={<Link href={`${base}/status`} className="text-xs font-medium text-accent hover:underline">All notices</Link>} />
          <div className="grid gap-3 md:grid-cols-2">{notices.slice(0, 4).map((n) => <HelpNoticeCard key={n.id} n={n} compact />)}</div>
        </section>
      )}

      {home.manage?.content && (
        <Link href={`${base}/manage`} className="flex items-center gap-3 rounded-2xl border border-dashed border-accent/50 bg-accent-subtle/30 p-4 hover:bg-accent-subtle/50" data-testid="help-manage-link">
          <Building2 className="size-5 text-accent" aria-hidden />
          <span className="flex-1"><span className="block text-sm font-semibold text-fg">Company help</span><span className="block text-xs text-fg-muted">Write FAQs and guides for your own people{home.manage.publish === 'approval' ? ' (SampCrew approves them before they are published)' : ''}.</span></span>
          <ArrowRight className="size-4 text-accent" aria-hidden />
        </Link>
      )}

      {(home.featured ?? []).length > 0 && (
        <section data-testid="help-featured">
          <SectionTitle title="Featured articles" icon={<Star className="size-4 text-accent" aria-hidden />} />
          <div className="grid gap-3 md:grid-cols-3">
            {home.featured.slice(0, 6).map((a) => (
              <Link key={a.id} href={`${base}/articles/${a.slug}`} className="group flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-pop" data-testid="help-featured-card">
                <span className="flex items-center gap-2"><KindBadge kind={a.kind} />{a.pinned && <Badge tone="accent" className="gap-1"><Pin className="size-3" aria-hidden />Pinned</Badge>}</span>
                <span className="text-[14.5px] font-semibold text-fg group-hover:text-accent">{a.title}</span>
                <span className="line-clamp-2 text-xs text-fg-muted">{a.summary}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-accent">Read <ArrowRight className="size-3 transition group-hover:translate-x-0.5" aria-hidden /></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {home.quickstarts.length > 0 && (
        <section>
          <SectionTitle title="Quick start" icon={<Rocket className="size-4 text-accent" aria-hidden />} />
          <div className="grid gap-3 md:grid-cols-3">
            {home.quickstarts.map((a, i) => (
              <Link key={a.id} href={`${base}/articles/${a.slug}`} data-testid="help-quickstart" className="group relative flex flex-col gap-2 overflow-hidden rounded-xl border border-border bg-surface p-4 shadow-card transition hover:border-accent/50 hover:shadow-pop">
                <span aria-hidden className="absolute -right-3 -top-4 text-[72px] font-bold leading-none text-accent/10">{i + 1}</span>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-accent">{a.audiences.length === 1 ? a.categoryName : 'Quick start'}</span>
                <span className="text-[14px] font-semibold text-fg group-hover:text-accent">{a.title}</span>
                <span className="line-clamp-2 text-xs text-fg-muted">{a.summary}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-accent"><ListChecks className="size-3.5" aria-hidden />{a.steps} steps · Start <ArrowRight className="size-3 transition group-hover:translate-x-0.5" aria-hidden /></span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section>
          <SectionTitle title="Popular questions" icon={<CircleHelp className="size-4 text-accent" aria-hidden />} action={<Link href={`${base}/search?kind=faq`} className="text-xs font-medium text-accent hover:underline">All FAQs</Link>} />
          <div className="grid gap-2" data-testid="help-faqs">{(home.popularQuestions?.length ? home.popularQuestions : home.faqs).map((a) => <FaqItem key={a.id} a={a} />)}</div>
        </section>
        <div className="grid h-fit gap-6">
          <Card className="p-2" data-testid="help-recently-updated">
            <div className="px-3 pt-2"><SectionTitle title="Recently updated" icon={<Clock3 className="size-4 text-accent" aria-hidden />} /></div>
            <ArticleList items={(home.recentlyUpdated ?? []).slice(0, 6)} empty="Nothing new yet." />
          </Card>
          <Card className="p-2" data-testid="help-recent">
            <div className="px-3 pt-2"><SectionTitle title="Recently viewed" icon={<BookOpen className="size-4 text-accent" aria-hidden />} /></div>
            <ArticleList items={home.recent} empty="Articles you open appear here so you can find them again." />
          </Card>
        </div>
      </div>

      <section>
        <SectionTitle title="Browse by category" icon={<Sparkles className="size-4 text-accent" aria-hidden />} action={<span className="text-xs text-fg-muted">{top.length} categories</span>} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" data-testid="help-categories">
          {top.map((c) => <CategoryTile key={c.id} c={c} />)}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-2" data-testid="help-popular">
          <div className="px-3 pt-2"><SectionTitle title="Most read" icon={<Flame className="size-4 text-accent" aria-hidden />} /></div>
          <ArticleList items={home.popular} />
        </Card>
        <Card className="p-2" data-testid="help-tutorials">
          <div className="px-3 pt-2"><SectionTitle title="Interactive tutorials" icon={<GraduationCap className="size-4 text-accent" aria-hidden />} action={walkthroughs ? <Link href={`${base}/walkthroughs`} className="text-xs font-medium text-accent hover:underline">Walkthroughs</Link> : undefined} /></div>
          <ArticleList items={home.tutorials} />
        </Card>
      </div>

      <StillNeedHelp raise={home.queries.raise} queriesBase={queriesBase} />
    </div>
  );
}

function StillNeedHelp({ raise, queriesBase, articleId, page }: { raise: boolean; queriesBase: string; articleId?: string; page?: string | null }) {
  const { Link } = useHelpCentre();
  if (!raise) return null;
  const qs = new URLSearchParams();
  if (articleId) qs.set('article', articleId);
  if (page) qs.set('page', page);
  return (
    <section className="flex flex-col items-start gap-3 rounded-3xl border border-border bg-gradient-to-r from-accent/15 via-accent/5 to-transparent p-6 sm:flex-row sm:items-center" data-testid="help-still-need" data-tour="help-ask">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-fg shadow-pop"><MessagesSquare className="size-6" aria-hidden /></span>
      <div className="flex-1">
        <h2 className="text-[16px] font-semibold text-fg">Need More Help?</h2>
        <p className="text-sm text-fg-muted">Couldn&apos;t find what you were looking for? Submit a question: the people who look after you answer, and the conversation continues in SampConnect.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={`${queriesBase}`} className={buttonClass('secondary', 'md')}>My support requests</Link>
        <Link href={`${queriesBase}/new${qs.size ? `?${qs}` : ''}`} className={buttonClass('primary', 'md')} data-testid="help-raise-link"><MessageSquarePlus className="size-4" aria-hidden />Submit a Question</Link>
      </div>
    </section>
  );
}

type SearchParams = { q?: string; kind?: string; category?: string; feature?: string; level?: string; video?: string };

/** Search results with filters (kind, category, module, level, video). With kind=troubleshooting it is the Troubleshooting Centre. */
export function HelpSearchView({ result, query, categories, raise }: { result: HelpSearchResult; query: SearchParams; categories: HelpCategoryView[]; raise: boolean }) {
  const { base, queriesBase, Link, push } = useHelpCentre();
  const href = (over: Partial<SearchParams>) => {
    const p = new URLSearchParams(Object.entries({ ...query, ...over }).filter(([, v]) => v) as [string, string][]);
    return `${base}/search${p.size ? `?${p}` : ''}`;
  };
  const kindLabel = query.kind ? HELP_KIND_PLURAL[query.kind as HelpArticleKind] : null;
  const cat = categories.find((c) => c.key === query.category);
  const centre = query.kind === 'troubleshooting';
  const title = centre ? 'Troubleshooting Centre' : query.q ? `Results for “${query.q}”` : query.video ? 'Video tutorials' : kindLabel ?? cat?.name ?? 'All articles';
  const modules = [...new Map(categories.filter((c) => c.feature).map((c) => [c.feature!.split('.')[0]!, c.name])).entries()].sort((x, y) => x[1].localeCompare(y[1]));
  const select = 'h-8 rounded-lg border border-border bg-surface px-2 text-xs text-fg';
  return (
    <div className="grid gap-5" data-testid="help-search-page">
      <Crumbs items={[{ label: 'Help & Support', href: base }, { label: centre ? 'Troubleshooting Centre' : 'Search' }]} />
      <div className="grid gap-3">
        <h1 className="text-xl font-semibold text-fg" data-testid="help-search-heading">{title}</h1>
        {centre && (
          <div className="grid gap-2 rounded-xl border border-border bg-surface p-4 text-[13px] text-fg-muted sm:grid-cols-3" data-testid="help-resolution-legend">
            {(['verified', 'workaround', 'unresolved'] as const).map((r) => (
              <p key={r} className="flex items-start gap-2"><ResolutionBadge resolution={r} /><span>{r === 'verified' ? 'A fix that is known to work.' : r === 'workaround' ? 'A way around the problem until it is fixed.' : 'A known problem without a fix yet: we are working on it.'}</span></p>
            ))}
          </div>
        )}
        <HelpSearchBox q={query.q} hidden={{ kind: query.kind, category: query.category, feature: query.feature, level: query.level, video: query.video }} placeholder={centre ? 'Describe the problem or paste the error message' : undefined} />
        <nav aria-label="Filter by kind" className="flex flex-wrap gap-1.5">
          <Link href={href({ kind: undefined, video: undefined })} aria-current={!query.kind && !query.video ? 'page' : undefined} className={chip(!query.kind && !query.video)}>All kinds</Link>
          {HELP_ARTICLE_KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            return <Link key={k} href={href({ kind: k })} aria-current={query.kind === k ? 'page' : undefined} className={chip(query.kind === k)} data-testid={`help-kind-${k}`}><Icon className="size-3" aria-hidden />{HELP_KIND_PLURAL[k]}</Link>;
          })}
          <Link href={href({ video: query.video ? undefined : '1' })} aria-current={query.video ? 'page' : undefined} className={chip(!!query.video)} data-testid="help-filter-video"><PlayCircle className="size-3" aria-hidden />With video</Link>
        </nav>
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="help-filters">
          <label className="flex items-center gap-1.5">Category
            <select className={select} value={query.category ?? ''} onChange={(e) => push(href({ category: e.target.value || undefined }))} data-testid="help-filter-category">
              <option value="">All</option>
              {categories.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.key}>{c.name}</option>)}
            </select>
          </label>
          {modules.length > 0 && (
            <label className="flex items-center gap-1.5">Module
              <select className={select} value={query.feature ?? ''} onChange={(e) => push(href({ feature: e.target.value || undefined }))} data-testid="help-filter-module">
                <option value="">All</option>
                {modules.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-1.5">Workspace
            <select className={select} value={query.level ?? ''} onChange={(e) => push(href({ level: e.target.value || undefined }))} data-testid="help-filter-level">
              <option value="">All</option>
              {(['super', 'hr', 'employee'] as const).map((l) => <option key={l} value={l}>{HELP_AUDIENCE_LABEL[l]}</option>)}
            </select>
          </label>
        </div>
      </div>
      <Card className="p-2">
        <p className="px-3 py-1.5 text-xs text-fg-muted" data-testid="help-search-total">{result.total} {result.total === 1 ? 'article' : 'articles'}</p>
        {result.items.length ? (
          <div className="grid" data-testid="help-search-results">{result.items.map((a) => <ArticleRow key={a.id} a={a} snippet={a.snippet} />)}</div>
        ) : (
          <EmptyState
            icon={<CircleHelp className="size-5" />}
            title={query.q ? `No articles match “${query.q}”` : 'No articles here yet'}
            description={`Try fewer or different words${query.kind || query.category || query.feature || query.level || query.video ? ', or clear the filters' : ''}.${raise ? ' If you still cannot find it, submit a question and the people who look after you will answer.' : ''}`}
            action={<div className="flex flex-wrap justify-center gap-2">{(query.kind || query.category || query.feature || query.level || query.video) && <Link href={href({ kind: undefined, category: undefined, feature: undefined, level: undefined, video: undefined })} className={buttonClass('secondary', 'sm')}>Clear filters</Link>}{raise && <Link href={`${queriesBase}/new`} className={buttonClass('primary', 'sm')}>Submit a Question</Link>}</div>}
          />
        )}
      </Card>
    </div>
  );
}

const chip = (on: boolean) => cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', on ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg');

/** One category: its subcategories and the articles in it, grouped by kind. */
export function HelpCategoryPageView({ data, raise }: { data: { category: HelpCategoryView; parent: HelpCategoryView | null; subcategories: HelpCategoryView[]; articles: HelpArticleSummary[] }; raise: boolean }) {
  const { base, queriesBase } = useHelpCentre();
  const c = data.category;
  const byKind = HELP_ARTICLE_KINDS.map((k) => [k, data.articles.filter((a) => a.kind === k)] as const).filter(([, list]) => list.length);
  return (
    <div className="grid gap-6" data-testid="help-category-page">
      <div>
        <Crumbs items={[{ label: 'Help & Support', href: base }, ...(data.parent ? [{ label: data.parent.name, href: `${base}/categories/${data.parent.key}` }] : []), { label: c.name }]} />
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card sm:flex-row sm:items-center">
          <span className={cn('flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-[28px]', tileTone(c.key))}><HelpGlyph icon={c.icon} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-fg" data-testid="help-category-title">{c.name}</h1>
            {c.description && <p className="mt-1 text-sm text-fg-muted">{c.description}</p>}
          </div>
          <div className="w-full sm:w-72"><HelpSearchBox placeholder={`Search ${c.name}`} /></div>
        </div>
      </div>
      {data.subcategories.length > 0 && (
        <section>
          <SectionTitle title="Topics" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{data.subcategories.map((s) => <CategoryTile key={s.id} c={s} />)}</div>
        </section>
      )}
      {byKind.map(([k, list]) => {
        const Icon = KIND_ICON[k];
        return (
          <section key={k}>
            <SectionTitle title={HELP_KIND_PLURAL[k]} icon={<Icon className="size-4 text-accent" aria-hidden />} />
            {k === 'faq' ? <div className="grid gap-2">{list.map((a) => <FaqItem key={a.id} a={a} />)}</div> : <Card className="p-2"><div className="grid">{list.map((a) => <ArticleRow key={a.id} a={a} showCategory={false} />)}</div></Card>}
          </section>
        );
      })}
      {!data.articles.length && !data.subcategories.length && <EmptyState title="No articles here yet" />}
      <StillNeedHelp raise={raise} queriesBase={queriesBase} />
    </div>
  );
}


/** One article. FAQs show the answer; guides, tutorials and quick starts show numbered steps the person can tick off. */
export function HelpArticlePageView({ article, raise, embedVideo = false }: { article: HelpArticleView; raise: boolean; embedVideo?: boolean }) {
  const { base, queriesBase, Link, actions } = useHelpCentre();
  const a = article;
  const [done, setDone] = useState<number[]>(a.mine.doneSteps);
  const [vote, setVote] = useState<boolean | null>(a.mine.helpful);
  const [why, setWhy] = useState('');
  const [whySent, setWhySent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const stepped = a.stepList.length > 0;
  const interactive = stepped && !!actions.progress;
  const pct = stepped ? Math.round((done.length / a.stepList.length) * 100) : 0;
  const toggle = (i: number) => {
    if (!actions.progress) return;
    const next = !done.includes(i);
    setDone((cur) => (next ? [...cur, i] : cur.filter((x) => x !== i)));
    start(async () => {
      const r = await actions.progress!(a.slug, i, next);
      if (!r.ok) { setError(r.message); setDone((cur) => (next ? cur.filter((x) => x !== i) : [...cur, i])); }
    });
  };
  const sendVote = (helpful: boolean) => {
    if (!actions.feedback) return;
    setVote(helpful);
    setWhySent(false);
    start(async () => { const r = await actions.feedback!(a.slug, helpful); if (!r.ok) setError(r.message); });
  };
  const sendWhy = () => {
    if (!actions.feedback || !why.trim()) return;
    start(async () => { const r = await actions.feedback!(a.slug, false, why.trim()); if (!r.ok) setError(r.message); else setWhySent(true); });
  };
  const t = a.troubleshooting;
  const embed = embedVideo && a.videoUrl ? videoEmbed(a.videoUrl) : null;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="help-article" data-kind={a.kind}>
      <article className="min-w-0">
        <Crumbs items={[{ label: 'Help & Support', href: base }, { label: a.categoryName, href: `${base}/categories/${a.categoryKey}` }, { label: a.title }]} />
        <Card className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <KindBadge kind={a.kind} />
            {t && <ResolutionBadge resolution={t.resolution} />}
            {a.hasVideo && <Badge tone="neutral" className="gap-1"><PlayCircle className="size-3" aria-hidden />Video</Badge>}
            {a.org && <Badge tone="neutral" className="gap-1"><Building2 className="size-3" aria-hidden />Your company</Badge>}
          </div>
          <h1 className="mt-3 text-[1.4rem] font-semibold leading-snug text-fg" data-testid="help-article-heading">{a.title}</h1>
          {a.summary && <p className="mt-2 text-[15px] text-fg-muted">{a.summary}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-subtle" data-testid="help-article-meta">
            <span className="inline-flex items-center gap-1"><UserRound className="size-3" aria-hidden />{a.author}</span>
            <span>Updated {new Date(a.updatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
            <span>Version {a.version}</span>
          </p>
          {a.href && (
            <Link href={a.href} className={cn(buttonClass('secondary', 'sm'), 'mt-4')} data-testid="help-go-to-page"><ExternalLink className="size-3.5" aria-hidden />Go to this page</Link>
          )}
          {a.imageUrl && <img src={a.imageUrl} alt="" className="mt-5 w-full rounded-xl border border-border" loading="lazy" />}
          {a.videoUrl && (embed ? (
            <div className="mt-5 aspect-video overflow-hidden rounded-xl border border-border"><iframe src={embed} title={`Video: ${a.title}`} className="size-full" allow="accelerometer; encrypted-media; picture-in-picture" allowFullScreen /></div>
          ) : (
            <a href={a.videoUrl} target="_blank" rel="noopener noreferrer" className="mt-5 flex items-center gap-3 rounded-xl border border-border bg-bg-subtle p-4 hover:border-accent/50" data-testid="help-video">
              <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-fg"><PlayCircle className="size-5" aria-hidden /></span>
              <span className="flex-1"><span className="block text-sm font-semibold text-fg">Watch the video walkthrough</span><span className="block text-xs text-fg-muted">Opens in a new tab</span></span>
              <ExternalLink className="size-4 text-fg-subtle" aria-hidden />
            </a>
          ))}
          {t && (
            <section className="mt-5 grid gap-3 rounded-xl border border-border bg-bg-subtle/50 p-4" data-testid="help-troubleshooting">
              {t.resolution !== 'verified' && <Alert tone={t.resolution === 'unresolved' ? 'danger' : 'warning'} title={HELP_RESOLUTION_LABEL[t.resolution]}>{t.resolution === 'unresolved' ? 'This problem is known and not fixed yet. The steps below reduce its impact; check System status for progress.' : 'This is a workaround, not a permanent fix.'}</Alert>}
              {t.symptoms.length > 0 && <div><h2 className="text-[13px] font-semibold text-fg">Symptoms</h2><ul className="ml-5 mt-1 list-disc text-[13px] text-fg-muted">{t.symptoms.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              {t.causes.length > 0 && <div><h2 className="text-[13px] font-semibold text-fg">Possible reasons</h2><ul className="ml-5 mt-1 list-disc text-[13px] text-fg-muted">{t.causes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
            </section>
          )}
          <HelpBody text={a.body} className="mt-5" />
          {a.notes && (
            <div className="mt-5 flex gap-3 rounded-xl border border-accent/40 bg-accent-subtle/40 p-4 text-[13.5px] text-fg" data-testid="help-notes">
              <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <div><p className="font-semibold">Important</p><p className="whitespace-pre-line text-fg-muted">{a.notes}</p></div>
            </div>
          )}
          {stepped && (
            <section className="mt-6" aria-label="Steps" data-testid="help-steps">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-fg">{a.kind === 'tutorial' ? 'Follow along' : 'Step by step'}</h2>
                {interactive && (
                  <span className="flex items-center gap-2 text-xs text-fg-muted" data-testid="help-progress">
                    <span className="h-1.5 w-28 overflow-hidden rounded-full bg-bg-subtle"><span className="block h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} /></span>
                    {done.length} of {a.stepList.length} done
                  </span>
                )}
              </div>
              <ol className="relative grid gap-3 border-l-2 border-border pl-6">
                {a.stepList.map((s, i) => {
                  const ok = done.includes(i);
                  return (
                    <li key={i} className="relative" data-testid="help-step" data-done={ok ? 'true' : 'false'}>
                      <span className={cn('absolute -left-[2.15rem] top-0 flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold', ok ? 'border-success bg-success text-surface' : 'border-border bg-surface text-fg-muted')}>{ok ? <CheckCircle2 className="size-4" aria-hidden /> : i + 1}</span>
                      <div className={cn('rounded-xl border p-3.5 transition', ok ? 'border-success/40 bg-success-subtle/40' : 'border-border bg-surface')}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="text-[14px] font-semibold text-fg">{s.title}</h3>
                          <div className="flex gap-1.5">
                            {s.href && <Link href={s.href} className={buttonClass('ghost', 'sm', 'h-7 px-2 text-xs')}><ExternalLink className="size-3" aria-hidden />Open</Link>}
                            {interactive && (
                              <button type="button" onClick={() => toggle(i)} disabled={pending} aria-pressed={ok} data-testid="help-step-toggle" className={buttonClass(ok ? 'secondary' : 'primary', 'sm', 'h-7 px-2 text-xs')}>
                                {ok ? <><CheckCircle2 className="size-3" aria-hidden />Done</> : <><Circle className="size-3" aria-hidden />Mark done</>}
                              </button>
                            )}
                          </div>
                        </div>
                        {s.body && <p className="mt-1 text-[13px] text-fg-muted">{s.body}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
              {interactive && done.length === a.stepList.length && <div className="mt-4"><Alert tone="success" title="All done">You finished every step. Nice work.</Alert></div>}
            </section>
          )}
          {t?.contactWhen && (
            <div className="mt-5 flex gap-3 rounded-xl border border-border p-4 text-[13px]" data-testid="help-contact-when">
              <LifeBuoy className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <div><p className="font-semibold text-fg">When to contact support</p><p className="text-fg-muted">{t.contactWhen}</p></div>
            </div>
          )}
          {a.faqs.length > 0 && (
            <section className="mt-6" data-testid="help-article-faqs">
              <h2 className="mb-2 text-[15px] font-semibold text-fg">Frequently asked questions</h2>
              <div className="grid gap-2">
                {a.faqs.map((f, i) => (
                  <details key={i} className="group rounded-lg border border-border bg-surface">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[13.5px] font-medium text-fg"><CircleHelp className="size-4 shrink-0 text-accent" aria-hidden />{f.question}</summary>
                    <div className="border-t border-border px-4 py-3"><HelpBody text={f.answer} /></div>
                  </details>
                ))}
              </div>
            </section>
          )}
          {error && <div className="mt-4"><Alert tone="danger">{error}</Alert></div>}
          {actions.feedback && (
            <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-border pt-4" data-testid="help-feedback">
              <span className="text-sm font-medium text-fg">Was this helpful?</span>
              <button type="button" onClick={() => sendVote(true)} aria-pressed={vote === true} className={buttonClass(vote === true ? 'primary' : 'secondary', 'sm')} data-testid="help-helpful-yes"><ThumbsUp className="size-3.5" aria-hidden />Yes</button>
              <button type="button" onClick={() => sendVote(false)} aria-pressed={vote === false} className={buttonClass(vote === false ? 'primary' : 'secondary', 'sm')} data-testid="help-helpful-no"><ThumbsDown className="size-3.5" aria-hidden />No</button>
              {vote === true && <span className="text-xs text-fg-muted" data-testid="help-feedback-thanks">Thanks for letting us know.</span>}
              {vote === false && (
                <div className="grid w-full gap-2" data-testid="help-feedback-why">
                  {whySent ? (
                    <p className="text-xs text-fg-muted" data-testid="help-feedback-thanks">Thank you. The SampCrew team reads every answer and improves the article.</p>
                  ) : (
                    <>
                      <label className="text-xs text-fg-muted" htmlFor={`why-${a.id}`}>What was missing or unclear?</label>
                      <textarea id={`why-${a.id}`} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-lg border border-border bg-surface p-2 text-sm text-fg outline-none focus:border-accent" placeholder="For example: it does not say where the button is." data-testid="help-feedback-comment" />
                      <div><button type="button" onClick={sendWhy} disabled={pending || !why.trim()} className={buttonClass('primary', 'sm')} data-testid="help-feedback-send">Send</button></div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      </article>
      <aside className="grid h-fit gap-4 lg:sticky lg:top-4">
        {a.related.length > 0 && (
          <Card className="p-2" data-testid="help-related">
            <div className="px-3 pt-2"><SectionTitle title="Related articles" /></div>
            <div className="grid">{a.related.map((r) => <ArticleRow key={r.id} a={r} />)}</div>
          </Card>
        )}
        {raise && (
          <Card className="p-4">
            <h2 className="text-sm font-semibold text-fg">Need more help?</h2>
            <p className="mt-1 text-xs text-fg-muted">Tell us what is not working. The conversation continues in SampConnect.</p>
            <Link href={`${queriesBase}/new?article=${a.id}${a.href ? `&page=${encodeURIComponent(a.href)}` : ''}${a.feature ? `&feature=${encodeURIComponent(a.feature)}` : ''}`} className={cn(buttonClass('primary', 'sm'), 'mt-3 w-full')} data-testid="help-raise-link"><MessageSquarePlus className="size-3.5" aria-hidden />Submit a Question</Link>
          </Card>
        )}
        <Link href={`${base}/categories/${a.categoryKey}`} className="text-xs font-medium text-accent hover:underline">More in {a.categoryName}</Link>
      </aside>
    </div>
  );
}

/** System status: known issues, maintenance and resolved bugs published by the SampCrew team, current ones first. */
export function HelpStatusView({ notices }: { notices: HelpNoticeView[] }) {
  const { base } = useHelpCentre();
  const current = notices.filter((n) => n.active);
  const past = notices.filter((n) => !n.active);
  return (
    <div className="grid gap-5" data-testid="help-status">
      <Crumbs items={[{ label: 'Help & Support', href: base }, { label: 'System status' }]} />
      <div>
        <h1 className="text-xl font-semibold text-fg">System status</h1>
        <p className="mt-1 text-sm text-fg-muted">Known issues, planned maintenance and recently fixed problems, published by the SampCrew team.</p>
      </div>
      {current.length ? (
        <section className="grid gap-3" aria-label="Current">
          <SectionTitle icon={<Activity className="size-4" />} title="Happening now" />
          {current.map((n) => <HelpNoticeCard key={n.id} n={n} />)}
        </section>
      ) : (
        <Card className="flex items-center gap-3 p-4" data-testid="help-status-ok">
          <CheckCircle2 className="size-5 text-success" aria-hidden />
          <span className="text-sm text-fg">No known issues or maintenance right now.</span>
        </Card>
      )}
      {past.length > 0 && (
        <section className="grid gap-3" aria-label="Recent">
          <SectionTitle icon={<Clock3 className="size-4" />} title="Resolved in the last 30 days" />
          {past.map((n) => <HelpNoticeCard key={n.id} n={n} />)}
        </section>
      )}
    </div>
  );
}

/** Interactive walkthroughs the person can take again; `start` opens the page with the walkthrough running. */
export function HelpWalkthroughListView({ items }: { items: (HelpWalkthroughView & { seen: boolean })[] }) {
  const { base, Link } = useHelpCentre();
  return (
    <div className="grid gap-5" data-testid="help-walkthroughs">
      <Crumbs items={[{ label: 'Help & Support', href: base }, { label: 'Interactive tutorials' }]} />
      <div>
        <h1 className="text-xl font-semibold text-fg">Interactive tutorials</h1>
        <p className="mt-1 text-sm text-fg-muted">Short walkthroughs that point at the real buttons on each page. They open by themselves the first time you visit a module; start one again here at any time.</p>
      </div>
      {items.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((w) => (
            <li key={w.key}>
              <Card className="flex h-full flex-col gap-2 p-4" data-testid="help-walkthrough" data-key={w.key}>
                <div className="flex items-center gap-2">
                  <PlayCircle className="size-4 text-accent" aria-hidden />
                  <span className="text-[14px] font-semibold text-fg">{w.title}</span>
                  {w.seen ? <Badge tone="success" className="ml-auto">Done</Badge> : <Badge tone="info" className="ml-auto">New</Badge>}
                </div>
                <p className="text-xs text-fg-muted">{w.steps.length} step{w.steps.length === 1 ? '' : 's'} · {w.steps.map((x) => x.title).slice(0, 3).join(', ')}{w.steps.length > 3 ? '…' : ''}</p>
                <Link href={`${w.route}${w.route.includes('?') ? '&' : '?'}tour=${w.key}`} className={cn(buttonClass('secondary', 'sm'), 'mt-auto w-fit')} data-testid="help-walkthrough-start">{w.seen ? 'Take it again' : 'Start'}</Link>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<PlayCircle className="size-5" />} title="No tutorials for your workspace yet" description="Tutorials appear here for the modules you can use." />
      )}
    </div>
  );
}
