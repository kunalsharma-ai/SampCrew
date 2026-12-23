import { z } from 'zod';

/**
 * Help & Support: one help centre for every level (Console Admin, Super Workspace, HR Workspace, Employee Workspace)
 * and the phone app. Categories, articles (FAQs, step-by-step guides, interactive tutorials, troubleshooting and
 * quick starts), query categories and settings live in the database and are managed in the Console. A built-in
 * library is seeded with the catalogue and never overwrites what a Console Admin changed.
 *
 * Each person only sees content for their level, the features their company and level have switched on, and the
 * permissions they hold. The server filters it; the screens never receive an article the person may not see.
 *
 * Raise a Query: anyone who cannot find an answer sends a query with a category (or Other), subject, description,
 * the page or feature it is about, attachments and their contact details. It gets a ticket ID (HQ-00012) and goes to
 * the level above: an Employee Workspace member's query to the HR Workspace that looks after them, an HR Workspace's
 * to the Super Workspace, and a Super Workspace's to the SampCrew Console Admin team. Whoever handles it can escalate
 * it one level up.
 */

/**
 * `public` content is the Help & Support page anyone can open before signing in (from every sign-in page): what
 * SampCrew is, its features and offerings, and the FAQs and articles a visitor needs. Signed-in people see it too.
 */
export const HELP_AUDIENCES = ['console', 'super', 'hr', 'employee', 'public'] as const;
export type HelpAudience = (typeof HELP_AUDIENCES)[number];
export const HELP_AUDIENCE_LABEL: Record<HelpAudience, string> = {
  console: 'Console Admin',
  super: 'Super Workspace',
  hr: 'HR Workspace',
  employee: 'Employee Workspace',
  public: 'Everyone (public Help & Support)',
};

/** The audiences a person on a level sees: their own, every level below it (a Super Workspace also runs HR work) and the public pages. */
export function helpAudiencesFor(level: HelpAudience): HelpAudience[] {
  if (level === 'console') return ['console'];
  if (level === 'public') return ['public'];
  if (level === 'super') return ['super', 'hr', 'employee', 'public'];
  if (level === 'hr') return ['hr', 'employee', 'public'];
  return ['employee', 'public'];
}

/**
 * `feature` is a feature brief (what a module does and why it helps, for the "Our features" showcase) and `article`
 * a longer read (offerings, facilities, security, getting started). Both are written in the Console like the rest.
 */
export const HELP_ARTICLE_KINDS = ['faq', 'guide', 'tutorial', 'troubleshooting', 'quickstart', 'feature', 'article'] as const;
export type HelpArticleKind = (typeof HELP_ARTICLE_KINDS)[number];
export const HELP_KIND_LABEL: Record<HelpArticleKind, string> = {
  faq: 'FAQ',
  guide: 'Guide',
  tutorial: 'Tutorial',
  troubleshooting: 'Troubleshooting',
  quickstart: 'Quick start',
  feature: 'Feature brief',
  article: 'Article',
};
export const HELP_KIND_PLURAL: Record<HelpArticleKind, string> = {
  faq: 'FAQs',
  guide: 'Help guides',
  tutorial: 'Tutorials',
  troubleshooting: 'Troubleshooting',
  quickstart: 'Quick starts',
  feature: 'Features',
  article: 'Articles',
};

/** Icons a category can use (lucide names on the web; the phone shows the glyph). */
export const HELP_ICONS = {
  rocket: '🚀', user: '👤', shield: '🛡️', home: '🏠', inbox: '📥', messages: '💬', megaphone: '📣', users: '👥',
  network: '🧭', toggle: '🎚️', clock: '⏱️', calendar: '📅', wallet: '💰', receipt: '🧾', briefcase: '💼',
  handshake: '🤝', target: '🎯', graduation: '🎓', heart: '💜', file: '📄', laptop: '💻', checklist: '✅',
  chart: '📊', sparkles: '✨', scroll: '📜', card: '💳', settings: '⚙️', phone: '📱', headset: '🎧', wrench: '🔧',
  building: '🏢', tag: '🏷️', key: '🔑', activity: '📈', plug: '🔌', globe: '🌐', book: '📘', upload: '📤',
} as const;
export type HelpIcon = keyof typeof HELP_ICONS;
export const HELP_ICON_KEYS = Object.keys(HELP_ICONS) as [HelpIcon, ...HelpIcon[]];

/**
 * An article's life: `draft` (only its authors see it), `pending_review` (a Super Workspace article waiting for the
 * Console Admin team), `scheduled` (publishes itself at publishAt), `published`, `archived` (kept with its history,
 * shown to nobody, can be restored).
 */
