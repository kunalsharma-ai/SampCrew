import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  commAccessInput, commAccountInput, commActivityQuery, commAllocationInput, commBulkAccessInput, commDelegationInput, commImapInput, commImapTestInput,
  commOAuthAppInput, commOAuthCompleteInput, commOAuthStartInput, commSendingInput, commSmtpInput, commSmtpTestInput, commStatusInput, commWizardInput,
  mailDraftInput, mailFlagsInput, mailFolderInput, mailListQuery, mailMoveInput, mailSendInput, OAUTH_PROVIDERS,
  type CommAccountInput, type CommImapInput, type CommSendingInput, type CommSmtpInput, type CommWizardInput, type MailSendInput,
} from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermission } from '../../platform/authz/decorators';
import { contentDisposition } from '../../platform/http/content-disposition';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { CommActivityMailService } from './comm-activity-mail.service';
import { CommAdminService } from './comm-admin.service';
import { CommMailService } from './comm-mail.service';
import { CommOAuthService } from './comm-oauth.service';

const providerPipe = new ZodPipe(z.enum(OAUTH_PROVIDERS));
const withOAuth = <T extends z.ZodObject>(s: T) => s.extend({ oauthGrantId: z.uuid().optional() });

/**
 * Communication Settings: the one place for every SMTP and IMAP connection, email account, workspace allocation, email
 * permission, health check and activity line of the company. Super Workspace for everything; an HR Workspace only for
 * what the Super Workspace handed its group (checked per call in the services). Separate from Integrations.
 */
@Controller('communication-settings')
@RequirePermission('comms:admin')
export class CommunicationSettingsController {
  constructor(private readonly admin: CommAdminService, private readonly oauth: CommOAuthService, private readonly activityMail: CommActivityMailService) {}

  @Get('overview')
  @Doc({ summary: 'Dashboard: counts, workspace and provider breakdowns, 14 days of traffic, accounts needing attention, and what the caller may do' })
  overview() {
    return this.admin.overview();
  }

  @Get('health')
  @Doc({ summary: 'Connection health and diagnostics of every SMTP and IMAP connection in reach (never a password or token)' })
  health() {
    return this.admin.health();
  }

  @Get('activity')
  @Doc({ summary: 'Email activity log (sends, receives, syncs, tests, connection and access changes, mailbox openings) and the outgoing queue', query: commActivityQuery })
  activity(@Query(new ZodPipe(commActivityQuery)) q: z.infer<typeof commActivityQuery>) {
    return this.admin.activity(q);
  }

  @Get('discover')
  @Doc({ summary: 'The provider and its SMTP / IMAP servers for an address (from its domain and MX records)' })
  discover(@Query(new ZodPipe(z.object({ email: z.email().max(200) }))) q: { email: string }) {
    return this.admin.discover(q.email);
  }

  // Sending rules and the activity log email (Super Workspace) ------------------------------------------------------

  @Get('sending')
  @Doc({ summary: 'Sending rules: the company connection every workspace sends from, and the activity log email (address, SMTP connection, instant or summary, kinds of activity)' })
  sending() {
    return this.activityMail.view();
  }

  @Put('sending')
  @Doc({ summary: 'Save the sending rules and the activity log email (Super Workspace only). Switching the log on starts it from now.', body: commSendingInput })
  saveSending(@Body(new ZodPipe(commSendingInput)) body: CommSendingInput) {
    return this.activityMail.save(body);
  }

  @Post('sending/test')
  @HttpCode(200)
  @Doc({ summary: 'Queue a test email to the activity log address through the log’s SMTP connection' })
  testSending() {
    return this.activityMail.sendTest();
  }

  // SMTP -----------------------------------------------------------------------------------------------------------

  @Get('smtp')
  @Doc({ summary: 'SMTP connections in reach, with who uses them and their health' })
  smtp() {
    return this.admin.listSmtp();
  }

