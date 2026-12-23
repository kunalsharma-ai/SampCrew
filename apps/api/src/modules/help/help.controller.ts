import { Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Param, Post, Put, Query, Res, UploadedFile as File, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  COMM_FILE_MAX_BYTES,
  helpAnalyticsQuery,
  helpArticleInput,
  helpAssignInput,
  helpConvertInput,
  helpFeedbackReviewInput,
  helpNoticeInput,
  helpNoticeUpdateInput,
  helpOrgArticleInput,
  helpOrgSettingsInput,
  helpReviewInput,
  helpWalkthroughDoneInput,
  helpWalkthroughInput,
  type HelpAnalyticsQuery,
  type HelpConvertInput,
  type HelpNoticeInput,
  type HelpOrgArticleInput,
  type HelpOrgSettings,
  type HelpWalkthroughInput,
  helpCategoryInput,
  helpEscalateInput,
  helpFeedbackInput,
  helpProgressInput,
  helpQueryCategoryInput,
  helpQueryInput,
  helpQueryListQuery,
  helpRateInput,
  helpReplyInput,
  helpSearchQuery,
  helpSettingsInput,
  helpStatusInput,
  type HelpArticleInput,
  type HelpCategoryInput,
  type HelpQueryCategoryInput,
  type HelpQueryInput,
  type HelpQueryListQuery,
  type HelpReplyInput,
  type HelpSearchQuery,
  type HelpSettings,
} from '@crew/contracts';
import { z } from 'zod';
import { AllowWhenLocked, PlatformRealm, Public } from '../../platform/authz/decorators';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import type { UploadedFile } from '../documents/documents.service';
import { requestContext } from '../../platform/context/request-context';
import { HelpAnalyticsService } from './help-analytics.service';
import { HELP_MEDIA_MAX_BYTES, HelpContentService } from './help-content.service';
import { HelpNoticesService } from './help-notices.service';
import { HelpOrgService, orgSettingsIn } from './help-org.service';
import { HelpQueriesService } from './help-queries.service';

const slugParam = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
const statusOnly = z.object({ status: z.enum(['published', 'draft', 'archived']), notify: z.boolean().default(false) });
const orgStatus = z.object({ status: z.enum(['draft', 'archived']) });
const adminAssign = z.object({ assigneeId: z.uuid().nullable() });
const suggestQuery = z.object({ q: z.string().trim().max(200).default('') });
const pageQuery = z.object({ path: z.string().trim().min(1).max(300).regex(/^\/[^\s]*$/) });
const viewBody = z.object({ view: z.enum(['embed', 'tab']).default('tab') });
const feedbackListQuery = z.object({ reviewed: z.enum(['true', 'false']).optional() });
const mediaUpload = FileInterceptor('file', { limits: { fileSize: HELP_MEDIA_MAX_BYTES, files: 1 } });

/**
 * Help & Support for workspace members: the help centre filtered for the person, Raise a Query and the queries
 * inbox. Every plan has it (the foundation). The three feature parts close these routes when a level switched them off
 * (core_hr.help_centre for /help, core_hr.help_queries for /help/queries and /help/files, core_hr.help_inbox for
 * /help/inbox), and the service checks who may see each query. It keeps working while a workspace is read-only, since
 * that is when people most need help.
 */
@Controller('help')
@AllowWhenLocked()
export class HelpController {
  constructor(
    private readonly content: HelpContentService,
    private readonly queries: HelpQueriesService,
    private readonly db: DatabaseService,
    private readonly notices: HelpNoticesService,
    private readonly org: HelpOrgService,
  ) {}

  @Get()
  @Doc({ summary: 'The help centre for you: categories, featured and popular articles, recently updated, notices, your queries and what you may manage' })
  async home() {
    const home = await this.content.home();
    return this.db.tenant(async (tx) => {
      const queries = await this.queries.summaryIn(tx);
      const v = await this.content.tenantViewer(tx);
      const notices = await this.notices.noticesIn(tx, v);
      const settings = v.level === 'super' ? await orgSettingsIn(tx, tx.tenantId) : null;
      const manage = { content: !!settings && settings.publish !== 'off', publish: settings && settings.publish !== 'off' ? settings.publish : null };
      return { ...home, queries, notices, manage };
    });
  }