export const HELP_CONTENT_STATUSES = ['published', 'draft', 'pending_review', 'scheduled', 'archived'] as const;
export type HelpContentStatus = (typeof HELP_CONTENT_STATUSES)[number];
export const HELP_CONTENT_STATUS_LABEL: Record<HelpContentStatus, string> = {
  published: 'Published',
  draft: 'Draft',
  pending_review: 'Waiting for approval',
  scheduled: 'Scheduled',
  archived: 'Archived',
};
/** Statuses an editor may save with (archiving, approval and scheduling have their own actions or rules). */
export const HELP_EDITABLE_STATUSES = ['published', 'draft', 'scheduled'] as const;

export const HELP_PRIORITIES = ['normal', 'high', 'critical'] as const;
export type HelpPriority = (typeof HELP_PRIORITIES)[number];
export const HELP_PRIORITY_LABEL: Record<HelpPriority, string> = { normal: 'Normal', high: 'High', critical: 'Critical' };

/**
 * How sure a troubleshooting answer is. Kunal: "Do not publish speculative fixes as confirmed solutions": only
 * `verified` is shown as a solution; a `workaround` says it only gets round the problem, and `unresolved` says the
 * problem is known and still open.
 */
export const HELP_RESOLUTIONS = ['verified', 'workaround', 'unresolved'] as const;
export type HelpResolution = (typeof HELP_RESOLUTIONS)[number];
export const HELP_RESOLUTION_LABEL: Record<HelpResolution, string> = {
  verified: 'Verified solution',
  workaround: 'Workaround',
  unresolved: 'Known unresolved issue',
};

/**
 * Questions & Feedback statuses (Kunal's list). Stored keys stay as they were before (open, awaiting_user) so older
 * queries keep working; people see the labels.
 */
export const HELP_QUERY_STATUSES = ['open', 'under_review', 'in_progress', 'awaiting_user', 'resolved', 'closed'] as const;
export type HelpQueryStatus = (typeof HELP_QUERY_STATUSES)[number];
export const HELP_QUERY_STATUS_LABEL: Record<HelpQueryStatus, string> = {
  open: 'Submitted',
  under_review: 'Under Review',
  in_progress: 'In Progress',
  awaiting_user: 'Waiting for Information',
  resolved: 'Resolved',
  closed: 'Closed',
};

/** What a submission is: a question, a problem with the application, a suggestion or a request for documentation. */
export const HELP_QUERY_TYPES = ['question', 'problem', 'suggestion', 'documentation'] as const;
export type HelpQueryType = (typeof HELP_QUERY_TYPES)[number];
export const HELP_QUERY_TYPE_LABEL: Record<HelpQueryType, string> = {
  question: 'Question',
  problem: 'Report a problem',
  suggestion: 'Suggestion',
  documentation: 'Request documentation',
};

/** Who handles a query: the HR Workspace, the Super Workspace or the SampCrew Console Admin team. */
export const HELP_ROUTES = ['hr', 'super', 'console'] as const;
export type HelpRoute = (typeof HELP_ROUTES)[number];
export const HELP_ROUTE_LABEL: Record<HelpRoute, string> = {
  hr: 'HR Workspace',
  super: 'Super Workspace',
  console: 'SampCrew Support (Console Admin)',
};

/** The query's ticket ID, as people see it: HQ-00012. */
export const helpTicketId = (n: number) => `HQ-${String(n).padStart(5, '0')}`;

/** The query category every list ends with, so a question that fits nowhere can still be raised. */
export const HELP_OTHER_CATEGORY = 'other';

const slug = z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and dashes');
const optText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
/** A feature or feature part key, such as leave or leave.requests. */
const featureKey = z.string().trim().max(80).regex(/^[a-z_]+(\.[a-z_]+)?$/, 'Use a feature key such as leave or leave.requests').optional().nullable().transform((v) => (v ? v : null));
const permissionKey = z.string().trim().max(80).regex(/^[a-z_-]+:[a-z_-]+$/, 'Use a permission key such as leave:approve').optional().nullable().transform((v) => (v ? v : null));
const url = z.string().trim().max(500).regex(/^(https:\/\/|\/)/, 'Use an https:// link or a path inside SampCrew').optional().nullable().transform((v) => (v ? v : null));

export const helpStepInput = z.object({
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().max(2000).default(''),
  /** A page to open for this step (a path inside the app, such as /leave). */
  href: url,
});
export type HelpStep = z.infer<typeof helpStepInput>;