  @Post('smtp')
  @Doc({ summary: 'Add an SMTP connection (password encrypted), then test it', body: commSmtpInput })
  createSmtp(@Body(new ZodPipe(commSmtpInput)) body: CommSmtpInput) {
    return this.admin.createSmtp(body);
  }

  @Post('smtp/test-settings')
  @HttpCode(200)
  @Doc({ summary: 'Test SMTP settings before saving them (the password is used once, not stored)', body: commSmtpTestInput })
  testSmtpSettings(@Body(new ZodPipe(withOAuth(commSmtpTestInput))) body: z.infer<typeof commSmtpTestInput> & { oauthGrantId?: string }) {
    return this.admin.testSmtpSettings(body);
  }

  @Put('smtp/:id')
  @Doc({ summary: 'Change an SMTP connection (empty password keeps the saved one), then test it', body: commSmtpInput })
  updateSmtp(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commSmtpInput)) body: CommSmtpInput) {
    return this.admin.updateSmtp(id, body);
  }

  @Post('smtp/:id/test')
  @HttpCode(200)
  @Doc({ summary: 'Sign in again; with sendTo also send a real test email', body: z.object({ sendTo: z.email().max(200).optional() }) })
  testSmtp(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(z.object({ sendTo: z.email().max(200).optional() }).strict())) body: { sendTo?: string }) {
    return this.admin.testSmtp(id, body.sendTo);
  }

  @Post('smtp/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Activate, switch off or suspend (Super Workspace) an SMTP connection without deleting it', body: commStatusInput })
  smtpStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commStatusInput)) body: z.infer<typeof commStatusInput>) {
    return this.admin.setSmtpStatus(id, body.status);
  }

  @Post('smtp/:id/default')
  @HttpCode(200)
  @Doc({ summary: "Make this the company's default sending account (Super Workspace)" })
  smtpDefault(@Param('id', UuidPipe) id: string) {
    return this.admin.makeDefaultSmtp(id);
  }

  @Delete('smtp/:id')
  @Doc({ summary: 'Delete an SMTP connection and erase its saved sign-in (accounts using it keep their IMAP side)' })
  deleteSmtp(@Param('id', UuidPipe) id: string) {
    return this.admin.deleteSmtp(id);
  }

  // IMAP -----------------------------------------------------------------------------------------------------------

  @Get('imap')
  @Doc({ summary: 'IMAP connections in reach, with sync status, folders, quota and health' })
  imap() {
    return this.admin.listImap();
  }

  @Post('imap')
  @Doc({ summary: 'Add an IMAP connection (password encrypted), then test it', body: commImapInput })
  createImap(@Body(new ZodPipe(commImapInput)) body: CommImapInput) {
    return this.admin.createImap(body);
  }

  @Post('imap/test-settings')
  @HttpCode(200)
  @Doc({ summary: 'Test IMAP settings before saving them (the password is used once, not stored)', body: commImapTestInput })
  testImapSettings(@Body(new ZodPipe(withOAuth(commImapTestInput))) body: z.infer<typeof commImapTestInput> & { oauthGrantId?: string }) {
    return this.admin.testImapSettings(body);
  }

  @Put('imap/:id')
  @Doc({ summary: 'Change an IMAP connection (empty password keeps the saved one), then test it', body: commImapInput })
  updateImap(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commImapInput)) body: CommImapInput) {
    return this.admin.updateImap(id, body);
  }

  @Post('imap/:id/test')
  @HttpCode(200)
  @Doc({ summary: 'Sign in again and list the folders' })
  testImap(@Param('id', UuidPipe) id: string) {
    return this.admin.testImap(id);
  }

  @Post('imap/:id/sync')
  @HttpCode(200)
  @Doc({ summary: 'Sync now: new emails of the Inbox and Sent folders, read/unread and removed emails' })
  syncImap(@Param('id', UuidPipe) id: string) {
    return this.admin.syncImapNow(id);
  }

  @Post('imap/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Activate, switch off or suspend (Super Workspace) an IMAP connection without deleting it', body: commStatusInput })
  imapStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commStatusInput)) body: z.infer<typeof commStatusInput>) {
    return this.admin.setImapStatus(id, body.status);
  }

  @Delete('imap/:id')
  @Doc({ summary: 'Delete an IMAP connection and erase its saved sign-in (synced emails stay until the account is deleted)' })
  deleteImap(@Param('id', UuidPipe) id: string) {
    return this.admin.deleteImap(id);
  }

  // Email accounts, allocation, access -------------------------------------------------------------------------------

  @Get('accounts')
  @Doc({ summary: 'Connected email accounts with their SMTP / IMAP side, workspaces and the people who may use them' })
  accounts() {
    return this.admin.listAccounts();
  }

  @Post('accounts')
  @Doc({ summary: 'Make an email account from existing SMTP and/or IMAP connections', body: commAccountInput })
  createAccount(@Body(new ZodPipe(commAccountInput)) body: CommAccountInput) {
    return this.admin.createAccount(body);
  }

  @Put('accounts/:id')
  @Doc({ summary: 'Change an email account (its connections, sharing, workspace)', body: commAccountInput })
  updateAccount(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commAccountInput)) body: CommAccountInput) {
    return this.admin.updateAccount(id, body);
  }

  @Post('accounts/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Activate, switch off or suspend (Super Workspace) an account: nobody can send or read with it until activated', body: commStatusInput })
  accountStatus(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commStatusInput)) body: z.infer<typeof commStatusInput>) {
    return this.admin.setAccountStatus(id, body.status);
  }

  @Delete('accounts/:id')
  @Doc({ summary: 'Delete an account with its synced emails and access; withConnections=true also deletes its unused connections' })
  deleteAccount(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(z.object({ withConnections: z.enum(['true', 'false']).optional() }))) q: { withConnections?: string }) {
    return this.admin.deleteAccount(id, q.withConnections === 'true');
  }

  @Put('accounts/:id/allocations')
  @Doc({ summary: 'Which workspaces may use the account (Super Workspace). The owning workspace always stays', body: commAllocationInput })
  allocations(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commAllocationInput)) body: z.infer<typeof commAllocationInput>) {
    return this.admin.setAllocations(id, body.groups);
  }

  @Put('accounts/:id/access/:membershipId')
  @Doc({ summary: 'Give one person access, or change it: their email permissions, Read-Only Email Access and default sender', body: commAccessInput })
  access(@Param('id', UuidPipe) id: string, @Param('membershipId', UuidPipe) membershipId: string, @Body(new ZodPipe(commAccessInput)) body: z.infer<typeof commAccessInput>) {
    return this.admin.grantAccess(id, { ...body, membershipId });
  }

  @Post('accounts/:id/access/bulk')
  @HttpCode(200)
  @Doc({ summary: 'Give several people the same access at once', body: commBulkAccessInput })
  bulkAccess(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commBulkAccessInput)) body: z.infer<typeof commBulkAccessInput>) {
    return this.admin.bulkGrant(id, body);
  }

  @Post('accounts/:id/access/:membershipId/revoke')
  @HttpCode(200)
  @Doc({ summary: 'Revoke one person’s access (kept in the history, their drafts discarded)' })
  revoke(@Param('id', UuidPipe) id: string, @Param('membershipId', UuidPipe) membershipId: string) {
    return this.admin.revokeAccess(id, membershipId);
  }

  @Get('people')
  @Doc({ summary: 'People the caller may give access to (with their level)' })
  people(@Query(new ZodPipe(z.object({ q: z.string().trim().max(100).optional() }))) q: { q?: string }) {
    return this.admin.people(q.q);
  }

  // Delegation, wizard, OAuth ---------------------------------------------------------------------------------------

  @Get('delegations')
  @Doc({ summary: 'What each HR Workspace may do in Communication Settings (Super Workspace)' })
  delegations() {
    return this.admin.delegations();
  }

  @Put('delegations')
  @Doc({ summary: 'Change what one HR Workspace may do (Super Workspace)', body: commDelegationInput })
  setDelegation(@Body(new ZodPipe(commDelegationInput)) body: z.infer<typeof commDelegationInput>) {
    return this.admin.setDelegation(body);
  }

  @Post('wizard')
  @Doc({ summary: 'Connection wizard: tests SMTP and IMAP, then saves the connections, account, workspaces and people in one go', body: commWizardInput })
  wizard(@Body(new ZodPipe(commWizardInput)) body: CommWizardInput) {
    return this.admin.wizard(body);
  }

  @Get('oauth-apps')
  @Doc({ summary: 'Google / Microsoft sign-in keys: whether set up (client id and secret hint for the Super Workspace only)' })
  oauthApps() {
    return this.oauth.apps();
  }

  @Put('oauth-apps')
  @Doc({ summary: 'Save the company’s Google or Microsoft OAuth client (Super Workspace; secret encrypted)', body: commOAuthAppInput })
  saveOAuthApp(@Body(new ZodPipe(commOAuthAppInput)) body: z.infer<typeof commOAuthAppInput>) {
    return this.oauth.saveApp(body);
  }

  @Delete('oauth-apps/:provider')
  @Doc({ summary: 'Remove the company’s OAuth client of a provider (Super Workspace)' })
  removeOAuthApp(@Param('provider', providerPipe) provider: 'google' | 'microsoft') {
    return this.oauth.removeApp(provider);
  }

  @Post('oauth/start')
  @HttpCode(200)
  @Doc({ summary: 'Start Sign in with Google / Microsoft: the address to send the person to', body: commOAuthStartInput })
  oauthStart(@Body(new ZodPipe(commOAuthStartInput)) body: z.infer<typeof commOAuthStartInput>) {
    return this.oauth.start(body.provider, body.loginHint || undefined);
  }

  @Post('oauth/complete')
  @HttpCode(200)
  @Doc({ summary: 'Finish the sign-in with the code the provider returned; the wizard then uses the grant', body: commOAuthCompleteInput })
  oauthComplete(@Body(new ZodPipe(commOAuthCompleteInput)) body: z.infer<typeof commOAuthCompleteInput>) {
    return this.oauth.complete(body.state, body.code);
  }
}