  @Get('suggest')
  @Doc({ summary: 'Search suggestions as you type (titles of articles you can see)', query: suggestQuery })
  suggest(@Query(new ZodPipe(suggestQuery)) q: z.infer<typeof suggestQuery>) {
    return this.content.suggest(q.q);
  }

  @Get('notices')
  @Doc({ summary: 'System status: known issues, maintenance and resolved bugs for you (current first, then the last 30 days)' })
  noticeList() {
    return this.notices.notices();
  }

  @Get('walkthroughs')
  @Doc({ summary: 'Walkthroughs you can take, with whether you have seen each (to replay one)' })
  walkthroughs() {
    return this.notices.mine();
  }

  @Get('walkthroughs/page')
  @Doc({ summary: 'The walkthrough for a page you opened, and whether you already went through it', query: pageQuery })
  walkthroughForPage(@Query(new ZodPipe(pageQuery)) q: z.infer<typeof pageQuery>) {
    return this.notices.forPage(q.path);
  }

  @Put('walkthroughs/done')
  @Doc({ summary: 'Mark a walkthrough completed or dismissed (it is not shown again until its steps change)', body: helpWalkthroughDoneInput })
  walkthroughDone(@Body(new ZodPipe(helpWalkthroughDoneInput)) body: z.infer<typeof helpWalkthroughDoneInput>) {
    return this.notices.done(body.key, body.version, body.outcome);
  }

  // Company help content (Super Workspace, when the Console allows it) ---------------------------------------

  @Get('manage')
  @Doc({ summary: "Super Workspace: what your company may publish, its own help articles and the categories" })
  orgHome() {
    return this.org.manageHome();
  }

  @Get('manage/articles/:id')
  @Doc({ summary: "Super Workspace: one of your company's help articles, for editing" })
  orgArticle(@Param('id', UuidPipe) id: string) {
    return this.org.editorView(id);
  }

  @Post('manage/articles')
  @Doc({ summary: "Super Workspace: write a help article for your company (draft, submit for approval, or publish when allowed)", body: helpOrgArticleInput })
  orgCreate(@Body(new ZodPipe(helpOrgArticleInput)) body: HelpOrgArticleInput) {
    return this.org.create(body);
  }

