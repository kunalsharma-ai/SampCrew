import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  STUDIO_ART,
  STUDIO_ASSET_KINDS,
  STUDIO_CATEGORIES,
  STUDIO_CATEGORY_INFO,
  studioBrandingInput,
  studioCompanyInput,
  studioDecisionInput,
  studioDistributionInput,
  studioEvent,
  studioLogQuery,
  studioPlatformInput,
  studioPreviewInput,
  studioRuleInput,
  studioSenderInput,
  studioTemplateBody,
  studioTemplateCreate,
  studioTemplateSave,
  studioTestInput,
  studioTogglesInput,
  type StudioAssetKind,
  type StudioLogQuery,
} from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { PlatformRealm, Public, RequireFeature } from '../../platform/authz/decorators';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { sendFile } from '../../platform/export/tabular';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { StorageService } from '../../platform/storage/storage.service';
import { ASSET_MAX_BYTES, EmailStudioService } from './email-studio.service';
import { StudioConsoleService } from './studio-console.service';

const idPipe = new ZodPipe(
  z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9_.:-]+$/i),
);
const formatPipe = new ZodPipe(z.enum(['csv', 'xlsx']));
const logQueryPipe = new ZodPipe(studioLogQuery);
const idsQuery = z.object({ ids: z.string().max(2000) });
const preferencesInput = z
  .object({
    changes: z
      .array(z.object({ category: z.enum(STUDIO_CATEGORIES), subscribed: z.boolean() }).strict())
      .min(1)
      .max(20),
  })
  .strict();
