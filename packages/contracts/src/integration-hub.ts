import { z } from 'zod';

/**
 * API & Integrations (28 November 2026): every company (Super Workspace) connects its own outside services, with its
 * own keys, and decides which HR Workspaces and the Employee Workspace may use them. Credentials are stored encrypted
 * per company and are never shown again (only their last characters), not even to the Super Workspace.
 *
 * The Console (SAMPLEDGE's team) only decides what is on offer:
 *  - the master catalogue: which providers are offered at all, plus new providers the Console defines itself;
 *  - plan rules: which categories and providers each plan includes, which are paid add-ons, and the limits;
 *  - per company: add-ons granted, providers or categories blocked, actions restricted, limits changed.
 * It has no way to enter, see, test or switch on a company's connection: those routes only accept a signed-in
 * Super Workspace person of that company.
 *
 * How far each provider is built (shown on every card, so nobody is misled):
 *  - native:    SampCrew itself uses the connection (sends messages, AI, SampConnect events, incoming webhooks).
 *  - page:      set up on its own SampCrew page (company email, single sign-on, careers website, attendance machines,
 *               API keys, outgoing webhooks); the hub shows its status and links there.
 *  - connector: connect, test, store safely, share and use through SampCrew's secure relay ("call"), with no
 *               built-in data sync yet. A real test request checks the credentials wherever the provider has one.
 */

// Categories --------------------------------------------------------------------------------------------------------

export const HUB_CATEGORIES = [
  { key: 'communication', name: 'Communication & chat', description: 'Team chat, SMS and WhatsApp messages from SampCrew.' },
  { key: 'email_calendar', name: 'Email & calendar', description: 'Send email from your own domain and book meetings in calendars.' },
  { key: 'video', name: 'Video meetings', description: 'Interviews and meetings on your video platform.' },
  { key: 'crm', name: 'CRM & sales', description: 'Your customer and sales systems.' },
  { key: 'hr', name: 'HR & workforce', description: 'Other HR systems your company or its group uses.' },
  { key: 'attendance', name: 'Attendance & biometric machines', description: 'Fingerprint, face and card machines.' },
  { key: 'recruitment', name: 'Recruitment & job portals', description: 'Job boards, applicant tracking and your careers website.' },
  { key: 'verification', name: 'Background & identity checks', description: 'Employee verification, KYC and document checks.' },
  { key: 'payroll', name: 'Payroll & benefits', description: 'Payroll providers, insurance and benefits.' },
  { key: 'finance', name: 'Finance & accounting', description: 'Ledgers, invoicing and expense systems.' },
  { key: 'payments', name: 'Payments & e-commerce', description: 'Payment gateways and online stores.' },
  { key: 'banking', name: 'Banking', description: 'Corporate banking and payout APIs.' },
  { key: 'storage', name: 'Cloud storage & documents', description: 'Where your company keeps files.' },
  { key: 'esign', name: 'E-signature', description: 'Signing offer letters, contracts and policies.' },
  { key: 'productivity', name: 'Productivity & projects', description: 'Project, task and knowledge tools.' },
  { key: 'identity', name: 'Sign-in & security', description: 'Single sign-on, directories and two-step verification.' },
  { key: 'analytics', name: 'Data & analytics', description: 'Dashboards, BI tools and data exports.' },
  { key: 'developer', name: 'Webhooks & developer', description: 'API keys, webhooks, REST and GraphQL.' },
  { key: 'ai', name: 'AI', description: 'Your own AI provider accounts.' },
  { key: 'automation', name: 'Automation', description: 'Zapier, Make, n8n and other workflow tools.' },
  { key: 'survey', name: 'Survey & research', description: 'Survey platforms, sample and panel providers, research APIs.' },
  { key: 'learning', name: 'Learning', description: 'Course libraries and learning systems.' },
  { key: 'support', name: 'Helpdesk & IT service', description: 'Ticketing and IT service desks.' },
  { key: 'maps', name: 'Maps & location', description: 'Maps, addresses and geofences.' },
  { key: 'website', name: 'Website & careers', description: 'Your website, careers page and enquiry forms.' },
  { key: 'sampledge', name: 'Sampledge apps', description: 'SampConnect and the other Sampledge products.' },
  { key: 'custom', name: 'Custom', description: 'Any API: your own endpoints, authentication, headers and payloads.' },
] as const;
export type HubCategory = (typeof HUB_CATEGORIES)[number]['key'];
export const HUB_CATEGORY_KEYS = HUB_CATEGORIES.map((c) => c.key) as [HubCategory, ...HubCategory[]];
export const hubCategoryName = (k: string) => HUB_CATEGORIES.find((c) => c.key === k)?.name ?? k;

// Provider definitions ----------------------------------------------------------------------------------------------

export type HubBuild = 'native' | 'page' | 'connector';
export const HUB_BUILD_LABEL: Record<HubBuild, string> = { native: 'Built in', page: 'Own setup page', connector: 'Connector' };
export const HUB_BUILD_HELP: Record<HubBuild, string> = {
  native: 'SampCrew uses this connection itself.',
  page: 'Set up on its own SampCrew page; this card shows its status.',
  connector: 'Connect, test and use it through SampCrew\'s secure relay. No automatic data sync yet.',
};

export type HubFieldKind = 'text' | 'secret' | 'url' | 'email' | 'number' | 'select';
export interface HubField {
  key: string;
  label: string;
  kind: HubFieldKind;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: readonly { value: string; label: string }[];
  default?: string;
}

/** A request template. {{field}} is replaced with the connection's value (URL-encoded in addresses, escaped in JSON). */
export interface HubRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: string;
  contentType?: 'json' | 'form';
  /** Answers counted as success; default any 2xx. */
  okStatus?: readonly number[];
}

/** What a connection can be used for. */
export const HUB_ACTIONS = ['message', 'call', 'events', 'inbound', 'ai'] as const;
export type HubAction = (typeof HUB_ACTIONS)[number];
export const HUB_ACTION_LABEL: Record<HubAction, string> = {
  message: 'Send messages',
  call: 'API calls through SampCrew',
  events: 'Send SampCrew events',
  inbound: 'Receive incoming webhooks',
  ai: 'Power SampCrew AI',
};

/** Where a "page" provider's status comes from. */
export type HubPageStatus = 'mail' | 'sso' | 'career' | 'devices' | 'api_keys' | 'webhooks' | 'mfa';

export interface HubStep { title: string; body: string; link?: { label: string; href: string } }

export interface HubProviderDef {
  key: string;
  name: string;
  category: HubCategory;
  description: string;
  build: HubBuild;
  /** Basic providers come with every plan by default; the rest with plans that have advanced integrations. */
  tier: 'basic' | 'advanced';
  fields: readonly HubField[];
  steps: readonly HubStep[];
  docsUrl?: string;
  /** page providers: where they are set up, and how the hub reads their status. */
  manageHref?: string;
  pageStatus?: HubPageStatus;
  test?: HubRequest;
  /** The API base for relayed calls, with the auth headers or query parameters it needs. */
  api?: { base: string; headers?: Record<string, string>; query?: Record<string, string> };
  /** How a message is sent: {{text}} is the message; {{to}} the recipient when `needsTo`. */
  message?: HubRequest & { needsTo?: boolean; toLabel?: string };
  inbound?: boolean;
  ai?: boolean;
  events?: boolean;
  /** Search words. */
  tags?: readonly string[];
  /** Made by the Console (Console > Integration catalogue > New provider). */
  custom?: boolean;
}

export function hubActions(p: Pick<HubProviderDef, 'key' | 'message' | 'api' | 'inbound' | 'ai' | 'events'>): HubAction[] {
  const out: HubAction[] = [];
  if (p.message) out.push('message');
  // Custom API builds its address from what the company typed, so it has no fixed api block.
  if (p.api || p.key === 'custom_api') out.push('call');
  if (p.events) out.push('events');
  if (p.inbound) out.push('inbound');
  if (p.ai) out.push('ai');
  return out;
}

// Builders (keep the catalogue readable) ------------------------------------------------------------------------------

const secret = (key: string, label: string, help?: string, placeholder?: string): HubField => ({ key, label, kind: 'secret', required: true, help, placeholder });
const text = (key: string, label: string, placeholder?: string, help?: string): HubField => ({ key, label, kind: 'text', required: true, placeholder, help });
const url = (key: string, label: string, placeholder?: string, help?: string): HubField => ({ key, label, kind: 'url', required: true, placeholder, help });

function steps(name: string, what: string, docsUrl?: string, where?: string): HubStep[] {
  return [
    { title: `Get your ${what} from ${name}`, body: where ?? `Sign in to ${name} as an administrator and create ${what.startsWith('a') ? '' : 'an '}${what} for SampCrew. Give it only the access SampCrew needs.`, ...(docsUrl ? { link: { label: `Open ${name} help`, href: docsUrl } } : {}) },
    { title: 'Paste it here', body: 'Your details are encrypted as soon as you save. Nobody can read them back afterwards, not even you or SAMPLEDGE: only the last characters are shown.' },
    { title: 'Test and switch on', body: 'Press Test connection. SampCrew makes one small, read-only request with your details and shows the answer. Then choose who in your company may use it.' },
  ];
}

interface ConnOpts {
  base: string;
  auth: { kind: 'bearer'; field?: HubField; prefix?: string } | { kind: 'header'; name: string; field?: HubField; prefix?: string } | { kind: 'basic'; user: HubField; pass: HubField } | { kind: 'basic_key'; field?: HubField; password?: string } | { kind: 'query'; param: string; field?: HubField } | { kind: 'none' };
  /** Path (or full address with {{field}}) of a read-only request that checks the credentials. */
  test?: string | HubRequest;
  extra?: HubField[];
  docs?: string;
  what?: string;
  where?: string;
  headers?: Record<string, string>;
  tags?: string[];
  tier?: 'basic' | 'advanced';
  message?: HubProviderDef['message'];
  inbound?: boolean;
}

/** A connector provider: credentials, an API base for relayed calls and (where possible) a real test request. */
function conn(key: string, name: string, category: HubCategory, description: string, o: ConnOpts): HubProviderDef {
  const fields: HubField[] = [...(o.extra ?? [])];
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  const query: Record<string, string> = {};
  const a = o.auth;
  if (a.kind === 'bearer') {
    const f = a.field ?? secret('token', 'Access token');
    fields.push(f);
    headers.Authorization = `${a.prefix ?? 'Bearer '}{{${f.key}}}`;
  } else if (a.kind === 'header') {
    const f = a.field ?? secret('apiKey', 'API key');
    fields.push(f);
    headers[a.name] = `${a.prefix ?? ''}{{${f.key}}}`;
  } else if (a.kind === 'basic') {
    fields.push(a.user, a.pass);
    headers.Authorization = `Basic {{base64:${a.user.key}:${a.pass.key}}}`;
  } else if (a.kind === 'basic_key') {
    const f = a.field ?? secret('apiKey', 'API key');
    fields.push(f);
    headers.Authorization = `Basic {{base64:${f.key}:=${a.password ?? ''}}}`;
  } else if (a.kind === 'query') {
    const f = a.field ?? secret('apiKey', 'API key');
    fields.push(f);
    query[a.param] = `{{${f.key}}}`;
  }
  const test: HubRequest | undefined = o.test === undefined ? undefined : typeof o.test === 'string' ? { method: 'GET', url: o.test.startsWith('http') || o.test.startsWith('{{') ? o.test : `${o.base}${o.test}` } : o.test;
  return {
    key, name, category, description, build: o.message || o.inbound ? 'native' : 'connector', tier: o.tier ?? 'advanced', fields,
    steps: steps(name, o.what ?? (a.kind === 'bearer' ? 'an access token' : a.kind === 'basic' ? 'a user name and password (or API token)' : 'an API key'), o.docs, o.where),
    docsUrl: o.docs, test, api: { base: o.base, headers, ...(Object.keys(query).length ? { query } : {}) }, message: o.message, inbound: o.inbound, tags: o.tags,
  };
}

/** A chat or automation tool that takes a JSON post on a webhook address the customer creates. */
function webhookTool(key: string, name: string, category: HubCategory, description: string, body: string, opts: { docs?: string; placeholder: string; where: string; tags?: string[]; tier?: 'basic' | 'advanced'; pattern?: string }): HubProviderDef {
  return {
    key, name, category, description, build: 'native', tier: opts.tier ?? 'advanced',
    fields: [secret('webhookUrl', 'Webhook address', `The address ${name} gave you. It is a secret: anyone with it can post.`, opts.placeholder)],
    steps: [
      { title: `Create a webhook in ${name}`, body: opts.where, ...(opts.docs ? { link: { label: `Open ${name} help`, href: opts.docs } } : {}) },
      { title: 'Paste the address here', body: 'It is encrypted when you save and never shown again in full.' },
      { title: 'Test and switch on', body: `Test connection posts one short message, so you can see it arrive in ${name}. Then choose who may send through it.` },
    ],
    docsUrl: opts.docs,
    test: { method: 'POST', url: '{{webhookUrl}}', body: body.replace('{{text}}', 'SampCrew connection test: if you can read this, the connection works.') },
    message: { method: 'POST', url: '{{webhookUrl}}', body },
    tags: opts.tags,
  };
}

/** Set up on a SampCrew page of its own. */
function page(key: string, name: string, category: HubCategory, description: string, manageHref: string, pageStatus: HubPageStatus | undefined, extra: Partial<HubProviderDef> = {}): HubProviderDef {
  return {
    key, name, category, description, build: 'page', tier: 'basic', fields: [], manageHref, pageStatus,
    steps: [
      { title: 'Open the setup page', body: `${name} has its own guided setup page in SampCrew.` },
      { title: 'Follow the steps there', body: 'Each step says exactly what to copy from where.' },
      { title: 'Test it', body: 'The page tests the connection before anyone depends on it. Its status then shows here.' },
    ],
    ...extra,
  };
}