  @Put('manage/articles/:id')
  @Doc({ summary: "Super Workspace: change your company's help article", body: helpOrgArticleInput })
  orgUpdate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpOrgArticleInput)) body: HelpOrgArticleInput) {
    return this.org.update(id, body);
  }

  @Put('manage/articles/:id/status')
  @Doc({ summary: "Super Workspace: unpublish (draft) or archive your company's help article", body: orgStatus })
  orgStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(orgStatus)) body: z.infer<typeof orgStatus>) {
    return this.org.setStatus(id, body.status);
  }

  @Delete('manage/articles/:id')
  @Doc({ summary: "Super Workspace: delete your company's help article" })
  orgDelete(@Param('id', UuidPipe) id: string) {
    return this.org.remove(id);
  }

  @Post('manage/media')
  @UseInterceptors(mediaUpload)
  @Doc({ summary: 'Super Workspace: upload a picture for a help article (PNG, JPEG, WebP or GIF, up to 5 MB)' })
  async orgMedia(@File() file?: UploadedFile) {
    await this.org.manageHome();
    const a = requestContext.tenantActor();
    return this.content.uploadMedia(file, { membershipId: a.membershipId, tenantId: a.tenantId });
  }

  @Get('search')
  @Doc({ summary: 'Search the help articles you can see: feature and module names, questions, error messages and instructions', query: helpSearchQuery })
  search(@Query(new ZodPipe(helpSearchQuery)) q: HelpSearchQuery) {
    return this.content.search(q);
  }

  @Get('categories/:key')
  @Doc({ summary: 'One help category with its subcategories and articles (only what you can see)' })
  category(@Param('key', new ZodPipe(slugParam)) key: string) {
    return this.content.category(key);
  }

  @Get('articles/:slug')
  @Doc({ summary: 'One help article (counted as viewed by you), with related articles, its helpful votes and your tutorial progress' })
  article(@Param('slug', new ZodPipe(slugParam)) slug: string) {
    return this.content.article(slug);
  }

  @Put('articles/:slug/feedback')
  @Doc({ summary: 'Was this article helpful? (your answer, changeable)', body: helpFeedbackInput })
  feedback(@Param('slug', new ZodPipe(slugParam)) slug: string, @Body(new ZodPipe(helpFeedbackInput)) body: z.infer<typeof helpFeedbackInput>) {
    return this.content.feedback(slug, body.helpful, body.comment ?? null);
  }

  @Put('articles/:slug/progress')
  @Doc({ summary: 'Mark a step of a guide or tutorial done (or not done); progress is saved for you', body: helpProgressInput })
  progress(@Param('slug', new ZodPipe(slugParam)) slug: string, @Body(new ZodPipe(helpProgressInput)) body: z.infer<typeof helpProgressInput>) {
    return this.content.progress(slug, body.step, body.done);
  }

  // Raise a Query ---------------------------------------------------------------------------------------------

  @Get('queries/form')
  @Doc({ summary: 'What the Raise a Query form needs: categories (Other last), settings and your contact details from your account' })
  async form() {
    const cats = await this.queries.queryCategories();
    const contact = await this.queries.contact();
    return { categories: cats.items, settings: cats.settings, contact };
  }

  @Post('files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: COMM_FILE_MAX_BYTES, files: 1 } }))
  @Doc({ summary: 'Upload a screenshot or file for a query or reply (multipart/form-data: file). Up to 10 MB.' })
  upload(@File() file?: UploadedFile) {
    return this.queries.upload(file);
  }

  @Post('queries')
  @Doc({ summary: 'Raise a query: category (or Other), subject, description, page or feature, attachments. Returns its ticket ID', body: helpQueryInput })
  raise(@Body(new ZodPipe(helpQueryInput)) body: HelpQueryInput) {
    return this.queries.raise(body);
  }

  @Get('queries')
  @Doc({ summary: 'The queries you raised, newest activity first, with counts by status', query: helpQueryListQuery })
  mine(@Query(new ZodPipe(helpQueryListQuery)) q: HelpQueryListQuery) {
    return this.queries.mine(q);
  }

  @Get('queries/:id')
  @Doc({ summary: 'One query you raised or handle, with its conversation (marks it seen)' })
  get(@Param('id', UuidPipe) id: string) {
    return this.queries.get(id);
  }

  @Post('queries/:id/replies')
  @Doc({ summary: 'Reply on a query (raiser: add information; handler: answer, or an internal note, optionally with a status)', body: helpReplyInput })
  reply(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpReplyInput)) body: HelpReplyInput) {
    return this.queries.reply(id, body);
  }

  @Put('queries/:id/status')
  @Doc({ summary: 'Change the status. Handlers: any status. The raiser: close it, or reopen a resolved query within the allowed days', body: helpStatusInput })
  status(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpStatusInput)) body: z.infer<typeof helpStatusInput>) {
    return this.queries.status(id, body.status, body.note);
  }

  @Post('queries/:id/rating')
  @HttpCode(200)
  @Doc({ summary: 'Rate the answer to your resolved query (1 to 5)', body: helpRateInput })
  rate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpRateInput)) body: z.infer<typeof helpRateInput>) {
    return this.queries.rate(id, body.rating, body.comment);
  }

  @Post('queries/:id/connect')
  @HttpCode(200)
  @Doc({ summary: "Open the question's SampConnect conversation (one-minute, one-use address signed in as you)", body: viewBody })
  connect(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(viewBody)) body: z.infer<typeof viewBody>) {
    return this.queries.connectLaunch(id, body.view);
  }

  @Post('queries/:id/files/:fileId/link')
  @Doc({ summary: 'A short-lived download link for a file on a query you can see' })
  fileLink(@Param('id', UuidPipe) id: string, @Param('fileId', UuidPipe) fileId: string) {
    return this.queries.fileLink(id, fileId);
  }

  // Queries inbox (HR Workspace and Super Workspace) ----------------------------------------------------------

  @Get('inbox')
  @Doc({ summary: 'Queries you handle: HR Workspace for its people, Super Workspace for HR Workspaces and the whole company', query: helpQueryListQuery })
  inbox(@Query(new ZodPipe(helpQueryListQuery)) q: HelpQueryListQuery) {
    return this.queries.inbox(q);
  }

  @Get('inbox/:id')
  @Doc({ summary: 'One query you handle (same as /help/queries/:id, under the inbox part)' })
  inboxGet(@Param('id', UuidPipe) id: string) {
    return this.queries.get(id);
  }

  @Post('inbox/:id/replies')
  @Doc({ summary: 'Answer a query you handle, or add an internal note', body: helpReplyInput })
  inboxReply(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpReplyInput)) body: HelpReplyInput) {
    return this.queries.reply(id, body);
  }

  @Put('inbox/:id/status')
  @Doc({ summary: 'Set the status of a query you handle', body: helpStatusInput })
  inboxStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpStatusInput)) body: z.infer<typeof helpStatusInput>) {
    return this.queries.status(id, body.status, body.note);
  }

  @Put('inbox/:id/assignee')
  @Doc({ summary: 'Assign a query you handle to yourself or a colleague who handles it (null removes the assignee)', body: helpAssignInput })
  inboxAssign(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpAssignInput)) body: z.infer<typeof helpAssignInput>) {
    return this.queries.assign(id, body.assigneeId);
  }

  @Post('inbox/:id/connect')
  @HttpCode(200)
  @Doc({ summary: "Open the SampConnect conversation of a question you handle", body: viewBody })
  inboxConnect(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(viewBody)) body: z.infer<typeof viewBody>) {
    return this.queries.connectLaunch(id, body.view);
  }

  @Post('inbox/:id/escalate')
  @HttpCode(200)
  @Doc({ summary: 'Escalate a query to the level above: HR Workspace to Super Workspace, Super Workspace to SampCrew Support', body: helpEscalateInput })
  inboxEscalate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpEscalateInput)) body: z.infer<typeof helpEscalateInput>) {
    return this.queries.escalate(id, body.reason);
  }
}

