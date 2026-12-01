import { ANNOUNCEMENT_THEME_SPECS, themeGradient, type AnnouncementTheme } from '@crew/contracts';
import { Avatar, cn } from '@crew/ui';
import { Download, Eye, FileArchive, FileSpreadsheet, FileText, FileType2, Image as ImageIcon, Paperclip, Presentation } from 'lucide-react';
import Link from '@/components/app-link';
import type { CSSProperties, ReactNode } from 'react';
import { PersonTags } from '@/components/person-tags';
import { RichTextView } from '@/components/rich-text';

export interface PostFile { id: string; name: string; type: string; size: number; href: string }

/** What the post parts need from an announcement (feed item, full post, composer preview). */
export interface PostLike {
  title: string;
  summary: string;
  theme: AnnouncementTheme;
  cover: PostFile | null;
  categoryLabel: string;
  priority: 'normal' | 'important' | 'urgent';
  html: string | null;
  body: string;
  files: PostFile[];
  publishedAt?: string | null;
  publishedByName?: string | null;
  pinned?: boolean;
}

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const coverSrc = (f: PostFile) => `${f.href}?view=1`;

/** The banner background: the theme's gradient, or the member's own theme colours for a plain post. */
export function bannerStyle(theme: AnnouncementTheme): CSSProperties {
  return theme === 'none' ? { backgroundImage: 'var(--neon-gradient)', backgroundColor: 'var(--color-accent)' } : { backgroundImage: themeGradient(theme), backgroundColor: ANNOUNCEMENT_THEME_SPECS[theme].colors[1] };
}

/**
 * The top of a post: the cover picture when there is one (with the theme's colours fading in under the title), else
 * the designed banner with the theme's motif. White text always sits on a dark enough background.
 */
export function PostBanner({ post, size: s = 'card', children }: { post: Pick<PostLike, 'theme' | 'cover' | 'title'>; size?: 'card' | 'hero' | 'full'; children?: ReactNode }) {
  const motif = ANNOUNCEMENT_THEME_SPECS[post.theme]?.motif ?? '📣';
  const height = s === 'full' ? 'min-h-64 sm:min-h-80' : s === 'hero' ? 'min-h-52 sm:min-h-64' : 'min-h-36';
  return (
    <div className={cn('crew-post-banner relative isolate flex flex-col justify-end overflow-hidden text-white', height)} style={bannerStyle(post.theme)} data-testid="post-banner" data-theme-name={post.theme}>
      {post.cover ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed, per-person file; next/image cannot fetch it */}
          <img src={coverSrc(post.cover)} alt="" className="absolute inset-0 -z-10 size-full object-cover" data-testid="post-cover" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
        </>
      ) : (
        <span aria-hidden className={cn('crew-post-motif pointer-events-none absolute -z-10 select-none', s === 'card' ? 'right-3 top-2 text-6xl' : 'right-6 top-4 text-8xl sm:text-9xl')}>{motif}</span>
      )}
      {children}
    </div>
  );
}