const mail = (key: string, name: string, description: string, preset: string, tags: string[] = []) => page(key, name, 'email_calendar', description, `/mail-setup?tab=smtp&preset=${preset}`, 'mail', { tags: ['email', 'smtp', ...tags] });
const zohoDc: HubField = { key: 'dc', label: 'Zoho data centre', kind: 'select', required: true, default: 'in', options: [{ value: 'in', label: 'India (zoho.in)' }, { value: 'com', label: 'United States (zoho.com)' }, { value: 'eu', label: 'Europe (zoho.eu)' }, { value: 'com.au', label: 'Australia (zoho.com.au)' }, { value: 'jp', label: 'Japan (zoho.jp)' }, { value: 'sa', label: 'Saudi Arabia (zoho.sa)' }] };
const zohoToken = secret('token', 'OAuth access token', 'From the Zoho API console (Self Client): generate a token with the scopes this connection needs.');
const graphToken = secret('token', 'Microsoft Graph access token', 'An app registration token from Microsoft Entra ID with the Graph permissions this connection needs.');
const googleToken = secret('token', 'Google access token', 'A service account or OAuth access token with the scopes this connection needs.');
const site = (key: string, label: string, placeholder: string) => url(key, label, placeholder);
const msg = (body: string, needsTo = false, toLabel?: string, extra: Partial<HubRequest> = {}, path = ''): HubProviderDef['message'] => ({ method: 'POST', url: path, body, needsTo, toLabel, ...extra });

// The catalogue ------------------------------------------------------------------------------------------------------