export const helpCategoryInput = z.object({
  key: slug,
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(''),
  icon: z.enum(HELP_ICON_KEYS).default('book'),
  /** A subcategory names its parent category. */
  parentId: z.uuid().optional().nullable().transform((v) => v ?? null),
  audiences: z.array(z.enum(HELP_AUDIENCES)).min(1, 'Choose at least one level').max(5),
  /** Shown only while this feature (or part) is switched on for the person. */
  feature: featureKey,
  sort: z.coerce.number().int().min(0).max(10000).default(100),
  status: z.enum(HELP_CONTENT_STATUSES).default('published'),
});
export type HelpCategoryInput = z.infer<typeof helpCategoryInput>;

/** A picture: an https:// link or a picture uploaded to the help centre (/help-media/<id>). */
const imageLink = z.string().trim().max(500).regex(/^(https:\/\/|\/help-media\/[0-9a-f-]{36}$)/, 'Use an https:// link or upload a picture').optional().nullable().transform((v) => (v ? v : null));

export const helpFaqItemInput = z.object({
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(1).max(4000),
});
export type HelpFaqItem = z.infer<typeof helpFaqItemInput>;

/** The parts of a troubleshooting record (Troubleshooting Centre). */
export const helpTroubleshootingInput = z.object({
  symptoms: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  causes: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  resolution: z.enum(HELP_RESOLUTIONS).default('verified'),
  /** When to stop trying and contact support. */
  contactWhen: z.string().trim().max(1000).default(''),
});
export type HelpTroubleshooting = z.infer<typeof helpTroubleshootingInput>;

export const helpArticleInput = z.object({
  slug,
  categoryId: z.uuid(),
  kind: z.enum(HELP_ARTICLE_KINDS),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(500).default(''),
  /**
   * The answer or explanation, in the help centre's formatting: blank line between paragraphs, "## " headings,
   * "- " lists, "1. " numbered steps, **bold**, _italic_, [links](https://…), ![pictures](…), tables with | and
   * "@video https://…" for a video.
   */
  body: z.string().trim().max(40000).default(''),
  steps: z.array(helpStepInput).max(30).default([]),
  audiences: z.array(z.enum(HELP_AUDIENCES)).min(1, 'Choose at least one level').max(5),
  feature: featureKey,
  permission: permissionKey,
  keywords: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  /** The page this article is about, opened from "Go to page". */
  href: url,
  videoUrl: z.string().trim().max(500).regex(/^https:\/\//, 'Use an https:// link').optional().nullable().transform((v) => (v ? v : null)),
  /** Cover picture or thumbnail. */
  imageUrl: imageLink,
  related: z.array(slug).max(12).default([]),
  /** The icon of a feature brief or article card (other kinds show their category's). */
  icon: z.enum(HELP_ICON_KEYS).optional().nullable().transform((v) => v ?? null),
  sort: z.coerce.number().int().min(0).max(10000).default(100),
  status: z.enum(HELP_EDITABLE_STATUSES).default('published'),
  /** With status scheduled: when it publishes itself. */
  publishAt: z.iso.datetime({ offset: true }).optional().nullable().transform((v) => v ?? null),
  /** "Important" box shown above the text. */
  notes: z.string().trim().max(2000).default(''),
  /** Questions and answers shown at the end of the article. */
  faqs: z.array(helpFaqItemInput).max(20).default([]),
  /** Troubleshooting records only. */
  troubleshooting: helpTroubleshootingInput.optional().nullable().transform((v) => v ?? null),
  featured: z.boolean().default(false),
  pinned: z.boolean().default(false),
  priority: z.enum(HELP_PRIORITIES).default('normal'),
  /** Internal: only the Console Admin team sees it, whatever the levels say. */
  internal: z.boolean().default(false),
  /** Only these companies see it (empty: every company). */
  targetTenantIds: z.array(z.uuid()).max(500).default([]),
  /** A line for the version history ("Fixed the leave steps"). */
  changeNote: z.string().trim().max(300).optional().nullable().transform((v) => (v ? v : null)),
  /** Also tell the people who can read it (in-app notification) when it is published. */
  notify: z.boolean().default(false),
});
export type HelpArticleInput = z.infer<typeof helpArticleInput>;

export const helpQueryCategoryInput = z.object({
  key: slug,
  label: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(''),
  /** Queries in this category go straight to the SampCrew Console Admin team (for example billing or a product bug). */
  toConsole: z.boolean().default(false),
  active: z.boolean().default(true),
  sort: z.coerce.number().int().min(0).max(10000).default(100),
});
export type HelpQueryCategoryInput = z.infer<typeof helpQueryCategoryInput>;

export const helpSettingsInput = z.object({
  /** People may attach screenshots or files to queries and replies. */
  attachments: z.boolean(),
  /** Days after resolving that the person who raised a query may reopen it (0: never). */
  reopenDays: z.coerce.number().int().min(0).max(365),
  /** Handlers may escalate a query to the level above (up to the Console Admin team). */
  escalation: z.boolean(),
  /** Text shown at the top of the help centre. */
  welcome: z.string().trim().max(300),
});
export type HelpSettings = z.infer<typeof helpSettingsInput>;
export const HELP_DEFAULT_SETTINGS: HelpSettings = { attachments: true, reopenDays: 14, escalation: true, welcome: 'Explore guides, find answers, resolve common issues, and learn how to make the most of SampCrew.' };

export const helpSearchQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  kind: z.enum(HELP_ARTICLE_KINDS).optional(),
  /** Only articles about this module (feature key, such as leave). */
  feature: z.string().trim().max(80).regex(/^[a-z_]+(\.[a-z_]+)?$/).optional(),
  /** Only articles written for this level (Super Workspace, HR Workspace, Employee Workspace). */
  level: z.enum(HELP_AUDIENCES).optional(),
  /** Only articles with a video. */
  video: z.enum(['1']).optional(),
  /** A page path: articles about it come first ("help for this page"). */
  page: z.string().trim().max(200).optional(),
});
export type HelpSearchQuery = z.infer<typeof helpSearchQuery>;

