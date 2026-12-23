import { STUDIO_CATEGORY_INFO, studioEvent, type StudioAnalyticsView, type StudioCategory, type StudioLogQuery, type StudioLogRow } from '@crew/contracts';
import type { PlatformTx } from '../../platform/database/mongo.service';
import { type Cell, toXlsx } from '../../platform/export/tabular';
import type { Doc } from './studio-core';

const DAY = 86_400_000;
const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s;
};

/** The date range of a report: from/to (YYYY-MM-DD, inclusive), the last 30 days by default. */
export function range(q: Pick<StudioLogQuery, 'from' | 'to'>): { from: Date; to: Date } {
  const to = q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to) ? new Date(Date.parse(`${q.to}T23:59:59.999Z`)) : new Date();
  const from = q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from) ? new Date(Date.parse(`${q.from}T00:00:00Z`)) : new Date(to.getTime() - 30 * DAY);
  return { from, to };
}

/** Mongo filter for the email log of a report, inside the caller's scope (who may see what). */
export function logFilter(scope: Doc, q: StudioLogQuery): Doc {
  const { from, to } = range(q);
  const f: Doc = { ...scope, created_at: { $gte: from, $lte: to } };
  const and: Doc[] = [];
  if (q.status === 'opened') f.open_count = { $gt: 0 };
  else if (q.status === 'clicked') f.click_count = { $gt: 0 };
  else if (q.status) f.status = q.status;
  if (q.category) f.studio_category = q.category;
  if (q.event) f.studio_event = q.event;
  if (q.hrWorkspaceId) f.hr_workspace_id = q.hrWorkspaceId;
  if (q.membershipId) and.push({ $or: [{ recipient_membership_id: q.membershipId }, { subject_membership_id: q.membershipId }] });
  if (q.q?.trim()) {
    const rx = { $regex: q.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    and.push({ $or: [{ to_email: rx }, { subject: rx }] });
  }
  if (and.length) f.$and = [...((f.$and as Doc[] | undefined) ?? []), ...and];
  return f;
}

export function logRow(m: Doc, companies?: Map<string, string>): StudioLogRow {
  const e = m.studio_event ? studioEvent(m.studio_event as string) : undefined;
  return {
    id: m.id as string,
    at: new Date(m.created_at as string).toISOString(),
    sentAt: m.sent_at ? new Date(m.sent_at as string).toISOString() : null,
    to: m.to_email as string,
    subject: m.subject as string,
    status: m.status as string,
    error: (m.last_error as string | null) ?? null,
    eventKey: (m.studio_event as string | null) ?? null,
    eventName: e?.name ?? null,
    category: (m.studio_category as string | null) ?? null,
    template: m.template as string,
    ruleId: (m.rule_id as string | null) ?? null,
    senderLevel: (m.sender_level as string | null) ?? null,
    via: (m.sent_via as string | null) ?? null,
    from: (m.sent_from as string | null) ?? null,
    openedAt: m.opened_at ? new Date(m.opened_at as string).toISOString() : null,
    opens: (m.open_count as number) ?? 0,
    clickedAt: m.clicked_at ? new Date(m.clicked_at as string).toISOString() : null,
    clicks: (m.click_count as number) ?? 0,
    ...(companies ? { company: companies.get(m.tenant_id as string) ?? null } : {}),
  };
}

const LOG_FIELDS = {
  id: 1,
  tenant_id: 1,
  created_at: 1,
  sent_at: 1,
  to_email: 1,
  subject: 1,
  status: 1,
  last_error: 1,
  studio_event: 1,
  studio_category: 1,
  template: 1,
  rule_id: 1,
  sender_level: 1,
  sent_via: 1,
  sent_from: 1,
  opened_at: 1,
  open_count: 1,
  clicked_at: 1,
  click_count: 1,
};

export async function logs(tx: PlatformTx, scope: Doc, q: StudioLogQuery, companies?: Map<string, string>): Promise<{ rows: StudioLogRow[]; total: number; page: number; pages: number }> {
  const f = logFilter(scope, q);
  const total = await tx.collection('email_messages').count(f);
  const rows = await tx.collection('email_messages').find(f, { sort: { created_at: -1 }, skip: (q.page - 1) * q.limit, limit: q.limit, projection: LOG_FIELDS });
  return { rows: rows.map((m) => logRow(m, companies)), total, page: q.page, pages: Math.max(1, Math.ceil(total / q.limit)) };
}

/** Counts by status, day, category, template, workspace and automation rule, inside the caller's scope. */
export async function analytics(
  tx: PlatformTx,
  scope: Doc,
  q: StudioLogQuery,
  opts: { trackingOn: boolean; workspaceNames: Map<string, string>; workspaceKey: 'hr_workspace_id' | 'tenant_id'; ruleScope?: Doc },
): Promise<StudioAnalyticsView> {
  const match = logFilter(scope, q);
  const sum = (cond: Doc) => ({ $sum: { $cond: [cond, 1, 0] } });
  const isSent = { $eq: ['$status', 'sent'] };
  const isFailed = { $in: ['$status', ['failed', 'bounced']] };
  const [t] = await tx
    .collection('email_messages')
    .aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          sent: sum(isSent),
          failed: sum({ $eq: ['$status', 'failed'] }),
          bounced: sum({ $eq: ['$status', 'bounced'] }),
          skipped: sum({ $in: ['$status', ['skipped', 'cancelled']] }),
          queued: sum({ $eq: ['$status', 'queued'] }),
          opened: sum({ $gt: ['$open_count', 0] }),
          clicked: sum({ $gt: ['$click_count', 0] }),
        },
      },
    ]);
  const totals = { total: 0, sent: 0, failed: 0, bounced: 0, skipped: 0, queued: 0, opened: 0, clicked: 0, ...((t ?? {}) as Doc) } as StudioAnalyticsView['totals'] & Doc;
  delete totals._id;
  delete totals.id;
  const attempted = totals.sent + totals.failed + totals.bounced;
  totals.deliveryRate = attempted ? Math.round((totals.sent / attempted) * 1000) / 10 : 0;
  totals.openRate = opts.trackingOn && totals.sent ? Math.round((totals.opened / totals.sent) * 1000) / 10 : null;

  const group = async (key: string) =>
    tx
      .collection('email_messages')
      .aggregate([{ $match: match }, { $group: { _id: key, sent: sum(isSent), failed: sum(isFailed), opened: sum({ $gt: ['$open_count', 0] }) } }, { $sort: { sent: -1 } }, { $limit: 400 }]);
  const days = await tx
    .collection('email_messages')
    .aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at' } }, sent: sum(isSent), failed: sum(isFailed) } }, { $sort: { _id: 1 } }]);
  const cats = await group('$studio_category');
  const events = await group('$studio_event');
  const ws = await group(`$${opts.workspaceKey}`);
  const ruleRows = await tx.collection('email_studio_rules').find(opts.ruleScope ?? { id: null }, { projection: { id: 1, name: 1, fired: 1 } });
  const ruleStats = ruleRows.length
    ? await tx.collection('email_messages').aggregate([{ $match: { rule_id: { $in: ruleRows.map((r) => r.id) } } }, { $group: { _id: '$rule_id', sent: sum(isSent), failed: sum(isFailed) } }])
    : [];
  const key = (r: Doc) => (r._id ?? r.id) as string | null;
  return {
    totals,
    byDay: days.map((d) => ({ date: key(d) ?? '', sent: d.sent as number, failed: d.failed as number })),
    byCategory: cats
      .filter((c) => key(c))
      .map((c) => ({ category: key(c)!, label: STUDIO_CATEGORY_INFO[key(c) as StudioCategory]?.label ?? key(c)!, sent: c.sent as number, failed: c.failed as number })),
    byTemplate: events
      .filter((c) => key(c))
      .map((c) => ({ eventKey: key(c)!, name: studioEvent(key(c)!)?.name ?? key(c)!, sent: c.sent as number, failed: c.failed as number, opened: c.opened as number })),
    byWorkspace: ws.map((c) => ({
      id: key(c) ?? 'none',
      name: opts.workspaceNames.get(key(c) ?? '') ?? (opts.workspaceKey === 'tenant_id' ? 'SampCrew (no company)' : key(c) === 'central' || !key(c) ? 'Company-wide' : 'HR Workspace'),
      sent: c.sent as number,
      failed: c.failed as number,
    })),
    rules: ruleRows.map((r) => {
      const s = ruleStats.find((x) => key(x) === r.id);
      return { id: r.id as string, name: r.name as string, fired: (r.fired as number) ?? 0, sent: (s?.sent as number) ?? 0, failed: (s?.failed as number) ?? 0 };
    }),
    trackingOn: opts.trackingOn,
  };
}