const statusInput = z.object({ status: z.enum(['active', 'inactive']) }).strict();
const ruleTestInput = z.object({ to: z.email().max(254) }).strict();
const consoleTemplateInput = studioTemplateBody.extend({ status: z.enum(['draft', 'active', 'inactive']) }).strict();
const consoleSettingsInput = studioPlatformInput
  .extend({
    brand: z
      .object({
        companyName: z.string().max(160).optional(),
        tagline: z.string().max(200).optional(),
        website: z.string().max(300).optional(),
        email: z.string().max(254).optional(),
        primary: z
          .string()
          .regex(/^#[0-9a-f]{6}$/i)
          .nullable()
          .optional(),
        footerText: z.string().max(600).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** Email Studio for the Super, HR and Employee Workspaces (what each may do is checked in the service). */
@Controller('email-studio')
@RequireFeature('email_studio')
export class EmailStudioController {
  constructor(private readonly studio: EmailStudioService) {}

  @Get('access')
  @Doc({ summary: 'What I may do in Email Studio (level, capabilities, categories) and why not when it is off' })
  access() {
    return this.studio.access();
  }

  @Get('library')
  @Doc({ summary: 'Every SampCrew email (A–L) with its template in use, whether it is sent now and why not, copies and 30-day counts; plus custom templates' })
  library() {
    return this.studio.library();
  }

  @Get('templates/:id')
  @Doc({ summary: 'One template (company id, system:<email> or console:<id>) with its working copy, versions and what I may do with it' })
  template(@Param('id', idPipe) id: string) {
    return this.studio.template(id);
  }

  @Get('defaults/:eventKey')
  @Doc({ summary: 'The default design of a library email (SAMPLEDGE default or built-in), for "Reset to default"' })
  defaultOf(@Param('eventKey', idPipe) eventKey: string) {
    return this.studio.defaultOf(eventKey);
  }

  @Post('templates')
  @Doc({ summary: 'Create a template in my workspace: blank, a copy (sourceId) or my own version of a library email (eventKey)', body: studioTemplateCreate })
  create(@Body(new ZodPipe(studioTemplateCreate)) body: z.infer<typeof studioTemplateCreate>) {
    return this.studio.create(body);
  }

  @Post('templates/:id/duplicate')
  @Doc({ summary: 'Copy a template into a new custom template of my workspace' })
  duplicate(@Param('id', idPipe) id: string) {
    return this.studio.duplicate(id);
  }

  @Put('templates/:id')
  @Doc({ summary: 'Save the editor: draft (live copy unchanged) or activate (live now, or sent for approval)', body: studioTemplateSave })
  save(@Param('id', idPipe) id: string, @Body(new ZodPipe(studioTemplateSave)) body: z.infer<typeof studioTemplateSave>) {
    return this.studio.save(id, body);
  }

  @Post('templates/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Switch my template on or off (off: SampCrew’s standard design is used; the email itself still goes)', body: statusInput })
  setStatus(@Param('id', idPipe) id: string, @Body(new ZodPipe(statusInput)) body: z.infer<typeof statusInput>) {
    return this.studio.setStatus(id, body.status);
  }

  @Post('templates/:id/restore/:version')
  @HttpCode(200)
  @Doc({ summary: 'Put an earlier version back as the working copy' })
  restore(@Param('id', idPipe) id: string, @Param('version', new ZodPipe(z.coerce.number().int().min(1))) version: number) {
    return this.studio.restore(id, version);
  }

  @Delete('templates/:id')
  @Doc({ summary: 'Delete my template (for a library email: back to the default). Built-in and SAMPLEDGE templates cannot be deleted' })
  remove(@Param('id', idPipe) id: string) {
    return this.studio.remove(id);
  }

  @Post('templates/:id/test')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Doc({ summary: 'Send the working copy to up to 5 addresses through the company’s real mail route; returns the queued email ids', body: studioTestInput })
  test(@Param('id', idPipe) id: string, @Body(new ZodPipe(studioTestInput)) body: z.infer<typeof studioTestInput>) {
    return this.studio.test(id, body.to);
  }

  @Get('messages')
  @Doc({ summary: 'Real delivery status of emails I queued (test sends, rule tests): queued, sent, failed, bounced, skipped, with the reason', query: idsQuery })
  messages(@Query(new ZodPipe(idsQuery)) q: z.infer<typeof idsQuery>) {
    return this.studio.messages(q.ids.split(',').filter(Boolean));
  }

  @Post('preview')
  @HttpCode(200)
  @Doc({ summary: 'Render a template (sample data, or a real person’s data) to HTML and text', body: studioPreviewInput })
  preview(@Body(new ZodPipe(studioPreviewInput)) body: z.infer<typeof studioPreviewInput>) {
    return this.studio.preview(body);
  }

  @Get('people')
  @Doc({ summary: 'People to preview an email as (Super Workspace)', query: z.object({ q: z.string() }) })
  people(@Query('q') q = '') {
    return this.studio.people(String(q).slice(0, 80));
  }

  @Get('approvals')
  @Doc({ summary: 'HR and Employee Workspace templates waiting for the Super Workspace’s approval' })
  approvals() {
    return this.studio.approvals();
  }

  @Post('approvals/:id')
  @HttpCode(200)
  @Doc({ summary: 'Approve (goes live) or send back a template', body: studioDecisionInput })
  decide(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(studioDecisionInput)) body: z.infer<typeof studioDecisionInput>) {
    return this.studio.decide(id, body.approve, body.note);
  }

  @Put('toggles')
  @Doc({ summary: 'Switch emails on, off or back to default (security emails cannot be switched off)', body: studioTogglesInput })
  toggles(@Body(new ZodPipe(studioTogglesInput)) body: z.infer<typeof studioTogglesInput>) {
    return this.studio.toggles(body.changes);
  }

  @Get('distribution')
  @Doc({ summary: 'What the Super Workspace hands to the HR and Employee Workspaces, approvals and tracking, within the Console’s limits' })
  distribution() {
    return this.studio.distribution();
  }

  @Put('distribution')
  @Doc({ summary: 'Hand Email Studio capabilities and categories to the HR and Employee Workspaces', body: studioDistributionInput })
  saveDistribution(@Body(new ZodPipe(studioDistributionInput)) body: z.infer<typeof studioDistributionInput>) {
    return this.studio.saveDistribution(body);
  }

  @Get('branding')
  @Doc({ summary: 'Company Branding & Email Identity: the saved form, the result and the uploaded pictures' })
  branding() {
    return this.studio.branding();
  }

  @Put('branding')
  @Doc({ summary: 'Save the branding of my workspace (Super: the company; HR Workspace: its own when handed branding)', body: studioBrandingInput })
  saveBranding(@Body(new ZodPipe(studioBrandingInput)) body: z.infer<typeof studioBrandingInput>) {
    return this.studio.saveBranding(body);
  }

  @Post('assets/:kind')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ASSET_MAX_BYTES, files: 1 } }))
  @Doc({ summary: 'Upload a picture (multipart/form-data: file). PNG, JPEG or GIF up to 2 MB. Kinds: logo, header, banner, footer, signature, letterhead, image' })
  upload(@Param('kind', new ZodPipe(z.enum(STUDIO_ASSET_KINDS))) kind: StudioAssetKind, @UploadedFile() file?: { mimetype: string; size: number; buffer: Buffer; originalname?: string }) {
    return this.studio.uploadAsset(kind, file);
  }

  @Delete('assets/:id')
  @Doc({ summary: 'Delete an uploaded picture that no branding uses' })
  removeAsset(@Param('id', UuidPipe) id: string) {
    return this.studio.removeAsset(id);
  }

  @Get('senders')
  @Doc({ summary: 'Sender name, reply-to and signature per level; the sending address and domain check (Super Workspace only). No SMTP details' })
  senders() {
    return this.studio.senders();
  }

  @Put('senders')
  @Doc({ summary: 'Save the sender identity of a level', body: studioSenderInput })
  saveSender(@Body(new ZodPipe(studioSenderInput)) body: z.infer<typeof studioSenderInput>) {
    return this.studio.saveSender(body);
  }

  @Post('senders/check-domain')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Doc({ summary: 'Look up SPF, DKIM and DMARC of the company’s sending domain in public DNS' })
  checkDomain() {
    return this.studio.checkDomain();
  }

  @Get('rules')
  @Doc({ summary: 'Email Automation Rules of my workspace with their numbers' })
  rules() {
    return this.studio.rules();
  }

  @Post('rules')
  @Doc({ summary: 'Create an automation rule', body: studioRuleInput })
  createRule(@Body(new ZodPipe(studioRuleInput)) body: z.infer<typeof studioRuleInput>) {
    return this.studio.createRule(body);
  }

  @Put('rules/:id')
  @Doc({ summary: 'Change an automation rule (enable/disable included)', body: studioRuleInput })
  updateRule(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(studioRuleInput)) body: z.infer<typeof studioRuleInput>) {
    return this.studio.updateRule(id, body);
  }

  @Delete('rules/:id')
  @Doc({ summary: 'Delete an automation rule' })
  removeRule(@Param('id', UuidPipe) id: string) {
    return this.studio.removeRule(id);
  }

  @Post('rules/:id/test')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Doc({ summary: 'Run the rule once now as if its activity happened to me, and email the result to one address', body: ruleTestInput })
  testRule(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(ruleTestInput)) body: z.infer<typeof ruleTestInput>) {
    return this.studio.testRule(id, body.to);
  }

  @Get('logs')
  @Doc({ summary: 'Email Analytics & Logs: the delivery log in my scope, filtered', query: studioLogQuery })
  logs(@Query(logQueryPipe) q: StudioLogQuery) {
    return this.studio.logs(q);
  }

  @Get('analytics')
  @Doc({ summary: 'Totals and breakdowns (day, category, template, HR Workspace, automation rule) in my scope', query: studioLogQuery })
  analytics(@Query(logQueryPipe) q: StudioLogQuery) {
    return this.studio.analytics(q);
  }

  @Get('logs/export.:format')
  @Doc({ summary: 'The delivery log as CSV or Excel (up to 50,000 rows)', query: studioLogQuery })
  async exportLogs(@Param('format', formatPipe) format: 'csv' | 'xlsx', @Query(logQueryPipe) q: StudioLogQuery, @Res() res: Response) {
    sendFile(res, await this.studio.exportLogs(q, format), format, 'Email log');
  }
}