export const helpFeedbackInput = z.object({
  helpful: z.boolean(),
  /** With "No": what was missing or unclear. */
  comment: z.string().trim().max(1000).optional().nullable().transform((v) => (v ? v : null)),
});
export const helpProgressInput = z.object({ step: z.coerce.number().int().min(0).max(29), done: z.boolean() });

const fileIds = z.array(z.uuid()).max(5, 'Attach up to 5 files').default([]);

export const helpQueryInput = z.object({
  type: z.enum(HELP_QUERY_TYPES).default('question'),
  categoryKey: slug,
  subject: z.string().trim().min(5, 'Give your query a short subject').max(150),
  description: z.string().trim().min(10, 'Describe your question or problem in a sentence or two').max(5000),
  /** The page or feature it is about, such as "Leave > Apply for leave". */
  page: z.string().trim().max(200).optional().nullable().transform((v) => (v ? v : null)),
  feature: featureKey,
  /** The article the person read before raising it ("Still need help?"). */
  articleId: z.uuid().optional().nullable().transform((v) => v ?? null),
  contactPhone: z.string().trim().max(30).regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, +, - and brackets').optional().nullable().transform((v) => (v ? v : null)),
  fileIds,
  /** Sent by the app so a retried submit does not raise the query twice. */
  clientId: z.string().trim().max(64).optional(),
});
export type HelpQueryInput = z.infer<typeof helpQueryInput>;

export const helpReplyInput = z.object({
  body: z.string().trim().min(1, 'Write a reply').max(5000),
  fileIds,
  /** Handlers only: a note the person who raised the query does not see. */
  internal: z.boolean().default(false),
  /** Handlers only: the status to set with the reply (default: Awaiting User Response for a handler's reply). */
  status: z.enum(HELP_QUERY_STATUSES).optional(),
  clientId: z.string().trim().max(64).optional(),
});
export type HelpReplyInput = z.infer<typeof helpReplyInput>;

export const helpStatusInput = z.object({
  status: z.enum(HELP_QUERY_STATUSES),
  note: z.string().trim().max(1000).optional().nullable().transform((v) => (v ? v : null)),
});
export const helpAssignInput = z.object({ assigneeId: z.uuid().nullable() });
export const helpEscalateInput = z.object({ reason: z.string().trim().min(5, 'Say why it needs the level above').max(1000) });
export const helpRateInput = z.object({ rating: z.coerce.number().int().min(1).max(5), comment: optText(500) });

export const helpQueryListQuery = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(HELP_QUERY_STATUSES).optional(),
  type: z.enum(HELP_QUERY_TYPES).optional(),
  /** Only queries about this module (feature key). */
  feature: z.string().trim().max(80).regex(/^[a-z_]+(\.[a-z_]+)?$/).optional(),
  /** Only queries raised from this level. */
  level: z.enum(['super', 'hr', 'employee']).optional(),
  /** Inbox: only queries assigned to me / unassigned. */
  assigned: z.enum(['me', 'none']).optional(),
  /** Console: one company's queries. */
  tenantId: z.uuid().optional(),
  /** Console: SampCrew Support's own queries (default) or every company's, read-only (Help & Support managers). */
  scope: z.enum(['console', 'all']).optional(),
});
export type HelpQueryListQuery = z.infer<typeof helpQueryListQuery>;