/** The Console's own help centre (Console Admin content) and the Help & Support manager. */
@Controller('platform/help')
export class PlatformHelpController {
  constructor(
    private readonly content: HelpContentService,
    private readonly queries: HelpQueriesService,
    private readonly notices: HelpNoticesService,
    private readonly org: HelpOrgService,
    private readonly analyticsService: HelpAnalyticsService,
  ) {}

  @PlatformRealm()
  @Get('notices')
  @Doc({ summary: 'System status as Console Admins see it (every notice for the Console level)' })
  noticeFeed() {
    return this.notices.consoleNotices();
  }

  @PlatformRealm()
  @Get('suggest')
  @Doc({ summary: 'Search suggestions in the Console Admin help', query: suggestQuery })
  suggest(@Query(new ZodPipe(suggestQuery)) q: z.infer<typeof suggestQuery>) {
    return this.content.consoleSuggest(q.q);
  }

  @PlatformRealm()
  @Get()
  @Doc({ summary: 'The help centre for Console Admins' })
  async home() {
    const home = await this.content.consoleHome();
    const notices = await this.notices.consoleNotices();
    return { ...home, notices, manage: { content: false, publish: null }, queries: { raise: false, open: 0, inbox: true, waiting: (await this.queries.consoleWaiting()).waiting } };
  }

  @PlatformRealm()
  @Get('search')
  @Doc({ summary: 'Search the Console Admin help', query: helpSearchQuery })
  search(@Query(new ZodPipe(helpSearchQuery)) q: HelpSearchQuery) {
    return this.content.consoleSearch(q);
  }

  @PlatformRealm()
  @Get('categories/:key')
  @Doc({ summary: 'One Console Admin help category' })
  category(@Param('key', new ZodPipe(slugParam)) key: string) {
    return this.content.consoleCategory(key);
  }