/** Every person's own emails and unsubscribe preferences (any level). */
@Controller('email-studio/mine')
@RequireFeature('email_studio')
export class MyEmailsController {
  constructor(private readonly studio: EmailStudioService) {}

  @Get('history')
  @Doc({ summary: 'Emails SampCrew sent me, with their real status', query: studioLogQuery })
  history(@Query(logQueryPipe) q: StudioLogQuery) {
    return this.studio.myHistory(q);
  }

  @Get('preferences')
  @Doc({ summary: 'Optional email categories I receive or unsubscribed from (security and essential emails always come)' })
  preferences() {
    return this.studio.myPreferences();
  }

  @Put('preferences')
  @Doc({ summary: 'Subscribe to or unsubscribe from optional email categories', body: preferencesInput })
  savePreferences(@Body(new ZodPipe(preferencesInput)) body: z.infer<typeof preferencesInput>) {
    return this.studio.saveMyPreferences(body.changes);
  }
}

const ART_DIR = [
  resolve(__dirname, '../../../assets/email-art'),
  resolve(__dirname, '../../assets/email-art'),
  resolve(process.cwd(), 'assets/email-art'),
  resolve(process.cwd(), 'apps/api/assets/email-art'),
].find((d) => existsSync(d));
const ART = new Map<string, Buffer>();
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const tokenPipe = new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{8,64}$/));
const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;font-family:Segoe UI,Arial,sans-serif;background:#f1f5f9;color:#0f172a;display:grid;place-items:center;min-height:100vh}.c{background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(15,23,42,.08);padding:32px;max-width:440px;margin:16px}h1{font-size:20px;margin:0 0 8px}p{color:#475569;line-height:1.5}button{background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-size:15px;cursor:pointer}</style></head><body><div class="c">${body}</div></body></html>`;