export const HUB_PROVIDERS: readonly HubProviderDef[] = [
  // Communication & chat
  { ...webhookTool('slack', 'Slack', 'communication', 'Post to a Slack channel from Automation Studio workflows and from SampCrew.', '{"text":"{{text}}"}', { placeholder: 'https://hooks.slack.com/services/T…/B…/…', where: 'In Slack open Apps > Incoming Webhooks, add one to the channel you want and copy its address.', docs: 'https://api.slack.com/messaging/webhooks', tier: 'basic', tags: ['chat'] }) },
  webhookTool('microsoft_teams', 'Microsoft Teams', 'communication', 'Post messages to a Teams channel.', '{"text":"{{text}}"}', { placeholder: 'https://….webhook.office.com/…', where: 'In the Teams channel open … > Workflows (or Connectors) > "Post to a channel when a webhook request is received", and copy the address.', docs: 'https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook', tier: 'basic', tags: ['chat', 'microsoft'] }),
  webhookTool('google_chat', 'Google Chat', 'communication', 'Post messages to a Google Chat space.', '{"text":"{{text}}"}', { placeholder: 'https://chat.googleapis.com/v1/spaces/…/messages?key=…', where: 'In the Chat space open Apps & integrations > Webhooks > Add webhook, and copy its address.', docs: 'https://developers.google.com/workspace/chat/quickstart/webhooks', tier: 'basic', tags: ['chat', 'google'] }),
  webhookTool('discord', 'Discord', 'communication', 'Post messages to a Discord channel.', '{"content":"{{text}}"}', { placeholder: 'https://discord.com/api/webhooks/…', where: 'In the channel settings open Integrations > Webhooks > New webhook, and copy its address.', docs: 'https://support.discord.com/hc/articles/228383668' }),
  webhookTool('mattermost', 'Mattermost', 'communication', 'Post messages to a Mattermost channel.', '{"text":"{{text}}"}', { placeholder: 'https://chat.yourcompany.com/hooks/…', where: 'In Mattermost open Integrations > Incoming Webhooks > Add, choose the channel and copy the address.', docs: 'https://developers.mattermost.com/integrate/webhooks/incoming/' }),
  webhookTool('rocket_chat', 'Rocket.Chat', 'communication', 'Post messages to a Rocket.Chat channel.', '{"text":"{{text}}"}', { placeholder: 'https://chat.yourcompany.com/hooks/…', where: 'In Rocket.Chat open Administration > Integrations > New > Incoming, choose the channel and copy the webhook address.', docs: 'https://docs.rocket.chat/docs/integrations' }),
  {
    ...conn('telegram', 'Telegram', 'communication', 'Send messages to a Telegram group or channel through your own bot.', {
      base: 'https://api.telegram.org/bot{{botToken}}', auth: { kind: 'none' }, extra: [secret('botToken', 'Bot token', 'From @BotFather: /newbot, then copy the token.'), text('chatId', 'Chat id', '-1001234567890', 'Add the bot to the group, then use the group\'s id (it starts with -100 for channels and supergroups).')],
      test: 'https://api.telegram.org/bot{{botToken}}/getMe', docs: 'https://core.telegram.org/bots/tutorial', what: 'a bot token',
      message: msg('{"chat_id":"{{chatId}}","text":"{{text}}"}', false, undefined, {}, 'https://api.telegram.org/bot{{botToken}}/sendMessage'),
    }),
  },
  {
    ...conn('whatsapp_cloud', 'WhatsApp Business (Cloud API)', 'communication', 'Send WhatsApp messages from your business number (Meta\'s official Cloud API).', {
      base: 'https://graph.facebook.com/v21.0', auth: { kind: 'bearer', field: secret('token', 'Permanent access token', 'A System User token from Meta Business Settings with whatsapp_business_messaging.') },
      extra: [text('phoneNumberId', 'Phone number id', '1234567890', 'WhatsApp Manager > API Setup shows it.')], test: '/{{phoneNumberId}}', docs: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started', tags: ['sms', 'meta'],
      message: msg('{"messaging_product":"whatsapp","to":"{{to}}","type":"text","text":{"body":"{{text}}"}}', true, 'WhatsApp number with country code', {}, 'https://graph.facebook.com/v21.0/{{phoneNumberId}}/messages'),
    }),
  },
  {
    ...conn('twilio', 'Twilio SMS & WhatsApp', 'communication', 'Text messages (and WhatsApp through Twilio) worldwide.', {
      base: 'https://api.twilio.com/2010-04-01/Accounts/{{accountSid}}', auth: { kind: 'basic', user: text('accountSid', 'Account SID', 'AC…'), pass: secret('authToken', 'Auth token') },
      extra: [text('from', 'Send from', '+15005550006', 'A Twilio number or messaging service id.')], test: '.json', docs: 'https://www.twilio.com/docs/usage/api', tags: ['sms'],
      message: msg('To={{to}}&From={{from}}&Body={{text}}', true, 'Mobile number with country code', { contentType: 'form' }, 'https://api.twilio.com/2010-04-01/Accounts/{{accountSid}}/Messages.json'),
    }),
  },
  conn('vonage', 'Vonage SMS', 'communication', 'Text messages through Vonage (Nexmo).', { base: 'https://rest.nexmo.com', auth: { kind: 'none' }, extra: [text('apiKey', 'API key'), secret('apiSecret', 'API secret')], test: '/account/get-balance?api_key={{apiKey}}&api_secret={{apiSecret}}', docs: 'https://developer.vonage.com/en/messaging/sms/overview', tags: ['sms', 'nexmo'] }),
  conn('plivo', 'Plivo SMS', 'communication', 'Text messages and voice through Plivo.', { base: 'https://api.plivo.com/v1/Account/{{authId}}', auth: { kind: 'basic', user: text('authId', 'Auth ID'), pass: secret('authToken', 'Auth token') }, test: '/', docs: 'https://www.plivo.com/docs/', tags: ['sms'] }),
  conn('msg91', 'MSG91', 'communication', 'SMS, OTP and WhatsApp in India through MSG91.', { base: 'https://control.msg91.com/api/v5', auth: { kind: 'header', name: 'authkey', field: secret('authKey', 'Auth key') }, docs: 'https://docs.msg91.com/', tags: ['sms', 'otp', 'india'] }),
  conn('gupshup', 'Gupshup', 'communication', 'SMS and WhatsApp messaging in India and abroad.', { base: 'https://api.gupshup.io', auth: { kind: 'header', name: 'apikey' }, docs: 'https://docs.gupshup.io/', tags: ['sms', 'whatsapp'] }),
  conn('exotel', 'Exotel', 'communication', 'SMS, calls and virtual numbers in India.', { base: 'https://api.exotel.com/v1/Accounts/{{accountSid}}', auth: { kind: 'basic', user: text('apiKeyUser', 'API key'), pass: secret('apiToken', 'API token') }, extra: [text('accountSid', 'Account SID')], test: '.json', docs: 'https://developer.exotel.com/api', tags: ['sms', 'calls'] }),
  conn('kaleyra', 'Kaleyra', 'communication', 'SMS, WhatsApp and voice messaging.', { base: 'https://api.kaleyra.io/v1/{{sid}}', auth: { kind: 'header', name: 'api-key' }, extra: [text('sid', 'Account SID')], docs: 'https://developers.kaleyra.io/', tags: ['sms'] }),
  conn('textlocal', 'Textlocal', 'communication', 'Bulk SMS in India and the UK.', { base: 'https://api.textlocal.in', auth: { kind: 'query', param: 'apikey' }, test: '/balance/?apikey={{apiKey}}', docs: 'https://api.textlocal.in/docs/', tags: ['sms'] }),
  conn('sinch', 'Sinch', 'communication', 'SMS and conversation APIs worldwide.', { base: 'https://sms.api.sinch.com/xms/v1/{{servicePlanId}}', auth: { kind: 'bearer', field: secret('token', 'API token') }, extra: [text('servicePlanId', 'Service plan id')], test: '/batches?page_size=1', docs: 'https://developers.sinch.com/docs/sms/', tags: ['sms'] }),
  conn('webex', 'Webex', 'communication', 'Webex messaging and meetings.', { base: 'https://webexapis.com/v1', auth: { kind: 'bearer', field: secret('token', 'Bot or integration access token') }, test: '/people/me', docs: 'https://developer.webex.com/docs/getting-started', tags: ['chat', 'meetings', 'cisco'] }),

  // Email & calendar (company email has its own page; these open it with the provider's server filled in)
  mail('smtp', 'Company email (SMTP)', 'Send every SampCrew email from your own address through any email server.', 'smtp'),
  mail('microsoft_365', 'Microsoft 365', 'Send SampCrew email from your Microsoft 365 mailbox (smtp.office365.com).', 'office365', ['microsoft', 'exchange']),
  mail('outlook', 'Microsoft Outlook', 'Send SampCrew email from an Outlook.com or Exchange Online address.', 'outlook', ['microsoft']),
  mail('gmail', 'Gmail', 'Send SampCrew email from a Gmail address with an app password.', 'gmail', ['google']),
  mail('google_workspace', 'Google Workspace', 'Send SampCrew email from your Google Workspace domain (SMTP relay).', 'google_workspace', ['google', 'gsuite']),
  mail('zoho_mail', 'Zoho Mail', 'Send SampCrew email from your Zoho Mail address.', 'zoho', ['zoho']),
  mail('amazon_ses', 'Amazon SES', 'Send SampCrew email through Amazon Simple Email Service.', 'ses', ['aws']),
  mail('sendgrid', 'SendGrid', 'Send SampCrew email through Twilio SendGrid.', 'sendgrid'),
  mail('mailgun', 'Mailgun', 'Send SampCrew email through Mailgun.', 'mailgun'),
  mail('postmark', 'Postmark', 'Send SampCrew email through Postmark.', 'postmark'),
  mail('brevo', 'Brevo (Sendinblue)', 'Send SampCrew email through Brevo.', 'brevo'),
  conn('google_calendar', 'Google Calendar', 'email_calendar', 'Read and book calendars for interviews and meetings.', { base: 'https://www.googleapis.com/calendar/v3', auth: { kind: 'bearer', field: googleToken }, test: '/users/me/calendarList?maxResults=1', docs: 'https://developers.google.com/calendar/api/guides/overview', tags: ['google'] }),
  conn('microsoft_graph', 'Microsoft 365 calendar & Graph', 'email_calendar', 'Outlook calendars, users and mail through Microsoft Graph.', { base: 'https://graph.microsoft.com/v1.0', auth: { kind: 'bearer', field: graphToken }, test: '/organization', docs: 'https://learn.microsoft.com/graph/overview', tags: ['microsoft', 'outlook', 'calendar'] }),
  conn('calendly', 'Calendly', 'email_calendar', 'Interview and meeting booking links.', { base: 'https://api.calendly.com', auth: { kind: 'bearer', field: secret('token', 'Personal access token') }, test: '/users/me', docs: 'https://developer.calendly.com/', tags: ['booking'] }),

  // Video meetings
  conn('zoom', 'Zoom', 'video', 'Create Zoom meetings for interviews and reviews.', { base: 'https://api.zoom.us/v2', auth: { kind: 'bearer', field: secret('token', 'Server-to-Server OAuth access token') }, test: '/users/me', docs: 'https://developers.zoom.us/docs/internal-apps/s2s-oauth/' }),
  conn('google_meet', 'Google Meet', 'video', 'Meet links through Google Calendar events.', { base: 'https://meet.googleapis.com/v2', auth: { kind: 'bearer', field: googleToken }, docs: 'https://developers.google.com/meet/api/guides/overview', tags: ['google'] }),
  conn('teams_meetings', 'Microsoft Teams meetings', 'video', 'Online meetings through Microsoft Graph.', { base: 'https://graph.microsoft.com/v1.0', auth: { kind: 'bearer', field: graphToken }, test: '/organization', docs: 'https://learn.microsoft.com/graph/api/application-post-onlinemeetings', tags: ['microsoft'] }),

  // CRM & sales
  conn('salesforce', 'Salesforce', 'crm', 'Accounts, contacts and opportunities in Salesforce.', { base: '{{instanceUrl}}/services/data/v62.0', auth: { kind: 'bearer', field: secret('token', 'Access token') }, extra: [site('instanceUrl', 'Instance address', 'https://yourcompany.my.salesforce.com')], test: '{{instanceUrl}}/services/data/', docs: 'https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/' }),
  conn('hubspot', 'HubSpot', 'crm', 'Contacts, companies and deals in HubSpot.', { base: 'https://api.hubapi.com', auth: { kind: 'bearer', field: secret('token', 'Private app access token', 'Settings > Integrations > Private apps > Create.') }, test: '/crm/v3/objects/contacts?limit=1', docs: 'https://developers.hubspot.com/docs/api/private-apps', tier: 'basic' }),
  conn('zoho_crm', 'Zoho CRM', 'crm', 'Leads, contacts and deals in Zoho CRM.', { base: 'https://www.zohoapis.{{dc}}/crm/v6', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], test: '/users?type=CurrentUser', docs: 'https://www.zoho.com/crm/developer/docs/api/v6/', tags: ['zoho'] }),
  conn('pipedrive', 'Pipedrive', 'crm', 'Deals and people in Pipedrive.', { base: 'https://api.pipedrive.com/v1', auth: { kind: 'query', param: 'api_token', field: secret('apiToken', 'API token', 'Personal preferences > API.') }, test: '/users/me?api_token={{apiToken}}', docs: 'https://developers.pipedrive.com/docs/api/v1' }),
  conn('freshsales', 'Freshsales', 'crm', 'Contacts and deals in Freshworks CRM.', { base: 'https://{{domain}}.myfreshworks.com/crm/sales/api', auth: { kind: 'header', name: 'Authorization', prefix: 'Token token=' }, extra: [text('domain', 'Account name', 'yourcompany', 'The part before .myfreshworks.com.')], test: '/selector/owners', docs: 'https://developers.freshworks.com/crm/api/' }),
  conn('dynamics_365', 'Microsoft Dynamics 365', 'crm', 'Dynamics 365 Sales and Customer Service.', { base: '{{orgUrl}}/api/data/v9.2', auth: { kind: 'bearer', field: secret('token', 'Access token') }, extra: [site('orgUrl', 'Organisation address', 'https://yourcompany.crm8.dynamics.com')], test: '/WhoAmI', docs: 'https://learn.microsoft.com/power-apps/developer/data-platform/webapi/overview', tags: ['microsoft'] }),
  conn('leadsquared', 'LeadSquared', 'crm', 'Leads and activities in LeadSquared.', { base: '{{host}}/v2', auth: { kind: 'none' }, extra: [site('host', 'API host', 'https://api-in21.leadsquared.com'), text('accessKey', 'Access key'), secret('secretKey', 'Secret key')], test: '{{host}}/v2/Authentication.svc/UserByAccessKey.Get?accessKey={{accessKey}}&secretKey={{secretKey}}', docs: 'https://apidocs.leadsquared.com/' }),
  conn('close', 'Close', 'crm', 'Leads and calls in Close.', { base: 'https://api.close.com/api/v1', auth: { kind: 'basic_key' }, test: '/me/', docs: 'https://developer.close.com/' }),
  conn('zendesk_sell', 'Zendesk Sell', 'crm', 'Deals and contacts in Zendesk Sell.', { base: 'https://api.getbase.com/v2', auth: { kind: 'bearer' }, test: '/users/self', docs: 'https://developer.zendesk.com/api-reference/sales-crm/introduction/' }),
  conn('copper', 'Copper', 'crm', 'Google Workspace CRM.', { base: 'https://api.copper.com/developer_api/v1', auth: { kind: 'header', name: 'X-PW-AccessToken' }, extra: [{ key: 'email', label: 'User email', kind: 'email', required: true }], headers: { 'X-PW-UserEmail': '{{email}}', 'X-PW-Application': 'developer_api' }, test: '/account', docs: 'https://developer.copper.com/' }),
  conn('bitrix24', 'Bitrix24', 'crm', 'CRM, tasks and chat in Bitrix24.', { base: '{{webhookBase}}', auth: { kind: 'none' }, extra: [secret('webhookBase', 'Inbound webhook address', 'Bitrix24 > Developer resources > Inbound webhook.', 'https://yourcompany.bitrix24.com/rest/1/xxxx')], test: '{{webhookBase}}/profile.json', docs: 'https://apidocs.bitrix24.com/' }),

  // HR & workforce
  conn('bamboohr', 'BambooHR', 'hr', 'Employees and time off in BambooHR.', { base: 'https://api.bamboohr.com/api/gateway.php/{{subdomain}}/v1', auth: { kind: 'basic_key', password: 'x' }, extra: [text('subdomain', 'Company domain', 'yourcompany')], test: '/meta/fields', headers: { Accept: 'application/json' }, docs: 'https://documentation.bamboohr.com/docs' }),
  conn('workday', 'Workday', 'hr', 'Workers and organisations in Workday (REST).', { base: '{{tenantUrl}}', auth: { kind: 'bearer' }, extra: [site('tenantUrl', 'Workday REST address', 'https://wd2-impl-services1.workday.com/ccx/api/v1/yourtenant')], docs: 'https://community.workday.com/' }),
  conn('successfactors', 'SAP SuccessFactors', 'hr', 'Employee Central through OData.', { base: '{{apiUrl}}/odata/v2', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API server', 'https://api4.successfactors.com')], test: '/User?$top=1&$format=json', docs: 'https://help.sap.com/docs/SAP_SUCCESSFACTORS_PLATFORM', tags: ['sap'] }),
  conn('darwinbox', 'Darwinbox', 'hr', 'Employee data from Darwinbox.', { base: '{{apiUrl}}', auth: { kind: 'basic', user: text('username', 'API user'), pass: secret('password', 'API password') }, extra: [site('apiUrl', 'API address', 'https://yourcompany.darwinbox.in')], docs: 'https://darwinbox.com/' }),
  conn('keka', 'Keka', 'hr', 'Employees, leave and attendance from Keka.', { base: 'https://{{company}}.keka.com/api/v1', auth: { kind: 'bearer' }, extra: [text('company', 'Company name', 'yourcompany', 'The part before .keka.com.')], test: '/hris/employees?pageSize=1', docs: 'https://developers.keka.com/' }),
  conn('greythr', 'greytHR', 'hr', 'Employees and payroll data from greytHR.', { base: 'https://api.greythr.com', auth: { kind: 'bearer' }, extra: [text('domain', 'greytHR domain', 'yourcompany.greythr.com')], headers: { 'x-greythr-domain': '{{domain}}' }, docs: 'https://api.greythr.com/' }),
  conn('zoho_people', 'Zoho People', 'hr', 'Employees, leave and attendance in Zoho People.', { base: 'https://people.zoho.{{dc}}/people/api', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], test: '/forms', docs: 'https://www.zoho.com/people/api/overview.html', tags: ['zoho'] }),
  conn('personio', 'Personio', 'hr', 'Employees and absences in Personio.', { base: 'https://api.personio.de/v1', auth: { kind: 'bearer' }, docs: 'https://developer.personio.de/' }),
  conn('hibob', 'HiBob', 'hr', 'People data in HiBob.', { base: 'https://api.hibob.com/v1', auth: { kind: 'basic', user: text('serviceUserId', 'Service user id'), pass: secret('token', 'Service user token') }, test: '/company/named-lists', docs: 'https://apidocs.hibob.com/' }),
  conn('deel', 'Deel', 'hr', 'Contractors and global employees in Deel.', { base: 'https://api.letsdeel.com/rest/v2', auth: { kind: 'bearer' }, test: '/people?limit=1', docs: 'https://developer.deel.com/' }),
  conn('rippling', 'Rippling', 'hr', 'Employees and devices in Rippling.', { base: 'https://api.rippling.com/platform/api', auth: { kind: 'bearer' }, test: '/me', docs: 'https://developer.rippling.com/' }),
  conn('oracle_hcm', 'Oracle HCM Cloud', 'hr', 'Workers in Oracle Fusion HCM.', { base: '{{host}}/hcmRestApi/resources/11.13.18.05', auth: { kind: 'basic', user: text('username', 'User name'), pass: secret('password', 'Password') }, extra: [site('host', 'Oracle Cloud address', 'https://yourcompany.fa.ocs.oraclecloud.com')], test: '/workers?limit=1', docs: 'https://docs.oracle.com/en/cloud/saas/human-resources/' }),

  // Attendance machines (SampCrew's own device API)
  ...(['ZKTeco', 'eSSL', 'Hikvision', 'Matrix COSEC', 'Realtime', 'Suprema'] as const).map((v) =>
    page(`device_${v.toLowerCase().replace(/[^a-z]/g, '')}`, `${v} attendance machines`, 'attendance', `Punches from ${v} fingerprint, face and card machines straight into attendance.`, '/settings/devices', 'devices', { tags: ['biometric', 'punch'] })),

  // Recruitment & job portals
  page('careers_website', 'Careers website & enquiries', 'recruitment', 'Applications, CVs and enquiries from your own website straight into Career Enquiry.', '/settings/career-integration', 'career', { tags: ['website', 'careers', 'applications'] }),
  conn('linkedin_jobs', 'LinkedIn Jobs', 'recruitment', 'Post jobs and receive applicants (LinkedIn Talent partner programme).', { base: 'https://api.linkedin.com/rest', auth: { kind: 'bearer' }, headers: { 'LinkedIn-Version': '202410' }, docs: 'https://learn.microsoft.com/linkedin/talent/', tags: ['job board'] }),
  conn('naukri', 'Naukri', 'recruitment', 'Job postings and applications (Naukri RMS partner API).', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.naukri.com')], docs: 'https://recruit.naukri.com/', tags: ['job board', 'india'] }),
  conn('indeed', 'Indeed', 'recruitment', 'Job postings and Indeed Apply.', { base: 'https://apis.indeed.com', auth: { kind: 'bearer' }, docs: 'https://docs.indeed.com/', tags: ['job board'] }),
  conn('foundit', 'foundit (Monster)', 'recruitment', 'Job postings and applications on foundit.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.foundit.in')], docs: 'https://www.foundit.in/', tags: ['job board', 'monster'] }),
  conn('glassdoor', 'Glassdoor', 'recruitment', 'Employer branding and job listings.', { base: 'https://api.glassdoor.com', auth: { kind: 'header', name: 'Authorization' }, docs: 'https://www.glassdoor.com/employers/', tags: ['job board'] }),
  conn('shine', 'Shine.com', 'recruitment', 'Job postings and applications on Shine.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.shine.com')], tags: ['job board', 'india'] }),
  conn('apna', 'apna', 'recruitment', 'Frontline and blue-collar hiring on apna.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.apna.co')], tags: ['job board', 'india'] }),
  conn('internshala', 'Internshala', 'recruitment', 'Interns and fresher hiring on Internshala.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://internshala.com')], tags: ['job board', 'interns'] }),
  conn('greenhouse', 'Greenhouse', 'recruitment', 'Candidates and jobs in Greenhouse (Harvest API).', { base: 'https://harvest.greenhouse.io/v1', auth: { kind: 'basic_key' }, test: '/users?per_page=1', docs: 'https://developers.greenhouse.io/harvest.html', tags: ['ats'] }),
  conn('lever', 'Lever', 'recruitment', 'Opportunities and postings in Lever.', { base: 'https://api.lever.co/v1', auth: { kind: 'basic_key' }, test: '/users?limit=1', docs: 'https://hire.lever.co/developer/documentation', tags: ['ats'] }),
  conn('workable', 'Workable', 'recruitment', 'Jobs and candidates in Workable.', { base: 'https://{{subdomain}}.workable.com/spi/v3', auth: { kind: 'bearer' }, extra: [text('subdomain', 'Account subdomain', 'yourcompany')], test: '/members?limit=1', docs: 'https://workable.readme.io/', tags: ['ats'] }),
  conn('smartrecruiters', 'SmartRecruiters', 'recruitment', 'Jobs and candidates in SmartRecruiters.', { base: 'https://api.smartrecruiters.com', auth: { kind: 'header', name: 'X-SmartToken' }, test: '/jobs?limit=1', docs: 'https://developers.smartrecruiters.com/', tags: ['ats'] }),
  conn('recruitee', 'Recruitee', 'recruitment', 'Offers and candidates in Recruitee.', { base: 'https://api.recruitee.com/c/{{companyId}}', auth: { kind: 'bearer' }, extra: [text('companyId', 'Company id')], test: '/offers', docs: 'https://docs.recruitee.com/', tags: ['ats'] }),

  // Background & identity checks
  conn('authbridge', 'AuthBridge', 'verification', 'Employee background verification in India.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.authbridge.com')], docs: 'https://authbridge.com/', tags: ['bgv'] }),
  conn('idfy', 'IDfy', 'verification', 'KYC, document and background checks.', { base: 'https://eve.idfy.com/v3', auth: { kind: 'header', name: 'api-key' }, extra: [text('accountId', 'Account id')], headers: { 'account-id': '{{accountId}}' }, docs: 'https://api-docs.idfy.com/', tags: ['bgv', 'kyc'] }),
  conn('signzy', 'Signzy', 'verification', 'Digital KYC and identity verification.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.signzy.app')], docs: 'https://docs.signzy.com/', tags: ['kyc'] }),
  conn('hyperverge', 'HyperVerge', 'verification', 'Face match and ID document checks.', { base: 'https://ind-docs.hyperverge.co/v2.0', auth: { kind: 'none' }, extra: [text('appId', 'App id'), secret('appKey', 'App key')], headers: { appId: '{{appId}}', appKey: '{{appKey}}' }, docs: 'https://documentation.hyperverge.co/', tags: ['kyc'] }),
  conn('digilocker', 'DigiLocker', 'verification', 'Verified Aadhaar, PAN and education documents (partner API).', { base: 'https://api.digitallocker.gov.in/public/oauth2', auth: { kind: 'bearer' }, docs: 'https://partners.digitallocker.gov.in/', tags: ['india', 'aadhaar'] }),
  conn('springverify', 'SpringVerify', 'verification', 'Employee background verification.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.springverify.com')], docs: 'https://springverify.com/', tags: ['bgv'] }),
  conn('onfido', 'Onfido', 'verification', 'Identity document and biometric checks.', { base: 'https://api.eu.onfido.com/v3.6', auth: { kind: 'header', name: 'Authorization', prefix: 'Token token=' }, test: '/applicants?per_page=1', docs: 'https://documentation.onfido.com/', tags: ['kyc'] }),
  conn('checkr', 'Checkr', 'verification', 'Background checks in the US.', { base: 'https://api.checkr.com/v1', auth: { kind: 'basic_key' }, test: '/account', docs: 'https://docs.checkr.com/', tags: ['bgv'] }),
  conn('sterling', 'Sterling', 'verification', 'Background and identity screening worldwide.', { base: '{{apiUrl}}', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API address', 'https://api.us.sterlingcheck.app/v2')], docs: 'https://www.sterlingcheck.com/', tags: ['bgv'] }),

  // Payroll & benefits
  conn('razorpayx_payroll', 'RazorpayX Payroll', 'payroll', 'Payroll and compliance through RazorpayX.', { base: 'https://api.razorpay.com/v1', auth: { kind: 'basic', user: text('keyId', 'Key id', 'rzp_live_…'), pass: secret('keySecret', 'Key secret') }, docs: 'https://razorpay.com/docs/x/', tags: ['india'] }),
  conn('adp', 'ADP', 'payroll', 'Workers and pay data in ADP.', { base: 'https://api.adp.com', auth: { kind: 'bearer' }, docs: 'https://developers.adp.com/' }),
  conn('gusto', 'Gusto', 'payroll', 'US payroll and benefits in Gusto.', { base: 'https://api.gusto.com/v1', auth: { kind: 'bearer' }, test: '/me', docs: 'https://docs.gusto.com/' }),
  conn('paybooks', 'Paybooks', 'payroll', 'Indian payroll in Paybooks.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://api.paybooks.in')], tags: ['india'] }),
  conn('plum', 'Plum', 'payroll', 'Group health insurance for employees.', { base: '{{apiUrl}}', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API address', 'https://api.plumhq.com')], tags: ['insurance', 'benefits'] }),

  // Finance & accounting
  conn('tally', 'Tally (TallyPrime)', 'finance', 'Post payroll and expense entries to TallyPrime over its XML port (on your network).', { base: '{{tallyUrl}}', auth: { kind: 'none' }, extra: [url('tallyUrl', 'Tally server address', 'http://tally.yourcompany.local:9000', 'TallyPrime > F1 Help > Settings > Connectivity: act as server, port 9000.')], test: { method: 'POST', url: '{{tallyUrl}}', body: '<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC><REPORTNAME>List of Companies</REPORTNAME></REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>' }, docs: 'https://help.tallysolutions.com/integrate-with-tallyprime/', what: 'the server address', where: 'In TallyPrime switch on "TallyPrime acts as Server" with a port (9000 by default). SampCrew must be able to reach that address.', tags: ['accounting', 'india'] }),
  conn('quickbooks', 'QuickBooks Online', 'finance', 'Journals, vendors and expenses in QuickBooks.', { base: 'https://quickbooks.api.intuit.com/v3/company/{{realmId}}', auth: { kind: 'bearer' }, extra: [text('realmId', 'Company (realm) id')], test: '/companyinfo/{{realmId}}', headers: { Accept: 'application/json' }, docs: 'https://developer.intuit.com/app/developer/qbo/docs/get-started', tags: ['accounting', 'intuit'] }),
  conn('xero', 'Xero', 'finance', 'Journals, contacts and invoices in Xero.', { base: 'https://api.xero.com/api.xro/2.0', auth: { kind: 'bearer' }, extra: [text('tenantId', 'Xero tenant id')], headers: { 'xero-tenant-id': '{{tenantId}}' }, test: 'https://api.xero.com/connections', docs: 'https://developer.xero.com/documentation/', tags: ['accounting'] }),
  conn('zoho_books', 'Zoho Books', 'finance', 'Journals, expenses and invoices in Zoho Books.', { base: 'https://www.zohoapis.{{dc}}/books/v3', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], test: '/organizations', docs: 'https://www.zoho.com/books/api/v3/', tags: ['accounting', 'zoho'] }),
  conn('freshbooks', 'FreshBooks', 'finance', 'Invoices and expenses in FreshBooks.', { base: 'https://api.freshbooks.com', auth: { kind: 'bearer' }, test: '/auth/api/v1/users/me', docs: 'https://www.freshbooks.com/api/start', tags: ['accounting'] }),
  conn('sage', 'Sage Accounting', 'finance', 'Ledgers and contacts in Sage.', { base: 'https://api.accounting.sage.com/v3.1', auth: { kind: 'bearer' }, test: '/user', docs: 'https://developer.sage.com/accounting/', tags: ['accounting'] }),
  conn('netsuite', 'Oracle NetSuite', 'finance', 'Records through the NetSuite REST API.', { base: 'https://{{accountId}}.suitetalk.api.netsuite.com/services/rest/record/v1', auth: { kind: 'bearer' }, extra: [text('accountId', 'Account id', '1234567')], docs: 'https://docs.oracle.com/en/cloud/saas/netsuite/', tags: ['accounting', 'erp'] }),
  conn('sap_business_one', 'SAP Business One', 'finance', 'Records through the Service Layer.', { base: '{{serviceLayer}}/b1s/v1', auth: { kind: 'basic', user: text('username', 'User name'), pass: secret('password', 'Password') }, extra: [url('serviceLayer', 'Service Layer address', 'https://sap.yourcompany.com:50000')], docs: 'https://help.sap.com/docs/SAP_BUSINESS_ONE', tags: ['erp', 'sap'] }),
  conn('busy', 'BUSY Accounting', 'finance', 'Indian accounting through BUSY\'s API.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [url('apiUrl', 'BUSY API address', 'http://busy.yourcompany.local:981')], tags: ['accounting', 'india'] }),
  conn('expensify', 'Expensify', 'finance', 'Expense reports from Expensify.', { base: 'https://integrations.expensify.com/Integration-Server/ExpensifyIntegrations', auth: { kind: 'none' }, extra: [text('partnerUserID', 'Partner user id'), secret('partnerUserSecret', 'Partner user secret')], docs: 'https://integrations.expensify.com/Integration-Server/doc/', tags: ['expenses'] }),

  // Payments & e-commerce
  conn('razorpay', 'Razorpay', 'payments', 'Your company\'s own Razorpay account: payment links, payouts and refunds.', { base: 'https://api.razorpay.com/v1', auth: { kind: 'basic', user: text('keyId', 'Key id', 'rzp_live_…'), pass: secret('keySecret', 'Key secret') }, test: '/payments?count=1', docs: 'https://razorpay.com/docs/api/', tags: ['india', 'upi'] }),
  conn('stripe', 'Stripe', 'payments', 'Your company\'s own Stripe account: payments, customers and payouts.', { base: 'https://api.stripe.com/v1', auth: { kind: 'bearer', field: secret('token', 'Secret or restricted key', 'Developers > API keys. A restricted read key is enough to test.') }, test: '/balance', docs: 'https://docs.stripe.com/keys' }),
  conn('paypal', 'PayPal', 'payments', 'Payments and payouts through PayPal.', { base: 'https://api-m.paypal.com', auth: { kind: 'basic', user: text('clientId', 'Client id'), pass: secret('clientSecret', 'Secret') }, test: { method: 'POST', url: 'https://api-m.paypal.com/v1/oauth2/token', body: 'grant_type=client_credentials', contentType: 'form' }, docs: 'https://developer.paypal.com/api/rest/' }),
  conn('payu', 'PayU', 'payments', 'Payments through PayU India.', { base: 'https://info.payu.in/merchant', auth: { kind: 'none' }, extra: [text('merchantKey', 'Merchant key'), secret('salt', 'Salt')], docs: 'https://docs.payu.in/', tags: ['india'] }),
  conn('cashfree', 'Cashfree Payments', 'payments', 'Payments and payouts through Cashfree.', { base: 'https://api.cashfree.com/pg', auth: { kind: 'none' }, extra: [text('clientId', 'App id'), secret('clientSecret', 'Secret key')], headers: { 'x-client-id': '{{clientId}}', 'x-client-secret': '{{clientSecret}}', 'x-api-version': '2023-08-01' }, docs: 'https://docs.cashfree.com/', tags: ['india'] }),
  conn('phonepe', 'PhonePe Payment Gateway', 'payments', 'UPI and card payments through PhonePe.', { base: 'https://api.phonepe.com/apis/hermes', auth: { kind: 'none' }, extra: [text('merchantId', 'Merchant id'), secret('saltKey', 'Salt key')], docs: 'https://developer.phonepe.com/', tags: ['india', 'upi'] }),
  conn('paytm', 'Paytm Payment Gateway', 'payments', 'Payments through Paytm.', { base: 'https://securegw.paytm.in', auth: { kind: 'none' }, extra: [text('mid', 'Merchant id'), secret('merchantKey', 'Merchant key')], docs: 'https://developer.paytm.com/', tags: ['india', 'upi'] }),
  conn('ccavenue', 'CCAvenue', 'payments', 'Payments through CCAvenue.', { base: 'https://api.ccavenue.com', auth: { kind: 'none' }, extra: [text('merchantId', 'Merchant id'), text('accessCode', 'Access code'), secret('workingKey', 'Working key')], docs: 'https://www.ccavenue.com/', tags: ['india'] }),
  conn('instamojo', 'Instamojo', 'payments', 'Payment links through Instamojo.', { base: 'https://api.instamojo.com/v2', auth: { kind: 'bearer' }, docs: 'https://docs.instamojo.com/', tags: ['india'] }),
  conn('square', 'Square', 'payments', 'Payments and locations in Square.', { base: 'https://connect.squareup.com/v2', auth: { kind: 'bearer' }, test: '/locations', docs: 'https://developer.squareup.com/' }),
  conn('adyen', 'Adyen', 'payments', 'Payments through Adyen.', { base: 'https://management-live.adyen.com/v3', auth: { kind: 'header', name: 'X-API-Key' }, test: '/me', docs: 'https://docs.adyen.com/' }),
  conn('shopify', 'Shopify', 'payments', 'Your Shopify store: orders, products and customers.', { base: 'https://{{shop}}.myshopify.com/admin/api/2024-10', auth: { kind: 'header', name: 'X-Shopify-Access-Token', field: secret('token', 'Admin API access token') }, extra: [text('shop', 'Store name', 'yourstore', 'The part before .myshopify.com.')], test: '/shop.json', docs: 'https://shopify.dev/docs/api/admin-rest', tags: ['ecommerce'] }),
  conn('woocommerce', 'WooCommerce', 'payments', 'Your WooCommerce store.', { base: '{{storeUrl}}/wp-json/wc/v3', auth: { kind: 'basic', user: text('consumerKey', 'Consumer key', 'ck_…'), pass: secret('consumerSecret', 'Consumer secret') }, extra: [site('storeUrl', 'Store address', 'https://shop.yourcompany.com')], test: '/system_status', docs: 'https://woocommerce.github.io/woocommerce-rest-api-docs/', tags: ['ecommerce', 'wordpress'] }),

  // Banking
  conn('razorpayx', 'RazorpayX banking', 'banking', 'Business banking and salary payouts through RazorpayX.', { base: 'https://api.razorpay.com/v1', auth: { kind: 'basic', user: text('keyId', 'Key id'), pass: secret('keySecret', 'Key secret') }, test: '/payouts?count=1&account_number={{accountNumber}}', extra: [text('accountNumber', 'RazorpayX account number')], docs: 'https://razorpay.com/docs/x/', tags: ['payouts', 'india'] }),
  conn('icici_corporate', 'ICICI Bank corporate API', 'banking', 'Salary payouts and statements (ICICI CIB).', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'apikey' }, extra: [site('apiUrl', 'API address', 'https://apibankingone.icicibank.com')], docs: 'https://developer.icicibank.com/', tags: ['india', 'payouts'] }),
  conn('hdfc_corporate', 'HDFC Bank corporate API', 'banking', 'Payments and statements through HDFC APIs.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'apikey' }, extra: [site('apiUrl', 'API address', 'https://api.hdfcbank.com')], docs: 'https://developer.hdfcbank.com/', tags: ['india'] }),
  conn('axis_corporate', 'Axis Bank corporate API', 'banking', 'Payments and statements through Axis APIs.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'X-IBM-Client-Secret' }, extra: [site('apiUrl', 'API address', 'https://apiportal.axisbank.com')], tags: ['india'] }),
  conn('cashfree_payouts', 'Cashfree Payouts', 'banking', 'Bulk salary and reimbursement payouts.', { base: 'https://payout-api.cashfree.com', auth: { kind: 'none' }, extra: [text('clientId', 'Client id'), secret('clientSecret', 'Client secret')], headers: { 'X-Client-Id': '{{clientId}}', 'X-Client-Secret': '{{clientSecret}}' }, docs: 'https://docs.cashfree.com/docs/payouts', tags: ['india', 'payouts'] }),
  conn('plaid', 'Plaid', 'banking', 'Bank account verification and transactions (US, Canada, Europe).', { base: 'https://production.plaid.com', auth: { kind: 'none' }, extra: [text('clientId', 'Client id'), secret('secret', 'Secret')], docs: 'https://plaid.com/docs/' }),
  conn('setu', 'Setu', 'banking', 'Account aggregator, UPI and bank verification in India.', { base: 'https://prod.setu.co/api', auth: { kind: 'none' }, extra: [text('clientId', 'Client id'), secret('clientSecret', 'Client secret')], headers: { 'x-client-id': '{{clientId}}', 'x-client-secret': '{{clientSecret}}' }, docs: 'https://docs.setu.co/', tags: ['india'] }),

  // Cloud storage & documents
  conn('google_drive', 'Google Drive', 'storage', 'Files and folders in Google Drive.', { base: 'https://www.googleapis.com/drive/v3', auth: { kind: 'bearer', field: googleToken }, test: '/about?fields=user', docs: 'https://developers.google.com/drive/api/guides/about-sdk', tags: ['google'] }),
  conn('onedrive', 'OneDrive', 'storage', 'Files in OneDrive for Business.', { base: 'https://graph.microsoft.com/v1.0', auth: { kind: 'bearer', field: graphToken }, test: '/organization', docs: 'https://learn.microsoft.com/onedrive/developer/', tags: ['microsoft'] }),
  conn('sharepoint', 'SharePoint', 'storage', 'Document libraries in SharePoint Online.', { base: 'https://graph.microsoft.com/v1.0', auth: { kind: 'bearer', field: graphToken }, test: '/sites/root', docs: 'https://learn.microsoft.com/graph/api/resources/sharepoint', tags: ['microsoft'] }),
  conn('dropbox', 'Dropbox', 'storage', 'Files in Dropbox Business.', { base: 'https://api.dropboxapi.com/2', auth: { kind: 'bearer' }, test: { method: 'POST', url: 'https://api.dropboxapi.com/2/users/get_current_account', body: 'null' }, docs: 'https://www.dropbox.com/developers/documentation' }),
  conn('box', 'Box', 'storage', 'Files in Box.', { base: 'https://api.box.com/2.0', auth: { kind: 'bearer' }, test: '/users/me', docs: 'https://developer.box.com/' }),
  conn('amazon_s3', 'Amazon S3', 'storage', 'Buckets in Amazon S3 or any S3-compatible storage (R2, Wasabi, B2, MinIO).', { base: '{{endpoint}}', auth: { kind: 'none' }, extra: [url('endpoint', 'Bucket address', 'https://your-bucket.s3.ap-south-1.amazonaws.com'), text('accessKeyId', 'Access key id'), secret('secretAccessKey', 'Secret access key'), text('region', 'Region', 'ap-south-1')], docs: 'https://docs.aws.amazon.com/AmazonS3/latest/API/', tags: ['aws', 'r2', 'wasabi', 'minio'] }),
  conn('azure_blob', 'Azure Blob Storage', 'storage', 'Containers in Azure Storage.', { base: 'https://{{account}}.blob.core.windows.net', auth: { kind: 'none' }, extra: [text('account', 'Storage account'), secret('sasToken', 'SAS token', 'A shared access signature starting with sv=…')], test: 'https://{{account}}.blob.core.windows.net/?comp=list&{{raw:sasToken}}', docs: 'https://learn.microsoft.com/azure/storage/blobs/', tags: ['microsoft'] }),
  conn('google_cloud_storage', 'Google Cloud Storage', 'storage', 'Buckets in Google Cloud Storage.', { base: 'https://storage.googleapis.com/storage/v1', auth: { kind: 'bearer', field: googleToken }, extra: [text('bucket', 'Bucket name')], test: '/b/{{bucket}}', docs: 'https://cloud.google.com/storage/docs/json_api', tags: ['google', 'gcs'] }),
  conn('nextcloud', 'Nextcloud', 'storage', 'Files in your own Nextcloud.', { base: '{{serverUrl}}', auth: { kind: 'basic', user: text('username', 'User name'), pass: secret('appPassword', 'App password') }, extra: [site('serverUrl', 'Nextcloud address', 'https://cloud.yourcompany.com')], headers: { 'OCS-APIRequest': 'true' }, test: '/ocs/v2.php/cloud/user?format=json', docs: 'https://docs.nextcloud.com/server/latest/developer_manual/' }),
  conn('zoho_workdrive', 'Zoho WorkDrive', 'storage', 'Team folders in Zoho WorkDrive.', { base: 'https://www.zohoapis.{{dc}}/workdrive/api/v1', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], test: '/users/me', docs: 'https://workdrive.zoho.com/apidocs/', tags: ['zoho'] }),
  conn('egnyte', 'Egnyte', 'storage', 'Files in Egnyte.', { base: 'https://{{domain}}.egnyte.com/pubapi/v1', auth: { kind: 'bearer' }, extra: [text('domain', 'Egnyte domain', 'yourcompany')], test: '/userinfo', docs: 'https://developers.egnyte.com/' }),

  // E-signature
  conn('docusign', 'DocuSign', 'esign', 'Send offer letters and contracts for signature.', { base: '{{baseUri}}/restapi/v2.1', auth: { kind: 'bearer' }, extra: [site('baseUri', 'Account base address', 'https://in.docusign.net')], test: 'https://account.docusign.com/oauth/userinfo', docs: 'https://developers.docusign.com/' }),
  conn('adobe_sign', 'Adobe Acrobat Sign', 'esign', 'Agreements through Acrobat Sign.', { base: '{{apiUrl}}/api/rest/v6', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API address', 'https://api.in1.adobesign.com')], test: '/users/me', docs: 'https://opensource.adobe.com/acrobat-sign/' }),
  conn('zoho_sign', 'Zoho Sign', 'esign', 'Signatures through Zoho Sign.', { base: 'https://sign.zoho.{{dc}}/api/v1', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], test: '/requests?data={"page_context":{"row_count":1}}', docs: 'https://www.zoho.com/sign/api/', tags: ['zoho'] }),
  conn('leegality', 'Leegality', 'esign', 'Aadhaar eSign and stamping in India.', { base: 'https://app1.leegality.com/api/v3.1', auth: { kind: 'header', name: 'X-Auth-Token' }, docs: 'https://www.leegality.com/api-documentation', tags: ['india', 'aadhaar'] }),
  conn('digio', 'Digio', 'esign', 'Aadhaar eSign, eNACH and KYC.', { base: 'https://api.digio.in', auth: { kind: 'basic', user: text('clientId', 'Client id'), pass: secret('clientSecret', 'Client secret') }, docs: 'https://documentation.digio.in/', tags: ['india', 'aadhaar'] }),
  conn('dropbox_sign', 'Dropbox Sign', 'esign', 'Signatures through Dropbox Sign (HelloSign).', { base: 'https://api.hellosign.com/v3', auth: { kind: 'basic_key' }, test: '/account', docs: 'https://developers.hellosign.com/', tags: ['hellosign'] }),

  // Productivity & projects
  conn('jira', 'Jira', 'productivity', 'Issues and projects in Jira Cloud.', { base: '{{siteUrl}}/rest/api/3', auth: { kind: 'basic', user: { key: 'email', label: 'Atlassian account email', kind: 'email', required: true }, pass: secret('apiToken', 'API token', 'id.atlassian.com > Security > API tokens.') }, extra: [site('siteUrl', 'Jira address', 'https://yourcompany.atlassian.net')], test: '/myself', docs: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/', tags: ['atlassian'] }),
  conn('confluence', 'Confluence', 'productivity', 'Pages and spaces in Confluence Cloud.', { base: '{{siteUrl}}/wiki/api/v2', auth: { kind: 'basic', user: { key: 'email', label: 'Atlassian account email', kind: 'email', required: true }, pass: secret('apiToken', 'API token') }, extra: [site('siteUrl', 'Confluence address', 'https://yourcompany.atlassian.net')], test: '/spaces?limit=1', docs: 'https://developer.atlassian.com/cloud/confluence/', tags: ['atlassian', 'wiki'] }),
  conn('trello', 'Trello', 'productivity', 'Boards and cards in Trello.', { base: 'https://api.trello.com/1', auth: { kind: 'none' }, extra: [text('apiKey', 'API key'), secret('token', 'Token')], test: '/members/me?key={{apiKey}}&token={{token}}', docs: 'https://developer.atlassian.com/cloud/trello/', tags: ['atlassian'] }),
  conn('asana', 'Asana', 'productivity', 'Projects and tasks in Asana.', { base: 'https://app.asana.com/api/1.0', auth: { kind: 'bearer', field: secret('token', 'Personal access token') }, test: '/users/me', docs: 'https://developers.asana.com/docs' }),
  conn('clickup', 'ClickUp', 'productivity', 'Tasks and spaces in ClickUp.', { base: 'https://api.clickup.com/api/v2', auth: { kind: 'header', name: 'Authorization', field: secret('token', 'Personal API token', 'Settings > Apps > API token.') }, test: '/user', docs: 'https://clickup.com/api/' }),
  { ...conn('monday', 'monday.com', 'productivity', 'Boards and items in monday.com.', { base: 'https://api.monday.com/v2', auth: { kind: 'header', name: 'Authorization', field: secret('token', 'API token') }, test: { method: 'POST', url: 'https://api.monday.com/v2', body: '{"query":"{ me { id name } }"}' }, docs: 'https://developer.monday.com/api-reference/' }) },
  conn('notion', 'Notion', 'productivity', 'Pages and databases in Notion.', { base: 'https://api.notion.com/v1', auth: { kind: 'bearer', field: secret('token', 'Internal integration secret') }, headers: { 'Notion-Version': '2022-06-28' }, test: '/users/me', docs: 'https://developers.notion.com/' }),
  conn('airtable', 'Airtable', 'productivity', 'Bases and tables in Airtable.', { base: 'https://api.airtable.com/v0', auth: { kind: 'bearer', field: secret('token', 'Personal access token') }, test: '/meta/whoami', docs: 'https://airtable.com/developers/web/api/introduction' }),
  conn('smartsheet', 'Smartsheet', 'productivity', 'Sheets in Smartsheet.', { base: 'https://api.smartsheet.com/2.0', auth: { kind: 'bearer' }, test: '/users/me', docs: 'https://smartsheet.redoc.ly/' }),
  conn('wrike', 'Wrike', 'productivity', 'Projects and tasks in Wrike.', { base: 'https://www.wrike.com/api/v4', auth: { kind: 'bearer' }, test: '/contacts?me=true', docs: 'https://developers.wrike.com/' }),
  conn('basecamp', 'Basecamp', 'productivity', 'Projects and to-dos in Basecamp.', { base: 'https://3.basecampapi.com/{{accountId}}', auth: { kind: 'bearer' }, extra: [text('accountId', 'Account id')], test: '/projects.json', docs: 'https://github.com/basecamp/bc3-api' }),
  conn('todoist', 'Todoist', 'productivity', 'Tasks in Todoist.', { base: 'https://api.todoist.com/rest/v2', auth: { kind: 'bearer' }, test: '/projects', docs: 'https://developer.todoist.com/' }),
  { ...conn('linear', 'Linear', 'productivity', 'Issues in Linear.', { base: 'https://api.linear.app', auth: { kind: 'header', name: 'Authorization', field: secret('token', 'API key') }, test: { method: 'POST', url: 'https://api.linear.app/graphql', body: '{"query":"{ viewer { id } }"}' }, docs: 'https://developers.linear.app/' }) },
  conn('github', 'GitHub', 'productivity', 'Repositories, issues and teams in GitHub.', { base: 'https://api.github.com', auth: { kind: 'bearer', field: secret('token', 'Fine-grained personal access token') }, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SampCrew' }, test: '/user', docs: 'https://docs.github.com/rest' }),
  conn('gitlab', 'GitLab', 'productivity', 'Projects and issues in GitLab.', { base: '{{serverUrl}}/api/v4', auth: { kind: 'header', name: 'PRIVATE-TOKEN' }, extra: [{ ...site('serverUrl', 'GitLab address', 'https://gitlab.com'), default: 'https://gitlab.com' }], test: '/user', docs: 'https://docs.gitlab.com/ee/api/rest/' }),
  conn('miro', 'Miro', 'productivity', 'Boards in Miro.', { base: 'https://api.miro.com/v2', auth: { kind: 'bearer' }, test: '/boards?limit=1', docs: 'https://developers.miro.com/' }),

  // Sign-in & security
  page('sso_oidc', 'Single sign-on (OpenID Connect)', 'identity', 'Company sign-in with Okta, Auth0, Keycloak, OneLogin or any OpenID Connect provider.', '/settings/single-sign-on', 'sso', { tags: ['sso', 'okta', 'oidc'] }),
  page('sso_saml', 'SAML 2.0 single sign-on', 'identity', 'Company sign-in with ADFS, PingFederate, JumpCloud or any SAML provider.', '/settings/single-sign-on', 'sso', { tags: ['sso', 'saml', 'adfs'] }),
  page('microsoft_entra', 'Microsoft Entra ID', 'identity', 'Sign in with Microsoft work accounts (Azure AD), with user provisioning.', '/settings/single-sign-on', 'sso', { tags: ['azure ad', 'microsoft', 'sso'] }),
  page('google_oauth', 'Google sign-in', 'identity', 'Sign in with Google Workspace accounts.', '/settings/single-sign-on', 'sso', { tags: ['google', 'oauth', 'sso'] }),
  page('okta', 'Okta', 'identity', 'Sign in with Okta and provision users with SCIM.', '/settings/single-sign-on', 'sso', { tags: ['sso', 'scim'] }),
  page('scim', 'User provisioning (SCIM 2.0)', 'identity', 'Your identity provider creates, updates and removes SampCrew users.', '/settings/single-sign-on', 'sso', { tags: ['provisioning'] }),
  page('two_factor', 'Two-step verification', 'identity', 'Authenticator-app codes for everyone, required for admins.', '/settings/security', 'mfa', { tags: ['2fa', 'mfa', 'otp'] }),
  conn('ldap', 'LDAP / Active Directory', 'identity', 'Look up people in your on-premises directory through an LDAP gateway (REST).', { base: '{{gatewayUrl}}', auth: { kind: 'basic', user: text('bindDn', 'Bind user', 'CN=sampcrew,OU=Service,DC=yourcompany,DC=local'), pass: secret('bindPassword', 'Bind password') }, extra: [url('gatewayUrl', 'Directory gateway address', 'https://ldap-gateway.yourcompany.com', 'A REST gateway in front of your directory (such as an Azure AD Connect or LDAP proxy) that SampCrew can reach.')], docs: 'https://learn.microsoft.com/windows-server/identity/ad-ds/', tags: ['active directory', 'ad', 'directory'] }),
  conn('jumpcloud', 'JumpCloud', 'identity', 'Users and groups in JumpCloud.', { base: 'https://console.jumpcloud.com/api', auth: { kind: 'header', name: 'x-api-key' }, test: '/systemusers?limit=1', docs: 'https://docs.jumpcloud.com/api/' }),
  conn('duo', 'Cisco Duo', 'identity', 'Duo users and authentication logs.', { base: 'https://{{apiHost}}', auth: { kind: 'basic', user: text('integrationKey', 'Integration key'), pass: secret('secretKey', 'Secret key') }, extra: [text('apiHost', 'API host', 'api-xxxxxxxx.duosecurity.com')], docs: 'https://duo.com/docs/adminapi' }),

  // Data & analytics
  {
    ...conn('google_analytics', 'Google Analytics 4', 'analytics', 'Send SampCrew portal events to your GA4 property (Measurement Protocol).', {
      base: 'https://www.google-analytics.com', auth: { kind: 'none' }, extra: [text('measurementId', 'Measurement id', 'G-XXXXXXX'), secret('apiSecret', 'Measurement Protocol API secret', 'Admin > Data streams > your stream > Measurement Protocol API secrets.')],
      test: { method: 'POST', url: 'https://www.google-analytics.com/debug/mp/collect?measurement_id={{measurementId}}&api_secret={{apiSecret}}', body: '{"client_id":"sampcrew.test","events":[{"name":"sampcrew_connection_test"}]}' }, docs: 'https://developers.google.com/analytics/devguides/collection/protocol/ga4', tags: ['ga4', 'google'],
    }),
  },
  webhookTool('power_bi', 'Power BI (streaming dataset)', 'analytics', 'Push rows to a Power BI streaming or push dataset.', '[{"source":"SampCrew","message":"{{text}}","at":"{{now}}"}]', { placeholder: 'https://api.powerbi.com/beta/…/datasets/…/rows?key=…', where: 'In Power BI create a streaming dataset (API) with columns source, message and at, and copy its Push URL.', docs: 'https://learn.microsoft.com/power-bi/connect-data/service-real-time-streaming', tags: ['microsoft', 'bi'] }),
  conn('tableau', 'Tableau', 'analytics', 'Publish SampCrew data to Tableau Cloud or Server.', { base: '{{serverUrl}}/api/3.22', auth: { kind: 'header', name: 'X-Tableau-Auth' }, extra: [site('serverUrl', 'Tableau address', 'https://prod-apnortheast-a.online.tableau.com')], docs: 'https://help.tableau.com/current/api/rest_api/en-us/', tags: ['bi'] }),
  page('looker_studio', 'Looker Studio', 'analytics', 'Build Looker Studio reports on SampCrew data with an API key and the REST API.', '/settings/integrations/api-keys', 'api_keys', { tags: ['google', 'data studio', 'bi'] }),
  page('data_export_api', 'Data export API', 'analytics', 'Read employees, leave, attendance and reports into any BI tool or warehouse with a read-only API key.', '/settings/integrations/api-keys', 'api_keys', { tags: ['export', 'warehouse', 'bi'] }),
  conn('metabase', 'Metabase', 'analytics', 'Dashboards in your Metabase.', { base: '{{serverUrl}}/api', auth: { kind: 'header', name: 'X-API-KEY' }, extra: [site('serverUrl', 'Metabase address', 'https://metabase.yourcompany.com')], test: '/user/current', docs: 'https://www.metabase.com/docs/latest/api' }),
  conn('mixpanel', 'Mixpanel', 'analytics', 'Product analytics events in Mixpanel.', { base: 'https://api.mixpanel.com', auth: { kind: 'basic', user: text('serviceAccount', 'Service account user name'), pass: secret('serviceSecret', 'Service account secret') }, docs: 'https://developer.mixpanel.com/' }),
  conn('segment', 'Segment', 'analytics', 'Send events to Segment.', { base: 'https://api.segment.io/v1', auth: { kind: 'basic_key', field: secret('writeKey', 'Write key') }, test: { method: 'POST', url: 'https://api.segment.io/v1/track', body: '{"userId":"sampcrew-test","event":"SampCrew connection test"}' }, docs: 'https://segment.com/docs/connections/sources/catalog/libraries/server/http-api/' }),
  conn('bigquery', 'Google BigQuery', 'analytics', 'Load SampCrew data into BigQuery.', { base: 'https://bigquery.googleapis.com/bigquery/v2/projects/{{projectId}}', auth: { kind: 'bearer', field: googleToken }, extra: [text('projectId', 'Project id')], test: '/datasets?maxResults=1', docs: 'https://cloud.google.com/bigquery/docs/reference/rest', tags: ['google', 'warehouse'] }),
  conn('snowflake', 'Snowflake', 'analytics', 'Load SampCrew data into Snowflake (SQL API).', { base: 'https://{{account}}.snowflakecomputing.com/api/v2', auth: { kind: 'bearer' }, extra: [text('account', 'Account identifier', 'xy12345.ap-south-1')], headers: { 'X-Snowflake-Authorization-Token-Type': 'PROGRAMMATIC_ACCESS_TOKEN' }, docs: 'https://docs.snowflake.com/en/developer-guide/sql-api/', tags: ['warehouse'] }),

  // Webhooks & developer
  page('api_keys', 'REST API keys', 'developer', 'Let your other systems read SampCrew data through the REST API, limited to the scopes you choose.', '/settings/integrations/api-keys', 'api_keys', { tags: ['rest', 'api', 'sdk'] }),
  page('outgoing_webhooks', 'Outgoing webhooks', 'developer', 'Signed events to your systems when people join, change job, take leave, raise a case or get paid.', '/settings/integrations/webhooks', 'webhooks', { tags: ['events'] }),
  {
    key: 'incoming_webhook', name: 'Incoming webhook', category: 'developer', build: 'native', tier: 'advanced', inbound: true,
    description: 'A private SampCrew address your other systems post to. Every call is checked, logged and shown in the activity history.',
    fields: [],
    steps: [
      { title: 'Name it and save', body: 'SampCrew makes a private address and a secret key for it at once.' },
      { title: 'Give the address to your other system', body: 'It posts JSON with the header Authorization: Bearer <key>. The key is shown once; keep it safe.' },
      { title: 'Watch the events arrive', body: 'Each call appears in the connection\'s log with its time, size and answer.' },
    ],
    tags: ['webhook', 'events'],
  },
  {
    key: 'custom_api', name: 'Custom API (REST or GraphQL)', category: 'custom', build: 'native', tier: 'advanced',
    description: 'Connect any API: your own address, authentication, headers and test request. Use it through SampCrew\'s relay without sharing the key.',
    fields: [
      url('baseUrl', 'API address', 'https://api.yourcompany.com/v1'),
      { key: 'authType', label: 'Authentication', kind: 'select', required: true, default: 'bearer', options: [{ value: 'bearer', label: 'Bearer token' }, { value: 'header', label: 'API key in a header' }, { value: 'query', label: 'API key in the address' }, { value: 'basic', label: 'User name and password (Basic)' }, { value: 'none', label: 'None' }] },
      { key: 'authName', label: 'Header or parameter name', kind: 'text', placeholder: 'X-API-Key', help: 'For "API key in a header" or "in the address".' },
      { key: 'username', label: 'User name', kind: 'text', help: 'For Basic authentication.' },
      { key: 'secret', label: 'Token, key or password', kind: 'secret' },
      { key: 'headers', label: 'Extra headers', kind: 'text', placeholder: 'Accept: application/json; X-Tenant: north', help: 'Name: value pairs separated by semicolons.' },
      { key: 'testMethod', label: 'Test request method', kind: 'select', default: 'GET', options: [{ value: 'GET', label: 'GET' }, { value: 'POST', label: 'POST' }] },
      { key: 'testPath', label: 'Test request path', kind: 'text', placeholder: '/me', help: 'A read-only request, relative to the API address. For GraphQL use POST with a body.' },
      { key: 'testBody', label: 'Test request body (JSON)', kind: 'text', placeholder: '{"query":"{ viewer { id } }"}' },
    ],
    steps: [
      { title: 'Have the API\'s details ready', body: 'Its address, how it signs in (token, key or user name and password), and one read-only request to test with, such as /me or /status.' },
      { title: 'Fill them in', body: 'Secrets are encrypted when you save. Extra headers and parameters are sent on every call.' },
      { title: 'Test and switch on', body: 'Test connection sends the test request and shows exactly what came back.' },
    ],
    tags: ['rest', 'graphql', 'endpoint', 'custom', 'sdk'],
  },
  webhookTool('custom_webhook', 'Custom outgoing webhook', 'custom', 'Send a JSON message to any address of yours whenever a workflow or person uses it.', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://hooks.yourcompany.com/sampcrew', where: 'Make an address on your side that accepts a JSON POST.', tags: ['webhook', 'endpoint'] }),

  // AI
  {
    ...conn('anthropic', 'Claude (Anthropic)', 'ai', 'Your own Claude API key: SampCrew AI then runs on your company\'s account and billing instead of SAMPLEDGE\'s.', {
      base: 'https://api.anthropic.com/v1', auth: { kind: 'header', name: 'x-api-key', field: secret('apiKey', 'API key', 'Claude Console > API keys.') }, headers: { 'anthropic-version': '2023-06-01' },
      extra: [{ key: 'model', label: 'Model', kind: 'text', required: true, default: 'claude-opus-5-5', placeholder: 'claude-opus-5-5' }], test: '/models?limit=1', docs: 'https://console.anthropic.com/settings/keys', tags: ['claude', 'llm'],
    }),
    build: 'native', ai: true,
  },
  conn('openai', 'OpenAI', 'ai', 'Your OpenAI account, for your own automations through SampCrew\'s relay.', { base: 'https://api.openai.com/v1', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, test: '/models', docs: 'https://platform.openai.com/api-keys', tags: ['gpt', 'llm', 'chatgpt'] }),
  conn('azure_openai', 'Azure OpenAI', 'ai', 'Models deployed in your Azure subscription.', { base: '{{endpoint}}/openai', auth: { kind: 'header', name: 'api-key' }, extra: [site('endpoint', 'Resource endpoint', 'https://yourresource.openai.azure.com')], test: '/models?api-version=2024-10-21', docs: 'https://learn.microsoft.com/azure/ai-services/openai/', tags: ['microsoft', 'llm'] }),
  conn('google_gemini', 'Google Gemini', 'ai', 'Gemini models through Google AI Studio.', { base: 'https://generativelanguage.googleapis.com/v1beta', auth: { kind: 'header', name: 'x-goog-api-key' }, test: '/models?pageSize=1', docs: 'https://ai.google.dev/gemini-api/docs', tags: ['google', 'llm'] }),
  conn('mistral', 'Mistral AI', 'ai', 'Mistral models.', { base: 'https://api.mistral.ai/v1', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, test: '/models', docs: 'https://docs.mistral.ai/', tags: ['llm'] }),
  conn('cohere', 'Cohere', 'ai', 'Cohere models for search and generation.', { base: 'https://api.cohere.com/v1', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, test: '/models?page_size=1', docs: 'https://docs.cohere.com/', tags: ['llm'] }),
  conn('groq', 'Groq', 'ai', 'Fast open models on Groq.', { base: 'https://api.groq.com/openai/v1', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, test: '/models', docs: 'https://console.groq.com/docs', tags: ['llm'] }),
  conn('deepseek', 'DeepSeek', 'ai', 'DeepSeek models.', { base: 'https://api.deepseek.com', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, test: '/models', docs: 'https://api-docs.deepseek.com/', tags: ['llm'] }),
  conn('perplexity', 'Perplexity', 'ai', 'Answer engine with web sources.', { base: 'https://api.perplexity.ai', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, docs: 'https://docs.perplexity.ai/', tags: ['llm'] }),
  conn('aws_bedrock', 'Amazon Bedrock', 'ai', 'Models in your AWS account (Bedrock API key).', { base: 'https://bedrock-runtime.{{region}}.amazonaws.com', auth: { kind: 'bearer', field: secret('apiKey', 'Bedrock API key') }, extra: [text('region', 'Region', 'ap-south-1')], docs: 'https://docs.aws.amazon.com/bedrock/', tags: ['aws', 'llm'] }),
  conn('elevenlabs', 'ElevenLabs', 'ai', 'Voice for announcements and learning content.', { base: 'https://api.elevenlabs.io/v1', auth: { kind: 'header', name: 'xi-api-key' }, test: '/user', docs: 'https://elevenlabs.io/docs/api-reference', tags: ['voice', 'speech'] }),

  // Automation
  webhookTool('zapier', 'Zapier', 'automation', 'Start a Zap from SampCrew (Webhooks by Zapier). Zaps can read SampCrew back with an API key.', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://hooks.zapier.com/hooks/catch/…', where: 'Create a Zap with the trigger "Webhooks by Zapier > Catch Hook" and copy its address.', docs: 'https://help.zapier.com/hc/articles/8496288690317', tier: 'basic' }),
  webhookTool('make', 'Make', 'automation', 'Start a Make scenario from SampCrew (custom webhook).', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://hook.eu2.make.com/…', where: 'Add a "Webhooks > Custom webhook" module to a scenario and copy its address.', docs: 'https://www.make.com/en/help/tools/webhooks', tags: ['integromat'] }),
  webhookTool('n8n', 'n8n', 'automation', 'Start an n8n workflow from SampCrew (Webhook node).', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://n8n.yourcompany.com/webhook/…', where: 'Add a Webhook node (POST) to a workflow, activate it and copy its production address.', docs: 'https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/' }),
  webhookTool('power_automate', 'Microsoft Power Automate', 'automation', 'Start a flow from SampCrew ("When an HTTP request is received").', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://prod-00.westus.logic.azure.com/workflows/…', where: 'Create a flow with the trigger "When an HTTP request is received", save it and copy the HTTP POST URL.', docs: 'https://learn.microsoft.com/power-automate/', tags: ['microsoft', 'flow'] }),
  webhookTool('pabbly', 'Pabbly Connect', 'automation', 'Start a Pabbly workflow from SampCrew.', '{"source":"SampCrew","text":"{{text}}","sentAt":"{{now}}"}', { placeholder: 'https://connect.pabbly.com/workflow/sendwebhookdata/…', where: 'Create a workflow with the trigger "Webhook" and copy its address.', docs: 'https://www.pabbly.com/connect/' }),
  webhookTool('ifttt', 'IFTTT', 'automation', 'Trigger an IFTTT applet (Webhooks service).', '{"value1":"{{text}}"}', { placeholder: 'https://maker.ifttt.com/trigger/sampcrew/with/key/…', where: 'Connect the Webhooks service, create an applet with "Receive a web request" and copy the address with your key.', docs: 'https://ifttt.com/maker_webhooks' }),
  conn('workato', 'Workato', 'automation', 'Enterprise automation recipes.', { base: 'https://www.workato.com/api', auth: { kind: 'bearer', field: secret('token', 'API client token') }, test: '/users/me', docs: 'https://docs.workato.com/workato-api.html' }),

  // Survey & research
  conn('surveymonkey', 'SurveyMonkey', 'survey', 'Surveys and responses in SurveyMonkey.', { base: 'https://api.surveymonkey.com/v3', auth: { kind: 'bearer' }, test: '/users/me', docs: 'https://developer.surveymonkey.com/api/v3/' }),
  conn('qualtrics', 'Qualtrics', 'survey', 'Surveys, panels and responses in Qualtrics.', { base: 'https://{{datacenter}}.qualtrics.com/API/v3', auth: { kind: 'header', name: 'X-API-TOKEN' }, extra: [text('datacenter', 'Datacentre id', 'iad1')], test: '/whoami', docs: 'https://api.qualtrics.com/', tags: ['xm', 'panel'] }),
  conn('typeform', 'Typeform', 'survey', 'Forms and responses in Typeform.', { base: 'https://api.typeform.com', auth: { kind: 'bearer', field: secret('token', 'Personal access token') }, test: '/me', docs: 'https://www.typeform.com/developers/' }),
  conn('google_forms', 'Google Forms', 'survey', 'Forms and responses in Google Forms.', { base: 'https://forms.googleapis.com/v1', auth: { kind: 'bearer', field: googleToken }, docs: 'https://developers.google.com/forms/api', tags: ['google'] }),
  conn('alchemer', 'Alchemer', 'survey', 'Surveys in Alchemer (SurveyGizmo).', { base: 'https://api.alchemer.com/v5', auth: { kind: 'none' }, extra: [text('apiToken', 'API token'), secret('apiSecret', 'API token secret')], test: '/survey?resultsperpage=1&api_token={{apiToken}}&api_token_secret={{apiSecret}}', docs: 'https://apihelp.alchemer.com/', tags: ['surveygizmo'] }),
  conn('jotform', 'Jotform', 'survey', 'Forms and submissions in Jotform.', { base: 'https://api.jotform.com', auth: { kind: 'header', name: 'APIKEY' }, test: '/user', docs: 'https://api.jotform.com/docs/' }),
  conn('questionpro', 'QuestionPro', 'survey', 'Surveys and communities in QuestionPro.', { base: 'https://api.questionpro.com/a/api/v2', auth: { kind: 'header', name: 'api-key' }, docs: 'https://www.questionpro.com/api/' }),
  conn('forsta', 'Forsta (Decipher, Confirmit)', 'survey', 'Survey programming and data collection in Forsta.', { base: '{{serverUrl}}/api/v1', auth: { kind: 'header', name: 'x-apikey' }, extra: [site('serverUrl', 'Forsta server', 'https://v2.decipherinc.com')], test: '/rh/users/self', docs: 'https://forstasurveys.zendesk.com/', tags: ['decipher', 'confirmit', 'survey programming'] }),
  conn('voxco', 'Voxco', 'survey', 'Omnichannel survey data collection (CATI, CAWI).', { base: '{{serverUrl}}', auth: { kind: 'bearer' }, extra: [site('serverUrl', 'Voxco server', 'https://yourcompany.voxco.com/api')], tags: ['cati', 'data collection'] }),
  conn('cint', 'Cint', 'survey', 'Programmatic sample from the Cint Exchange.', { base: 'https://api.cint.com/v1', auth: { kind: 'bearer' }, docs: 'https://developer.cint.com/', tags: ['sample', 'panel'] }),
  conn('purespectrum', 'PureSpectrum', 'survey', 'Sample marketplace for research projects.', { base: 'https://api.spectrumsurveys.com/buyers/v2', auth: { kind: 'header', name: 'access-token' }, docs: 'https://purespectrum.com/', tags: ['sample', 'panel'] }),
  conn('dynata', 'Dynata', 'survey', 'Sample and panel access through Dynata\'s Demand API.', { base: '{{apiUrl}}', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API address', 'https://api.researchnow.com')], tags: ['sample', 'panel'] }),
  conn('toluna', 'Toluna', 'survey', 'Sample and panel through Toluna.', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'API_AUTH_KEY' }, extra: [site('apiUrl', 'API address', 'https://tws.toluna.com')], tags: ['sample', 'panel'] }),
  conn('prodege', 'Prodege', 'survey', 'Sample through Prodege (Swagbucks panel).', { base: '{{apiUrl}}', auth: { kind: 'header', name: 'Authorization' }, extra: [site('apiUrl', 'API address', 'https://www.swagbucks.com/prodegemr')], tags: ['sample', 'panel'] }),
  conn('lucid', 'Lucid (Cint marketplace)', 'survey', 'Sample through the Lucid marketplace.', { base: 'https://api.samplicio.us', auth: { kind: 'header', name: 'Authorization' }, docs: 'https://developer.lucidhq.com/', tags: ['sample', 'panel'] }),
  conn('zoho_survey', 'Zoho Survey', 'survey', 'Surveys in Zoho Survey.', { base: 'https://survey.zoho.{{dc}}/api/v1', auth: { kind: 'bearer', prefix: 'Zoho-oauthtoken ', field: zohoToken }, extra: [zohoDc], docs: 'https://www.zoho.com/survey/api/', tags: ['zoho'] }),
  conn('research_api', 'External research API', 'survey', 'Any research data provider: panel, fieldwork, coding or data processing API.', { base: '{{apiUrl}}', auth: { kind: 'bearer' }, extra: [site('apiUrl', 'API address', 'https://api.researchpartner.com/v1')], tags: ['sample', 'panel', 'fieldwork'] }),

  // Learning
  conn('moodle', 'Moodle', 'learning', 'Courses and completions in your Moodle.', { base: '{{siteUrl}}/webservice/rest/server.php', auth: { kind: 'query', param: 'wstoken', field: secret('token', 'Web service token') }, extra: [site('siteUrl', 'Moodle address', 'https://learn.yourcompany.com')], test: '{{siteUrl}}/webservice/rest/server.php?wstoken={{token}}&wsfunction=core_webservice_get_site_info&moodlewsrestformat=json', docs: 'https://docs.moodle.org/dev/Web_services', tags: ['lms'] }),
  conn('talentlms', 'TalentLMS', 'learning', 'Courses and users in TalentLMS.', { base: 'https://{{domain}}.talentlms.com/api/v1', auth: { kind: 'basic_key' }, extra: [text('domain', 'TalentLMS domain', 'yourcompany')], test: '/siteinfo', docs: 'https://www.talentlms.com/pages/docs/TalentLMS-API-Documentation.pdf', tags: ['lms'] }),
  conn('linkedin_learning', 'LinkedIn Learning', 'learning', 'Course catalogue and learner activity.', { base: 'https://api.linkedin.com/v2', auth: { kind: 'bearer' }, docs: 'https://learn.microsoft.com/linkedin/learning/', tags: ['courses'] }),
  conn('coursera', 'Coursera for Business', 'learning', 'Programmes and learner progress.', { base: 'https://api.coursera.com', auth: { kind: 'bearer' }, docs: 'https://dev.coursera.com/', tags: ['courses'] }),
  conn('udemy_business', 'Udemy Business', 'learning', 'Courses and user activity in Udemy Business.', { base: 'https://{{account}}.udemy.com/api-2.0/organizations/{{accountId}}', auth: { kind: 'basic', user: text('clientId', 'Client id'), pass: secret('clientSecret', 'Client secret') }, extra: [text('account', 'Account name', 'yourcompany'), text('accountId', 'Account id')], docs: 'https://business-support.udemy.com/', tags: ['courses'] }),

  // Helpdesk & IT service
  conn('zendesk', 'Zendesk', 'support', 'Tickets and users in Zendesk Support.', { base: 'https://{{subdomain}}.zendesk.com/api/v2', auth: { kind: 'basic', user: { key: 'email', label: 'Agent email followed by /token', kind: 'text', required: true, placeholder: 'admin@yourcompany.com/token' }, pass: secret('apiToken', 'API token') }, extra: [text('subdomain', 'Zendesk subdomain', 'yourcompany')], test: '/users/me.json', docs: 'https://developer.zendesk.com/api-reference/' }),
  conn('freshdesk', 'Freshdesk', 'support', 'Tickets in Freshdesk.', { base: 'https://{{domain}}.freshdesk.com/api/v2', auth: { kind: 'basic_key', password: 'X' }, extra: [text('domain', 'Freshdesk domain', 'yourcompany')], test: '/agents/me', docs: 'https://developers.freshdesk.com/api/' }),
  conn('freshservice', 'Freshservice', 'support', 'IT tickets and assets in Freshservice.', { base: 'https://{{domain}}.freshservice.com/api/v2', auth: { kind: 'basic_key', password: 'X' }, extra: [text('domain', 'Freshservice domain', 'yourcompany')], test: '/agents?per_page=1', docs: 'https://api.freshservice.com/', tags: ['itsm', 'assets'] }),
  conn('servicenow', 'ServiceNow', 'support', 'Incidents and HR cases in ServiceNow.', { base: '{{instanceUrl}}/api/now', auth: { kind: 'basic', user: text('username', 'User name'), pass: secret('password', 'Password') }, extra: [site('instanceUrl', 'Instance address', 'https://yourcompany.service-now.com')], test: '/table/sys_user?sysparm_limit=1', docs: 'https://developer.servicenow.com/', tags: ['itsm'] }),
  conn('intercom', 'Intercom', 'support', 'Conversations and contacts in Intercom.', { base: 'https://api.intercom.io', auth: { kind: 'bearer' }, test: '/me', docs: 'https://developers.intercom.com/' }),
  conn('jira_service_management', 'Jira Service Management', 'support', 'Requests and queues in JSM.', { base: '{{siteUrl}}/rest/servicedeskapi', auth: { kind: 'basic', user: { key: 'email', label: 'Atlassian account email', kind: 'email', required: true }, pass: secret('apiToken', 'API token') }, extra: [site('siteUrl', 'Jira address', 'https://yourcompany.atlassian.net')], test: '/servicedesk?limit=1', docs: 'https://developer.atlassian.com/cloud/jira/service-desk/rest/', tags: ['atlassian', 'itsm'] }),

  // Maps & location
  conn('google_maps', 'Google Maps Platform', 'maps', 'Addresses, geocoding and office geofences.', { base: 'https://maps.googleapis.com/maps/api', auth: { kind: 'query', param: 'key' }, test: '/geocode/json?address=New%20Delhi&key={{apiKey}}', docs: 'https://developers.google.com/maps/documentation', tags: ['google', 'geofence'] }),
  conn('mappls', 'Mappls (MapmyIndia)', 'maps', 'Indian maps, addresses and geofences.', { base: 'https://apis.mappls.com/advancedmaps/v1/{{apiKey}}', auth: { kind: 'none' }, extra: [secret('apiKey', 'REST API key')], docs: 'https://about.mappls.com/api/', tags: ['india', 'geofence'] }),
  conn('mapbox', 'Mapbox', 'maps', 'Maps and geocoding.', { base: 'https://api.mapbox.com', auth: { kind: 'query', param: 'access_token', field: secret('token', 'Access token') }, test: '/tokens/v2?access_token={{token}}', docs: 'https://docs.mapbox.com/api/' }),
  conn('here', 'HERE', 'maps', 'Maps, routing and geocoding.', { base: 'https://geocode.search.hereapi.com/v1', auth: { kind: 'query', param: 'apiKey' }, test: '/geocode?q=Mumbai&limit=1&apiKey={{apiKey}}', docs: 'https://www.here.com/docs' }),

  // Website & careers (careers website is under Recruitment)
  conn('wordpress', 'WordPress website', 'website', 'Your WordPress site: posts, pages and forms.', { base: '{{siteUrl}}/wp-json', auth: { kind: 'basic', user: text('username', 'User name'), pass: secret('appPassword', 'Application password', 'Users > Profile > Application passwords.') }, extra: [site('siteUrl', 'Website address', 'https://www.yourcompany.com')], test: '/wp/v2/users/me', docs: 'https://developer.wordpress.org/rest-api/', tags: ['cms', 'website'] }),
  conn('webflow', 'Webflow', 'website', 'Your Webflow site and its forms.', { base: 'https://api.webflow.com/v2', auth: { kind: 'bearer', field: secret('token', 'Site API token') }, test: '/token/introspect', docs: 'https://developers.webflow.com/', tags: ['cms', 'website'] }),
  { ...webhookTool('website_form', 'Website enquiry form', 'website', 'Send website contact-form notices to your team through SampCrew.', '{"source":"SampCrew","text":"{{text}}"}', { placeholder: 'https://www.yourcompany.com/api/sampcrew-hook', where: 'Your website team adds an address that accepts a JSON POST.', tags: ['enquiries', 'contact'] }), inbound: true },

  // Sampledge apps
  {
    key: 'sampconnect', name: 'SampConnect', category: 'sampledge', build: 'native', tier: 'basic', events: true, inbound: true,
    description: 'Your SampConnect chat: SampCrew posts leave requests and decisions, new joiners, HR cases and the employee directory there, privately to the people involved.',
    fields: [
      url('connectUrl', 'SampConnect address', 'https://connect.yourcompany.com', 'The address of your SampConnect API (the same address the SampConnect app uses).'),
      secret('apiKey', 'Connect API key', 'SampConnect > Integrations > Sampledge modules > SampCrew > Keys & test > Issue key (starts with sk_).'),
      secret('signingSecret', 'Event signing secret', 'Shown next to the key in SampConnect (issue a new signing secret there if you do not have it).'),
    ],
    steps: [
      { title: 'Open SampConnect', body: 'Sign in to SampConnect as an admin and open Integrations > Sampledge modules > SampCrew. Under Keys & test, issue a Connect API key and a signing secret (each is shown once).' },
      { title: 'Paste them here and test', body: 'Enter your SampConnect address, the key and the signing secret, then press Test connection: SampConnect answers with your company name.' },
      { title: 'Finish in SampConnect', body: 'SampCrew then shows its own address and a key for SampConnect. Paste them into the SampCrew module in SampConnect (API base URL and API key) and set the mode to Live. Done: leave, joiners and HR cases now appear in chat.' },
    ],
    docsUrl: 'https://github.com/kunalsharma-ai/Sampledge-Connect/blob/main/docs/sampledge-modules.md',
    test: { method: 'GET', url: '{{connectUrl}}/api/v1/integration/me', headers: { Authorization: 'Bearer {{apiKey}}' } },
    tags: ['chat', 'teams', 'sampledge'],
  },
  ...([
    ['sampforce', 'SampForce', 'Sampledge CRM: leads, deals and client follow-ups.'],
    ['samptrek', 'Samptrek', 'Sampledge project management: projects, milestones and tasks.'],
    ['sampbidx', 'SampBidX', 'Sampledge bidding: bids, pricing approvals and proposals.'],
    ['sampleaudience', 'SampleAudience', 'Sampledge sample and supplier management for research projects.'],
    ['sampcode', 'Sampcode', 'Sampledge survey programming, QA and launch.'],
    ['talk2tax', 'Talk2Tax', 'Sampledge finance: invoices, expenses and budgets.'],
    ['sampintelai', 'SampIntel AI', 'Sampledge AI insights.'],
  ] as const).map(([key, name, description]) => conn(key, name, 'sampledge', description, { base: '{{baseUrl}}', auth: { kind: 'bearer', field: secret('apiKey', 'API key') }, extra: [url('baseUrl', `${name} API address`, `https://${key}.yourcompany.com/api`)], what: 'an API key', tags: ['sampledge'] })),
];

export const HUB_PROVIDER_KEYS = HUB_PROVIDERS.map((p) => p.key);
export function hubProvider(key: string, custom: readonly HubProviderDef[] = []): HubProviderDef | undefined {
  return HUB_PROVIDERS.find((p) => p.key === key) ?? custom.find((p) => p.key === key);
}

/** Mail presets for the Add SMTP connection form of Mail setup (?preset=...). */
export const MAIL_PRESETS: Record<string, { name: string; host: string; port: number; security: 'starttls' | 'tls'; username?: string; hint: string }> = {
  smtp: { name: 'Your email server', host: '', port: 587, security: 'starttls', hint: 'Use the server, port, user name and password your email provider gives you.' },
  office365: { name: 'Microsoft 365', host: 'smtp.office365.com', port: 587, security: 'starttls', hint: 'Sign in as the mailbox (for example hr@yourcompany.com). SMTP AUTH must be allowed for that mailbox in the Microsoft 365 admin centre.' },
  outlook: { name: 'Microsoft Outlook', host: 'smtp-mail.outlook.com', port: 587, security: 'starttls', hint: 'Use the Outlook address and an app password.' },
  gmail: { name: 'Gmail', host: 'smtp.gmail.com', port: 587, security: 'starttls', hint: 'Turn on two-step verification for the Google account and create an app password to use here.' },
  google_workspace: { name: 'Google Workspace', host: 'smtp-relay.gmail.com', port: 587, security: 'starttls', hint: 'Allow SMTP relay in the Google Admin console (Apps > Gmail > Routing) for your domain, or use smtp.gmail.com with an app password.' },
  zoho: { name: 'Zoho Mail', host: 'smtppro.zoho.in', port: 465, security: 'tls', hint: 'smtppro.zoho.in is for company addresses on Zoho (India); personal @zoho.in addresses use smtp.zoho.in, and accounts outside India use .com. The user name is the full email address. If two-factor sign-in is on, make an app-specific password in Zoho Accounts > Security, and keep IMAP access on in Zoho Mail settings.' },
  ses: { name: 'Amazon SES', host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, security: 'starttls', hint: 'Use the SMTP credentials from SES > SMTP settings (not your AWS keys). Change the region in the server name if needed.' },
  sendgrid: { name: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, security: 'starttls', username: 'apikey', hint: 'The user name is the word apikey; the password is a SendGrid API key.' },
  mailgun: { name: 'Mailgun', host: 'smtp.mailgun.org', port: 587, security: 'starttls', hint: 'Use the SMTP login of your sending domain.' },
  postmark: { name: 'Postmark', host: 'smtp.postmarkapp.com', port: 587, security: 'starttls', hint: 'User name and password are both your server API token.' },
  brevo: { name: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, security: 'starttls', hint: 'Use the SMTP login and key from Brevo > SMTP & API.' },
};

// Entitlements ------------------------------------------------------------------------------------------------------

export const CATALOGUE_STATES = ['offered', 'hidden'] as const;
export type CatalogueState = (typeof CATALOGUE_STATES)[number];

/** Why a company can or cannot connect a provider. */
export type HubAccess = 'included' | 'granted' | 'addon' | 'not_in_plan' | 'blocked' | 'withdrawn';
export const HUB_ACCESS_LABEL: Record<HubAccess, string> = {
  included: 'In your plan',
  granted: 'Added for you',
  addon: 'Paid add-on',
  not_in_plan: 'Not in your plan',
  blocked: 'Not available',
  withdrawn: 'No longer offered',
};
export const hubAccessAllowed = (a: HubAccess) => a === 'included' || a === 'granted';

/** -1 means no limit. */
export const UNLIMITED_HUB = -1;

export interface HubPlanRule {
  planKey: string;
  mode: 'all' | 'selected';
  categories: string[];
  providers: string[];
  addonProviders: string[];
  maxConnections: number;
  monthlyCalls: number;
  /** True when SAMPLEDGE never saved a rule for this plan (the default is shown). */
  isDefault?: boolean;
}

/** The rule a plan has until the Console saves one: everything with advanced integrations, else the basic providers. */
export function defaultHubPlanRule(planKey: string, hasAdvancedIntegrations: boolean): HubPlanRule {
  return hasAdvancedIntegrations
    ? { planKey, mode: 'all', categories: [], providers: [], addonProviders: [], maxConnections: UNLIMITED_HUB, monthlyCalls: UNLIMITED_HUB, isDefault: true }
    : { planKey, mode: 'selected', categories: [], providers: HUB_PROVIDERS.filter((p) => p.tier === 'basic').map((p) => p.key), addonProviders: [], maxConnections: 10, monthlyCalls: 5000, isDefault: true };
}

export interface HubCompanyAccess {
  granted: string[];
  blocked: string[];
  blockedCategories: string[];
  /** Actions switched off per provider, e.g. { openai: ['call'] }. */
  restricted: Record<string, HubAction[]>;
  maxConnections: number | null;
  monthlyCalls: number | null;
  note: string;
}
export const EMPTY_COMPANY_ACCESS: HubCompanyAccess = { granted: [], blocked: [], blockedCategories: [], restricted: {}, maxConnections: null, monthlyCalls: null, note: '' };

/** Works out one provider's access for a company. Pure, shared by the API and its tests. */
export function hubAccessFor(p: Pick<HubProviderDef, 'key' | 'category' | 'custom'>, state: CatalogueState | undefined, rule: HubPlanRule, company: HubCompanyAccess): HubAccess {
  if ((state ?? (p.custom ? 'hidden' : 'offered')) !== 'offered') return 'withdrawn';
  if (company.blocked.includes(p.key) || company.blockedCategories.includes(p.category)) return 'blocked';
  if (company.granted.includes(p.key)) return 'granted';
  const inPlan = rule.mode === 'all' ? !p.custom : rule.providers.includes(p.key) || rule.categories.includes(p.category);
  if (inPlan && !rule.addonProviders.includes(p.key)) return 'included';
  if (rule.addonProviders.includes(p.key)) return 'addon';
  return 'not_in_plan';
}

// Sharing with HR Workspace and Employee Workspace --------------------------------------------------------------------

/** off: hidden. use: send messages and read-only calls. full: every relayed call. Never the credentials. */
export const HUB_SHARE_LEVELS = ['off', 'use', 'full'] as const;
export type HubShareLevel = (typeof HUB_SHARE_LEVELS)[number];
export interface HubShare { hr: HubShareLevel; hrWorkspaceIds: string[] | null; employee: 'off' | 'use' }
export const DEFAULT_HUB_SHARE: HubShare = { hr: 'off', hrWorkspaceIds: null, employee: 'off' };
export const hubShareInput = z.object({
  hr: z.enum(HUB_SHARE_LEVELS),
  /** null: every HR Workspace (and company-wide HR). */
  hrWorkspaceIds: z.array(z.uuid()).max(200).nullable(),
  employee: z.enum(['off', 'use']),
}).strict();

// Inputs ------------------------------------------------------------------------------------------------------------

const valueMap = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,40}$/), z.union([z.string().max(4000), z.number(), z.null()]));

export const hubConnectInput = z.object({
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/),
  name: z.string().trim().min(3).max(80),
  values: valueMap.default({}),
  share: hubShareInput.optional(),
}).strict();
export type HubConnectInput = z.infer<typeof hubConnectInput>;

export const hubUpdateInput = z.object({
  name: z.string().trim().min(3).max(80).optional(),
  /** A secret left empty or missing keeps the saved one; null removes it. */
  values: valueMap.optional(),
}).strict();

export const hubTestInput = z.object({
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/),
  values: valueMap.default({}),
  /** Testing an edit of a saved connection: its saved secrets fill the ones left empty. */
  connectionId: z.uuid().optional(),
}).strict();

export const HUB_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const hubCallInput = z.object({
  method: z.enum(HUB_METHODS),
  /** Relative to the provider's API address, e.g. /crm/v3/objects/contacts?limit=5 */
  path: z.string().trim().min(1).max(1000).regex(/^\/(?!\/)[^\s]*$/, 'Start with / (relative to the API address)'),
  body: z.unknown().optional(),
}).strict();

export const hubMessageInput = z.object({
  text: z.string().trim().min(1).max(2000),
  to: z.string().trim().max(60).optional(),
}).strict();

// Console inputs ----------------------------------------------------------------------------------------------------

const keyList = z.array(z.string().regex(/^[a-z][a-z0-9_]{1,60}$/)).max(400);
export const catalogueStateInput = z.object({ state: z.enum(CATALOGUE_STATES) }).strict();
export const hubPlanRuleInput = z.object({
  mode: z.enum(['all', 'selected']),
  categories: z.array(z.enum(HUB_CATEGORY_KEYS)).max(HUB_CATEGORIES.length),
  providers: keyList,
  addonProviders: keyList,
  maxConnections: z.number().int().min(-1).max(10000),
  monthlyCalls: z.number().int().min(-1).max(100_000_000),
}).strict();
export const hubCompanyAccessInput = z.object({
  granted: keyList,
  blocked: keyList,
  blockedCategories: z.array(z.enum(HUB_CATEGORY_KEYS)).max(HUB_CATEGORIES.length),
  restricted: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,60}$/), z.array(z.enum(HUB_ACTIONS)).max(HUB_ACTIONS.length)),
  maxConnections: z.number().int().min(-1).max(10000).nullable(),
  monthlyCalls: z.number().int().min(-1).max(100_000_000).nullable(),
  note: z.string().trim().max(500).default(''),
}).strict();

/** A provider the Console defines itself and then offers to plans or companies. */
export const CUSTOM_AUTH = ['bearer', 'header', 'query', 'basic', 'none'] as const;
export const customProviderInput = z.object({
  name: z.string().trim().min(2).max(60),
  category: z.enum(HUB_CATEGORY_KEYS),
  description: z.string().trim().min(5).max(300),
  /** Fixed API address, or empty when each company enters its own. */
  baseUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(300)]),
  auth: z.enum(CUSTOM_AUTH),
  /** Header or query parameter name for header/query auth. */
  authName: z.string().trim().max(60).regex(/^[A-Za-z0-9_-]*$/).default(''),
  /** Read-only request used by Test connection, relative to the address. */
  testPath: z.union([z.literal(''), z.string().trim().max(300).regex(/^\/[^\s]*$/)]).default(''),
  docsUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(300)]).default(''),
  /** Plain-language setup instructions for the company (one step per line). */
  instructions: z.string().trim().max(1500).default(''),
  /** Extra values each company enters, such as an account id. */
  extraFields: z.array(z.object({ key: z.string().regex(/^[a-z][a-zA-Z0-9]{1,30}$/), label: z.string().trim().min(2).max(60), secret: z.boolean().default(false) }).strict()).max(5).default([]),
}).strict();
export type CustomProviderInput = z.infer<typeof customProviderInput>;