  @PlatformRealm()
  @Get('articles/:slug')
  @Doc({ summary: 'One Console Admin help article' })
  article(@Param('slug', new ZodPipe(slugParam)) slug: string) {
    return this.content.consoleArticle(slug);
  }

  // Content manager -------------------------------------------------------------------------------------------

  @PlatformRealm('help:manage')
  @Get('manage')
  @Doc({ summary: 'Every help category, article (drafts too, with views and helpful votes), query category and the settings' })
  manage() {
    return this.content.manageList();
  }

  @PlatformRealm('help:manage')
  @Get('manage/insights')
  @Doc({ summary: 'Most read articles with helpful votes, queries by status and top query categories across all companies' })
  insights() {
    return this.content.insights();
  }

  @PlatformRealm('help:manage')
  @Post('manage/categories')
  @Doc({ summary: 'Create a help category or subcategory', body: helpCategoryInput })
  createCategory(@Body(new ZodPipe(helpCategoryInput)) body: HelpCategoryInput) {
    return this.content.createCategory(body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/categories/:id')
  @Doc({ summary: 'Change a help category (a built-in one is then never changed by updates)', body: helpCategoryInput })
  updateCategory(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpCategoryInput)) body: HelpCategoryInput) {
    return this.content.updateCategory(id, body);
  }

  @PlatformRealm('help:manage')
  @Delete('manage/categories/:id')
  @Doc({ summary: 'Delete an empty help category' })
  deleteCategory(@Param('id', UuidPipe) id: string) {
    return this.content.deleteCategory(id);
  }

  @PlatformRealm('help:manage')
  @Get('manage/articles/:id')
  @Doc({ summary: 'One help article as stored, for editing' })
  manageArticle(@Param('id', UuidPipe) id: string) {
    return this.content.manageArticle(id);
  }

  @PlatformRealm('help:manage')
  @Post('manage/articles')
  @Doc({ summary: 'Create a FAQ, guide, tutorial, troubleshooting article or quick start', body: helpArticleInput })
  createArticle(@Body(new ZodPipe(helpArticleInput)) body: HelpArticleInput) {
    return this.content.createArticle(body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/articles/:id')
  @Doc({ summary: 'Change a help article', body: helpArticleInput })
  updateArticle(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpArticleInput)) body: HelpArticleInput) {
    return this.content.updateArticle(id, body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/articles/:id/status')
  @Doc({ summary: 'Publish, unpublish (draft) or archive a help article (notify: tell the people who can read it)', body: statusOnly })
  articleStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(statusOnly)) body: z.infer<typeof statusOnly>) {
    return this.content.setArticleStatus(id, body.status, body.notify);
  }

  @PlatformRealm('help:manage')
  @Get('manage/articles/:id/preview')
  @Doc({ summary: 'Preview a help article exactly as readers will see it, whatever its status' })
  preview(@Param('id', UuidPipe) id: string) {
    return this.content.preview(id);
  }

  @PlatformRealm('help:manage')
  @Post('manage/articles/:id/duplicate')
  @Doc({ summary: 'Copy a help article as a new draft' })
  duplicate(@Param('id', UuidPipe) id: string) {
    return this.content.duplicateArticle(id);
  }

  @PlatformRealm('help:manage')
  @Get('manage/articles/:id/revisions')
  @Doc({ summary: 'Version history of a help article' })
  revisions(@Param('id', UuidPipe) id: string) {
    return this.content.revisions(id);
  }

  @PlatformRealm('help:manage')
  @Post('manage/articles/:id/revisions/:revisionId/restore')
  @HttpCode(200)
  @Doc({ summary: 'Restore an earlier version of a help article (as a new version, kept as a draft)' })
  restore(@Param('id', UuidPipe) id: string, @Param('revisionId', UuidPipe) revisionId: string) {
    return this.content.restoreRevision(id, revisionId);
  }