/**
 * Links inside emails: illustrations, uploaded pictures, the open pixel, tracked clicks and unsubscribe. Public (email
 * clients and recipients are not signed in); each works only with the random token of one email or picture.
 */
@Controller('email-links')
@Public()
export class EmailLinksController {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  @Get('art/:name')
  @Header('cache-control', 'public, max-age=604800, immutable')
  @Doc({ summary: 'A built-in Email Studio illustration (PNG)' })
  art(@Param('name', new ZodPipe(z.string().regex(/^[a-z]+\.png$/))) name: string, @Res() res: Response) {
    const key = name.replace(/\.png$/, '');
    if (!(STUDIO_ART as readonly string[]).includes(key) || !ART_DIR) return res.status(404).end();
    let buf = ART.get(key);
    if (!buf) {
      buf = readFileSync(resolve(ART_DIR, `${key}.png`));
      ART.set(key, buf);
    }
    res.setHeader('content-type', 'image/png');
    res.send(buf);
  }

  @Get('asset/:token')
  @Doc({ summary: 'An uploaded branding picture (logo, header, banner…)' })
  async asset(@Param('token', tokenPipe) token: string, @Res() res: Response) {
    const a = await this.db.platform((tx) => tx.collection('email_studio_assets').findOne({ public_token: token }, { projection: { storage_key: 1, content_type: 1 } }));
    if (!a) return res.status(404).end();
    const f = await this.storage.open(a.storage_key as string);
    res.setHeader('content-type', a.content_type as string);
    res.setHeader('cache-control', 'public, max-age=86400');
    res.setHeader('x-content-type-options', 'nosniff');
    f.stream.pipe(res);
  }

  @Get('o/:file')
  @Doc({ summary: 'Open pixel of one email (counts an open when tracking is on)' })
  async open(@Param('file', new ZodPipe(z.string().regex(/^[A-Za-z0-9_-]{8,64}\.gif$/))) file: string, @Res() res: Response) {
    const token = file.replace(/\.gif$/, '');
    await this.db
      .platform(async (tx) => {
        const m = await tx.collection('email_messages').findOne({ track_token: token }, { projection: { id: 1, opened_at: 1 } });
        if (m) await tx.collection('email_messages').updateOne({ id: m.id }, { $inc: { open_count: 1 }, ...(m.opened_at ? {} : { $set: { opened_at: new Date() } }) });
      })
      .catch(() => undefined);
    res.setHeader('content-type', 'image/gif');
    res.setHeader('cache-control', 'no-store, private');
    res.send(PIXEL);
  }

