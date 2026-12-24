import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  HELP_AUDIENCE_LABEL,
  HELP_ARTICLE_KINDS,
  HELP_CONTENT_STATUS_LABEL,
  HELP_DEFAULT_SETTINGS,
  HELP_OTHER_CATEGORY,
  helpAudiencesFor,
  type HelpArticleInput,
  type HelpArticleKind,
  type HelpArticleSummary,
  type HelpArticleView,
  type HelpAudience,
  type HelpCategoryInput,
  type HelpCategoryView,
  type HelpHome,
  type HelpIcon,
  type HelpInsights,
  type HelpPriority,
  type HelpContentStatus,
  type HelpRevisionView,
  type HelpFeedbackRow,
  type HelpFaqItem,
  type HelpTroubleshooting,
  type HelpResolution,
  type HelpQueryCategoryInput,
  type HelpQueryCategoryView,
  type HelpSearchQuery,
  type HelpSearchResult,
  type HelpSettings,
  type HelpStep,
  type PublicHelpArticle,
  type PublicHelpEntry,
  type PublicHelpHome,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { grantsFor, type Subject } from '../../platform/authz/policy';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type AnyTx, type PlatformTx, type TenantTx } from '../../platform/database/mongo.service';
import { EntitlementsService } from '../../platform/entitlements/entitlements.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { StorageService } from '../../platform/storage/storage.service';
import type { UploadedFile } from '../documents/documents.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const at = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);
const PRIORITY_RANK: Record<HelpPriority, number> = { normal: 0, high: 1, critical: 2 };
/** Help pictures are stored under this space (storage keys are <space>/<file>). */
const HELP_MEDIA_SPACE = '00000000-0000-4000-8000-000000000001';
export const HELP_MEDIA_MAX_BYTES = 5 * 1024 * 1024;

/** The picture type from its first bytes (never from the name or the browser's word for it). */
export function sniffImage(b: Buffer): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 6 && (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a')) return 'image/gif';
  return null;
}

/** The category of product updates ("What's New"). */
export const WHATS_NEW_CATEGORY = 'whats-new';

/** Who is looking: their level and what lets them see an article (features and permissions). */
export interface HelpViewer {
  level: HelpAudience;
  audiences: HelpAudience[];
  /** The reader's company (null: Console Admin, who sees every company's targeted content, or the public). */
  tenantId: string | null;
  /** null for a Console Admin: every feature and permission counts as held. */
  features: Set<string> | null;
  subject: Subject | null;
}

/** Whether a viewer may see an item with these audiences, feature and permission. */
export function visibleTo(
  v: HelpViewer,
  item: { audiences?: string[] | null; feature?: string | null; permission?: string | null; status?: string; deleted_at?: unknown; publish_at?: Date | string | null; internal?: boolean | null; tenant_id?: string | null; target_tenant_ids?: string[] | null },
): boolean {
  if (item.deleted_at || !isLive(item)) return false;
  // Internal: the Console Admin team only, whatever the levels say.
  if (item.internal && v.level !== 'console') return false;
  // A company's own article: only that company (the Console sees it in the manager, not in its own help centre).
  if (item.tenant_id && item.tenant_id !== v.tenantId) return false;
  // Sent to selected companies: only those (never the public page).
  if (item.target_tenant_ids?.length && v.level !== 'console' && (!v.tenantId || !item.target_tenant_ids.includes(v.tenantId))) return false;
  if (!(item.audiences ?? []).some((a) => v.audiences.includes(a as HelpAudience))) return false;
  if (v.features && item.feature && !v.features.has(item.feature)) return false;
  // A permission counts when the person holds any grant of it (pages that need two-step verification ask for it there).
  if (v.subject && item.permission && !grantsFor(v.subject, item.permission).length) return false;
  return true;
}

/** Published, or scheduled with its time come (the scheduler publishes it within a minute; readers do not wait). */
export function isLive(item: { status?: string; publish_at?: Date | string | null }): boolean {
  if (item.status === 'published') return true;
  return item.status === 'scheduled' && !!item.publish_at && new Date(item.publish_at).getTime() <= Date.now();
}

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s_-]/gu, ' ').split(/[\s_-]+/).filter((w) => w.length > 1);
const STOP = new Set(['the', 'and', 'for', 'how', 'can', 'what', 'why', 'does', 'do', 'is', 'my', 'to', 'of', 'in', 'on', 'an', 'it', 'me', 'we', 'our', 'with', 'where', 'who', 'when', 'are', 'am', 'be', 'this', 'that', 'there', 'from']);

/**
 * Search score of an article for a question: words found in the title count most, then keywords and the category,
 * then the summary, then the body and steps. A word matches the start of a word ("approv" finds "approval"), and the
 * whole phrase in the title or keywords adds a bonus, so error messages and feature names find their article.
 */
/** Quick starts in the order of the levels the viewer covers (own level first, then the levels below), one each. */
function quickstartsFor(v: HelpViewer, list: Doc[]): Doc[] {
  const out: Doc[] = [];
  for (const level of v.audiences) {
    const pick = list.filter((a) => (a.audiences ?? []).includes(level) && !out.includes(a)).sort((x, y) => Number((x.audiences ?? []).length) - Number((y.audiences ?? []).length) || (x.sort ?? 0) - (y.sort ?? 0))[0];
    if (pick) out.push(pick);
  }
  return out.slice(0, 3);
}

export function scoreArticle(a: { title: string; summary: string; body: string; keywords: string[]; steps: { title: string; body: string }[] }, category: string, q: string): number {
  const phrase = q.trim().toLowerCase();
  const terms = [...new Set(words(q).filter((w) => !STOP.has(w)))];
  if (!terms.length && !phrase) return 0;
  const fields: [string[], number][] = [
    [words(a.title), 6],
    [a.keywords.flatMap(words), 5],
    [words(category), 3],
    [words(a.summary), 2],
    [words(`${a.body} ${a.steps.map((s) => `${s.title} ${s.body}`).join(' ')}`), 1],
  ];
  let score = 0;
  let matched = 0;
  for (const t of terms) {
    let best = 0;
    for (const [list, weight] of fields) {
      if (list.some((w) => w === t)) best = Math.max(best, weight * 2);
      else if (t.length >= 3 && list.some((w) => w.startsWith(t))) best = Math.max(best, weight);
    }
    if (best) matched += 1;
    score += best;
  }
  if (terms.length && !matched) return 0;
  // Every word found counts more than many hits of one word.
  score *= terms.length ? matched / terms.length : 1;
  if (phrase.length >= 4) {
    if (a.title.toLowerCase().includes(phrase)) score += 20;
    if (a.keywords.some((k) => k.toLowerCase().includes(phrase) || phrase.includes(k.toLowerCase()))) score += 12;
    if (a.body.toLowerCase().includes(phrase)) score += 4;
  }
  return Math.round(score * 10) / 10;
}

/** A short piece of the text around the first word found, for search results. */
function snippet(a: Doc, q: string): string {
  const text = [a.summary, a.body, ...(a.steps as HelpStep[]).map((s) => `${s.title}: ${s.body}`)].filter(Boolean).join(' ').replace(/\s+/g, ' ');
  const terms = words(q).filter((w) => !STOP.has(w));
  const low = text.toLowerCase();
  const at = terms.map((t) => low.indexOf(t)).filter((i) => i >= 0).sort((x, y) => x - y)[0] ?? 0;
  const start = Math.max(0, at - 60);
  return `${start ? '…' : ''}${text.slice(start, start + 220).trim()}${text.length > start + 220 ? '…' : ''}`;
}

/**
 * Active members of a company at these levels: Super Workspace (super_workspace role), HR Workspace (hr_workspace
 * role) and Employee Workspace (everyone else).
 */