// --------------------------------------------------------------------------------------------- views

export interface HelpCategoryView {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: HelpIcon;
  parentId: string | null;
  audiences: HelpAudience[];
  feature: string | null;
  sort: number;
  status: HelpContentStatus;
  /** Articles the viewer can see in it (and its subcategories). */
  count: number;
  builtin: boolean;
}

export interface HelpArticleSummary {
  id: string;
  slug: string;
  categoryId: string;
  categoryKey: string;
  categoryName: string;
  kind: HelpArticleKind;
  title: string;
  summary: string;
  audiences: HelpAudience[];
  href: string | null;
  hasVideo: boolean;
  steps: number;
  /** Its own icon, or its category's. */
  icon: HelpIcon;
  featured: boolean;
  pinned: boolean;
  priority: HelpPriority;
  /** Written by the reader's own company (Super Workspace), not by SampCrew. */
  org: boolean;
  /** Troubleshooting records: how sure the answer is. */
  resolution: HelpResolution | null;
  feature: string | null;
  updatedAt: string;
}

export interface HelpArticleView extends HelpArticleSummary {
  body: string;
  stepList: HelpStep[];
  videoUrl: string | null;
  imageUrl: string | null;
  keywords: string[];
  permission: string | null;
  notes: string;
  faqs: HelpFaqItem[];
  troubleshooting: HelpTroubleshooting | null;
  version: number;
  /** Who wrote it, as readers see it: "SampCrew Support" or the company's Super Workspace. */
  author: string;
  publishedAt: string | null;
  related: HelpArticleSummary[];
  /** The viewer's own activity: helpful vote and the tutorial steps they finished. */
  mine: { helpful: boolean | null; doneSteps: number[]; views: number };
  helpful: { yes: number; no: number };
  updatedAt: string;
}

export interface HelpHome {
  level: HelpAudience;
  levelLabel: string;
  welcome: string;
  settings: HelpSettings;
  categories: HelpCategoryView[];
  quickstarts: HelpArticleSummary[];
  recommended: HelpArticleSummary[];
  faqs: HelpArticleSummary[];
  popular: HelpArticleSummary[];
  recent: HelpArticleSummary[];
  tutorials: HelpArticleSummary[];
  counts: Record<HelpArticleKind, number>;
  /** Featured and pinned articles (pinned first). */
  featured: HelpArticleSummary[];
  /** FAQs people open most (from real views), or the first FAQs while nobody has read any. */
  popularQuestions: HelpArticleSummary[];
  /** Published or changed most recently. */
  recentlyUpdated: HelpArticleSummary[];
  /** Known issues and maintenance going on now (or scheduled) for this reader. */
  notices: HelpNoticeView[];
  /** Articles with a video, and articles in What's New. */
  extra: { videos: number; whatsNew: number; troubleshooting: number };
  /** Super Workspace: may write the company's own help content (Console switch). */
  manage: { content: boolean; publish: 'approval' | 'direct' | null };
  /** What the person may do with queries (the parts their level has on). */
  queries: { raise: boolean; open: number; inbox: boolean; waiting: number };
}

/** One feature brief or FAQ on the public Help & Support page, with its text (no second request needed). */
export interface PublicHelpEntry extends HelpArticleSummary {
  body: string;
  keywords: string[];
}

/** The public Help & Support page: anyone can read it before signing in. */
export interface PublicHelpHome {
  welcome: string;
  categories: HelpCategoryView[];
  features: PublicHelpEntry[];
  faqs: PublicHelpEntry[];
  articles: HelpArticleSummary[];
  guides: HelpArticleSummary[];
  counts: Record<HelpArticleKind, number>;
}

/** A public article: the text and steps, nothing about the reader. */
export type PublicHelpArticle = Omit<HelpArticleView, 'mine' | 'helpful'>;

export interface HelpSearchResult {
  items: (HelpArticleSummary & { score: number; snippet: string })[];
  total: number;
}

export interface HelpQueryCategoryView {
  id: string;
  key: string;
  label: string;
  description: string;
  toConsole: boolean;
  active: boolean;
  sort: number;
  builtin: boolean;
}

export interface HelpFileView { id: string; name: string; type: string; size: number; href: string }

export interface HelpQueryMessageView {
  id: string;
  kind: 'message' | 'note' | 'event';
  body: string;
  author: { name: string; level: HelpAudience; levelLabel: string; workspace: string | null } | null;
  /** Written by the person who raised the query. */
  fromRaiser: boolean;
  mine: boolean;
  files: HelpFileView[];
  createdAt: string;
}