  @Get('c/:token/:i')
  @Doc({ summary: 'A tracked link of one email: counts the click and goes to the link' })
  async click(@Param('token', tokenPipe) token: string, @Param('i', new ZodPipe(z.coerce.number().int().min(0).max(200))) i: number, @Res() res: Response) {
    const url = await this.db.platform(async (tx) => {
      const m = await tx.collection('email_messages').findOne({ track_token: token }, { projection: { id: 1, track_links: 1, clicked_at: 1, opened_at: 1 } });
      const link = (m?.track_links as string[] | undefined)?.[i];
      if (!m || !link) return null;
      await tx
        .collection('email_messages')
        .updateOne({ id: m.id }, { $inc: { click_count: 1 }, $set: { ...(m.clicked_at ? {} : { clicked_at: new Date() }), ...(m.opened_at ? {} : { opened_at: new Date() }) } });
      return link;
    });
    if (!url || !/^(https?:|mailto:|tel:)/i.test(url)) return res.status(404).send(page('Link not found', '<h1>Link not found</h1><p>This link is no longer available.</p>'));
    res.redirect(302, url);
  }

  private async unsubscribeTarget(token: string) {
    return this.db.platform(async (tx) => {
      const m = await tx.collection('email_messages').findOne({ track_token: token }, { projection: { tenant_id: 1, to_email: 1, studio_event: 1, studio_category: 1 } });
      const e = m?.studio_event ? studioEvent(m.studio_event as string) : undefined;
      if (!m || !m.tenant_id || !e || e.security || e.essential) return null;
      const tenant = await tx.collection('tenants').findOne({ id: m.tenant_id }, { projection: { name: 1 } });
      return {
        tenantId: m.tenant_id as string,
        email: String(m.to_email).toLowerCase(),
        category: e.category,
        label: STUDIO_CATEGORY_INFO[e.category].label,
        company: (tenant?.name as string | undefined) ?? 'your company',
      };
    });
  }

  @Get('u/:token')
  @Doc({ summary: 'Unsubscribe page of one email (asks to confirm)' })
  async unsubscribePage(@Param('token', tokenPipe) token: string, @Res() res: Response) {
    const t = await this.unsubscribeTarget(token);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (!t)
      return res.status(404).send(page('Unsubscribe', '<h1>Nothing to unsubscribe from</h1><p>This link is not valid, or the email was one you always receive (security and essential emails).</p>'));
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    res.send(
      page(
        'Unsubscribe',
        `<h1>Unsubscribe from ${esc(t.label)} emails?</h1><p>${esc(t.email)} will stop getting optional ${esc(t.label.toLowerCase())} emails from ${esc(t.company)} through SampCrew. Security and essential emails still come.</p><form method="post"><button type="submit">Unsubscribe</button></form>`,
      ),
    );
  }

  @Post('u/:token')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Doc({ summary: 'Unsubscribe (one-click, RFC 8058, or from the page)' })
  async unsubscribe(@Param('token', tokenPipe) token: string, @Res() res: Response) {
    const t = await this.unsubscribeTarget(token);
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (!t) return res.status(404).send(page('Unsubscribe', '<h1>Nothing to unsubscribe from</h1><p>This link is not valid.</p>'));
    await this.db.platform(async (tx) => {
      if (!(await tx.collection('email_studio_unsubscribes').exists({ tenant_id: t.tenantId, email: t.email, category: t.category }))) {
        await tx.collection('email_studio_unsubscribes').insert({ tenant_id: t.tenantId, email: t.email, category: t.category, source: 'link' });
      }
    });
    res.send(page('Unsubscribed', `<h1>You are unsubscribed</h1><p>You will not get optional ${t.label.toLowerCase()} emails any more. You can change this in SampCrew under My emails.</p>`));
  }
}

/** Email Studio in the Console (SAMPLEDGE). */
@Controller('platform/email-studio')
export class ConsoleEmailStudioController {
  constructor(private readonly studio: StudioConsoleService) {}