export async function membersAtLevels(tx: AnyTx, tenantId: string, levels: ('super' | 'hr' | 'employee')[]): Promise<string[]> {
  const roles = await tx.collection('roles').find({ tenant_id: tenantId, is_system: true, key: { $in: ['super_workspace', 'hr_workspace'] } }, { projection: { key: 1 } });
  const roleKey = new Map(roles.map((r) => [r.id as string, r.key as string]));
  const assigns = roles.length ? await tx.collection('role_assignments').find({ tenant_id: tenantId, role_id: { $in: [...roleKey.keys()] } }, { projection: { membership_id: 1, role_id: 1 } }) : [];
  const level = new Map<string, 'super' | 'hr'>();
  for (const a of assigns) {
    const k = roleKey.get(a.role_id);
    if (k === 'super_workspace') level.set(a.membership_id, 'super');
    else if (k === 'hr_workspace' && level.get(a.membership_id) !== 'super') level.set(a.membership_id, 'hr');
  }
  const members = await tx.collection('memberships').find({ tenant_id: tenantId, status: 'active' }, { projection: { id: 1 } });
  return members.map((m) => m.id as string).filter((id) => levels.includes(level.get(id) ?? 'employee'));
}

/** A troubleshooting record's parts, with defaults for older articles. */
export function troubleshootingView(t: Doc | null | undefined): HelpTroubleshooting {
  return { symptoms: (t?.symptoms as string[]) ?? [], causes: (t?.causes as string[]) ?? [], resolution: (t?.resolution as HelpResolution) ?? 'verified', contactWhen: (t?.contact_when as string) ?? (t?.contactWhen as string) ?? '' };
}

/** Who wrote an article, as readers see it: the company's own Super Workspace or the SampCrew Support team (a person's name only in the Console). */
function authorLabel(a: Doc): string {
  if (a.tenant_id) return a.author_name ? `${a.author_name} (Super Workspace)` : 'Your Super Workspace';
  return 'SampCrew Support';
}

function settingsView(row: Doc | undefined): HelpSettings {
  if (!row) return { ...HELP_DEFAULT_SETTINGS };
  return { attachments: row.attachments !== false, reopenDays: (row.reopen_days as number) ?? 14, escalation: row.escalation !== false, welcome: (row.welcome as string) || HELP_DEFAULT_SETTINGS.welcome };
}

/**
 * Help & Support content: the help centre each person sees (filtered on the server by level, features and
 * permissions), search, articles with "Was this helpful?" and tutorial progress, and the Console's content manager.
 */
