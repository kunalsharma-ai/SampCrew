import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  deleteConfirmationInput,
  deleteRightsInput,
  passwordResetCheck,
  passwordResetComplete,
  passwordResetRequest,
  passwordResetsQuery,
  firstAdminRequest,
  email,
  featureSwitchUpdate,
  platformFeaturesInput,
  integrationTestExtras,
  PLATFORM_INTEGRATION_KEYS,
  type PlatformIntegrationKey,
  memberAccessQuery,
  memberFeatureUpdate,
  activityQuery,
  channelSwitchUpdate,
  deviceIntegrationUpdate,
  lopTemplateSwitchInput,
  type LopTemplateSwitchInput,
  devicePauseRequest,
  memberActionRequest,
  platformDevicesQuery,
  platformUsersQuery,
  permissionSwitchUpdate,
  mfaEnableRequest,
  name,
  paginationQuery,
  password,
  delegationPolicyInput,
  planCreate,
  planEntitlementsUpdate,
  planPriceUpdate,
  planRequestDecision,
  planUpdate,
  planKey,
  LIMIT_KEYS,
  platformCreateTenantRequest,
  platformLoginRequest,
  platformTenantStatusRequest,
  consoleRoleKey,
  refreshRequest,
  supportAccessRequest,
  SUBSCRIPTION_STATUSES,
  statutoryPackInput,
  type StatutoryPackInput,
} from '@crew/contracts';
import { z } from 'zod';
import { AllowPendingPassword, AllowWithoutMfa, PlatformRealm, Public } from '../../platform/authz/decorators';
import { IdNumberPipe, UuidPipe, ZodPipe } from '../../platform/http/zod';
import { WorkspaceLimitsService } from '../workspace-limits/workspace-limits.service';
import { Doc } from '../../platform/openapi/openapi';
import { FirstRunService } from './first-run.service';
import { PlatformAuthService } from './platform-auth.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { PlatformService } from './platform.service';
import { AccessControlsService } from './access-controls.service';
import { PlatformFeaturesService } from './platform-features.service';
import { PlansService } from './plans.service';
import { StatutoryPacksService } from './statutory-packs.service';
import { TenantControlService } from './tenant-control.service';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { LeaveService } from '../leave/leave.service';

const integrationKey = z.enum(PLATFORM_INTEGRATION_KEYS);
const countryCodeParam = z.string().regex(/^[A-Z]{2}$/, 'Use a 2-letter ISO country code');
/** The values are checked per integration by PlatformIntegrationsService (each has its own schema). */
const integrationValues = z.record(z.string(), z.unknown());
const integrationTest = integrationTestExtras.extend({ values: integrationValues });

const planRequestsQuery = z.object({ status: z.enum(['pending', 'approved', 'declined', 'withdrawn']).optional() });
const tenantsQuery = paginationQuery.extend({ status: z.enum(['active', 'suspended', 'closed']).optional() });
const subscriptionOverride = z
  .object({
    planKey: planKey.optional(),
    status: z.enum(SUBSCRIPTION_STATUSES).optional(),
    seats: z.number().int().min(1).optional(),
    trialEndsOn: z.iso.date().nullable().optional(),
    featureOverrides: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.union([z.boolean(), z.number().int()])).optional(),
    billingCycle: z.enum(['monthly', 'annual']).optional(),
    /** Negotiated price per seat per month, in the subscription's currency. */
    unitPrice: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'A price such as 6.40').optional(),
    currentPeriodEnd: z.iso.date().optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
    /** Plan limits for this customer only (-1 is unlimited); null goes back to the plan's limit. Merged with the module switches. */
    limits: z.partialRecord(z.enum(LIMIT_KEYS as [string, ...string[]]), z.number().int().min(-1).max(10_000_000).nullable()).optional(),
  })
  .strict();