/** Turns a Console-made provider into a definition the hub uses like any other. */
export function customProviderDef(key: string, i: CustomProviderInput): HubProviderDef {
  const fields: HubField[] = [];
  if (!i.baseUrl) fields.push(url('baseUrl', `${i.name} API address`, 'https://api.example.com/v1'));
  for (const f of i.extraFields) fields.push({ key: f.key, label: f.label, kind: f.secret ? 'secret' : 'text', required: true });
  const headers: Record<string, string> = {};
  const query: Record<string, string> = {};
  if (i.auth === 'bearer') { fields.push(secret('token', 'Access token')); headers.Authorization = 'Bearer {{token}}'; }
  if (i.auth === 'header') { fields.push(secret('apiKey', 'API key')); headers[i.authName || 'X-API-Key'] = '{{apiKey}}'; }
  if (i.auth === 'query') { fields.push(secret('apiKey', 'API key')); query[i.authName || 'api_key'] = '{{apiKey}}'; }
  if (i.auth === 'basic') { fields.push(text('username', 'User name'), secret('password', 'Password')); headers.Authorization = 'Basic {{base64:username:password}}'; }
  const base = i.baseUrl || '{{baseUrl}}';
  const lines = i.instructions.split('\n').map((l) => l.trim()).filter(Boolean);
  return {
    key, name: i.name, category: i.category, description: i.description, build: 'connector', tier: 'advanced', custom: true, fields,
    steps: lines.length ? lines.slice(0, 5).map((l, n) => ({ title: `Step ${n + 1}`, body: l })) : steps(i.name, i.auth === 'basic' ? 'a user name and password' : 'an API key', i.docsUrl || undefined),
    docsUrl: i.docsUrl || undefined, api: { base, headers, ...(Object.keys(query).length ? { query } : {}) },
    test: i.testPath ? { method: 'GET', url: `${base}${i.testPath}` } : undefined,
  };
}