/**
 * The Email page: the accounts a person was given and what they may do with each (no permission of its own: the
 * per-account access decides, checked on every call, Read-Only included).
 */
@Controller('mail')
export class MailController {
  constructor(private readonly mail: CommMailService) {}

  @Get('mailboxes')
  @Doc({ summary: 'My email accounts and my permissions on each' })
  mailboxes() {
    return this.mail.mailboxes();
  }

  @Get(':accountId/folders')
  @Doc({ summary: 'Folders of one account with unread counts (those my permissions show)' })
  folders(@Param('accountId', UuidPipe) accountId: string) {
    return this.mail.folders(accountId);
  }

  @Post(':accountId/folders')
  @Doc({ summary: 'Create a folder on the server (Manage Folders)', body: mailFolderInput })
  createFolder(@Param('accountId', UuidPipe) accountId: string, @Body(new ZodPipe(mailFolderInput)) body: z.infer<typeof mailFolderInput>) {
    return this.mail.createFolder(accountId, body.name);
  }

  @Get(':accountId/messages')
  @Doc({ summary: 'Emails of a folder, newest first (View Inbox / View Sent Items)', query: mailListQuery })
  list(@Param('accountId', UuidPipe) accountId: string, @Query(new ZodPipe(mailListQuery)) q: z.infer<typeof mailListQuery>) {
    return this.mail.list(accountId, q);
  }