/** Where a query's conversation stands in SampConnect. */
export const HELP_CONNECT_STATES = ['off', 'pending', 'synced', 'failed'] as const;
export type HelpConnectState = (typeof HELP_CONNECT_STATES)[number];

export interface HelpQueryView {
  id: string;
  ticketId: string;
  number: number;
  type: HelpQueryType;
  typeLabel: string;
  subject: string;
  description: string;
  category: { key: string; label: string };
  page: string | null;
  feature: string | null;
  status: HelpQueryStatus;
  statusLabel: string;
  route: HelpRoute;
  routeLabel: string;
  /** The HR Workspace it went to (route hr), or null for the company-wide HR team. */
  hrWorkspace: { id: string; name: string } | null;
  raisedBy: { name: string; level: HelpAudience; levelLabel: string; workspace: string | null; email: string | null; phone: string | null };
  assignee: { id: string; name: string } | null;
  workspace: { id: string; name: string };
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  /** Unseen replies for the viewer. */
  unread: boolean;
  rating: number | null;
  /**
   * The SampConnect conversation: `synced` = it exists (replies happen there), `pending` = saved here and sent to
   * SampConnect as soon as it is reachable, `off` = SampConnect is not set up for the company, `failed` = retrying.
   */
  connect: { state: HelpConnectState; conversation: boolean; detail: string | null };
  /** An article or FAQ made from this query. */
  convertedTo: { id: string; title: string } | null;
  /** What the viewer may do. */
  can: { reply: boolean; reopen: boolean; close: boolean; rate: boolean; handle: boolean; escalate: boolean };
}

export interface HelpQueryDetail extends HelpQueryView {
  messages: HelpQueryMessageView[];
  files: HelpFileView[];
  /** Handlers: people this query can be assigned to. */
  assignees: { id: string; name: string }[];
  article: { id: string; title: string } | null;
}

export interface HelpQueryList {
  items: HelpQueryView[];
  counts: Record<HelpQueryStatus | 'all', number>;
}

export interface HelpInsights {
  articles: { id: string; title: string; kind: HelpArticleKind; views: number; yes: number; no: number }[];
  queries: { open: number; inProgress: number; awaiting: number; resolved: number; closed: number; total: number };
  topCategories: { key: string; label: string; count: number }[];
}

// --------------------------------------------------------------------------------------------- version history

export interface HelpRevisionView {
  id: string;
  version: number;
  action: 'created' | 'updated' | 'published' | 'unpublished' | 'scheduled' | 'archived' | 'restored' | 'approved' | 'rejected' | 'submitted';
  title: string;
  status: HelpContentStatus;
  note: string | null;
  by: string;
  at: string;
}

// --------------------------------------------------------------------------------------------- Known Issues & Maintenance

/**
 * A notice from the Console Admin team about the application itself: an issue being worked on, planned maintenance
 * or a bug that was fixed, so people know a problem is already being handled. Shown in the help centre (System
 * status), as a banner while it matters, and on the public page when it is for everyone.
 */
export const HELP_NOTICE_KINDS = ['issue', 'maintenance', 'resolved', 'info'] as const;
export type HelpNoticeKind = (typeof HELP_NOTICE_KINDS)[number];
export const HELP_NOTICE_KIND_LABEL: Record<HelpNoticeKind, string> = {
  issue: 'Known issue',
  maintenance: 'Maintenance',
  resolved: 'Resolved bug',
  info: 'Update',
};
export const HELP_NOTICE_STATES = ['investigating', 'identified', 'monitoring', 'scheduled', 'in_progress', 'resolved', 'completed'] as const;
export type HelpNoticeState = (typeof HELP_NOTICE_STATES)[number];
export const HELP_NOTICE_STATE_LABEL: Record<HelpNoticeState, string> = {
  investigating: 'Investigating',
  identified: 'Cause found, fix in progress',
  monitoring: 'Fix released, monitoring',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  resolved: 'Resolved',
  completed: 'Completed',
};
/** States that mean the notice is over (it leaves the banner and moves to Past notices). */
export const HELP_NOTICE_DONE: HelpNoticeState[] = ['resolved', 'completed'];
export const HELP_NOTICE_SEVERITIES = ['minor', 'major', 'critical'] as const;
export type HelpNoticeSeverity = (typeof HELP_NOTICE_SEVERITIES)[number];