/** Coloured tile for an attachment's kind. */
function fileKind(f: PostFile): { icon: typeof FileText; tone: string; label: string } {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  if (f.type.startsWith('image/')) return { icon: ImageIcon, tone: 'bg-fuchsia-600', label: 'Picture' };
  if (ext === 'pdf') return { icon: FileType2, tone: 'bg-red-600', label: 'PDF' };
  if (['doc', 'docx', 'txt', 'rtf'].includes(ext)) return { icon: FileText, tone: 'bg-blue-600', label: ext === 'txt' ? 'Text' : 'Word' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { icon: FileSpreadsheet, tone: 'bg-emerald-600', label: ext === 'csv' ? 'CSV' : 'Excel' };
  if (['ppt', 'pptx'].includes(ext)) return { icon: Presentation, tone: 'bg-orange-600', label: 'PowerPoint' };
  if (ext === 'zip') return { icon: FileArchive, tone: 'bg-amber-600', label: 'ZIP' };
  return { icon: Paperclip, tone: 'bg-slate-600', label: 'File' };
}
const VIEWABLE = /\.(pdf|png|jpe?g|webp|gif|txt)$/i;

/** Attachments as tiles: pictures show a preview, other files a coloured icon; each opens or downloads. */
export function PostFiles({ files }: { files: PostFile[] }) {
  if (!files.length) return null;
  return (
    <section aria-label="Attachments" className="grid gap-3" data-testid="announcement-files">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Paperclip className="size-4" aria-hidden /> Attachments <span className="font-normal text-fg-muted">({files.length})</span></h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {files.map((f) => {
          const k = fileKind(f);
          const viewable = VIEWABLE.test(f.name);
          return (
            <li key={f.id} className="group flex items-center gap-3 overflow-hidden rounded-xl border border-border bg-surface p-2.5 transition hover:border-accent/50 hover:shadow-sm">
              {f.type.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed per-person file
                <img src={coverSrc(f)} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className={cn('grid size-12 shrink-0 place-items-center rounded-lg text-white', k.tone)}><k.icon className="size-6" aria-hidden /></span>
              )}
              <div className="min-w-0 flex-1">
                <a href={viewable ? `${f.href}?view=1` : f.href} {...(viewable ? { target: '_blank', rel: 'noopener' } : { download: f.name })} className="block truncate text-[0.8125rem] font-medium hover:text-accent hover:underline" data-testid="announcement-file" title={viewable ? `Open ${f.name}` : `Download ${f.name}`}>
                  {f.name}
                </a>
                <span className="text-xs text-fg-muted">{k.label} · {size(f.size)}</span>
              </div>
              <div className="flex shrink-0 gap-1">
                {viewable && <a href={`${f.href}?view=1`} target="_blank" rel="noopener" className="rounded-md p-1.5 text-fg-subtle hover:bg-bg-subtle hover:text-accent" aria-label={`Open ${f.name}`} title="Open"><Eye className="size-4" /></a>}
                <a href={f.href} download={f.name} className="rounded-md p-1.5 text-fg-subtle hover:bg-bg-subtle hover:text-accent" aria-label={`Download ${f.name}`} title="Download"><Download className="size-4" /></a>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The full post: banner with the subject, who posted it and when, the summary, the body and the attachments. */
export function PostArticle({ post, badges, children }: { post: PostLike; badges?: ReactNode; children?: ReactNode }) {
  return (
    <article className="crew-card overflow-hidden rounded-2xl border border-border bg-surface shadow-sm" data-testid="announcement-post">
      <PostBanner post={post} size="full">
        <div className="relative px-5 pb-6 pt-16 sm:px-10 sm:pb-8">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className="rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-sm">{post.categoryLabel}</span>
            {post.priority !== 'normal' && <span className={cn('rounded-full px-2.5 py-1', post.priority === 'urgent' ? 'bg-red-600' : 'bg-amber-500 text-black')}>{post.priority === 'urgent' ? 'Urgent' : 'Important'}</span>}
            {post.pinned && <span className="rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-sm">Pinned</span>}
          </div>
          <h1 className="mt-3 max-w-3xl text-2xl font-bold leading-tight tracking-tight drop-shadow-sm sm:text-4xl" data-testid="post-title">{post.title}</h1>
          {post.summary && <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-white/90 sm:text-base">{post.summary}</p>}
        </div>
      </PostBanner>
      <div className="grid gap-6 px-5 py-6 sm:px-10 sm:py-8">
        {(post.publishedByName || post.publishedAt || badges) && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
            {post.publishedByName && <Avatar name={post.publishedByName} size={36} />}
            <div className="text-[0.8125rem] leading-tight">
              {post.publishedByName && <div className="flex flex-wrap items-center gap-1.5 font-semibold">{post.publishedByName}<PersonTags name={post.publishedByName} /></div>}
              {post.publishedAt && <div className="text-fg-muted" suppressHydrationWarning>{dateLabel(post.publishedAt)}</div>}
            </div>
            {badges && <div className="ml-auto flex flex-wrap gap-1.5">{badges}</div>}
          </div>
        )}
        {post.html ? <RichTextView html={post.html} className="prose-post" /> : <div className="prose-post whitespace-pre-wrap">{post.body}</div>}
        <PostFiles files={post.files} />
        {children}
      </div>
    </article>
  );
}

/** A post on the feed: banner (cover or theme), subject, summary or the start of the text, who and when. */
export function PostCard({ post, href, featured = false, badges }: { post: PostLike & { id: string }; href: string; featured?: boolean; badges?: ReactNode }) {
  const teaser = post.summary || post.body;
  return (
    <article className={cn('crew-card group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-sm transition hover:-translate-y-0.5 hover:shadow-md', featured && 'sm:col-span-2')} data-testid="announcement-card">
      <PostBanner post={post} size={featured ? 'hero' : 'card'}>
        <div className={cn('relative flex flex-wrap items-center gap-1.5 px-4 pb-3 pt-10 text-[0.6875rem] font-medium', featured && 'sm:px-6 sm:pb-5')}>
          <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur-sm">{post.categoryLabel}</span>
          {post.priority !== 'normal' && <span className={cn('rounded-full px-2 py-0.5', post.priority === 'urgent' ? 'bg-red-600' : 'bg-amber-500 text-black')}>{post.priority === 'urgent' ? 'Urgent' : 'Important'}</span>}
          {post.pinned && <span className="rounded-full bg-white/20 px-2 py-0.5 backdrop-blur-sm">Pinned</span>}
          {featured && <h2 className="mt-2 w-full text-xl font-bold leading-snug drop-shadow-sm sm:text-3xl">{post.title}</h2>}
        </div>
      </PostBanner>
      <div className="flex flex-1 flex-col gap-2 p-4 sm:p-5">
        {!featured && <h2 className="text-base font-semibold leading-snug">{post.title}</h2>}
        {badges && <div className="flex flex-wrap gap-1.5">{badges}</div>}
        <p className={cn('whitespace-pre-line text-[0.8125rem] leading-relaxed text-fg-muted', featured ? 'line-clamp-3 sm:text-[0.9375rem]' : 'line-clamp-3')}>{teaser}</p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs text-fg-subtle">
          {post.publishedByName && <Avatar name={post.publishedByName} size={22} />}
          <span suppressHydrationWarning>{post.publishedByName ? `${post.publishedByName} · ` : ''}{post.publishedAt ? dateLabel(post.publishedAt) : ''}</span>{post.publishedByName && <PersonTags name={post.publishedByName} max={1} />}
          {post.files.length > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="size-3" aria-hidden />{post.files.length}</span>}
          <span className="ml-auto font-medium text-accent group-hover:underline">Read more →</span>
        </div>
      </div>
      {/* The whole card opens the post. */}
      <Link href={href} className="absolute inset-0" aria-label={`Read ${post.title}`}><span className="sr-only">{post.title}</span></Link>
    </article>
  );
}

