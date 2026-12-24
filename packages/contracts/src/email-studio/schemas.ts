import { z } from 'zod';
import { STUDIO_ART, STUDIO_CATEGORIES, STUDIO_DESIGNS } from './catalog';

const text = (max: number) => z.string().max(max);
const url = z
  .string()
  .trim()
  .max(2000)
  .refine((u) => u === '' || /^(https?:\/\/|mailto:|tel:|\{\{)/i.test(u), 'Use a link that starts with https://, mailto: or tel:, or a {{variable}}');
const colour = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1F5FBF');
const tone = z.enum(['success', 'warning', 'danger', 'info', 'neutral']);
/** Issue #199: a block can be hidden (kept in the template, left out of the email) instead of deleted. */
const hidden = z.boolean().optional();

/** One block of an email: the editor's drag-and-drop pieces. */
export const studioBlock = z.discriminatedUnion('type', [
  z.object({ hidden, type: z.literal('hero'), art: z.enum(STUDIO_ART).nullable().default(null), imageUrl: url.optional(), title: text(200).optional(), subtitle: text(400).optional() }).strict(),
  z.object({ hidden, type: z.literal('heading'), text: text(300), size: z.enum(['l', 'm', 's']).default('l'), align: z.enum(['left', 'center', 'right']).default('left') }).strict(),
  z.object({ hidden, type: z.literal('text'), text: text(6000), align: z.enum(['left', 'center', 'right']).default('left'), size: z.number().int().min(11).max(24).default(15) }).strict(),
  z.object({ hidden, type: z.literal('message') }).strict(),
  z.object({ hidden, type: z.literal('button'), label: text(80), url, align: z.enum(['left', 'center', 'right']).default('left'), colour: colour.optional() }).strict(),
  z.object({ hidden, type: z.literal('info'), title: text(120).optional(), rows: z.array(z.object({ label: text(80), value: text(300) }).strict()).max(20) }).strict(),
  z.object({ hidden, type: z.literal('status'), label: text(60), tone }).strict(),
  z.object({ hidden, type: z.literal('progress'), label: text(80), value: text(60) }).strict(),
  z.object({ hidden, type: z.literal('divider'), style: z.enum(['line', 'dots', 'space']).default('line') }).strict(),
  z
    .object({
      hidden,
      type: z.literal('image'),
      url,
      alt: text(200).default(''),
      width: z.number().int().min(40).max(600).default(560),
      link: url.optional(),
      align: z.enum(['left', 'center', 'right']).default('center'),
    })
    .strict(),
  z
    .object({
      hidden,
      type: z.literal('columns'),
      columns: z
        .array(z.object({ title: text(120), text: text(1000), imageUrl: url.optional() }).strict())
        .min(2)
        .max(3),
    })
    .strict(),
  z.object({ hidden, type: z.literal('callout'), text: text(1000), tone }).strict(),
  z.object({ hidden, type: z.literal('spacer'), height: z.number().int().min(4).max(80).default(16) }).strict(),
  z.object({ hidden, type: z.literal('signature') }).strict(),
  z.object({ hidden, type: z.literal('social') }).strict(),
]);
export type StudioBlock = z.infer<typeof studioBlock>;
export const STUDIO_BLOCK_TYPES = ['hero', 'heading', 'text', 'message', 'button', 'info', 'status', 'progress', 'divider', 'image', 'columns', 'callout', 'spacer', 'signature', 'social'] as const;
export type StudioBlockType = (typeof STUDIO_BLOCK_TYPES)[number];
export const STUDIO_BLOCK_LABEL: Record<StudioBlockType, { name: string; hint: string }> = {
  hero: { name: '3D illustration', hint: 'A large picture on top: one of SampCrew’s illustrations or your own image' },
  heading: { name: 'Heading', hint: 'A title line' },
  text: { name: 'Text', hint: 'Paragraphs. **bold**, *italic* and [link](https://...) work' },
  message: { name: 'SampCrew message', hint: 'What SampCrew wrote for this activity (dates, names, reasons)' },
  button: { name: 'Button', hint: 'A call to action' },
  info: { name: 'Information card', hint: 'Label and value rows' },
  status: { name: 'Status badge', hint: 'Approved, pending, rejected...' },
  progress: { name: 'Progress bar', hint: 'A percentage, from a number or a variable' },
  divider: { name: 'Divider', hint: 'A line between sections' },
  image: { name: 'Image', hint: 'A picture from your branding or a link' },
  columns: { name: 'Columns', hint: 'Two or three side by side; stacked on phones' },
  callout: { name: 'Highlight box', hint: 'A coloured box for something important' },
  spacer: { name: 'Space', hint: 'Empty space' },
  signature: { name: 'Signature', hint: 'Your company signature (Branding)' },
  social: { name: 'Social links', hint: 'Your social media links (Branding)' },
};

export const studioTemplateBody = z
  .object({
    name: text(160).trim().min(1, 'Give the template a name'),
    subject: text(300).trim().min(1, 'Write a subject'),
    preheader: text(200).default(''),
    design: z.enum(STUDIO_DESIGNS),
    useBrandColours: z.boolean().default(false),
    blocks: z.array(studioBlock).max(60),
    /** Own HTML instead of blocks (only with the custom HTML permission). {{variables}} work in it too. */
    html: z.string().max(200_000).nullable().default(null),
  })
  .strict();
export type StudioTemplateBody = z.infer<typeof studioTemplateBody>;

export const studioTemplateCreate = studioTemplateBody
  .extend({
    /** The activity this template is for; null: a custom template, used by automation rules and test sends. */
    eventKey: z.string().max(80).nullable().default(null),
    category: z.enum(STUDIO_CATEGORIES),
    /** Copy of another template (duplicate). */
    sourceId: z.string().max(80).nullable().default(null),
  })
  .strict();
export type StudioTemplateCreate = z.infer<typeof studioTemplateCreate>;

export const studioTemplateSave = studioTemplateBody
  .extend({
    /** draft: keep editing; activate: live now (or sent for approval when the Super Workspace asks for approval). */
    mode: z.enum(['draft', 'activate']).default('draft'),
    /** Version the editor opened; a save over someone else's newer save is refused. */
    version: z.number().int().min(0).optional(),
  })
  .strict();
export type StudioTemplateSave = z.infer<typeof studioTemplateSave>;

export const studioPreviewInput = studioTemplateBody
  .extend({
    eventKey: z.string().max(80).nullable().default(null),
    /** Preview with the data of a real person (their name, department...) instead of samples. */
    membershipId: z.uuid().nullable().default(null),
  })
  .strict();

export const studioTestInput = z.object({ to: z.array(z.email().max(254)).min(1).max(5) }).strict();
export const studioDecisionInput = z.object({ approve: z.boolean(), note: text(500).optional() }).strict();

// ---------------------------------------------------------------------------------------------------------------------
// Branding & email identity
// ---------------------------------------------------------------------------------------------------------------------
export const STUDIO_ASSET_KINDS = ['logo', 'header', 'banner', 'footer', 'signature', 'letterhead', 'image'] as const;
export type StudioAssetKind = (typeof STUDIO_ASSET_KINDS)[number];
export const STUDIO_FONTS = ['modern', 'classic', 'serif', 'rounded'] as const;
export const STUDIO_SOCIALS = ['website', 'linkedin', 'facebook', 'instagram', 'x', 'youtube'] as const;

export const studioBrandingInput = z
  .object({
    companyName: text(160).trim().default(''),
    tagline: text(200).trim().default(''),
    website: url.default(''),
    email: z.union([z.literal(''), z.email().max(254)]).default(''),
    phone: text(60).trim().default(''),
    address: text(500).trim().default(''),
    registration: text(300).trim().default(''),
    primary: colour.nullable().default(null),
    secondary: colour.nullable().default(null),
    font: z.enum(STUDIO_FONTS).nullable().default(null),
    logoAssetId: z.string().max(80).nullable().default(null),
    logoWidth: z.number().int().min(40).max(320).default(140),
    logoAlign: z.enum(['left', 'center', 'right']).default('left'),
    headerAssetId: z.string().max(80).nullable().default(null),
    /** How the header looks: the design's own, the uploaded header image, or the letterhead. */
    headerMode: z.enum(['design', 'image', 'letterhead']).default('design'),
    bannerAssetId: z.string().max(80).nullable().default(null),
    footerAssetId: z.string().max(80).nullable().default(null),
    letterheadAssetId: z.string().max(80).nullable().default(null),
    signatureAssetId: z.string().max(80).nullable().default(null),
    signatureText: text(600).default(''),
    footerText: text(600).default(''),
    /** Issue #199: a confidentiality note in small print under the footer. */
    disclaimer: text(1000).default(''),
    // Issue #199: colours of each part, over the design's own (null = the design's). They apply to every design.
    colourHeader: colour.nullable().default(null),
    colourBackground: colour.nullable().default(null),
    colourCard: colour.nullable().default(null),
    colourHeading: colour.nullable().default(null),
    colourText: colour.nullable().default(null),
    colourButton: colour.nullable().default(null),
    colourLink: colour.nullable().default(null),
    colourFooter: colour.nullable().default(null),
    socials: z
      .object(Object.fromEntries(STUDIO_SOCIALS.map((k) => [k, url.default('')])) as Record<(typeof STUDIO_SOCIALS)[number], z.ZodDefault<typeof url>>)
      .strict()
      .default({ website: '', linkedin: '', facebook: '', instagram: '', x: '', youtube: '' }),
  })
  .strict();
export type StudioBrandingInput = z.infer<typeof studioBrandingInput>;

/** Branding as the renderer uses it: links already made for the uploaded pictures. */
export interface StudioBrand {
  companyName: string;
  tagline: string;
  website: string;
  email: string;
  phone: string;
  address: string;
  registration: string;
  primary: string | null;
  secondary: string | null;
  font: (typeof STUDIO_FONTS)[number] | null;
  logoUrl: string | null;
  logoWidth: number;
  logoAlign: 'left' | 'center' | 'right';
  headerMode: 'design' | 'image' | 'letterhead';
  headerUrl: string | null;
  letterheadUrl: string | null;
  bannerUrl: string | null;
  footerUrl: string | null;
  signatureUrl: string | null;
  signatureText: string;
  footerText: string;
  disclaimer?: string;
  /** Issue #199: colours of each part over the design's own. */
  colours?: Partial<Record<StudioColourPart, string | null>>;
  socials: Partial<Record<(typeof STUDIO_SOCIALS)[number], string>>;
}

export const STUDIO_COLOUR_PARTS = ['header', 'background', 'card', 'heading', 'text', 'button', 'link', 'footer'] as const;
export type StudioColourPart = (typeof STUDIO_COLOUR_PARTS)[number];
export const STUDIO_COLOUR_LABEL: Record<StudioColourPart, string> = {
  header: 'Header', background: 'Background', card: 'Content box', heading: 'Headings', text: 'Body text', button: 'Buttons', link: 'Links', footer: 'Footer',
};
/** The branding form field of each colour part. */
export const STUDIO_COLOUR_FIELD = {
  header: 'colourHeader', background: 'colourBackground', card: 'colourCard', heading: 'colourHeading', text: 'colourText', button: 'colourButton', link: 'colourLink', footer: 'colourFooter',
} as const satisfies Record<StudioColourPart, keyof StudioBrandingInput>;

export const EMPTY_BRAND: StudioBrand = {
  companyName: '',
  tagline: '',
  website: '',
  email: '',
  phone: '',
  address: '',
  registration: '',
  primary: null,
  secondary: null,
  font: null,
  logoUrl: null,
  logoWidth: 140,
  logoAlign: 'left',
  headerMode: 'design',
  headerUrl: null,
  letterheadUrl: null,
  bannerUrl: null,
  footerUrl: null,
  signatureUrl: null,
  signatureText: '',
  footerText: '',
  socials: {},
};

// ---------------------------------------------------------------------------------------------------------------------
// Permissions: what each level may do (Console ceiling > Super Workspace grant)
// ---------------------------------------------------------------------------------------------------------------------
export const STUDIO_CAPABILITIES = ['view', 'create', 'edit', 'duplicate', 'activate', 'delete', 'branding', 'automation', 'logs', 'sender', 'html', 'toggles'] as const;
export type StudioCapability = (typeof STUDIO_CAPABILITIES)[number];
export const STUDIO_CAPABILITY_LABEL: Record<StudioCapability, { name: string; hint: string }> = {
  view: { name: 'View the library', hint: 'See templates and previews' },
  create: { name: 'Create templates', hint: 'New templates and their own copies of handed-over templates' },
  edit: { name: 'Edit templates', hint: 'Change subject, design and content of their own templates' },
  duplicate: { name: 'Duplicate templates', hint: 'Copy a template to start a new one' },
  activate: { name: 'Activate and deactivate', hint: 'Put their templates live or take them off' },
  delete: { name: 'Delete templates', hint: 'Delete their own custom templates (never system templates)' },
  branding: { name: 'Branding', hint: 'Use their own logo, colours and footer instead of the company branding' },
  automation: { name: 'Automation rules', hint: 'Create and change email automation rules' },
  logs: { name: 'Delivery logs', hint: 'HR: emails of their HR Workspace. Employee: their own emails' },
  sender: { name: 'Sender settings', hint: 'Sender name, reply-to and signature of their emails' },
  html: { name: 'HTML source', hint: 'Edit the HTML of a template directly' },
  toggles: { name: 'Switch emails on or off', hint: 'Turn activity emails on or off for their people (never security emails)' },
};
export type StudioLevel = 'super' | 'hr' | 'employee';

export const studioDistributionInput = z
  .object({
    hr: z.object({ capabilities: z.array(z.enum(STUDIO_CAPABILITIES)), categories: z.array(z.enum(STUDIO_CATEGORIES)) }).strict(),
    employee: z.object({ capabilities: z.array(z.enum(STUDIO_CAPABILITIES)), categories: z.array(z.enum(STUDIO_CATEGORIES)) }).strict(),
    /** Templates made or changed by the HR or Employee Workspace wait for a Super Workspace approval before going live. */
    approvalRequired: z.boolean(),
    /** Record opens (tracking picture) and clicks (redirect through SampCrew). Off by default. */
    tracking: z.boolean(),
  })
  .strict();
export type StudioDistributionInput = z.infer<typeof studioDistributionInput>;

export const studioTogglesInput = z
  .object({
    changes: z
      .array(z.object({ eventKey: z.string().max(80), state: z.enum(['default', 'on', 'off']) }).strict())
      .min(1)
      .max(400),
  })
  .strict();

export const studioSenderInput = z
  .object({
    level: z.enum(['super', 'hr', 'employee']),
    fromName: text(120).trim().default(''),
    replyTo: z.union([z.literal(''), z.email().max(254)]).default(''),
    signature: text(600).default(''),
  })
  .strict();

// ---------------------------------------------------------------------------------------------------------------------
// Automation rules
// ---------------------------------------------------------------------------------------------------------------------
export const STUDIO_RECIPIENTS = ['subject', 'manager', 'hr', 'super', 'emails'] as const;
export type StudioRecipient = (typeof STUDIO_RECIPIENTS)[number];
export const STUDIO_RECIPIENT_LABEL: Record<StudioRecipient, string> = {
  subject: 'The employee it is about',
  manager: 'Their reporting manager',
  hr: 'Their HR manager and HR Workspace admins',
  super: 'Super Workspace admins',
  emails: 'These email addresses',
};
export const STUDIO_CONDITION_FIELDS = ['department_name', 'designation', 'work_location', 'hr_workspace_name', 'work_mode', 'leave_type', 'attendance_status', 'employee_id'] as const;

export const studioRuleInput = z
  .object({
    name: text(160).trim().min(1, 'Name the rule'),
    eventKey: z.string().max(80),
    enabled: z.boolean().default(true),
    sender: z.enum(['super', 'hr']).default('super'),
    recipients: z.array(z.enum(STUDIO_RECIPIENTS)).min(1, 'Pick who receives it'),
    emails: z.array(z.email().max(254)).max(20).default([]),
    /** The template sent: a template id, or "event:<key>" for the activity's own template. */
    templateRef: z.string().max(100),
    conditions: z
      .array(z.object({ field: z.enum(STUDIO_CONDITION_FIELDS), op: z.enum(['is', 'is_not', 'contains']), value: text(120).trim().min(1) }).strict())
      .max(10)
      .default([]),
    delayMinutes: z
      .number()
      .int()
      .min(0)
      .max(60 * 24 * 30)
      .default(0),
    /** Send again every N hours, up to M times (0: once). */
    repeatEveryHours: z
      .number()
      .int()
      .min(0)
      .max(24 * 30)
      .default(0),
    repeatTimes: z.number().int().min(0).max(10).default(0),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.recipients.includes('emails') && !v.emails.length) ctx.addIssue({ code: 'custom', path: ['emails'], message: 'Add at least one email address' });
    if (v.repeatTimes > 0 && v.repeatEveryHours < 1) ctx.addIssue({ code: 'custom', path: ['repeatEveryHours'], message: 'Say how many hours apart the reminders go' });
  });
export type StudioRuleInput = z.infer<typeof studioRuleInput>;

// ---------------------------------------------------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------------------------------------------------
export const studioPlatformInput = z
  .object({
    enabled: z.boolean(),
    allowTransfer: z.object({ hr: z.boolean(), employee: z.boolean() }).strict(),
    ceilings: z.object({ hr: z.array(z.enum(STUDIO_CAPABILITIES)), employee: z.array(z.enum(STUDIO_CAPABILITIES)) }).strict(),
    allowBranding: z.boolean(),
    allowCustomHtml: z.boolean(),
    disabledCategories: z.array(z.enum(STUDIO_CATEGORIES)).default([]),
    disabledEvents: z.array(z.string().max(80)).max(400).default([]),
    /** Emails a company may send in a day through Email Studio (security emails always go). 0: no limit. */
    dailyLimit: z.number().int().min(0).max(1_000_000),
  })
  .strict();
export type StudioPlatformInput = z.infer<typeof studioPlatformInput>;

export const studioCompanyInput = z
  .object({
    access: z.enum(['inherit', 'on', 'off']),
    dailyLimit: z.number().int().min(0).max(1_000_000).nullable(),
    allowTransfer: z.object({ hr: z.boolean(), employee: z.boolean() }).strict().nullable(),
    allowBranding: z.boolean().nullable(),
    allowCustomHtml: z.boolean().nullable(),
    disabledCategories: z.array(z.enum(STUDIO_CATEGORIES)).nullable(),
    note: text(500).optional(),
  })
  .strict();
export type StudioCompanyInput = z.infer<typeof studioCompanyInput>;

export const studioLogQuery = z.object({
  from: z.string().max(30).optional(),
  to: z.string().max(30).optional(),
  status: z.enum(['queued', 'sent', 'failed', 'bounced', 'skipped', 'cancelled', 'opened', 'clicked']).optional(),
  category: z.enum(STUDIO_CATEGORIES).optional(),
  event: z.string().max(80).optional(),
  q: z.string().max(200).optional(),
  hrWorkspaceId: z.string().max(80).optional(),
  tenantId: z.string().max(80).optional(),
  membershipId: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type StudioLogQuery = z.infer<typeof studioLogQuery>;