export const helpNoticeInput = z.object({
  kind: z.enum(HELP_NOTICE_KINDS),
  title: z.string().trim().min(4).max(160),
  body: z.string().trim().max(5000).default(''),
  state: z.enum(HELP_NOTICE_STATES),
  severity: z.enum(HELP_NOTICE_SEVERITIES).default('minor'),
  /** Modules affected (feature keys). */
  modules: z.array(z.string().trim().regex(/^[a-z_]+(\.[a-z_]+)?$/)).max(20).default([]),
  audiences: z.array(z.enum(HELP_AUDIENCES)).min(1, 'Choose at least one level').max(5),
  targetTenantIds: z.array(z.uuid()).max(500).default([]),
  startsAt: z.iso.datetime({ offset: true }).optional().nullable().transform((v) => v ?? null),
  endsAt: z.iso.datetime({ offset: true }).optional().nullable().transform((v) => v ?? null),
  /** Shown as a banner on every page while it is not over. */
  banner: z.boolean().default(true),
  published: z.boolean().default(true),
  /** Also send an in-app notification to the people it is for. */
  notify: z.boolean().default(false),
  /** Article with the details or a workaround. */
  articleSlug: z.string().trim().max(80).optional().nullable().transform((v) => (v ? v : null)),
});
export type HelpNoticeInput = z.infer<typeof helpNoticeInput>;
export const helpNoticeUpdateInput = z.object({
  state: z.enum(HELP_NOTICE_STATES),
  text: z.string().trim().min(2).max(2000),
  notify: z.boolean().default(false),
});

export interface HelpNoticeView {
  id: string;
  kind: HelpNoticeKind;
  kindLabel: string;
  title: string;
  body: string;
  state: HelpNoticeState;
  stateLabel: string;
  severity: HelpNoticeSeverity;
  modules: string[];
  active: boolean;
  banner: boolean;
  startsAt: string | null;
  endsAt: string | null;
  articleSlug: string | null;
  updates: { state: HelpNoticeState; stateLabel: string; text: string; at: string }[];
  updatedAt: string;
  createdAt: string;
}

/** Console: a notice with who it is for and whether it is published. */
export interface HelpNoticeAdminView extends HelpNoticeView {
  audiences: HelpAudience[];
  targetTenantIds: string[];
  published: boolean;
}

// --------------------------------------------------------------------------------------------- walkthroughs

/**
 * A guided walkthrough shown the first time someone opens a module: each step points at a part of the page (a
 * `data-tour` name on the page, or a CSS selector) and says what to click and why. Built-in ones come with SampCrew; a
 * Console Admin can change, switch off or add them. Changing the steps (a new version) shows it once more.
 */
export const helpWalkthroughStepInput = z.object({
  /** `data-tour` name ("leave-apply") or a CSS selector; empty: a card in the middle of the page. */
  target: z.string().trim().max(200).default(''),
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(800),
});
export type HelpWalkthroughStep = z.infer<typeof helpWalkthroughStepInput>;
export const helpWalkthroughInput = z.object({
  key: slug,
  title: z.string().trim().min(3).max(120),
  /** The page it starts on: a path such as /leave (the page and the pages under it). */
  route: z.string().trim().min(1).max(200).regex(/^\/[a-z0-9/_-]*$/, 'Use a path inside the app, such as /leave'),
  feature: featureKey,
  audiences: z.array(z.enum(['super', 'hr', 'employee'])).min(1, 'Choose at least one level'),
  steps: z.array(helpWalkthroughStepInput).min(1).max(12),
  active: z.boolean().default(true),
});
export type HelpWalkthroughInput = z.infer<typeof helpWalkthroughInput>;
export interface HelpWalkthroughView {
  id: string;
  key: string;
  title: string;
  route: string;
  feature: string | null;
  audiences: ('super' | 'hr' | 'employee')[];
  steps: HelpWalkthroughStep[];
  version: number;
  active: boolean;
  builtin: boolean;
}
/** For the person on a page: the walkthrough and whether they already went through it (this version). */
export interface HelpWalkthroughForPage {
  walkthrough: HelpWalkthroughView | null;
  seen: boolean;
}
export const helpWalkthroughDoneInput = z.object({ key: slug, version: z.coerce.number().int().min(1), outcome: z.enum(['completed', 'dismissed']) });

// --------------------------------------------------------------------------------------------- company help content

/**
 * What a company's Super Workspace may do with help content, set by the Console Admin team per company: nothing
 * (default), write and send for approval, or publish directly. `levels` are the levels it may publish to.
 */