  @PlatformRealm('settings:manage')
  @Get('settings')
  @Doc({ summary: 'Email Studio global switch, level ceilings, transfer, branding/HTML allowance, disabled categories and emails, daily limit' })
  settings() {
    return this.studio.settings();
  }

  @PlatformRealm('settings:manage')
  @Put('settings')
  @Doc({ summary: 'Save the Email Studio global settings (audited)', body: consoleSettingsInput })
  saveSettings(@Body(new ZodPipe(consoleSettingsInput)) body: z.infer<typeof consoleSettingsInput>) {
    return this.studio.saveSettings(body);
  }

  @PlatformRealm('settings:manage')
  @Get('companies')
  @Doc({ summary: 'Every company: Email Studio on or off and why, its overrides and 30-day email counts' })
  companies() {
    return this.studio.companies();
  }

  @PlatformRealm('settings:manage')
  @Put('companies/:id')
  @Doc({ summary: 'Turn Email Studio on or off for one company and set its own limits', body: studioCompanyInput })
  saveCompany(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(studioCompanyInput)) body: z.infer<typeof studioCompanyInput>) {
    return this.studio.saveCompany(id, body);
  }

  @PlatformRealm('settings:manage')
  @Get('templates')
  @Doc({ summary: 'Default templates for every company (built-in or changed by SAMPLEDGE)' })
  templates() {
    return this.studio.templates();
  }

  @PlatformRealm('settings:manage')
  @Get('templates/:eventKey')
  @Doc({ summary: 'One default template' })
  template(@Param('eventKey', idPipe) eventKey: string) {
    return this.studio.template(eventKey);
  }

  @PlatformRealm('settings:manage')
  @Put('templates/:eventKey')
  @Doc({ summary: 'Save the default template of a library email for every company that has not made its own', body: consoleTemplateInput })
  saveTemplate(@Param('eventKey', idPipe) eventKey: string, @Body(new ZodPipe(consoleTemplateInput)) body: z.infer<typeof consoleTemplateInput>) {
    return this.studio.saveTemplate(eventKey, body);
  }

  @PlatformRealm('settings:manage')
  @Delete('templates/:eventKey')
  @Doc({ summary: 'Back to the built-in default template' })
  resetTemplate(@Param('eventKey', idPipe) eventKey: string) {
    return this.studio.resetTemplate(eventKey);
  }

  @PlatformRealm('settings:manage')
  @Post('preview')
  @HttpCode(200)
  @Doc({ summary: 'Render a default template with sample data', body: studioTemplateBody })
  preview(@Body(new ZodPipe(studioTemplateBody)) body: z.infer<typeof studioTemplateBody>) {
    return this.studio.preview(body);
  }

  @PlatformRealm('reports:read')
  @Get('logs')
  @Doc({ summary: 'Delivery log across companies (tenantId filters one company; none: SampCrew’s own emails)', query: studioLogQuery })
  logs(@Query(logQueryPipe) q: StudioLogQuery) {
    return this.studio.logs(q);
  }

  @PlatformRealm('reports:read')
  @Get('analytics')
  @Doc({ summary: 'Delivery totals and breakdowns across companies', query: studioLogQuery })
  analytics(@Query(logQueryPipe) q: StudioLogQuery) {
    return this.studio.analytics(q);
  }

  @PlatformRealm('reports:read')
  @Get('logs/export.:format')
  @Doc({ summary: 'Delivery log across companies as CSV or Excel', query: studioLogQuery })
  async exportLogs(@Param('format', formatPipe) format: 'csv' | 'xlsx', @Query(logQueryPipe) q: StudioLogQuery, @Res() res: Response) {
    sendFile(res, await this.studio.exportLogs(q, format), format, 'Email log');
  }

  @PlatformRealm('reports:read')
  @Get('audit')
  @Doc({ summary: 'Every Email Studio change in every company and the Console', query: z.object({ page: z.coerce.number().optional() }) })
  audit(@Query('page') pageNo?: string) {
    return this.studio.auditTrail(Math.max(1, Math.min(1000, Number(pageNo) || 1)));
  }
}