  @PlatformRealm('help:manage')
  @Post('manage/media')
  @UseInterceptors(mediaUpload)
  @Doc({ summary: 'Upload a picture for a help article (PNG, JPEG, WebP or GIF, up to 5 MB, checked by its bytes)' })
  media(@File() file?: UploadedFile) {
    return this.content.uploadMedia(file, { adminId: requestContext.platformActor().adminId });
  }

  // Known Issues & Maintenance -------------------------------------------------------------------------------

  @PlatformRealm('help:manage')
  @Get('manage/notices')
  @Doc({ summary: 'Every Known Issues & Maintenance notice, published or not' })
  noticeAdminList() {
    return this.notices.noticeList();
  }

  @PlatformRealm('help:manage')
  @Post('manage/notices')
  @Doc({ summary: 'Publish a known issue, maintenance or resolved-bug notice', body: helpNoticeInput })
  createNotice(@Body(new ZodPipe(helpNoticeInput)) body: HelpNoticeInput) {
    return this.notices.createNotice(body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/notices/:id')
  @Doc({ summary: 'Change a notice', body: helpNoticeInput })
  updateNotice(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpNoticeInput)) body: HelpNoticeInput) {
    return this.notices.updateNotice(id, body);
  }

  @PlatformRealm('help:manage')
  @Post('manage/notices/:id/updates')
  @HttpCode(200)
  @Doc({ summary: "Add an update to a notice's timeline (and change its state)", body: helpNoticeUpdateInput })
  noticeUpdate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpNoticeUpdateInput)) body: z.infer<typeof helpNoticeUpdateInput>) {
    return this.notices.addNoticeUpdate(id, body);
  }

  @PlatformRealm('help:manage')
  @Delete('manage/notices/:id')
  @Doc({ summary: 'Delete a notice' })
  deleteNotice(@Param('id', UuidPipe) id: string) {
    return this.notices.deleteNotice(id);
  }

  // Walkthroughs ---------------------------------------------------------------------------------------------

  @PlatformRealm('help:manage')
  @Get('manage/walkthroughs')
  @Doc({ summary: 'Every first-use walkthrough (built-in and your own)' })
  walkthroughList() {
    return this.notices.walkthroughList();
  }

  @PlatformRealm('help:manage')
  @Post('manage/walkthroughs')
  @Doc({ summary: 'Add a walkthrough for a page', body: helpWalkthroughInput })
  createWalkthrough(@Body(new ZodPipe(helpWalkthroughInput)) body: HelpWalkthroughInput) {
    return this.notices.createWalkthrough(body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/walkthroughs/:id')
  @Doc({ summary: 'Change a walkthrough (new steps show it once more to everyone)', body: helpWalkthroughInput })
  updateWalkthrough(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpWalkthroughInput)) body: HelpWalkthroughInput) {
    return this.notices.updateWalkthrough(id, body);
  }

  @PlatformRealm('help:manage')
  @Delete('manage/walkthroughs/:id')
  @Doc({ summary: 'Delete a walkthrough' })
  deleteWalkthrough(@Param('id', UuidPipe) id: string) {
    return this.notices.deleteWalkthrough(id);
  }

  // Company content, reviews, feedback, analytics ------------------------------------------------------------

  @PlatformRealm('help:manage')
  @Get('manage/organizations')
  @Doc({ summary: 'Per company: may its Super Workspace write help content, for which levels, and how many articles it has' })
  orgSettings() {
    return this.org.orgSettingsList();
  }

  @PlatformRealm('help:manage')
  @Put('manage/organizations/:tenantId')
  @Doc({ summary: "Set what a company's Super Workspace may do with help content", body: helpOrgSettingsInput })
  setOrgSettings(@Param('tenantId', UuidPipe) tenantId: string, @Body(new ZodPipe(helpOrgSettingsInput)) body: HelpOrgSettings) {
    return this.org.setOrgSettings(tenantId, body);
  }

  @PlatformRealm('help:manage')
  @Get('manage/reviews')
  @Doc({ summary: 'Company help articles waiting for approval' })
  reviews() {
    return this.org.reviewQueue();
  }

  @PlatformRealm('help:manage')
  @Post('manage/reviews/:id')
  @HttpCode(200)
  @Doc({ summary: 'Approve (publish) or send back a company help article with a note', body: helpReviewInput })
  review(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpReviewInput)) body: z.infer<typeof helpReviewInput>) {
    return this.org.review(id, body.approve, body.note);
  }

  @PlatformRealm('help:manage')
  @Get('manage/feedback')
  @Doc({ summary: '"Was this helpful? No" answers with what was missing', query: feedbackListQuery })
  feedbackList(@Query(new ZodPipe(feedbackListQuery)) q: z.infer<typeof feedbackListQuery>) {
    return this.content.feedbackList(q.reviewed === undefined ? null : q.reviewed === 'true');
  }

  @PlatformRealm('help:manage')
  @Put('manage/feedback/:id')
  @Doc({ summary: 'Mark feedback as reviewed (or not)', body: helpFeedbackReviewInput })
  reviewFeedback(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpFeedbackReviewInput)) body: z.infer<typeof helpFeedbackReviewInput>) {
    return this.content.reviewFeedback(id, body.reviewed);
  }

  @PlatformRealm('help:manage')
  @Get('manage/analytics')
  @Doc({ summary: 'Help & Support analytics from the records (filters: dates, company, level, module, status; format=csv to export)', query: helpAnalyticsQuery })
  async analytics(@Query(new ZodPipe(helpAnalyticsQuery)) q: HelpAnalyticsQuery, @Res({ passthrough: true }) res: Response) {
    if (q.format !== 'csv') return this.analyticsService.analytics(q);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="help-analytics-${new Date().toISOString().slice(0, 10)}.csv"`);
    return this.analyticsService.csv(q);
  }

  @PlatformRealm('help:manage')
  @Post('queries/:id/convert')
  @Doc({ summary: 'Turn a question into a draft FAQ, article or troubleshooting record, with personal and company details taken out', body: helpConvertInput })
  convert(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpConvertInput)) body: HelpConvertInput) {
    return this.queries.consoleConvert(id, body);
  }

  @PlatformRealm('help:manage')
  @Get('queries/:id/view')
  @Doc({ summary: "Any company's question, read-only (Console oversight, audited)" })
  view(@Param('id', UuidPipe) id: string) {
    return this.queries.consoleView(id);
  }

  @PlatformRealm('help:manage')
  @Delete('manage/articles/:id')
  @Doc({ summary: 'Delete a help article' })
  deleteArticle(@Param('id', UuidPipe) id: string) {
    return this.content.deleteArticle(id);
  }

  @PlatformRealm('help:manage')
  @Post('manage/query-categories')
  @Doc({ summary: 'Add a Raise a Query category', body: helpQueryCategoryInput })
  createQueryCategory(@Body(new ZodPipe(helpQueryCategoryInput)) body: HelpQueryCategoryInput) {
    return this.content.createQueryCategory(body);
  }

  @PlatformRealm('help:manage')
  @Put('manage/query-categories/:id')
  @Doc({ summary: 'Change a Raise a Query category (Other cannot be switched off)', body: helpQueryCategoryInput })
  updateQueryCategory(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpQueryCategoryInput)) body: HelpQueryCategoryInput) {
    return this.content.updateQueryCategory(id, body);
  }

  @PlatformRealm('help:manage')
  @Delete('manage/query-categories/:id')
  @Doc({ summary: 'Remove a Raise a Query category (old queries keep its name)' })
  deleteQueryCategory(@Param('id', UuidPipe) id: string) {
    return this.content.deleteQueryCategory(id);
  }

  @PlatformRealm('help:manage')
  @Put('manage/settings')
  @Doc({ summary: 'Help & Support settings: attachments, reopen days, escalation and the welcome text', body: helpSettingsInput })
  settings(@Body(new ZodPipe(helpSettingsInput)) body: HelpSettings) {
    return this.content.updateSettings(body);
  }

  // Help queries for the Console Admin team ------------------------------------------------------------------

  @PlatformRealm('help:answer')
  @Get('queries')
  @Doc({ summary: 'Help queries for SampCrew Support: from Super Workspaces, escalated, and SampCrew categories, across companies', query: helpQueryListQuery })
  list(@Query(new ZodPipe(helpQueryListQuery)) q: HelpQueryListQuery) {
    return this.queries.consoleList(q);
  }

  @PlatformRealm('help:answer')
  @Get('queries/waiting')
  @Doc({ summary: 'Open help queries nobody has picked up yet (Console menu badge)' })
  waiting() {
    return this.queries.consoleWaiting();
  }

  @PlatformRealm('help:answer')
  @Get('queries/:id')
  @Doc({ summary: 'One help query with its conversation and internal notes' })
  get(@Param('id', UuidPipe) id: string) {
    return this.queries.consoleGet(id);
  }

  @PlatformRealm('help:answer')
  @Post('queries/:id/replies')
  @Doc({ summary: 'Reply to a help query as SampCrew Support, or add an internal note', body: helpReplyInput })
  reply(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpReplyInput)) body: HelpReplyInput) {
    return this.queries.consoleReply(id, body);
  }

  @PlatformRealm('help:answer')
  @Put('queries/:id/status')
  @Doc({ summary: 'Set the status of a help query', body: helpStatusInput })
  status(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(helpStatusInput)) body: z.infer<typeof helpStatusInput>) {
    return this.queries.consoleStatus(id, body.status, body.note);
  }

  @PlatformRealm('help:answer')
  @Put('queries/:id/assignee')
  @Doc({ summary: 'Assign a help query to a Console Admin (null removes the assignee)', body: adminAssign })
  assign(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(adminAssign)) body: z.infer<typeof adminAssign>) {
    return this.queries.consoleAssign(id, body.assigneeId);
  }

  @PlatformRealm('help:answer')
  @Post('queries/:id/connect')
  @HttpCode(200)
  @Doc({ summary: 'Open a SampCrew Support question in SampConnect as "SampCrew Support" (audited)', body: viewBody })
  connect(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(viewBody)) body: z.infer<typeof viewBody>) {
    return this.queries.consoleConnectLaunch(id, body.view);
  }

  @PlatformRealm('help:answer')
  @Post('queries/:id/files/:fileId/link')
  @Doc({ summary: 'A short-lived download link for a file on a help query' })
  fileLink(@Param('id', UuidPipe) id: string, @Param('fileId', UuidPipe) fileId: string) {
    return this.queries.consoleFileLink(id, fileId);
  }
}

/**
 * The public Help & Support page: anyone can read it before signing in, from every sign-in page (Console, Super
 * Workspace, HR Workspace and Employee Workspace, and the phone app). Only content a Console Admin gave the public
 * audience, with no feature or permission; read-only, and nothing about the reader is stored.
 */
@Controller('public/help')
@Public()
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class PublicHelpController {
  constructor(
    private readonly content: HelpContentService,
    private readonly notices: HelpNoticesService,
  ) {}

  @Get('notices')
  @Doc({ summary: 'Public system status: notices the Console Admin team published for everyone' })
  noticeList() {
    return this.notices.publicNotices();
  }

  @Get('media/:id')
  @Header('cache-control', 'public, max-age=86400, immutable')
  @Header('x-content-type-options', 'nosniff')
  @Doc({ summary: 'A picture used in help articles (by its unguessable id)' })
  async media(@Param('id', UuidPipe) id: string, @Res() res: Response) {
    const m = await this.content.media(id);
    if (!m) throw new NotFoundException();
    res.setHeader('content-type', m.type);
    res.end(m.data);
  }

  @Get()
  @Doc({ summary: 'Public Help & Support: feature briefs, FAQs, articles and guides anyone can read before signing in' })
  home() {
    return this.content.publicHome();
  }

  @Get('search')
  @Doc({ summary: 'Search the public Help & Support content', query: helpSearchQuery })
  search(@Query(new ZodPipe(helpSearchQuery)) q: HelpSearchQuery) {
    return this.content.publicSearch(q);
  }

  @Get('articles/:slug')
  @Doc({ summary: 'One public help article, feature brief or FAQ' })
  article(@Param('slug', new ZodPipe(slugParam)) slug: string) {
    return this.content.publicArticle(slug);
  }
}