export const HELP_ORG_PUBLISH = ['off', 'approval', 'direct'] as const;
export type HelpOrgPublish = (typeof HELP_ORG_PUBLISH)[number];
export const HELP_ORG_PUBLISH_LABEL: Record<HelpOrgPublish, string> = {
  off: 'Cannot write help content',
  approval: 'Can write; Console Admin approves before publishing',
  direct: 'Can write and publish directly',
};
export const helpOrgSettingsInput = z.object({
  publish: z.enum(HELP_ORG_PUBLISH),
  levels: z.array(z.enum(['super', 'hr', 'employee'])).max(3).default(['super', 'hr', 'employee']),
});
export type HelpOrgSettings = z.infer<typeof helpOrgSettingsInput>;
export interface HelpOrgSettingsRow extends HelpOrgSettings {
  tenantId: string;
  name: string;
  articles: number;
  waiting: number;
}

/** A Super Workspace's own article (kinds they may write). */
export const HELP_ORG_KINDS = ['faq', 'guide', 'troubleshooting', 'article'] as const;
export const helpOrgArticleInput = z.object({
  categoryId: z.uuid(),
  kind: z.enum(HELP_ORG_KINDS),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(500).default(''),
  body: z.string().trim().max(40000).default(''),
  steps: z.array(helpStepInput).max(30).default([]),
  audiences: z.array(z.enum(['super', 'hr', 'employee'])).min(1, 'Choose at least one level'),
  feature: featureKey,
  keywords: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  notes: z.string().trim().max(2000).default(''),
  faqs: z.array(helpFaqItemInput).max(20).default([]),
  troubleshooting: helpTroubleshootingInput.optional().nullable().transform((v) => v ?? null),
  videoUrl: z.string().trim().max(500).regex(/^https:\/\//, 'Use an https:// link').optional().nullable().transform((v) => (v ? v : null)),
  pinned: z.boolean().default(false),
  /** draft: keep working; submit: send for approval (or publish, when the company may publish directly). */
  action: z.enum(['draft', 'submit']).default('draft'),
});
export type HelpOrgArticleInput = z.infer<typeof helpOrgArticleInput>;
export interface HelpOrgArticleRow {
  id: string;
  slug: string;
  kind: HelpArticleKind;
  title: string;
  status: HelpContentStatus;
  statusLabel: string;
  audiences: HelpAudience[];
  categoryName: string;
  reviewNote: string | null;
  version: number;
  updatedAt: string;
  views: number;
}
export const helpReviewInput = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).optional().nullable().transform((v) => (v ? v : null)) });

// --------------------------------------------------------------------------------------------- feedback, conversion

export interface HelpFeedbackRow {
  id: string;
  articleId: string;
  articleTitle: string;
  articleSlug: string;
  comment: string;
  level: HelpAudience | null;
  company: string;
  at: string;
  reviewed: boolean;
}
export const helpFeedbackReviewInput = z.object({ reviewed: z.boolean() });

/** Turn a question into a draft FAQ, article or troubleshooting record (personal and company details taken out). */
export const helpConvertInput = z.object({
  kind: z.enum(['faq', 'article', 'troubleshooting']),
  categoryId: z.uuid(),
});
export type HelpConvertInput = z.infer<typeof helpConvertInput>;
export interface HelpConvertResult {
  articleId: string;
  /** What was taken out: the asker's name, email, phone and company name (as "[name]", "[email]"…). */
  redacted: string[];
}

// --------------------------------------------------------------------------------------------- analytics

export const helpAnalyticsQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  tenantId: z.uuid().optional(),
  level: z.enum(['super', 'hr', 'employee']).optional(),
  feature: z.string().trim().max(80).regex(/^[a-z_]+(\.[a-z_]+)?$/).optional(),
  status: z.enum(HELP_QUERY_STATUSES).optional(),
  format: z.enum(['json', 'csv']).optional(),
});
export type HelpAnalyticsQuery = z.infer<typeof helpAnalyticsQuery>;

/** Help & Support analytics, counted from the records (nothing estimated). */
export interface HelpAnalytics {
  range: { from: string | null; to: string | null };
  content: { articles: number; faqs: number; categories: number; troubleshooting: number; drafts: number; waitingApproval: number };
  queries: { total: number; pending: number; resolved: number; closed: number; byStatus: Record<HelpQueryStatus, number>; avgResolutionHours: number | null };
  mostViewed: { id: string; title: string; kind: HelpArticleKind; views: number; yes: number; no: number; helpfulPct: number | null }[];
  negative: { id: string; title: string; no: number; yes: number; comments: number }[];
  searches: { term: string; count: number; noResults: number }[];
  noResultSearches: { term: string; count: number }[];
  byCategory: { key: string; label: string; count: number }[];
  byModule: { feature: string; count: number }[];
  byLevel: { level: string; label: string; count: number }[];
  byCompany: { tenantId: string; name: string; count: number }[];
  byType: { type: HelpQueryType; label: string; count: number }[];
  helpfulness: { yes: number; no: number; pct: number | null };
}