// Views -------------------------------------------------------------------------------------------------------------

export type HubConnectionStatus = 'active' | 'error' | 'disconnected' | 'paused';

export interface HubCatalogueItem {
  key: string;
  name: string;
  category: HubCategory;
  categoryName: string;
  description: string;
  build: HubBuild;
  buildLabel: string;
  manageHref: string | null;
  docsUrl: string | null;
  fields: HubField[];
  steps: HubStep[];
  actions: HubAction[];
  tags: string[];
  access: HubAccess;
  accessLabel: string;
  /** Actions SAMPLEDGE switched off for this company. */
  restricted: HubAction[];
  connected: number;
  /** page providers: on or off on their own page. */
  pageOn?: boolean | null;
  custom: boolean;
  /** Messages that need a recipient (SMS, WhatsApp): the label for it; null when the message goes to a fixed place. */
  toLabel: string | null;
}

export interface HubConnectionView {
  id: string;
  provider: string;
  providerName: string;
  category: string;
  build: HubBuild;
  name: string;
  status: HubConnectionStatus;
  statusReason: string | null;
  settings: Record<string, unknown>;
  secrets: Record<string, string | null>;
  share: HubShare;
  actions: HubAction[];
  lastTest: { ok: boolean; message: string; at: string; status: number | null } | null;
  lastUsedAt: string | null;
  createdAt: string;
  createdBy: string | null;
  usageThisMonth: { calls: number; errors: number };
  inboundUrl: string | null;
  /** SampConnect: the address and key hint to paste into SampConnect. */
  extra: Record<string, string | null>;
  access: HubAccess;
}

export interface HubLogView {
  id: string;
  connectionId: string;
  connectionName: string;
  provider: string;
  action: string;
  ok: boolean;
  detail: string | null;
  statusCode: number | null;
  durationMs: number | null;
  by: string | null;
  level: string | null;
  createdAt: string;
}

/** Reads {{field}} placeholders out of a template. */
export function templateFields(t: string): string[] {
  return [...t.matchAll(/\{\{(?:base64:|raw:)?([A-Za-z0-9_:=]+)\}\}/g)].flatMap((m) => m[1]!.split(':').map((s) => s.replace(/^=.*/, ''))).filter(Boolean);
}