/** The log as a CSV or Excel file (up to 50,000 rows). */
export async function exportLogs(tx: PlatformTx, scope: Doc, q: StudioLogQuery, format: 'csv' | 'xlsx', companies?: Map<string, string>): Promise<{ fileName: string; content: string | Buffer }> {
  const rows = await tx.collection('email_messages').find(logFilter(scope, q), { sort: { created_at: -1 }, limit: 50_000, projection: LOG_FIELDS });
  const head = [
    ...(companies ? ['Company'] : []),
    'Queued at (UTC)',
    'Sent at (UTC)',
    'To',
    'Subject',
    'Status',
    'Error',
    'Email',
    'Category',
    'Sent by level',
    'Sent through',
    'From address',
    'Opened',
    'Opens',
    'Clicked',
    'Clicks',
    'Automation rule',
  ];
  const body: Cell[][] = rows.map((m) => {
    const r = logRow(m, companies);
    return [
      ...(companies ? [r.company ?? ''] : []),
      r.at.replace('T', ' ').slice(0, 19),
      r.sentAt?.replace('T', ' ').slice(0, 19) ?? '',
      r.to,
      r.subject,
      r.status,
      r.error ?? '',
      r.eventName ?? r.template,
      r.category ? (STUDIO_CATEGORY_INFO[r.category as StudioCategory]?.label ?? r.category) : '',
      r.senderLevel ?? '',
      r.via ?? '',
      r.from ?? '',
      r.openedAt ? 'Yes' : '',
      r.opens,
      r.clickedAt ? 'Yes' : '',
      r.clicks,
      r.ruleId ?? '',
    ];
  });
  const name = `email-log-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'xlsx') return { fileName: `${name}.xlsx`, content: toXlsx('Email log', [head, ...body]) };
  return { fileName: `${name}.csv`, content: `\uFEFF${[head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n` };
}