const createAdmin = z.object({ email, fullName: name, role: consoleRoleKey, password });
const updateAdmin = z
  .object({ fullName: name.optional(), role: consoleRoleKey.optional(), status: z.enum(['active', 'disabled']).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const resetAdminPassword = z.object({ password }).strict();
const changeOwnPassword = z.object({ currentPassword: z.string().min(1).max(200), newPassword: password }).strict();

/** First-run setup of a new installation: creating the first Super admin with the setup code from the API's log. */
@Controller('platform/setup')
export class PlatformSetupController {
  constructor(private readonly firstRun: FirstRunService) {}

  @Public()
  @Get()
  @Doc({ summary: 'Whether this installation still needs its first Super admin (the Console then shows the setup page)' })
  status() {
    return this.firstRun.status();
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('first-admin')
  @HttpCode(201)
  @Doc({ summary: 'Create the first Super admin with the one-time setup code printed in the API log (only while no admin exists)', body: firstAdminRequest })
  createFirstAdmin(@Body(new ZodPipe(firstAdminRequest)) body: z.infer<typeof firstAdminRequest>) {
    return this.firstRun.createFirstAdmin(body);
  }
}

@Controller('platform/auth')
export class PlatformAuthController {
  constructor(private readonly auth: PlatformAuthService, private readonly resets: PasswordResetService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password-reset/request')
  @HttpCode(200)
  @Doc({ summary: 'Console forgot password: emails a single-use reset link and a 6-digit code (30 minutes). The answer is the same whether or not the admin exists.', body: passwordResetRequest })
  passwordResetRequest(@Body(new ZodPipe(passwordResetRequest)) body: z.infer<typeof passwordResetRequest>) {
    return this.resets.request('platform_admin', body.email, 'console');
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('password-reset/check')
  @HttpCode(200)
  @Doc({ summary: 'Whether a Console reset link still works', body: passwordResetCheck })
  passwordResetCheck(@Body(new ZodPipe(passwordResetCheck)) body: z.infer<typeof passwordResetCheck>) {
    return this.resets.check('platform_admin', body.token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password-reset/complete')
  @HttpCode(200)
  @Doc({ summary: 'Set a new Console password with the reset link or code; signs out every Console session. Two-step verification is still asked at sign-in.', body: passwordResetComplete })
  passwordResetComplete(@Body(new ZodPipe(passwordResetComplete)) body: z.infer<typeof passwordResetComplete>) {
    return this.resets.complete('platform_admin', body);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  @Doc({ summary: 'SAMPLEDGE staff sign-in with email and password (Remember me keeps the Console signed in for the day); answers mfa_required when the admin turned on two-step sign-in', body: platformLoginRequest })
  login(@Body(new ZodPipe(platformLoginRequest)) body: z.infer<typeof platformLoginRequest>) {
    return this.auth.login(body.email, body.password, body.remember, body.code);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Doc({ summary: 'Refresh a console session', body: refreshRequest })
  refresh(@Body(new ZodPipe(refreshRequest)) body: z.infer<typeof refreshRequest>) {
    return this.auth.refresh(body.refreshToken);
  }

  @PlatformRealm()
  @AllowWithoutMfa()
  @Post('logout')
  @HttpCode(204)
  @Doc({ summary: 'Sign out of the console' })
  async logout() {
    await this.auth.logout();
  }

  @PlatformRealm()
  @AllowWithoutMfa()
  @Get('me')
  @Doc({ summary: 'Current platform admin' })
  me() {
    return this.auth.me();
  }

  @PlatformRealm()
  @AllowWithoutMfa()
  @Post('mfa/setup')
  @Doc({ summary: 'Start turning on two-step sign-in (optional, Console > Settings)' })
  mfaSetup() {
    return this.auth.mfaSetup();
  }

  @PlatformRealm()
  @AllowWithoutMfa()
  @Post('mfa/enable')
  @HttpCode(200)
  @Doc({ summary: 'Confirm MFA enrolment and get an MFA-verified console session', body: mfaEnableRequest })
  mfaEnable(@Body(new ZodPipe(mfaEnableRequest)) body: z.infer<typeof mfaEnableRequest>) {
    return this.auth.mfaEnable(body.code);
  }

  @PlatformRealm()
  @AllowWithoutMfa()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/disable')
  @HttpCode(200)
  @Doc({ summary: 'Turn two-step sign-in off again with your password', body: deleteConfirmationInput })
  mfaDisable(@Body(new ZodPipe(deleteConfirmationInput)) body: z.infer<typeof deleteConfirmationInput>) {
    return this.auth.mfaDisable(body.password);
  }

  @PlatformRealm()
  @Post('delete-confirmation')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Doc({ summary: 'Confirm a Console delete with your own password: this session may then run one delete in the next two minutes', body: deleteConfirmationInput })
  confirmDelete(@Body(new ZodPipe(deleteConfirmationInput)) body: z.infer<typeof deleteConfirmationInput>) {
    return this.auth.confirmDelete(body.password);
  }

  @PlatformRealm()
  @AllowPendingPassword()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password')
  @HttpCode(204)
  @Doc({ summary: 'Change your own console password (signs out your other sessions)', body: changeOwnPassword })
  async changePassword(@Body(new ZodPipe(changeOwnPassword)) body: z.infer<typeof changeOwnPassword>) {
    await this.auth.changePassword(body.currentPassword, body.newPassword);
  }
}

@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly access: AccessControlsService,
    private readonly control: TenantControlService,
    private readonly plansService: PlansService,
    private readonly statutoryPacksService: StatutoryPacksService,
    private readonly features: PlatformFeaturesService,
    private readonly resets: PasswordResetService,
    private readonly workspaceLimits: WorkspaceLimitsService,
    private readonly leave: LeaveService,
  ) {}

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/leave/lop-template')
  @Doc({ summary: 'The company’s common unpaid leave (loss of pay) template: switched on for the whole company or for which HR Workspaces' })
  tenantLopTemplate(@Param('id', UuidPipe) id: string) {
    return this.leave.lopTemplateForTenant(id);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/leave/lop-template')
  @Doc({ summary: 'Switch the common unpaid leave (loss of pay) template on or off for a company, or for one of its HR Workspaces: people apply without any leave quota and every day is loss of pay', body: lopTemplateSwitchInput })
  setTenantLopTemplate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(lopTemplateSwitchInput)) body: LopTemplateSwitchInput) {
    return this.leave.setLopTemplateForTenant(id, body);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/workspace-limits')
  @Doc({ summary: 'A company’s HR Workspaces and Employee Workspaces: used, allowed by its plan, and where the figures come from' })
  tenantWorkspaceLimits(@Param('id', UuidPipe) id: string) {
    return this.workspaceLimits.forTenant(id);
  }

  @PlatformRealm('tenants:read')
  @Get('features')
  @Doc({ summary: 'Feature management: every module and page of the application with its state (active, off, pending)' })
  featureList() {
    return this.features.list();
  }

  @PlatformRealm('access:manage')
  @Put('features')
  @Doc({ summary: 'Switch modules or pages on or off for the whole application, or release a pending one', body: platformFeaturesInput })
  setFeatureStates(@Body(new ZodPipe(platformFeaturesInput)) body: z.infer<typeof platformFeaturesInput>) {
    return this.features.set(body);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/apps')
  @Doc({ summary: 'Switch the Web Portal or the mobile app on or off for a workspace, and modules off in one app only (switching an app off ends its sessions)', body: channelSwitchUpdate })
  switchApps(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(channelSwitchUpdate)) body: z.infer<typeof channelSwitchUpdate>) {
    return this.access.setChannels(id, body);
  }

  @PlatformRealm('access:manage')
  @Get('users')
  @Doc({ summary: 'People in every workspace (account and sign-in details only), with search and status filters', query: platformUsersQuery })
  allUsers(@Query(new ZodPipe(platformUsersQuery)) q: z.infer<typeof platformUsersQuery>) {
    return this.control.users(q);
  }

  @PlatformRealm('access:manage')
  @Get('tenants/:id/users')
  @Doc({ summary: 'People in one workspace (account and sign-in details only)', query: platformUsersQuery })
  tenantUsers(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(platformUsersQuery)) q: z.infer<typeof platformUsersQuery>) {
    return this.control.users({ ...q, tenantId: id });
  }

  @PlatformRealm('access:manage')
  @Post('tenants/:id/users/:membershipId/actions')
  @HttpCode(200)
  @Doc({ summary: 'Suspend, reactivate, sign out, reset two-step verification or resend the invitation of one person (reason required, audited in both trails)', body: memberActionRequest })
  userAction(@Param('id', UuidPipe) id: string, @Param('membershipId', UuidPipe) membershipId: string, @Body(new ZodPipe(memberActionRequest)) body: z.infer<typeof memberActionRequest>) {
    return this.control.userAction(id, membershipId, body.action, body.reason);
  }

  @PlatformRealm('access:manage')
  @Get('tenants/:id/activity')
  @Doc({ summary: 'The workspace\'s activity: what happened, who did it, when and from which app (contents: one event at a time, audited)', query: activityQuery })
  activity(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(activityQuery)) q: z.infer<typeof activityQuery>) {
    return this.control.activity(id, q);
  }

  @PlatformRealm('access:manage')
  @Get('tenants/:id/activity/:eventId')
  @Doc({ summary: 'One activity event with its recorded contents (before and after values) and the history of the same record. Every read is recorded in the customer\'s audit trail and the platform log.' })
  activityEvent(@Param('id', UuidPipe) id: string, @Param('eventId', IdNumberPipe) eventId: string) {
    return this.control.activityEvent(id, eventId);
  }

  @PlatformRealm('tenants:read')
  @Get('devices')
  @Doc({ summary: 'Attendance machines in every workspace with live status', query: platformDevicesQuery })
  allDevices(@Query(new ZodPipe(platformDevicesQuery)) q: z.infer<typeof platformDevicesQuery>) {
    return this.control.devices(q);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/devices')
  @Doc({ summary: 'Attendance machines of one workspace and the machine integrations it may use' })
  async tenantDevices(@Param('id', UuidPipe) id: string) {
    const [devices, integrations] = await Promise.all([this.control.devices({ tenantId: id }), this.control.deviceIntegrations(id)]);
    return { ...devices, integrations };
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/devices/integrations')
  @Doc({ summary: 'Choose which attendance machine integrations a workspace may use (machines of a switched-off integration are refused)', body: deviceIntegrationUpdate })
  setDeviceIntegrations(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(deviceIntegrationUpdate)) body: z.infer<typeof deviceIntegrationUpdate>) {
    return this.control.setDeviceIntegrations(id, body.changes);
  }

  @PlatformRealm('access:manage')
  @Post('tenants/:id/devices/:deviceId/pause')
  @HttpCode(200)
  @Doc({ summary: 'Pause one attendance machine: its pushes are refused and logged until resumed', body: devicePauseRequest })
  pauseDevice(@Param('id', UuidPipe) id: string, @Param('deviceId', UuidPipe) deviceId: string, @Body(new ZodPipe(devicePauseRequest)) body: z.infer<typeof devicePauseRequest>) {
    return this.control.pauseDevice(id, deviceId, body.reason);
  }

  @PlatformRealm('access:manage')
  @Post('tenants/:id/devices/:deviceId/resume')
  @HttpCode(200)
  @Doc({ summary: 'Resume a paused attendance machine' })
  resumeDevice(@Param('id', UuidPipe) id: string, @Param('deviceId', UuidPipe) deviceId: string) {
    return this.control.pauseDevice(id, deviceId, null);
  }

  @PlatformRealm('billing:read')
  @Get('tenants/:id/subscription/history')
  @Doc({ summary: 'Changes SAMPLEDGE made to a workspace\'s subscription, status and modules' })
  subscriptionHistory(@Param('id', UuidPipe) id: string) {
    return this.control.subscriptionHistory(id);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/access')
  @Doc({ summary: 'Modules and permissions for a workspace: plan default, SAMPLEDGE switch and what is in effect' })
  workspaceAccess(@Param('id', UuidPipe) id: string) {
    return this.access.workspace(id);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/modules')
  @Doc({ summary: 'Switch modules on or off for a workspace, or back to the plan default', body: featureSwitchUpdate })
  switchModules(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(featureSwitchUpdate)) body: z.infer<typeof featureSwitchUpdate>) {
    return this.access.setFeatures(id, body.changes, body.rev);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/access/delete-rights')
  @Doc({ summary: 'Delete permissions of a company: the areas its Super Workspace (and the levels below it) may delete in' })
  deleteRights(@Param('id', UuidPipe) id: string) {
    return this.access.deleteRights(id);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/delete-rights')
  @Doc({ summary: 'Switch delete areas off (or on again) for a company; an area off here is off for every level of it', body: deleteRightsInput })
  setDeleteRights(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(deleteRightsInput)) body: z.infer<typeof deleteRightsInput>) {
    return this.access.setDeleteRights(id, body);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id/hierarchy')
  @Doc({ summary: 'A company\'s delegation policy, central group and HR Workspaces (counts only, no HR records)' })
  hierarchy(@Param('id', UuidPipe) id: string) {
    return this.access.delegation(id);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/delegation')
  @Doc({ summary: 'Keep modules at company level (not passed to HR Workspaces) and choose whether the Super Workspace may add employees itself', body: delegationPolicyInput })
  setDelegation(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(delegationPolicyInput)) body: z.infer<typeof delegationPolicyInput>) {
    return this.access.setDelegation(id, body);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/permissions')
  @Doc({ summary: 'Switch permissions on or off for every role in a workspace', body: permissionSwitchUpdate })
  switchPermissions(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(permissionSwitchUpdate)) body: z.infer<typeof permissionSwitchUpdate>) {
    return this.access.setPermissions(id, body.changes);
  }

  @PlatformRealm('access:manage')
  @Get('tenants/:id/access/members')
  @Doc({ summary: 'Members of a workspace (account details only) with the modules each one is blocked from', query: memberAccessQuery })
  memberAccess(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(memberAccessQuery)) q: z.infer<typeof memberAccessQuery>) {
    return this.access.members(id, q);
  }

  @PlatformRealm('access:manage')
  @Put('tenants/:id/access/members/:membershipId')
  @Doc({ summary: 'Choose which modules one member may use (list the modules to block; empty restores full access)', body: memberFeatureUpdate })
  setMemberAccess(@Param('id', UuidPipe) id: string, @Param('membershipId', UuidPipe) membershipId: string, @Body(new ZodPipe(memberFeatureUpdate)) body: z.infer<typeof memberFeatureUpdate>) {
    return this.access.setMemberFeatures(id, membershipId, body.blockedFeatures);
  }

  @PlatformRealm('tenants:read')
  @Get('alerts')
  @Doc({ summary: 'Console bell: current system alerts, each marked new unless you have seen it' })
  alerts() {
    return this.platform.alerts();
  }

  @PlatformRealm('tenants:read')
  @Post('alerts/seen')
  @Doc({ summary: 'Mark every current system alert seen in your Console bell' })
  alertsSeen() {
    return this.platform.markAlertsSeen();
  }

  @PlatformRealm('tenants:read')
  @Get('home')
  @Doc({ summary: 'Console Home: customers, workspaces and users (counts only), workspaces needing attention, system alerts and administrative activity' })
  home() {
    return this.platform.home();
  }

  @PlatformRealm('tenants:read')
  @Get('metrics')
  @Doc({ summary: 'Platform KPIs: tenants, subscriptions, MRR, trials ending, sign-ups' })
  metrics() {
    return this.platform.metrics();
  }

  @PlatformRealm('tenants:read')
  @Get('tenants')
  @Doc({ summary: 'List tenants', query: tenantsQuery })
  tenants(@Query(new ZodPipe(tenantsQuery)) q: z.infer<typeof tenantsQuery>) {
    return this.platform.tenants(q);
  }

  @PlatformRealm('tenants:manage')
  @Post('tenants')
  @Doc({ summary: 'Create a tenant for a customer (sales-assisted onboarding); the owner receives an invitation', body: platformCreateTenantRequest })
  create(@Body(new ZodPipe(platformCreateTenantRequest)) body: z.infer<typeof platformCreateTenantRequest>) {
    return this.platform.createTenant(body);
  }

  @PlatformRealm('tenants:read')
  @Get('tenants/:id')
  @Doc({ summary: 'Tenant detail: subscription, usage, support access history' })
  tenant(@Param('id', UuidPipe) id: string) {
    return this.platform.tenant(id);
  }

  @PlatformRealm('tenants:manage')
  @Patch('tenants/:id/status')
  @Doc({ summary: 'Suspend or reactivate a tenant (suspension signs everyone out)', body: platformTenantStatusRequest })
  status(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(platformTenantStatusRequest)) body: z.infer<typeof platformTenantStatusRequest>) {
    return this.platform.setStatus(id, body.status, body.reason);
  }

  @PlatformRealm('billing:manage')
  @Put('tenants/:id/subscription')
  @Doc({ summary: 'Override plan, status, seats, trial end or individual feature entitlements', body: subscriptionOverride })
  async subscription(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(subscriptionOverride)) body: z.infer<typeof subscriptionOverride>) {
    const result = await this.platform.overrideSubscription(id, body);
    await this.access.recalculate(id);
    return result;
  }

  @PlatformRealm('support:request')
  @Post('tenants/:id/support-access')
  @Doc({ summary: 'Request time-boxed support access; the customer must approve', body: supportAccessRequest })
  supportAccess(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(supportAccessRequest)) body: z.infer<typeof supportAccessRequest>) {
    return this.platform.requestSupportAccess(id, body.reason, body.durationMinutes);
  }

  @PlatformRealm('support:request')
  @Get('tenants/:id/support-view')
  @Doc({ summary: 'Read-only workspace snapshot during an approved support grant (audited in the customer\'s trail)' })
  supportView(@Param('id', UuidPipe) id: string) {
    return this.platform.supportView(id);
  }

  @PlatformRealm('tenants:read')
  @Get('statutory-packs')
  @Doc({ summary: 'Statutory country packs: the starting values workspaces get for a legal entity in each country' })
  statutoryPacks() {
    return this.statutoryPacksService.list();
  }

  @PlatformRealm('statutory:manage')
  @Put('statutory-packs/:countryCode')
  @Doc({ summary: 'Create or replace a country pack (India scheme for IN, the generic scheme for any other country)', body: statutoryPackInput })
  saveStatutoryPack(@Param('countryCode', new ZodPipe(countryCodeParam)) countryCode: string, @Body(new ZodPipe(statutoryPackInput)) body: StatutoryPackInput) {
    return this.statutoryPacksService.save(countryCode, body);
  }

  @PlatformRealm('statutory:manage')
  @Post('statutory-packs/:countryCode/reset')
  @HttpCode(200)
  @Doc({ summary: 'Put a built-in country pack back to SampCrew\'s values' })
  resetStatutoryPack(@Param('countryCode', new ZodPipe(countryCodeParam)) countryCode: string) {
    return this.statutoryPacksService.reset(countryCode);
  }

  @PlatformRealm('statutory:manage')
  @Delete('statutory-packs/:countryCode')
  @HttpCode(204)
  @Doc({ summary: 'Remove a country pack SAMPLEDGE added (built-in packs are switched off instead)' })
  async removeStatutoryPack(@Param('countryCode', new ZodPipe(countryCodeParam)) countryCode: string) {
    await this.statutoryPacksService.remove(countryCode);
  }

  @PlatformRealm('billing:read')
  @Get('plans')
  @Doc({ summary: 'Plans with prices, the modules and limits each includes, workspace counts and open requests' })
  plans() {
    return this.plansService.list();
  }

  @PlatformRealm('plans:manage')
  @Post('plans')
  @Doc({ summary: 'Create a plan, empty (foundation only, zero limits) or as a copy of another plan', body: planCreate })
  createPlan(@Body(new ZodPipe(planCreate)) body: z.infer<typeof planCreate>) {
    return this.plansService.create(body);
  }

  @PlatformRealm('plans:manage')
  @Patch('plans/:key')
  @Doc({ summary: 'Change a plan\'s name, tagline, minimum seats, quote-only or whether workspace admins can see it', body: planUpdate })
  updatePlan(@Param('key') key: string, @Body(new ZodPipe(planUpdate)) body: z.infer<typeof planUpdate>) {
    return this.plansService.update(key, body);
  }

  @PlatformRealm('plans:manage')
  @Put('plans/:key/entitlements')
  @Doc({ summary: 'Set the modules and limits a plan includes. Applies at once to every workspace on the plan.', body: planEntitlementsUpdate })
  planEntitlements(@Param('key') key: string, @Body(new ZodPipe(planEntitlementsUpdate)) body: z.infer<typeof planEntitlementsUpdate>) {
    return this.plansService.setEntitlements(key, body);
  }

  @PlatformRealm('plans:manage')
  @Post('plans/:key/archive')
  @HttpCode(200)
  @Doc({ summary: 'Stop offering a plan (workspaces on it keep it; open requests for it are declined)' })
  archivePlan(@Param('key') key: string) {
    return this.plansService.setArchived(key, true);
  }

  @PlatformRealm('plans:manage')
  @Post('plans/:key/restore')
  @HttpCode(200)
  @Doc({ summary: 'Offer an archived plan again' })
  restorePlan(@Param('key') key: string) {
    return this.plansService.setArchived(key, false);
  }

  @PlatformRealm('plans:manage')
  @Delete('plans/:key')
  @HttpCode(204)
  @Doc({ summary: 'Delete a plan no workspace has ever been on' })
  async deletePlan(@Param('key') key: string) {
    await this.plansService.remove(key);
  }

  @PlatformRealm('billing:read')
  @Get('plan-requests')
  @Doc({ summary: 'Plan requests from workspace admins (pending first)', query: planRequestsQuery })
  planRequests(@Query(new ZodPipe(planRequestsQuery)) q: z.infer<typeof planRequestsQuery>) {
    return this.plansService.requests(q.status);
  }

  @PlatformRealm('plans:manage')
  @Post('plan-requests/:id/decision')
  @HttpCode(200)
  @Doc({ summary: 'Approve (the plan is applied to the workspace) or decline a plan request', body: planRequestDecision })
  decidePlanRequest(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(planRequestDecision)) body: z.infer<typeof planRequestDecision>) {
    return this.plansService.decide(id, body.decision, body.note);
  }

  @PlatformRealm('plans:manage')
  @Put('plans/:key/prices')
  @Doc({ summary: 'Set a plan\'s per-seat price in a currency', body: planPriceUpdate })
  price(@Param('key') key: string, @Body(new ZodPipe(planPriceUpdate)) body: z.infer<typeof planPriceUpdate>) {
    return this.platform.setPrice(key, body);
  }

  @PlatformRealm('health:read')
  @Get('health')
  @Doc({ summary: 'System health: API, database, migrations, outbox backlog, audit chain' })
  health() {
    return this.platform.health();
  }

  @PlatformRealm('audit:read')
  @Get('password-resets')
  @Doc({ summary: 'Forgot-password requests and completed resets at every level (Console Admin, Super, HR and Employee Workspace), newest first', query: passwordResetsQuery })
  passwordResets(@Query(new ZodPipe(passwordResetsQuery)) q: z.infer<typeof passwordResetsQuery>) {
    return this.resets.platformList(q);
  }

  @PlatformRealm('audit:read')
  @Get('audit')
  @Doc({ summary: 'Platform-level audit trail' })
  audit() {
    return this.platform.platformAudit();
  }

  @PlatformRealm('admins:manage')
  @Get('admins')
  @Doc({ summary: 'List SAMPLEDGE platform admins' })
  admins() {
    return this.platform.admins();
  }

  @PlatformRealm('admins:manage')
  @Post('admins')
  @Doc({ summary: 'Create a platform admin (they sign in with email and password)', body: createAdmin })
  createAdmin(@Body(new ZodPipe(createAdmin)) body: z.infer<typeof createAdmin>) {
    return this.platform.createAdmin(body);
  }

  @PlatformRealm('admins:manage')
  @Patch('admins/:id')
  @Doc({ summary: 'Rename an admin, change their role, or disable / re-enable them (not yourself, never the last Super admin)', body: updateAdmin })
  updateAdmin(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(updateAdmin)) body: z.infer<typeof updateAdmin>) {
    return this.platform.updateAdmin(id, body);
  }

  @PlatformRealm('admins:manage')
  @Post('admins/:id/reset-password')
  @HttpCode(200)
  @Doc({ summary: 'Give an admin a temporary password; they choose a new one at next sign-in', body: resetAdminPassword })
  resetAdminPassword(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(resetAdminPassword)) body: z.infer<typeof resetAdminPassword>) {
    return this.platform.resetAdminPassword(id, body.password);
  }

  @PlatformRealm('admins:manage')
  @Post('admins/:id/reset-mfa')
  @HttpCode(200)
  @Doc({ summary: 'Remove an admin\'s two-step verification (lost phone); they set it up again at next sign-in' })
  resetAdminMfa(@Param('id', UuidPipe) id: string) {
    return this.platform.resetAdminMfa(id);
  }

  @PlatformRealm('admins:manage')
  @Post('admins/:id/unlock')
  @HttpCode(200)
  @Doc({ summary: 'Clear a sign-in lockout after too many wrong attempts' })
  unlockAdmin(@Param('id', UuidPipe) id: string) {
    return this.platform.unlockAdmin(id);
  }
}

/**
 * Installation-wide integrations (Claude AI, email, mobile push, virus scanning, mobile sign-in addresses), set up in
 * the Console instead of the server's environment file. Everyone who can see System health can see them (secrets are
 * never returned); only Super admins can change or test them.
 */
@Controller('platform/integrations')
export class PlatformIntegrationsController {
  constructor(private readonly integrations: PlatformIntegrationsService) {}

  @PlatformRealm('health:read')
  @Get()
  @Doc({ summary: 'Installation-wide integrations: what is in effect, where it comes from (Console or environment) and the last connection test. Secrets show their last characters only.' })
  list() {
    return this.integrations.list();
  }

  @PlatformRealm('integrations:manage')
  @Put(':key')
  @Doc({ summary: 'Save an integration in the Console (it then wins over the environment). Secret fields left empty keep the secret in effect; null removes it.', body: integrationValues })
  save(@Param('key', new ZodPipe(integrationKey)) key: PlatformIntegrationKey, @Body(new ZodPipe(integrationValues)) body: Record<string, unknown>) {
    return this.integrations.save(key, body);
  }

  @PlatformRealm('integrations:manage')
  @Post(':key/test')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Doc({ summary: 'Test the values on screen against the real service without saving them (email can send a test message, push can alert one device)', body: integrationTest })
  test(@Param('key', new ZodPipe(integrationKey)) key: PlatformIntegrationKey, @Body(new ZodPipe(integrationTest)) body: z.infer<typeof integrationTest>) {
    const { values, ...extras } = body;
    return this.integrations.test(key, values, extras);
  }

  @PlatformRealm('integrations:manage')
  @Delete(':key')
  @Doc({ summary: 'Forget the Console setting so the server\'s environment variables apply again' })
  reset(@Param('key', new ZodPipe(integrationKey)) key: PlatformIntegrationKey) {
    return this.integrations.reset(key);
  }
}
