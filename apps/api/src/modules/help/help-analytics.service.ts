import { Injectable } from '@nestjs/common';
import {
  HELP_AUDIENCE_LABEL,
  HELP_QUERY_STATUSES,
  HELP_QUERY_TYPE_LABEL,
  type HelpAnalytics,
  type HelpAnalyticsQuery,
  type HelpArticleKind,
  type HelpQueryStatus,
  type HelpQueryType,
} from '@crew/contracts';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const PENDING: HelpQueryStatus[] = ['open', 'under_review', 'in_progress', 'awaiting_user'];
const idOf = (r: Doc) => (r._id ?? r.id) as string;
const pct = (yes: number, no: number) => (yes + no ? Math.round((yes / (yes + no)) * 1000) / 10 : null);

/**
 * Help & Support analytics for the Console Admin team, counted from the records every time: articles, questions,
 * views per day, "Was this helpful?" answers and searches. Nothing is estimated or sampled. Filters: dates (from/to,
 * by when it happened), company, level, module and question status.
 */
@Injectable()
export class HelpAnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  analytics(q: HelpAnalyticsQuery): Promise<HelpAnalytics> {
    return this.db.platform(async (tx) => {
      const from = q.from ? new Date(`${q.from}T00:00:00.000Z`) : null;
      const to = q.to ? new Date(`${q.to}T23:59:59.999Z`) : null;
      const when = (field: string): Doc => (from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {});
      const tenant: Doc = q.tenantId ? { tenant_id: q.tenantId } : {};
      const feature: Doc = q.feature ? { feature: { $regex: `^${q.feature.replace(/\./g, '\\.')}(\\.|$)` } } : {};

      // Content (what exists now; the company filter counts that company's own articles plus SampCrew's).
      const arts = await tx.collection('help_articles').find(
        { deleted_at: null, ...(q.tenantId ? { tenant_id: { $in: [null, q.tenantId] } } : {}), ...feature },
        { projection: { title: 1, kind: 1, status: 1, tenant_id: 1, feature: 1 } },
      );
      const live = arts.filter((a) => a.status === 'published');
      const categories = await tx.collection('help_categories').count({ deleted_at: null, status: 'published' });
      const byArticle = new Map(arts.map((a) => [a.id as string, a]));

      // Questions.
      const qMatch: Doc = { ...tenant, ...when('created_at'), ...(q.level ? { raiser_level: q.level } : {}), ...feature, ...(q.status ? { status: q.status } : {}) };
      const queries = await tx.collection('help_queries').find(qMatch, { projection: { status: 1, created_at: 1, resolved_at: 1, category_key: 1, category_label: 1, feature: 1, raiser_level: 1, tenant_id: 1, type: 1 } });
      const byStatus = Object.fromEntries(HELP_QUERY_STATUSES.map((s) => [s, 0])) as Record<HelpQueryStatus, number>;
      for (const r of queries) byStatus[r.status as HelpQueryStatus] = (byStatus[r.status as HelpQueryStatus] ?? 0) + 1;
      const resolvedTimes = queries.filter((r) => r.resolved_at).map((r) => new Date(r.resolved_at).getTime() - new Date(r.created_at).getTime()).filter((ms) => ms >= 0);
      const avgResolutionHours = resolvedTimes.length ? Math.round((resolvedTimes.reduce((a, b) => a + b, 0) / resolvedTimes.length / 3_600_000) * 10) / 10 : null;
      const tally = <K extends string>(rows: Doc[], key: (r: Doc) => K | null | undefined) => {
        const m = new Map<K, number>();
        for (const r of rows) {
          const k = key(r);
          if (k) m.set(k, (m.get(k) ?? 0) + 1);
        }
        return [...m].sort((a, b) => b[1] - a[1]);
      };
      const catLabels = new Map(queries.map((r) => [r.category_key as string, r.category_label as string]));
      const tenantIds = [...new Set(queries.map((r) => r.tenant_id as string))];
      const tenantNames = new Map((tenantIds.length ? await tx.collection('tenants').find({ id: { $in: tenantIds } }, { projection: { name: 1 } }) : []).map((t) => [t.id as string, t.name as string]));

      // Views per day (help_article_daily keeps the day as YYYY-MM-DD).
      const dayMatch: Doc = { ...tenant, ...(q.level ? { level: q.level } : {}), ...(q.from || q.to ? { day: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } } : {}) };
      const views = await tx.collection('help_article_daily').aggregate([{ $match: dayMatch }, { $group: { _id: '$article_id', views: { $sum: '$views' } } }, { $sort: { views: -1 } }, { $limit: 200 }]);

      // "Was this helpful?" answers (dated by when they were given).
      const fbMatch: Doc = { ...tenant, helpful: { $ne: null }, ...(q.level ? { level: q.level } : {}), ...when('feedback_at') };
      const votes = await tx.collection('help_activity').aggregate([
        { $match: fbMatch },
        { $group: { _id: '$article_id', yes: { $sum: { $cond: [{ $eq: ['$helpful', true] }, 1, 0] } }, no: { $sum: { $cond: [{ $eq: ['$helpful', false] }, 1, 0] } }, comments: { $sum: { $cond: [{ $and: [{ $eq: ['$helpful', false] }, { $gt: ['$feedback_comment', null] }] }, 1, 0] } } } },
      ]);
      const voteOf = new Map(votes.map((v) => [idOf(v), v]));
      const inScope = (id: string) => byArticle.has(id);
      let yes = 0;
      let no = 0;
      for (const v of votes) {
        if (!inScope(idOf(v))) continue;
        yes += v.yes as number;
        no += v.no as number;
      }

      // Searches.
      const sMatch: Doc = { ...tenant, ...(q.level ? { level: q.level } : {}), ...when('created_at') };
      const searches = await tx.collection('help_searches').aggregate([
        { $match: sMatch },
        { $group: { _id: { $toLower: '$term' }, count: { $sum: 1 }, noResults: { $sum: { $cond: [{ $eq: ['$results', 0] }, 1, 0] } } } },
        { $sort: { count: -1 } },
        { $limit: 50 },
      ]);

      return {
        range: { from: q.from ?? null, to: q.to ?? null },
        content: {
          articles: live.filter((a) => a.kind !== 'faq').length,
          faqs: live.filter((a) => a.kind === 'faq').length,
          categories,
          troubleshooting: live.filter((a) => a.kind === 'troubleshooting').length,
          drafts: arts.filter((a) => a.status === 'draft').length,
          waitingApproval: arts.filter((a) => a.status === 'pending_review').length,
        },
        queries: { total: queries.length, pending: PENDING.reduce((n, s) => n + byStatus[s], 0), resolved: byStatus.resolved, closed: byStatus.closed, byStatus, avgResolutionHours },
        mostViewed: views
          .filter((v) => inScope(idOf(v)))
          .slice(0, 20)
          .map((v) => {
            const a = byArticle.get(idOf(v))!;
            const vote = voteOf.get(idOf(v));
            const y = (vote?.yes as number) ?? 0;
            const n = (vote?.no as number) ?? 0;
            return { id: a.id, title: a.title, kind: a.kind as HelpArticleKind, views: v.views as number, yes: y, no: n, helpfulPct: pct(y, n) };
          }),
        negative: votes
          .filter((v) => inScope(idOf(v)) && (v.no as number) > 0)
          .sort((a, b) => (b.no as number) - (a.no as number))
          .slice(0, 20)
          .map((v) => ({ id: idOf(v), title: byArticle.get(idOf(v))!.title, no: v.no as number, yes: v.yes as number, comments: v.comments as number })),
        searches: searches.map((s) => ({ term: idOf(s), count: s.count as number, noResults: s.noResults as number })),
        noResultSearches: searches.filter((s) => (s.noResults as number) > 0).map((s) => ({ term: idOf(s), count: s.noResults as number })),
        byCategory: tally(queries, (r) => r.category_key as string).map(([key, count]) => ({ key, label: catLabels.get(key) ?? key, count })),
        byModule: tally(queries, (r) => (r.feature ? String(r.feature).split('.')[0] : null)).map(([f, count]) => ({ feature: f, count })),
        byLevel: tally(queries, (r) => r.raiser_level as string).map(([level, count]) => ({ level, label: HELP_AUDIENCE_LABEL[level as keyof typeof HELP_AUDIENCE_LABEL] ?? level, count })),
        byCompany: tally(queries, (r) => r.tenant_id as string).map(([tenantId, count]) => ({ tenantId, name: tenantNames.get(tenantId) ?? 'Company', count })),
        byType: tally(queries, (r) => (r.type as HelpQueryType) ?? 'question').map(([type, count]) => ({ type, label: HELP_QUERY_TYPE_LABEL[type], count })),
        helpfulness: { yes, no, pct: pct(yes, no) },
      };
    });
  }

  /** The same numbers as a CSV file (one section per table). */
  async csv(q: HelpAnalyticsQuery): Promise<string> {
    const a = await this.analytics(q);
    const cell = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      // Spreadsheet formula injection: a leading =, +, - or @ is kept as text.
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines: string[] = [];
    const table = (title: string, head: string[], rows: unknown[][]) => {
      lines.push(cell(title), head.map(cell).join(','), ...rows.map((r) => r.map(cell).join(',')), '');
    };
    table('Help & Support analytics', ['From', 'To'], [[a.range.from ?? 'all time', a.range.to ?? 'today']]);
    table('Content', ['Articles', 'FAQs', 'Categories', 'Troubleshooting', 'Drafts', 'Waiting for approval'], [[a.content.articles, a.content.faqs, a.content.categories, a.content.troubleshooting, a.content.drafts, a.content.waitingApproval]]);
    table('Questions', ['Total', 'Pending', 'Resolved', 'Closed', 'Average resolution (hours)'], [[a.queries.total, a.queries.pending, a.queries.resolved, a.queries.closed, a.queries.avgResolutionHours ?? '']]);
    table('Questions by status', ['Status', 'Count'], Object.entries(a.queries.byStatus));
    table('Most viewed articles', ['Article', 'Views', 'Helpful', 'Not helpful', 'Helpful %'], a.mostViewed.map((r) => [r.title, r.views, r.yes, r.no, r.helpfulPct ?? '']));
    table('Articles with negative feedback', ['Article', 'Not helpful', 'Helpful', 'Comments'], a.negative.map((r) => [r.title, r.no, r.yes, r.comments]));
    table('Most searched', ['Search', 'Times', 'With no results'], a.searches.map((r) => [r.term, r.count, r.noResults]));
    table('Questions by category', ['Category', 'Count'], a.byCategory.map((r) => [r.label, r.count]));
    table('Questions by module', ['Module', 'Count'], a.byModule.map((r) => [r.feature, r.count]));
    table('Questions by workspace level', ['Level', 'Count'], a.byLevel.map((r) => [r.label, r.count]));
    table('Questions by organization', ['Organization', 'Count'], a.byCompany.map((r) => [r.name, r.count]));
    table('Helpfulness', ['Helpful', 'Not helpful', 'Helpful %'], [[a.helpfulness.yes, a.helpfulness.no, a.helpfulness.pct ?? '']]);
    return lines.join('\n');
  }
}