  @Get(':accountId/messages/:id')
  @Doc({ summary: 'Open one email (Read Emails)' })
  message(@Param('accountId', UuidPipe) accountId: string, @Param('id', UuidPipe) id: string) {
    return this.mail.message(accountId, id);
  }

  @Get(':accountId/threads/:threadKey')
  @Doc({ summary: 'The whole conversation (Read Emails)' })
  thread(@Param('accountId', UuidPipe) accountId: string, @Param('threadKey') threadKey: string) {
    return this.mail.thread(accountId, decodeURIComponent(threadKey).slice(0, 1000));
  }

  @Post(':accountId/messages/:id/flags')
  @HttpCode(200)
  @Doc({ summary: 'Mark read / unread or flagged (not with Read-Only Email Access)', body: mailFlagsInput })
  flags(@Param('accountId', UuidPipe) accountId: string, @Param('id', UuidPipe) id: string, @Body(new ZodPipe(mailFlagsInput)) body: z.infer<typeof mailFlagsInput>) {
    return this.mail.setFlags(accountId, id, body);
  }

  @Post(':accountId/messages/:id/trash')
  @HttpCode(200)
  @Doc({ summary: 'Delete an email: moved to the provider’s Trash where it has one (Delete Emails)' })
  trash(@Param('accountId', UuidPipe) accountId: string, @Param('id', UuidPipe) id: string) {
    return this.mail.trash(accountId, id);
  }