@Injectable()
export class HelpContentService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly storage: StorageService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.CREW_DISABLE_DISPATCHER === 'true') return;
    // Scheduled articles publish themselves (readers already see them from their time; this records it).
    this.timer = setInterval(() => void this.publishDue().catch(() => undefined), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------------------------------------- the viewer

  /** The level of a workspace member: Super Workspace, HR Workspace (any grant) or Employee Workspace. */
  static levelOf(subject: Subject): Exclude<HelpAudience, 'console' | 'public'> {
    if (subject.grants.some((g) => g.roleKey === 'super_workspace')) return 'super';
    if (subject.grants.some((g) => g.roleKey === 'hr_workspace')) return 'hr';
    return 'employee';
  }

  async tenantViewer(tx: TenantTx): Promise<HelpViewer> {
    const subject = await this.authz.subject(tx);
    const ent = await this.entitlements.current(tx);
    const level = HelpContentService.levelOf(subject);
    return { level, audiences: helpAudiencesFor(level), tenantId: tx.tenantId, features: ent.features, subject };
  }

  consoleViewer(): HelpViewer {
    return { level: 'console', audiences: ['console'], tenantId: null, features: null, subject: null };
  }

  /** Someone who has not signed in: only content with the public audience (no feature or permission can be held). */
  publicViewer(): HelpViewer {
    return { level: 'public', audiences: ['public'], tenantId: null, features: new Set<string>(), subject: null };
  }

  // ------------------------------------------------------------------------------------------- loading

  private async load(tx: AnyTx, v?: HelpViewer) {
    // One after the other: a transaction's session cannot run two commands at once.
    const cats = await tx.collection('help_categories').find({ deleted_at: null }, { sort: { sort: 1, name: 1 } });
    // A reader only needs live articles of SampCrew and of their own company.
    const scope = v ? { status: { $in: ['published', 'scheduled'] }, tenant_id: { $in: [null, ...(v.tenantId ? [v.tenantId] : [])] } } : {};
    const arts = await tx.collection('help_articles').find({ deleted_at: null, ...scope }, { sort: { pinned: -1, sort: 1, title: 1 } });
    return { cats, arts };
  }

  /** The categories and articles the viewer may see. A category hidden from them hides its articles too. */
  async visible(tx: AnyTx, v: HelpViewer) {
    const { cats, arts } = await this.load(tx, v);
    const byId = new Map(cats.map((c) => [c.id as string, c]));
    const catOk = (c: Doc | undefined): boolean => !!c && visibleTo(v, c) && (!c.parent_id || catOk(byId.get(c.parent_id)));
    const okCats = cats.filter(catOk);
    const okIds = new Set(okCats.map((c) => c.id as string));
    const okArts = arts.filter((a) => okIds.has(a.category_id) && visibleTo(v, a));
    return { cats: okCats, arts: okArts, byId };
  }

  private summary(a: Doc, byId: Map<string, Doc>): HelpArticleSummary {
    const c = byId.get(a.category_id);
    return {
      id: a.id, slug: a.slug, categoryId: a.category_id, categoryKey: (c?.key as string) ?? '', categoryName: (c?.name as string) ?? '',
      kind: a.kind as HelpArticleKind, title: a.title, summary: a.summary ?? '', audiences: a.audiences ?? [], href: a.href ?? null,
      hasVideo: !!a.video_url || /(^|\n)@video\s+https:\/\//.test(a.body ?? ''), steps: (a.steps as unknown[] | undefined)?.length ?? 0,
      icon: ((a.icon as HelpIcon | null) ?? (c?.icon as HelpIcon | undefined)) || 'book',
      featured: !!a.featured, pinned: !!a.pinned, priority: (a.priority as HelpPriority) ?? 'normal', org: !!a.tenant_id,
      resolution: a.kind === 'troubleshooting' ? ((a.troubleshooting?.resolution as HelpResolution | undefined) ?? 'verified') : null,
      feature: a.feature ?? null, updatedAt: iso(a.updated_at ?? a.created_at)!,
    };
  }

  private categoryViews(cats: Doc[], arts: Doc[]): HelpCategoryView[] {
    const direct = new Map<string, number>();
    for (const a of arts) direct.set(a.category_id, (direct.get(a.category_id) ?? 0) + 1);
    const children = new Map<string, string[]>();
    for (const c of cats) if (c.parent_id) children.set(c.parent_id, [...(children.get(c.parent_id) ?? []), c.id]);
    const total = (id: string): number => (direct.get(id) ?? 0) + (children.get(id) ?? []).reduce((n, k) => n + total(k), 0);
    return cats.map((c) => ({
      id: c.id, key: c.key, name: c.name, description: c.description ?? '', icon: (c.icon as HelpIcon) ?? 'book', parentId: c.parent_id ?? null,
      audiences: c.audiences ?? [], feature: c.feature ?? null, sort: c.sort ?? 100, status: c.status, count: total(c.id), builtin: !!c.builtin_key,
    }));
  }

  private async settings(tx: AnyTx): Promise<HelpSettings> {
    return settingsView(await tx.collection('help_settings').findOne({ key: 'default' }));
  }

  // ------------------------------------------------------------------------------------------- the help centre

  /** The help centre's front page for the viewer. `queries` is filled in by the caller (it knows the inbox rules). */
  async homeIn(tx: AnyTx, v: HelpViewer, membershipId: string | null): Promise<Omit<HelpHome, 'queries' | 'notices' | 'manage'>> {
    const { cats, arts, byId } = await this.visible(tx, v);
    const categories = this.categoryViews(cats, arts).filter((c) => c.count > 0);
    const sum = (a: Doc) => this.summary(a, byId);
    const ownLevelFirst = (list: Doc[]) => [...list].sort((x, y) => Number((y.audiences ?? []).includes(v.level)) - Number((x.audiences ?? []).includes(v.level)) || (x.sort ?? 0) - (y.sort ?? 0));
    const ofKind = (k: HelpArticleKind) => arts.filter((a) => a.kind === k);
    let popular: Doc[] = [];
    let recent: Doc[] = [];
    if (membershipId) {
      const visibleIds = new Set(arts.map((a) => a.id as string));
      const tops = await (tx as TenantTx).collection('help_activity').aggregate([
        { $match: { views: { $gt: 0 } } },
        { $group: { _id: '$article_id', views: { $sum: '$views' }, people: { $sum: 1 } } },
        { $sort: { people: -1, views: -1 } },
        { $limit: 40 },
      ]);
      const byArt = new Map(arts.map((a) => [a.id as string, a]));
      popular = tops.map((t) => byArt.get((t._id ?? t.id) as string)).filter((a): a is Doc => !!a && visibleIds.has(a.id)).slice(0, 6);
      const mine = await (tx as TenantTx).collection('help_activity').find({ membership_id: membershipId, last_viewed_at: { $ne: null } }, { sort: { last_viewed_at: -1 }, limit: 20 });
      recent = mine.map((m) => byArt.get(m.article_id)).filter((a): a is Doc => !!a).slice(0, 6);
    }
    // Popular falls back to the most useful FAQs while nobody has read anything yet.
    if (!popular.length) popular = ownLevelFirst(ofKind('faq')).slice(0, 6);
    const recommended = ownLevelFirst(arts.filter((a) => ['guide', 'tutorial'].includes(a.kind) && (a.audiences ?? []).includes(v.level)))
      .concat(ownLevelFirst(arts.filter((a) => ['guide', 'tutorial'].includes(a.kind) && !(a.audiences ?? []).includes(v.level))))
      .slice(0, 6);
    const counts = Object.fromEntries(HELP_ARTICLE_KINDS.map((k) => [k, ofKind(k).length])) as Record<HelpArticleKind, number>;
    const settings = await this.settings(tx);
    const featured = [...arts.filter((a) => a.pinned), ...arts.filter((a) => a.featured && !a.pinned)]
      .sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned) || PRIORITY_RANK[(y.priority as HelpPriority) ?? 'normal'] - PRIORITY_RANK[(x.priority as HelpPriority) ?? 'normal'] || (x.sort ?? 0) - (y.sort ?? 0))
      .slice(0, 6);
    // Popular questions: the FAQs people really open most; the first FAQs while nobody has opened any.
    const viewedFaqs = popular.filter((a) => a.kind === 'faq');
    const popularQuestions = (viewedFaqs.length >= 3 ? viewedFaqs : [...viewedFaqs, ...ownLevelFirst(ofKind('faq')).filter((a) => !viewedFaqs.includes(a))]).slice(0, 6);
    const changedAt = (a: Doc) => at(a.published_at && at(a.published_at) > at(a.updated_at) ? a.published_at : (a.updated_at ?? a.created_at));
    const recentlyUpdated = arts.filter((a) => a.kind !== 'feature').sort((x, y) => changedAt(y) - changedAt(x)).slice(0, 6);
    const whatsNew = cats.find((c) => c.key === WHATS_NEW_CATEGORY);
    return {
      featured: featured.map(sum),
      popularQuestions: popularQuestions.map(sum),
      recentlyUpdated: recentlyUpdated.map(sum),
      extra: {
        videos: arts.filter((a) => this.summary(a, byId).hasVideo).length,
        whatsNew: whatsNew ? arts.filter((a) => a.category_id === whatsNew.id).length : 0,
        troubleshooting: counts.troubleshooting,
      },
      level: v.level, levelLabel: HELP_AUDIENCE_LABEL[v.level], welcome: settings.welcome, settings,
      categories,
      quickstarts: quickstartsFor(v, ofKind('quickstart')).map(sum),
      recommended: recommended.map(sum),
      faqs: ownLevelFirst(ofKind('faq')).slice(0, 8).map(sum),
      popular: popular.map(sum),
      recent: recent.map(sum),
      tutorials: ownLevelFirst(ofKind('tutorial')).slice(0, 6).map(sum),
      counts,
    };
  }

  async searchIn(tx: AnyTx, v: HelpViewer, q: HelpSearchQuery): Promise<HelpSearchResult> {
    const { cats, arts, byId } = await this.visible(tx, v);
    let pool = arts;
    if (q.category) {
      const root = cats.find((c) => c.key === q.category);
      if (!root) return { items: [], total: 0 };
      const ids = new Set<string>([root.id]);
      for (let grew = true; grew;) {
        grew = false;
        for (const c of cats) if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
      }
      pool = pool.filter((a) => ids.has(a.category_id));
    }
    if (q.kind) pool = pool.filter((a) => a.kind === q.kind);
    if (q.feature) pool = pool.filter((a) => a.feature === q.feature || String(a.feature ?? '').startsWith(`${q.feature}.`) || byId.get(a.category_id)?.feature === q.feature);
    if (q.level) pool = pool.filter((a) => (a.audiences ?? []).includes(q.level));
    if (q.video) pool = pool.filter((a) => this.summary(a, byId).hasVideo);
    const page = q.page?.split('?')[0]?.replace(/\/+$/, '') || null;
    const pageBonus = (a: Doc) => {
      if (!page || !a.href) return 0;
      const h = String(a.href).split('?')[0]!.replace(/\/+$/, '') || '/';
      if (h === page) return 30;
      return h !== '/' && page.startsWith(`${h}/`) ? 15 : 0;
    };
    const scored = pool.map((a) => {
      const cat = byId.get(a.category_id);
      const s = q.q ? scoreArticle({ title: a.title, summary: a.summary ?? '', body: a.body ?? '', keywords: a.keywords ?? [], steps: a.steps ?? [] }, `${cat?.name ?? ''}`, q.q) : 1;
      return { a, score: s > 0 ? s + pageBonus(a) : 0 };
    }).filter((x) => x.score > 0 && (q.q || !page || pageBonus(x.a) > 0 || q.category || q.kind || q.feature || q.level || q.video));
    scored.sort((x, y) => y.score - x.score || (x.a.sort ?? 0) - (y.a.sort ?? 0));
    return { items: scored.slice(0, 50).map(({ a, score }) => ({ ...this.summary(a, byId), score, snippet: snippet(a, q.q ?? '') })), total: scored.length };
  }

  async categoryIn(tx: AnyTx, v: HelpViewer, key: string) {
    const { cats, arts, byId } = await this.visible(tx, v);
    const views = this.categoryViews(cats, arts);
    const c = views.find((x) => x.key === key);
    if (!c || c.count === 0) throw Errors.notFound('Help category');
    const parent = c.parentId ? views.find((x) => x.id === c.parentId) ?? null : null;
    return {
      category: c,
      parent,
      subcategories: views.filter((x) => x.parentId === c.id && x.count > 0),
      articles: arts.filter((a) => a.category_id === c.id).map((a) => this.summary(a, byId)),
    };
  }

  async articleIn(tx: AnyTx, v: HelpViewer, slug: string, membershipId: string | null): Promise<HelpArticleView> {
    const { arts, byId } = await this.visible(tx, v);
    const a = arts.find((x) => x.slug === slug);
    // Not visible (other level, feature off, no permission, draft) looks exactly like not there.
    if (!a) throw Errors.notFound('Help article');
    const bySlug = new Map(arts.map((x) => [x.slug as string, x]));
    let mine = { helpful: null as boolean | null, doneSteps: [] as number[], views: 0 };
    let helpful = { yes: 0, no: 0 };
    if (membershipId) {
      const t = tx as TenantTx;
      const row = await t.collection('help_activity').upsert(
        { membership_id: membershipId, article_id: a.id },
        { membership_id: membershipId, article_id: a.id, views: 1, last_viewed_at: new Date() },
        { $inc: { views: 1 }, $set: { last_viewed_at: new Date() } },
      );
      mine = { helpful: (row.helpful as boolean | null) ?? null, doneSteps: (row.done_steps as number[]) ?? [], views: row.views as number };
      // Views per day and level, for analytics by date.
      if (v.level === 'super' || v.level === 'hr' || v.level === 'employee') {
        const day = new Date().toISOString().slice(0, 10);
        await t.collection('help_article_daily').upsert({ article_id: a.id, day, level: v.level }, { article_id: a.id, day, level: v.level, views: 1 }, { $inc: { views: 1 } });
        if (!row.level) await t.collection('help_activity').updateOne({ id: row.id }, { $set: { level: v.level } });
      }
      helpful = { yes: await t.collection('help_activity').count({ article_id: a.id, helpful: true }), no: await t.collection('help_activity').count({ article_id: a.id, helpful: false }) };
    }
    const related = (a.related as string[] ?? []).map((s) => bySlug.get(s)).filter((x): x is Doc => !!x);
    // Fill up with articles of the same category, so every article leads somewhere.
    for (const x of arts) {
      if (related.length >= 4) break;
      if (x.id !== a.id && x.category_id === a.category_id && !related.includes(x)) related.push(x);
    }
    return {
      ...this.summary(a, byId),
      body: a.body ?? '', stepList: (a.steps as HelpStep[]) ?? [], videoUrl: a.video_url ?? null, imageUrl: a.image_url ?? null,
      keywords: a.keywords ?? [], permission: a.permission ?? null,
      notes: a.notes ?? '', faqs: (a.faqs as HelpFaqItem[]) ?? [], troubleshooting: a.kind === 'troubleshooting' ? troubleshootingView(a.troubleshooting) : null,
      version: (a.version as number) ?? 1, author: authorLabel(a), publishedAt: iso(a.published_at ?? a.publish_at),
      related: related.map((x) => this.summary(x, byId)), mine, helpful,
    };
  }

  // ------------------------------------------------------------------------------------------- workspace endpoints

  home() {
    return this.db.tenant(async (tx) => this.homeIn(tx, await this.tenantViewer(tx), requestContext.tenantActor().membershipId));
  }

  search(q: HelpSearchQuery) {
    return this.db.tenant(async (tx) => {
      const v = await this.tenantViewer(tx);
      const result = await this.searchIn(tx, v, q);
      // Counted for "most searched topics" and searches that found nothing: the words and the level, never who.
      const term = (q.q ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
      if (term.length >= 2 && v.level !== 'console' && v.level !== 'public') await tx.collection('help_searches').insert({ term, results: result.total, level: v.level });
      return result;
    });
  }

  /**
   * Search suggestions while typing: titles of articles the person can see that start with or contain the words,
   * and matching categories. Not counted as a search.
   */
  consoleSuggest(q: string) {
    return this.db.platform((tx) => this.suggestIn(tx, this.consoleViewer(), q));
  }

  suggest(q: string) {
    return this.db.tenant(async (tx) => this.suggestIn(tx, await this.tenantViewer(tx), q));
  }

  async suggestIn(tx: AnyTx, v: HelpViewer, q: string) {
    const phrase = q.trim().toLowerCase();
    if (phrase.length < 2) return { articles: [], categories: [] };
    const { cats, arts, byId } = await this.visible(tx, v);
    const scored = arts
      .map((a) => {
        const t = String(a.title).toLowerCase();
        const s = t.startsWith(phrase) ? 3 : t.split(/\s+/).some((w) => w.startsWith(phrase)) ? 2 : t.includes(phrase) ? 1 : (a.keywords ?? []).some((k: string) => k.toLowerCase().startsWith(phrase)) ? 0.5 : 0;
        return { a, s };
      })
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s || String(x.a.title).length - String(y.a.title).length)
      .slice(0, 6);
    const views = this.categoryViews(cats, arts).filter((c) => c.count > 0 && c.name.toLowerCase().includes(phrase)).slice(0, 3);
    return { articles: scored.map(({ a }) => this.summary(a, byId)), categories: views };
  }

  category(key: string) {
    return this.db.tenant(async (tx) => this.categoryIn(tx, await this.tenantViewer(tx), key));
  }

  article(slug: string) {
    return this.db.tenant(async (tx) => this.articleIn(tx, await this.tenantViewer(tx), slug, requestContext.tenantActor().membershipId));
  }

  /** The visible article by slug, for feedback and progress. */
  private async ownArticle(tx: TenantTx, slug: string) {
    const v = await this.tenantViewer(tx);
    const { arts } = await this.visible(tx, v);
    const a = arts.find((x) => x.slug === slug);
    if (!a) throw Errors.notFound('Help article');
    return a;
  }

  feedback(slug: string, helpful: boolean, comment: string | null = null) {
    return this.db.tenant(async (tx) => {
      const a = await this.ownArticle(tx, slug);
      const me = requestContext.tenantActor().membershipId;
      // "No" can say what was missing; it goes to the Console Admin team's feedback list (unreviewed again when changed).
      // When it was answered (analytics by date) and the reader's level (feedback by level).
      const level = HelpContentService.levelOf(await this.authz.subject(tx));
      const extra = { feedback_at: new Date(), level, ...(!helpful && comment ? { feedback_comment: comment, feedback_reviewed: false } : helpful ? { feedback_comment: null } : {}) };
      await tx.collection('help_activity').upsert({ membership_id: me, article_id: a.id }, { membership_id: me, article_id: a.id, helpful, ...extra }, { $set: { helpful, ...extra } });
      return { yes: await tx.collection('help_activity').count({ article_id: a.id, helpful: true }), no: await tx.collection('help_activity').count({ article_id: a.id, helpful: false }), helpful };
    });
  }

  progress(slug: string, step: number, done: boolean) {
    return this.db.tenant(async (tx) => {
      const a = await this.ownArticle(tx, slug);
      const count = (a.steps as unknown[] | undefined)?.length ?? 0;
      if (step >= count) throw Errors.badRequest('no_such_step', 'That step is not part of this guide');
      const me = requestContext.tenantActor().membershipId;
      const row = await tx.collection('help_activity').upsert({ membership_id: me, article_id: a.id }, { membership_id: me, article_id: a.id, done_steps: done ? [step] : [] });
      const set = new Set<number>((row.done_steps as number[]) ?? []);
      if (done) set.add(step); else set.delete(step);
      const doneSteps = [...set].sort((x, y) => x - y);
      await tx.collection('help_activity').updateOne({ id: row.id }, { $set: { done_steps: doneSteps } });
      return { doneSteps, total: count, complete: doneSteps.length === count };
    });
  }

  /** Active query categories, Other last. */
  async queryCategoriesIn(tx: AnyTx, all = false): Promise<HelpQueryCategoryView[]> {
    const rows = await tx.collection('help_query_categories').find({ deleted_at: null, ...(all ? {} : { active: true }) }, { sort: { sort: 1, label: 1 } });
    const views = rows.map((r) => ({ id: r.id, key: r.key, label: r.label, description: r.description ?? '', toConsole: !!r.to_console, active: r.active !== false, sort: r.sort ?? 100, builtin: !!r.builtin_key }));
    return [...views.filter((v) => v.key !== HELP_OTHER_CATEGORY), ...views.filter((v) => v.key === HELP_OTHER_CATEGORY)];
  }

  settingsIn(tx: AnyTx) {
    return this.settings(tx);
  }

  // ------------------------------------------------------------------------------------------- public Help & Support

  /**
   * The public Help & Support page, for anyone before signing in: feature briefs and FAQs with their text, articles
   * and guides. Read-only, and nothing about the reader is stored.
   */
  publicHome(): Promise<PublicHelpHome> {
    return this.db.platform(async (tx) => {
      const v = this.publicViewer();
      const { cats, arts, byId } = await this.visible(tx, v);
      const entry = (a: Doc): PublicHelpEntry => ({ ...this.summary(a, byId), body: a.body ?? '', keywords: a.keywords ?? [] });
      const ofKind = (...k: HelpArticleKind[]) => arts.filter((a) => k.includes(a.kind));
      const settings = await this.settings(tx);
      return {
        welcome: settings.welcome,
        categories: this.categoryViews(cats, arts).filter((c) => c.count > 0),
        features: ofKind('feature').map(entry),
        faqs: ofKind('faq', 'troubleshooting').map(entry),
        articles: ofKind('article').map((a) => this.summary(a, byId)),
        guides: ofKind('guide', 'tutorial', 'quickstart').map((a) => this.summary(a, byId)),
        counts: Object.fromEntries(HELP_ARTICLE_KINDS.map((k) => [k, ofKind(k).length])) as Record<HelpArticleKind, number>,
      };
    });
  }

  publicSearch(q: HelpSearchQuery) {
    return this.db.platform(async (tx) => this.searchIn(tx, this.publicViewer(), q));
  }

  publicArticle(slug: string): Promise<PublicHelpArticle> {
    return this.db.platform(async (tx) => {
      const { mine: _mine, helpful: _helpful, ...rest } = await this.articleIn(tx, this.publicViewer(), slug, null);
      return rest;
    });
  }

  // ------------------------------------------------------------------------------------------- Console: own help

  consoleHome() {
    return this.db.platform(async (tx) => this.homeIn(tx, this.consoleViewer(), null));
  }

  consoleSearch(q: HelpSearchQuery) {
    return this.db.platform(async (tx) => this.searchIn(tx, this.consoleViewer(), q));
  }

  consoleCategory(key: string) {
    return this.db.platform(async (tx) => this.categoryIn(tx, this.consoleViewer(), key));
  }

  consoleArticle(slug: string) {
    return this.db.platform(async (tx) => this.articleIn(tx, this.consoleViewer(), slug, null));
  }

  // ------------------------------------------------------------------------------------------- Console: content manager

  private adminId() {
    return requestContext.platformActor().adminId;
  }

  /** Every category and article, drafts included, with the numbers the manager shows. */
  manageList() {
    return this.db.platform(async (tx) => {
      const { cats, arts } = await this.load(tx);
      const byId = new Map(cats.map((c) => [c.id as string, c]));
      const views = this.categoryViews(cats, arts).map((c) => ({ ...c, count: arts.filter((a) => a.category_id === c.id && !a.tenant_id).length }));
      const activity = await tx.collection('help_activity').aggregate([
        { $group: { _id: '$article_id', views: { $sum: '$views' }, yes: { $sum: { $cond: [{ $eq: ['$helpful', true] }, 1, 0] } }, no: { $sum: { $cond: [{ $eq: ['$helpful', false] }, 1, 0] } } } },
      ]);
      const stats = new Map(activity.map((s) => [(s._id ?? s.id) as string, s]));
      const tenantIds = [...new Set(arts.map((a) => a.tenant_id).filter(Boolean))] as string[];
      const companies = new Map((tenantIds.length ? await tx.collection('tenants').find({ id: { $in: tenantIds } }, { projection: { name: 1 } }) : []).map((t) => [t.id as string, t.name as string]));
      return {
        categories: views,
        articles: arts.map((a) => ({
          ...this.summary(a, byId), status: a.status as HelpContentStatus, statusLabel: HELP_CONTENT_STATUS_LABEL[a.status as HelpContentStatus] ?? a.status, feature: a.feature ?? null, permission: a.permission ?? null, builtin: !!a.builtin_key,
          customised: !!a.customised_at, internal: !!a.internal, version: (a.version as number) ?? 1, publishAt: iso(a.publish_at), targetCount: (a.target_tenant_ids as string[] | undefined)?.length ?? 0,
          company: a.tenant_id ? { id: a.tenant_id as string, name: companies.get(a.tenant_id) ?? 'Company' } : null,
          views: (stats.get(a.id)?.views as number) ?? 0, yes: (stats.get(a.id)?.yes as number) ?? 0, no: (stats.get(a.id)?.no as number) ?? 0,
        })),
        queryCategories: await this.queryCategoriesIn(tx, true),
        settings: await this.settings(tx),
      };
    });
  }

  private editorView(a: Doc) {
    return {
      id: a.id, slug: a.slug, categoryId: a.category_id, kind: a.kind, title: a.title, summary: a.summary ?? '', body: a.body ?? '',
      steps: a.steps ?? [], audiences: a.audiences ?? [], feature: a.feature ?? null, permission: a.permission ?? null, keywords: a.keywords ?? [],
      href: a.href ?? null, videoUrl: a.video_url ?? null, imageUrl: a.image_url ?? null, related: a.related ?? [], icon: a.icon ?? null, sort: a.sort ?? 100,
      status: a.status as HelpContentStatus, publishAt: iso(a.publish_at), notes: a.notes ?? '', faqs: a.faqs ?? [],
      troubleshooting: a.kind === 'troubleshooting' ? troubleshootingView(a.troubleshooting) : null,
      featured: !!a.featured, pinned: !!a.pinned, priority: (a.priority as HelpPriority) ?? 'normal', internal: !!a.internal, targetTenantIds: (a.target_tenant_ids as string[]) ?? [],
      version: (a.version as number) ?? 1, author: a.author_name ?? null, companyId: (a.tenant_id as string | null) ?? null, reviewNote: a.review_note ?? null, sourceQueryId: a.source_query_id ?? null,
      builtin: !!a.builtin_key, customised: !!a.customised_at, updatedAt: iso(a.updated_at ?? a.created_at), publishedAt: iso(a.published_at),
    };
  }

  manageArticle(id: string) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      return this.editorView(a);
    });
  }

  /** The article exactly as readers will see it, whatever its status (preview before publishing). */
  preview(id: string): Promise<HelpArticleView> {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      const { cats } = await this.load(tx);
      const byId = new Map(cats.map((c) => [c.id as string, c]));
      return {
        ...this.summary(a, byId),
        body: a.body ?? '', stepList: (a.steps as HelpStep[]) ?? [], videoUrl: a.video_url ?? null, imageUrl: a.image_url ?? null, keywords: a.keywords ?? [], permission: a.permission ?? null,
        notes: a.notes ?? '', faqs: (a.faqs as HelpFaqItem[]) ?? [], troubleshooting: a.kind === 'troubleshooting' ? troubleshootingView(a.troubleshooting) : null,
        version: (a.version as number) ?? 1, author: authorLabel(a), publishedAt: iso(a.published_at),
        related: [], mine: { helpful: null, doneSteps: [], views: 0 }, helpful: { yes: 0, no: 0 },
      };
    });
  }

  private categoryRow(input: HelpCategoryInput) {
    return { key: input.key, name: input.name, description: input.description, icon: input.icon, parent_id: input.parentId, audiences: input.audiences, feature: input.feature, sort: input.sort, status: input.status };
  }

  private async checkParent(tx: PlatformTx, id: string | null, parentId: string | null) {
    if (!parentId) return;
    if (parentId === id) throw Errors.badRequest('invalid_parent', 'A category cannot be its own parent');
    const parent = await tx.collection('help_categories').findOne({ id: parentId, deleted_at: null });
    if (!parent) throw Errors.badRequest('invalid_parent', 'Choose an existing parent category');
    // One level of subcategories keeps navigation simple.
    if (parent.parent_id) throw Errors.badRequest('invalid_parent', 'A subcategory cannot have subcategories of its own');
  }

  createCategory(input: HelpCategoryInput) {
    return this.db.platform(async (tx) => {
      await this.checkParent(tx, null, input.parentId);
      if (await tx.collection('help_categories').exists({ key: input.key })) throw Errors.conflict('key_taken', 'Another category already uses this key');
      const row = await tx.collection('help_categories').insert({ ...this.categoryRow(input), updated_by_admin_id: this.adminId() });
      await this.audit.record(tx, { tenantId: null, action: 'help.category_created', resourceType: 'help_category', resourceId: row.id, changes: { key: input.key, name: input.name } });
      return { id: row.id as string };
    });
  }

  updateCategory(id: string, input: HelpCategoryInput) {
    return this.db.platform(async (tx) => {
      const c = await tx.collection('help_categories').findOne({ id, deleted_at: null });
      if (!c) throw Errors.notFound('Help category');
      await this.checkParent(tx, id, input.parentId);
      if (input.parentId && (await tx.collection('help_categories').exists({ parent_id: id, deleted_at: null }))) throw Errors.badRequest('invalid_parent', 'This category has subcategories, so it cannot become a subcategory');
      if (input.key !== c.key && (await tx.collection('help_categories').exists({ key: input.key }))) throw Errors.conflict('key_taken', 'Another category already uses this key');
      await tx.collection('help_categories').updateOne({ id }, { $set: { ...this.categoryRow(input), customised_at: new Date(), updated_by_admin_id: this.adminId() } });
      await this.audit.record(tx, { tenantId: null, action: 'help.category_updated', resourceType: 'help_category', resourceId: id, changes: { from: { name: c.name, status: c.status }, to: { name: input.name, status: input.status } } });
      return { ok: true };
    });
  }

  deleteCategory(id: string) {
    return this.db.platform(async (tx) => {
      const c = await tx.collection('help_categories').findOne({ id, deleted_at: null });
      if (!c) throw Errors.notFound('Help category');
      if (await tx.collection('help_categories').exists({ parent_id: id, deleted_at: null })) throw Errors.conflict('category_not_empty', 'Move or delete its subcategories first');
      if (await tx.collection('help_articles').exists({ category_id: id, deleted_at: null })) throw Errors.conflict('category_not_empty', 'Move or delete its articles first');
      // Built-in rows are kept as deleted, so the next update of SampCrew does not bring them back.
      if (c.builtin_key) await tx.collection('help_categories').updateOne({ id }, { $set: { deleted_at: new Date(), updated_by_admin_id: this.adminId() } });
      else await tx.collection('help_categories').deleteOne({ id });
      await this.audit.record(tx, { tenantId: null, action: 'help.category_deleted', resourceType: 'help_category', resourceId: id, changes: { key: c.key, name: c.name } });
      return { ok: true };
    });
  }

  private articleRow(input: HelpArticleInput) {
    return {
      slug: input.slug, category_id: input.categoryId, kind: input.kind, title: input.title, summary: input.summary, body: input.body, steps: input.steps,
      audiences: input.audiences, feature: input.feature, permission: input.permission, keywords: input.keywords, href: input.href,
      video_url: input.videoUrl, image_url: input.imageUrl, related: input.related, icon: input.icon, sort: input.sort, status: input.status,
      publish_at: input.status === 'scheduled' && input.publishAt ? new Date(input.publishAt) : null,
      notes: input.notes, faqs: input.faqs, featured: input.featured, pinned: input.pinned, priority: input.priority, internal: input.internal,
      target_tenant_ids: [...new Set(input.targetTenantIds)],
      troubleshooting: input.kind === 'troubleshooting' && input.troubleshooting ? { symptoms: input.troubleshooting.symptoms, causes: input.troubleshooting.causes, resolution: input.troubleshooting.resolution, contact_when: input.troubleshooting.contactWhen } : null,
    };
  }

  private async checkArticle(tx: PlatformTx, input: HelpArticleInput, id: string | null) {
    if (!(await tx.collection('help_categories').exists({ id: input.categoryId, deleted_at: null }))) throw Errors.badRequest('invalid_category', 'Choose an existing category');
    const taken = await tx.collection('help_articles').findOne({ slug: input.slug });
    if (taken && taken.id !== id) throw Errors.conflict('slug_taken', 'Another article already uses this web address (slug)');
    if ((input.kind === 'guide' || input.kind === 'tutorial' || input.kind === 'quickstart') && !input.steps.length) throw Errors.badRequest('steps_required', 'Guides, tutorials and quick starts need at least one step');
    if ((input.kind === 'faq' || input.kind === 'troubleshooting') && !input.body) throw Errors.badRequest('body_required', 'Write the answer');
    if ((input.kind === 'feature' || input.kind === 'article') && !input.body) throw Errors.badRequest('body_required', input.kind === 'feature' ? 'Write the feature brief' : 'Write the article');
    if (input.status === 'scheduled') {
      if (!input.publishAt) throw Errors.badRequest('publish_at_required', 'Choose when it publishes');
      if (new Date(input.publishAt).getTime() <= Date.now()) throw Errors.badRequest('publish_at_past', 'Choose a time in the future, or publish it now');
    }
    if (input.targetTenantIds.length) {
      const found = await tx.collection('tenants').count({ id: { $in: [...new Set(input.targetTenantIds)] } });
      if (found !== new Set(input.targetTenantIds).size) throw Errors.badRequest('invalid_company', 'Choose companies that exist');
      if (input.audiences.includes('public')) throw Errors.badRequest('public_targeted', 'The public page is for everyone: remove "Everyone (public)" or the chosen companies');
    }
  }

  /** The name of the Console Admin making the change (version history). */
  private async adminName(tx: PlatformTx): Promise<string> {
    const a = await tx.collection('platform_admins').findOne({ id: this.adminId() }, { projection: { full_name: 1 } });
    return (a?.full_name as string) ?? 'Console Admin';
  }

  /** Writes a copy of the article into its version history. */
  async revise(tx: PlatformTx, a: Doc, action: HelpRevisionView['action'], by: { name: string; adminId?: string | null; membershipId?: string | null }, note: string | null = null) {
    const { _id, id: _id2, ...snapshot } = a;
    await tx.collection('help_article_revisions').insert({
      article_id: a.id, version: (a.version as number) ?? 1, action, title: a.title, status: a.status, note, snapshot,
      by_name: by.name, by_admin_id: by.adminId ?? null, by_membership_id: by.membershipId ?? null, tenant_id: a.tenant_id ?? null,
    });
  }

  createArticle(input: HelpArticleInput) {
    return this.db.platform(async (tx) => {
      await this.checkArticle(tx, input, null);
      const name = await this.adminName(tx);
      const published = input.status === 'published';
      const row = await tx.collection('help_articles').insert({
        ...this.articleRow(input), version: 1, author_name: name, created_by_admin_id: this.adminId(), updated_by_admin_id: this.adminId(),
        published_at: published ? new Date() : null, notify_on_publish: input.status === 'scheduled' && input.notify,
      });
      await this.revise(tx, row, published ? 'published' : input.status === 'scheduled' ? 'scheduled' : 'created', { name, adminId: this.adminId() }, input.changeNote);
      await this.audit.record(tx, { tenantId: null, action: 'help.article_created', resourceType: 'help_article', resourceId: row.id, changes: { slug: input.slug, title: input.title, status: input.status } });
      if (published && input.notify) await this.announce(tx, row, 'new');
      return { id: row.id as string };
    });
  }

  updateArticle(id: string, input: HelpArticleInput) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      await this.checkArticle(tx, input, id);
      const name = await this.adminName(tx);
      const nowPublished = input.status === 'published' && a.status !== 'published';
      const version = ((a.version as number) ?? 1) + 1;
      // A company's article keeps belonging to its company; the Console may correct and publish it.
      await tx.collection('help_articles').updateOne({ id }, {
        $set: {
          ...this.articleRow(input), version, customised_at: new Date(), updated_by_admin_id: this.adminId(), notify_on_publish: input.status === 'scheduled' && input.notify,
          ...(nowPublished ? { published_at: new Date(), archived_at: null } : {}),
        },
      });
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      await this.revise(tx, after, nowPublished ? 'published' : input.status === 'scheduled' && a.status !== 'scheduled' ? 'scheduled' : 'updated', { name, adminId: this.adminId() }, input.changeNote);
      await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: 'help.article_updated', resourceType: 'help_article', resourceId: id, changes: { from: { title: a.title, status: a.status, version: a.version ?? 1 }, to: { title: input.title, status: input.status, version } } });
      if (input.notify && input.status === 'published') await this.announce(tx, after, nowPublished ? 'new' : 'updated');
      return { ok: true, version };
    });
  }

  /** Publish, unpublish (draft) or archive; archived articles keep their history and can be brought back as drafts. */
  setArticleStatus(id: string, status: 'published' | 'draft' | 'archived', notify = false) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      if (a.status === status) return { ok: true, status };
      const set: Doc = { status, customised_at: new Date(), updated_by_admin_id: this.adminId(), publish_at: null };
      if (status === 'published') Object.assign(set, { published_at: new Date(), archived_at: null, review_note: null });
      if (status === 'archived') set.archived_at = new Date();
      await tx.collection('help_articles').updateOne({ id }, { $set: set });
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      const action = status === 'published' ? 'published' : status === 'archived' ? 'archived' : 'unpublished';
      await this.revise(tx, after, action, { name: await this.adminName(tx), adminId: this.adminId() });
      await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: `help.article_${action}`, resourceType: 'help_article', resourceId: id, changes: { from: a.status, to: status } });
      if (status === 'published' && notify) await this.announce(tx, after, 'new');
      return { ok: true, status };
    });
  }

  /** A copy to start from: a draft with a free slug, version 1, no history. */
  duplicateArticle(id: string) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      let slug = `${String(a.slug).slice(0, 70)}-copy`;
      for (let n = 2; await tx.collection('help_articles').exists({ slug }); n++) slug = `${String(a.slug).slice(0, 68)}-copy-${n}`;
      const { _id, id: _old, builtin_key: _b, customised_at: _c, created_at: _ca, updated_at: _ua, published_at: _p, publish_at: _pa, archived_at: _aa, submitted_at: _s, review_note: _r, reviewed_by_admin_id: _rb, source_query_id: _q, ...rest } = a;
      const name = await this.adminName(tx);
      const row = await tx.collection('help_articles').insert({ ...rest, slug, title: `Copy of ${a.title}`.slice(0, 200), status: 'draft', version: 1, featured: false, pinned: false, author_name: name, created_by_admin_id: this.adminId(), updated_by_admin_id: this.adminId() });
      await this.revise(tx, row, 'created', { name, adminId: this.adminId() }, `Copied from ${a.title}`);
      await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: 'help.article_duplicated', resourceType: 'help_article', resourceId: row.id, changes: { from: id } });
      return { id: row.id as string, slug };
    });
  }

  revisions(id: string): Promise<HelpRevisionView[]> {
    return this.db.platform(async (tx) => {
      if (!(await tx.collection('help_articles').exists({ id }))) throw Errors.notFound('Help article');
      const rows = await tx.collection('help_article_revisions').find({ article_id: id }, { sort: { created_at: -1 }, limit: 200 });
      return rows.map((r) => ({ id: r.id, version: r.version, action: r.action, title: r.title, status: r.status, note: r.note ?? null, by: r.by_name, at: iso(r.created_at)! }));
    });
  }

  /** Brings back the text of an earlier version (a new version; the status stays as it is now). */
  restoreRevision(id: string, revisionId: string) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      const r = await tx.collection('help_article_revisions').findOne({ id: revisionId, article_id: id });
      if (!r) throw Errors.notFound('Version');
      const snap = r.snapshot as Doc;
      const fields = ['category_id', 'kind', 'title', 'summary', 'body', 'steps', 'audiences', 'feature', 'permission', 'keywords', 'href', 'video_url', 'image_url', 'related', 'icon', 'sort', 'notes', 'faqs', 'troubleshooting', 'featured', 'pinned', 'priority', 'internal', 'target_tenant_ids'];
      const set: Doc = Object.fromEntries(fields.filter((f) => f in snap).map((f) => [f, snap[f]]));
      if (!(await tx.collection('help_categories').exists({ id: set.category_id, deleted_at: null }))) delete set.category_id;
      const version = ((a.version as number) ?? 1) + 1;
      await tx.collection('help_articles').updateOne({ id }, { $set: { ...set, version, customised_at: new Date(), updated_by_admin_id: this.adminId() } });
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      await this.revise(tx, after, 'restored', { name: await this.adminName(tx), adminId: this.adminId() }, `Restored version ${r.version}`);
      await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: 'help.article_restored', resourceType: 'help_article', resourceId: id, changes: { restoredVersion: r.version, version } });
      return { ok: true, version };
    });
  }

  deleteArticle(id: string) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      if (a.builtin_key) await tx.collection('help_articles').updateOne({ id }, { $set: { deleted_at: new Date(), updated_by_admin_id: this.adminId() } });
      else await tx.collection('help_articles').deleteOne({ id });
      await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: 'help.article_deleted', resourceType: 'help_article', resourceId: id, changes: { slug: a.slug, title: a.title } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------------------------------- scheduling and announcing

  /** Publishes scheduled articles whose time has come (every minute, and at start-up). */
  async publishDue(): Promise<number> {
    return this.db.platform(async (tx) => {
      const due = await tx.collection('help_articles').find({ status: 'scheduled', publish_at: { $lte: new Date() }, deleted_at: null }, { limit: 50 });
      for (const a of due) {
        await tx.collection('help_articles').updateOne({ id: a.id, status: 'scheduled' }, { $set: { status: 'published', published_at: a.publish_at, publish_at: null, notify_on_publish: false } });
        const after = (await tx.collection('help_articles').findOne({ id: a.id }))!;
        await this.revise(tx, after, 'published', { name: 'Scheduled publishing' }, 'Published at the scheduled time');
        await this.audit.record(tx, { tenantId: a.tenant_id ?? null, action: 'help.article_published', resourceType: 'help_article', resourceId: a.id, changes: { scheduled: true } });
        if (a.notify_on_publish) await this.announce(tx, after, 'new');
      }
      return due.length;
    });
  }

  /**
   * Tells the people who can read a newly published (or updated) article, in the app (their notification
   * preferences decide sound, push and email). Only articles everyone at those levels can open are announced:
   * one tied to a module or permission is not, so nobody is sent to a page they cannot read.
   */
  async announce(tx: PlatformTx, a: Doc, what: 'new' | 'updated') {
    if (a.internal || a.feature || a.permission) return 0;
    const levels = (a.audiences as string[]).filter((x): x is 'super' | 'hr' | 'employee' => x === 'super' || x === 'hr' || x === 'employee');
    if (!levels.length) return 0;
    const tenantIds: string[] = a.tenant_id
      ? [a.tenant_id]
      : (a.target_tenant_ids as string[] | undefined)?.length
        ? a.target_tenant_ids
        : await tx.collection('tenants').distinct<string>('id', { status: { $in: ['active', 'trial', 'trialing'] } });
    let sent = 0;
    const label = a.kind === 'faq' ? 'FAQ' : a.kind === 'troubleshooting' ? 'Troubleshooting guide' : 'Help article';
    for (const tenantId of tenantIds.slice(0, 1000)) {
      const ids = await membersAtLevels(tx, tenantId, levels);
      if (!ids.length) continue;
      sent += await this.notifications.notify(tx, {
        membershipIds: ids.slice(0, 5000), kind: what === 'new' ? 'help.article_published' : 'help.article_updated', category: 'system',
        title: what === 'new' ? `New ${label.toLowerCase()}: ${a.title}` : `${label} updated: ${a.title}`, body: a.summary || undefined,
        link: `/help/articles/${a.slug}`, dedupeKey: `help-article:${a.id}:${a.version ?? 1}`, resource: { type: 'help_article', id: a.id },
      });
    }
    return sent;
  }

  // ------------------------------------------------------------------------------------------- feedback

  /** "Was this helpful? No" answers with what was missing, newest first, across companies. */
  feedbackList(reviewed: boolean | null): Promise<HelpFeedbackRow[]> {
    return this.db.platform(async (tx) => {
      const rows = await tx.collection('help_activity').find({ helpful: false, feedback_comment: { $ne: null }, ...(reviewed === null ? {} : { feedback_reviewed: reviewed }) }, { sort: { feedback_at: -1 }, limit: 300 });
      const artIds = [...new Set(rows.map((r) => r.article_id as string))];
      const arts = new Map((artIds.length ? await tx.collection('help_articles').find({ id: { $in: artIds } }, { projection: { title: 1, slug: 1 } }) : []).map((a) => [a.id as string, a]));
      const tenantIds = [...new Set(rows.map((r) => r.tenant_id as string))];
      const tenants = new Map((tenantIds.length ? await tx.collection('tenants').find({ id: { $in: tenantIds } }, { projection: { name: 1 } }) : []).map((t) => [t.id as string, t.name as string]));
      return rows.filter((r) => r.feedback_comment).map((r) => ({
        id: r.id, articleId: r.article_id, articleTitle: (arts.get(r.article_id)?.title as string) ?? 'Deleted article', articleSlug: (arts.get(r.article_id)?.slug as string) ?? '',
        comment: r.feedback_comment, level: (r.level as HelpAudience | undefined) ?? null, company: tenants.get(r.tenant_id) ?? 'Company', at: iso(r.feedback_at ?? r.updated_at)!, reviewed: !!r.feedback_reviewed,
      }));
    });
  }

  reviewFeedback(id: string, reviewed: boolean) {
    return this.db.platform(async (tx) => {
      const r = await tx.collection('help_activity').findOne({ id, helpful: false });
      if (!r) throw Errors.notFound('Feedback');
      await tx.collection('help_activity').updateOne({ id }, { $set: { feedback_reviewed: reviewed } });
      await this.audit.record(tx, { tenantId: r.tenant_id, action: 'help.feedback_reviewed', resourceType: 'help_article', resourceId: r.article_id, changes: { reviewed } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------------------------------- pictures

  /** A picture for an article (PNG, JPEG, WebP or GIF, up to 5 MB, checked by its bytes), served at /help-media/<id>. */
  async uploadMedia(file: UploadedFile | undefined, by: { adminId?: string; membershipId?: string; tenantId?: string | null }) {
    if (!file?.buffer?.length) throw Errors.badRequest('file_required', 'Choose a picture');
    if (file.size > HELP_MEDIA_MAX_BYTES) throw Errors.badRequest('file_too_large', 'Pictures can be up to 5 MB');
    const type = sniffImage(file.buffer);
    if (!type) throw Errors.badRequest('not_an_image', 'Upload a PNG, JPEG, WebP or GIF picture');
    const key = `${HELP_MEDIA_SPACE}/${randomUUID()}`;
    await this.storage.put(key, file.buffer, { upload: true });
    const row = await this.db.platform((tx) => tx.collection('help_media').insert({
      name: String(file.originalname ?? 'picture').slice(0, 200), type, size: file.size, storage_key: key,
      tenant_id: by.tenantId ?? null, uploaded_by_admin_id: by.adminId ?? null, uploaded_by_membership_id: by.membershipId ?? null,
    }));
    return { id: row.id as string, url: `/help-media/${row.id}`, type, size: file.size };
  }

  async media(id: string): Promise<{ data: Buffer; type: string } | null> {
    const row = await this.db.platform((tx) => tx.collection('help_media').findOne({ id }));
    if (!row) return null;
    try {
      const { stream } = await this.storage.open(row.storage_key as string);
      const chunks: Buffer[] = [];
      for await (const c of stream) chunks.push(c as Buffer);
      return { data: Buffer.concat(chunks), type: row.type as string };
    } catch {
      return null;
    }
  }

  createQueryCategory(input: HelpQueryCategoryInput) {
    return this.db.platform(async (tx) => {
      if (await tx.collection('help_query_categories').exists({ key: input.key })) throw Errors.conflict('key_taken', 'Another query category already uses this key');
      const row = await tx.collection('help_query_categories').insert({ key: input.key, label: input.label, description: input.description, to_console: input.toConsole, active: input.active, sort: input.sort });
      await this.audit.record(tx, { tenantId: null, action: 'help.query_category_created', resourceType: 'help_query_category', resourceId: row.id, changes: { key: input.key, label: input.label } });
      return { id: row.id as string };
    });
  }

  updateQueryCategory(id: string, input: HelpQueryCategoryInput) {
    return this.db.platform(async (tx) => {
      const c = await tx.collection('help_query_categories').findOne({ id, deleted_at: null });
      if (!c) throw Errors.notFound('Query category');
      if (c.key === HELP_OTHER_CATEGORY && (input.key !== HELP_OTHER_CATEGORY || !input.active)) throw Errors.badRequest('other_required', 'Other is always offered, so people can raise any question');
      if (input.key !== c.key && (await tx.collection('help_query_categories').exists({ key: input.key }))) throw Errors.conflict('key_taken', 'Another query category already uses this key');
      await tx.collection('help_query_categories').updateOne({ id }, { $set: { key: input.key, label: input.label, description: input.description, to_console: input.toConsole, active: input.active, sort: input.sort, customised_at: new Date() } });
      await this.audit.record(tx, { tenantId: null, action: 'help.query_category_updated', resourceType: 'help_query_category', resourceId: id, changes: { from: { label: c.label, active: c.active }, to: { label: input.label, active: input.active } } });
      return { ok: true };
    });
  }

  deleteQueryCategory(id: string) {
    return this.db.platform(async (tx) => {
      const c = await tx.collection('help_query_categories').findOne({ id, deleted_at: null });
      if (!c) throw Errors.notFound('Query category');
      if (c.key === HELP_OTHER_CATEGORY) throw Errors.badRequest('other_required', 'Other is always offered, so people can raise any question');
      // Queries keep the category's name (category_label), so removing it never changes old queries.
      if (c.builtin_key) await tx.collection('help_query_categories').updateOne({ id }, { $set: { deleted_at: new Date(), active: false } });
      else await tx.collection('help_query_categories').deleteOne({ id });
      await this.audit.record(tx, { tenantId: null, action: 'help.query_category_deleted', resourceType: 'help_query_category', resourceId: id, changes: { key: c.key } });
      return { ok: true };
    });
  }

  updateSettings(input: HelpSettings) {
    return this.db.platform(async (tx) => {
      const before = await this.settings(tx);
      await tx.collection('help_settings').upsert(
        { key: 'default' },
        { key: 'default', attachments: input.attachments, reopen_days: input.reopenDays, escalation: input.escalation, welcome: input.welcome },
        { $set: { attachments: input.attachments, reopen_days: input.reopenDays, escalation: input.escalation, welcome: input.welcome } },
      );
      await this.audit.record(tx, { tenantId: null, action: 'help.settings_updated', resourceType: 'help_settings', resourceId: null, changes: { from: before, to: input } });
      return input;
    });
  }

  insights(): Promise<HelpInsights> {
    return this.db.platform(async (tx) => {
      const arts = await tx.collection('help_articles').find({ deleted_at: null }, { projection: { title: 1, kind: 1 } });
      const byId = new Map(arts.map((a) => [a.id as string, a]));
      const stats = await tx.collection('help_activity').aggregate([
        { $group: { _id: '$article_id', views: { $sum: '$views' }, yes: { $sum: { $cond: [{ $eq: ['$helpful', true] }, 1, 0] } }, no: { $sum: { $cond: [{ $eq: ['$helpful', false] }, 1, 0] } } } },
        { $sort: { views: -1 } },
        { $limit: 30 },
      ]);
      const statuses = await tx.collection('help_queries').aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
      const n = (s: string) => (statuses.find((x) => (x._id ?? x.id) === s)?.n as number) ?? 0;
      const cats = await tx.collection('help_queries').aggregate([{ $group: { _id: { key: '$category_key', label: '$category_label' }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 }]);
      return {
        articles: stats.map((s) => ({ id: (s._id ?? s.id) as string, title: (byId.get((s._id ?? s.id) as string)?.title as string) ?? 'Deleted article', kind: (byId.get((s._id ?? s.id) as string)?.kind as HelpArticleKind) ?? 'faq', views: s.views as number, yes: s.yes as number, no: s.no as number })),
        queries: { open: n('open'), inProgress: n('in_progress'), awaiting: n('awaiting_user'), resolved: n('resolved'), closed: n('closed'), total: statuses.reduce((t, x) => t + (x.n as number), 0) },
        topCategories: cats.map((c) => { const k = (c._id ?? c.id) as { key: string; label: string }; return { key: k.key, label: k.label, count: c.n as number }; }),
      };
    });
  }
}