  @Post(':accountId/messages/:id/move')
  @HttpCode(200)
  @Doc({ summary: 'Move an email to another folder (Manage Folders)', body: mailMoveInput })
  move(@Param('accountId', UuidPipe) accountId: string, @Param('id', UuidPipe) id: string, @Body(new ZodPipe(mailMoveInput)) body: z.infer<typeof mailMoveInput>) {
    return this.mail.move(accountId, id, body.folder);
  }

  @Get(':accountId/messages/:id/attachments/:index')
  @Doc({ summary: 'Download an attachment (Download Attachments), fetched from the server when asked' })
  async attachment(@Param('accountId', UuidPipe) accountId: string, @Param('id', UuidPipe) id: string, @Param('index', new ZodPipe(z.coerce.number().int().min(0).max(500))) index: number, @Res() res: Response) {
    const f = await this.mail.attachment(accountId, id, index);
    res.setHeader('content-type', f.contentType);
    res.setHeader('content-disposition', contentDisposition('attachment', f.filename));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(f.content);
  }

  @Post(':accountId/send')
  @HttpCode(200)
  @Doc({ summary: 'Send, reply, reply all or forward from this account (each needs its own permission)', body: mailSendInput })
  send(@Param('accountId', UuidPipe) accountId: string, @Body(new ZodPipe(mailSendInput)) body: MailSendInput) {
    return this.mail.send(accountId, body);
  }

  @Post(':accountId/sync')
  @HttpCode(200)
  @Doc({ summary: 'Fetch new emails now' })
  sync(@Param('accountId', UuidPipe) accountId: string) {
    return this.mail.syncNow(accountId);
  }

  @Get(':accountId/drafts')
  @Doc({ summary: 'My drafts in this account (Compose / Edit Drafts)' })
  drafts(@Param('accountId', UuidPipe) accountId: string) {
    return this.mail.drafts(accountId);
  }

  @Post(':accountId/drafts')
  @Doc({ summary: 'Save a new draft (Compose)', body: mailDraftInput })
  newDraft(@Param('accountId', UuidPipe) accountId: string, @Body(new ZodPipe(mailDraftInput)) body: z.infer<typeof mailDraftInput>) {
    return this.mail.saveDraft(accountId, body);
  }

  @Put(':accountId/drafts/:draftId')
  @Doc({ summary: 'Change a draft (Edit Drafts)', body: mailDraftInput })
  editDraft(@Param('accountId', UuidPipe) accountId: string, @Param('draftId', UuidPipe) draftId: string, @Body(new ZodPipe(mailDraftInput)) body: z.infer<typeof mailDraftInput>) {
    return this.mail.saveDraft(accountId, body, draftId);
  }

  @Delete(':accountId/drafts/:draftId')
  @Doc({ summary: 'Discard one of my drafts' })
  discardDraft(@Param('accountId', UuidPipe) accountId: string, @Param('draftId', UuidPipe) draftId: string) {
    return this.mail.discardDraft(accountId, draftId);
  }
}
