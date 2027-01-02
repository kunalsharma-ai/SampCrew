import { Logger, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { UserThrottlerGuard } from './platform/http/user-throttler.guard';
import { SharedRateLimitStorage } from './platform/http/rate-limit-storage';
import { ApprovalsController } from './modules/approvals/approvals.controller';
import { ApprovalsService } from './modules/approvals/approvals.service';
import { ActivityController } from './modules/activity/activity.controller';
import { EmployeePageAccessController, EmployeeRecordController } from './modules/employees/employee-record.controller';
import { AuditController } from './modules/audit/audit.controller';
import { AuthController, MeController, PasswordResetsController } from './modules/auth/auth.controller';
import { PasswordResetService } from './modules/auth/password-reset.service';
import { AuthService } from './modules/auth/auth.service';
import { BillingController, BillingWebhooksController } from './modules/billing/billing.controller';
import { BillingService } from './modules/billing/billing.service';
import { BillingEngine } from './modules/billing/billing-engine.service';
import { BillingJobsService } from './modules/billing/billing-jobs.service';
import { PlatformBillingController } from './modules/billing/platform-billing.controller';
import { PlatformBillingService } from './modules/billing/platform-billing.service';
import { DocumentsController } from './modules/documents/documents.controller';
import { DocumentCenterController } from './modules/document-center/document-center.controller';
import { OnboardingDocumentsController } from './modules/document-center/onboarding-documents.controller';
import { EmployeeFormController, EmployeeFormService } from './modules/employees/employee-form';
import { FormsController, FormsService } from './modules/employees/forms';
import { OnboardingDocumentsService } from './modules/document-center/onboarding-documents.service';
import { DocumentCenterService } from './modules/document-center/document-center.service';
import { DocumentsService } from './modules/documents/documents.service';
import { CompensationController, DesignationsController, EmployeesController } from './modules/employees/employees.controller';
import { CompensationService } from './modules/employees/compensation.service';
import { SalaryController } from './modules/salary/salary.controller';
import { SalaryCyclesService } from './modules/salary/salary-cycles.service';
import { SalaryJobsService } from './modules/salary/salary-jobs.service';
import { SalaryService } from './modules/salary/salary.service';
import { InvitationsService } from './modules/employees/invitations.service';
import { ConfirmationsService } from './modules/employees/confirmations.service';
import { AssetsController, AssetsEmployeeController } from './modules/assets/assets.controller';
import { AssetsService } from './modules/assets/assets.service';
import { BgvController, BgvEmployeeController, BgvPortalController } from './modules/bgv/bgv.controller';
import { BgvService } from './modules/bgv/bgv.service';
import { CustomFieldFilesController, CustomFieldsController } from './modules/custom-fields/custom-fields.controller';
import { CustomFieldsService } from './modules/custom-fields/custom-fields.service';
import { EmployeeImportController, HrAdminController } from './modules/hr-admin/hr-admin.controller';
import { EmployeeImportService } from './modules/hr-admin/employee-import.service';
import { DataImportController, EmployeeBulkController } from './modules/data-import/data-import.controller';
import { EmployeeBulkService } from './modules/data-import/employee-bulk.service';
import { DataImportService } from './modules/data-import/data-import.service';
import { MasterDataController } from './modules/master-data/master-data.controller';
import { MasterDataService } from './modules/master-data/master-data.service';
import { HrAdminService } from './modules/hr-admin/hr-admin.service';
import { HierarchyController } from './modules/hierarchy/hierarchy.controller';
import { WorkspaceLimitsController } from './modules/workspace-limits/workspace-limits.controller';
import { CommActivityMailService } from './modules/communication-settings/comm-activity-mail.service';
import { CommAdminService } from './modules/communication-settings/comm-admin.service';
import { CommCredentials } from './modules/communication-settings/comm-credentials';
import { CommunicationSettingsController } from './modules/communication-settings/communication-settings.controller';
import { EmailTemplatesController, EmailTemplatesService } from './modules/mail-setup/email-templates';
import { ConsoleEmailStudioController, EmailLinksController, EmailStudioController, MyEmailsController } from './modules/email-studio/email-studio.controller';
import { EmailStudioService } from './modules/email-studio/email-studio.service';
import { StudioConsoleService } from './modules/email-studio/studio-console.service';
import { StudioEngineService } from './modules/email-studio/studio-engine.service';
import { WorkspacePermissionsController } from './modules/workspace-permissions/workspace-permissions.controller';
import { WorkspacePermissionsService } from './modules/workspace-permissions/workspace-permissions.service';
import { AccessSyncController, PlatformAccessSyncController } from './modules/access-sync/access-sync.controller';
import { AccessSyncService } from './modules/access-sync/access-sync.service';
import { FeatureFlowController, PlatformConfigurationController } from './modules/access-sync/feature-flow.controller';
import { FeatureFlowService } from './modules/access-sync/feature-flow.service';
import { WorkspaceControlController } from './modules/workspace-control/workspace-control.controller';
import { WorkspaceControlService } from './modules/workspace-control/workspace-control.service';
import { AdminCentreController, AdminCentreService } from './modules/workspace-control/admin-centre';
import { OrgHierarchyController } from './modules/org-hierarchy/org-hierarchy.controller';
import { HrPoliciesController } from './modules/hr-policies/hr-policies.controller';
import { OfferLettersController } from './modules/offer-letters/offer-letters.controller';
import { OfferLettersService } from './modules/offer-letters/offer-letters.service';
import { HrPoliciesService } from './modules/hr-policies/hr-policies.service';
import { HrPolicyJobsService } from './modules/hr-policies/hr-policy-jobs.service';
import { HrPolicyReportsService } from './modules/hr-policies/hr-policy-reports.service';
import { OrgHierarchyService } from './modules/org-hierarchy/org-hierarchy.service';
import { WorkspaceLimitsService } from './modules/workspace-limits/workspace-limits.service';
import { HierarchyService } from './modules/hierarchy/hierarchy.service';
import { FeatureLevelsService } from './modules/hierarchy/feature-levels.service';
import { EmployeesService } from './modules/employees/employees.service';
import { EmployeeFiltersController, EmployeeFiltersService } from './modules/employees/employee-filters';
import { EventsController } from './modules/events/events.controller';
import { HealthController } from './modules/health/health.controller';
import { GeoController } from './modules/geo/geo.controller';
import { HrJobsService } from './modules/hr-jobs/hr-jobs.service';
import { CandidateCrmController } from './modules/candidate-crm/crm.controller';
import { CrmAccessService } from './modules/candidate-crm/crm-access.service';
import { CrmFieldsService } from './modules/candidate-crm/crm-fields.service';
import { CrmImportService } from './modules/candidate-crm/crm-import.service';
import { CrmJobsService } from './modules/candidate-crm/crm-jobs.service';
import { CrmWorkService } from './modules/candidate-crm/crm-work.service';
import { CrmService } from './modules/candidate-crm/crm.service';
import { CareerEnquiryController, CareerIntakeController, PlatformCareerController } from './modules/career-enquiry/career.controller';
import { CareerAccessService } from './modules/career-enquiry/career-access.service';
import { CareerConsoleService } from './modules/career-enquiry/career-console.service';
import { CareerCrmService } from './modules/career-enquiry/career-crm.service';
import { CareerJobsService } from './modules/career-enquiry/career-jobs.service';
import { CareerSettingsService } from './modules/career-enquiry/career-settings.service';
import { CareerSyncService } from './modules/career-enquiry/career-sync.service';
import { CareerPullService } from './modules/career-enquiry/career-pull.service';
import { CareerService } from './modules/career-enquiry/career.service';
import { LateComingController, LeavePenaltiesController } from './modules/discipline/discipline.controller';
import { DisciplineService } from './modules/discipline/discipline.service';
import { LeaveController } from './modules/leave/leave.controller';
import { RequestsController } from './modules/requests/requests.controller';
import { RequestsService } from './modules/requests/requests.service';
import { RequestEmailsService } from './modules/requests/request-emails.service';
import { TeamStatusController } from './modules/team-status/team-status.controller';
import { TeamStatusService } from './modules/team-status/team-status.service';
import { LeaveService } from './modules/leave/leave.service';
import { MembersController } from './modules/members/members.controller';
import { MembersService } from './modules/members/members.service';
import { DashboardController, DashboardService } from './modules/experience/dashboard.controller';
import { HomeController } from './modules/home/home.controller';
import { HomeService } from './modules/home/home.service';
import { OverviewController, OverviewService } from './modules/experience/overview.controller';
import { PreferencesController } from './modules/experience/preferences.controller';
import { ViewsController } from './modules/experience/views.controller';
import { BidsController, ProposalsPublicController } from './modules/bids/bids.controller';
import { IqController } from './modules/iq/iq.controller';
import { IqService } from './modules/iq/iq.service';
import { ProposalsPublicService } from './modules/bids/proposals-public.service';
import { BidsService } from './modules/bids/bids.service';
import { LensesController } from './modules/universe/lenses.controller';
import { LensesService } from './modules/universe/lenses.service';
import { SkillCatalogueService } from './modules/universe/skill-catalogue.service';
import { UniverseController } from './modules/universe/universe.controller';
import { UniverseService } from './modules/universe/universe.service';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { OnboardingController } from './modules/onboarding/onboarding.controller';
import { OnboardingService } from './modules/onboarding/onboarding.service';
import { TasksController } from './modules/tasks/tasks.controller';
import { RecordDeletesController } from './modules/record-deletes/record-deletes.controller';
import { DeleteCentreController, DeleteCentreService, RecentlyDeletedController } from './modules/record-deletes/delete-centre';
import { RecordDeletesService } from './modules/record-deletes/record-deletes.service';
import { ProfileController } from './modules/employees/profile.controller';
import { ProfileService } from './modules/employees/profile.service';
import { WorkspaceController } from './modules/workspace/workspace.controller';
import { WorkspaceService } from './modules/workspace/workspace.service';
import { AppraisalsController } from './modules/talent/appraisals.controller';
import { AppraisalsService } from './modules/talent/appraisals.service';
import { TasksService } from './modules/tasks/tasks.service';
import { SetupController } from './modules/setup/setup.controller';
import { SignatureAgentController, SignaturesController } from './modules/signatures/signatures.controller';
import { SignaturesService } from './modules/signatures/signatures.service';
import { SetupService } from './modules/setup/setup.service';
import {
  BusinessUnitsController,
  DepartmentsController,
  LegalEntitiesController,
  LocationsController,
  OrganizationController,
} from './modules/organization/organization.controller';
import { OrganizationService } from './modules/organization/organization.service';
import { ConsoleRoutes } from './modules/master/console-routes';
import { MasterLaunchController } from './modules/master/launch.controller';
import { MasterLaunchService } from './modules/master/launch.service';
import { MasterConsoleService } from './modules/master/master-console.service';
import { MasterController } from './modules/master/master.controller';
import { MasterEmailService } from './modules/master/master-email.service';
import { MasterTrialService } from './modules/master/master-trial.service';
import { MasterService } from './modules/master/master.service';
import { ConsoleController } from './modules/console/console.controller';
import { CommandCenterService } from './modules/console/command-center.service';
import { CompaniesService } from './modules/console/companies.service';
import { ConsoleAuditService } from './modules/console/console-audit.service';
import { ConsoleNotificationsService } from './modules/console/console-notifications.service';
import { ConsoleReportsService } from './modules/console/console-reports.service';
import { ConsoleRolesService } from './modules/console/console-roles.service';
import { ConsoleSearchService } from './modules/console/console-search.service';
import { ConsoleSettingsService } from './modules/console/console-settings.service';
import { PlanImpactService } from './modules/console/plan-impact.service';
import { RefundsService } from './modules/console/refunds.service';
import { RequestMetricsMiddleware, RequestMetricsService, SystemStatusService } from './modules/console/system-status.service';
import { ViewAsService } from './modules/console/view-as.service';
import { ConsoleNotifyService } from './platform/notify/console-notify.service';
import { PlatformAuthController, PlatformController, PlatformIntegrationsController, PlatformSetupController } from './modules/platform-admin/platform.controller';
import { FirstRunService } from './modules/platform-admin/first-run.service';
import { PlatformAuthService } from './modules/platform-admin/platform-auth.service';
import { PlatformService } from './modules/platform-admin/platform.service';
import { AccessControlsService } from './modules/platform-admin/access-controls.service';
import { PlatformFeaturesService } from './modules/platform-admin/platform-features.service';
import { PlansService } from './modules/platform-admin/plans.service';
import { PlanCatalogueService } from './modules/platform-admin/plan-catalogue.service';
import { StatutoryPacksService } from './modules/platform-admin/statutory-packs.service';
import { TenantControlService } from './modules/platform-admin/tenant-control.service';
import { RolesController } from './modules/roles/roles.controller';
import { RolesService } from './modules/roles/roles.service';
import { SupportAccessController, TenancyController } from './modules/tenancy/tenancy.controller';
import { AttendanceController, DeviceApiController, DevicesController, KioskController, ShiftsController, ZkPushController } from './modules/attendance/attendance.controller';
import { AttendanceDaysService } from './modules/attendance/attendance-days.service';
import { AttendanceAccessService } from './modules/attendance/attendance-access.service';
import { AttendanceOverviewController } from './modules/attendance/attendance-overview.controller';
import { AttendanceOverviewService } from './modules/attendance/attendance-overview.service';
import { AttendanceService } from './modules/attendance/attendance.service';
import { WorkModeController } from './modules/attendance/work-mode.controller';
import { WorkModeService } from './modules/attendance/work-mode.service';
import { WorkSchedulesController } from './modules/attendance/work-schedules.controller';
import { WorkSchedulesService } from './modules/attendance/work-schedules.service';
import { HolidayCalendarController } from './modules/attendance/holiday-calendar.controller';
import { HolidayCalendarService } from './modules/attendance/holiday-calendar.service';
import { AttendanceCalendarController } from './modules/attendance/attendance-calendar.controller';
import { AttendanceCalendarService } from './modules/attendance/attendance-calendar.service';
import { WeeklyOffService } from './modules/attendance/weekly-off.service';
import { WfhAssignmentsController } from './modules/attendance/wfh-assignments.controller';
import { WfhAssignmentsService } from './modules/attendance/wfh-assignments.service';
import { WorkforceService } from './modules/attendance/workforce.service';
import { DevicesService } from './modules/attendance/devices.service';
import { ShiftsService } from './modules/attendance/shifts.service';
import { CandidatesService } from './modules/recruitment/candidates.service';
import { CareersService } from './modules/recruitment/careers.service';
import { InterviewsService } from './modules/recruitment/interviews.service';
import { OffersService } from './modules/recruitment/offers.service';
import { CareersPublicController, RecruitmentController, ResumeFilesController } from './modules/recruitment/recruitment.controller';
import { RequisitionsService } from './modules/recruitment/requisitions.service';
import { ExpensesService } from './modules/payroll/expenses.service';
import { PayrollConfigService } from './modules/payroll/payroll-config.service';
import { PayrollRunsService } from './modules/payroll/payroll-runs.service';
import { ExpensesController, PayrollController, PayslipsController, ReceiptFilesController } from './modules/payroll/payroll.controller';
import { PayslipsService } from './modules/payroll/payslips.service';
import { SalariesService } from './modules/payroll/salaries.service';
import { EngagementService } from './modules/talent/engagement.service';
import { GoalsService } from './modules/talent/goals.service';
import { LearningService } from './modules/talent/learning.service';
import { LearnerService } from './modules/learning/learner.service';
import { LearningReportsService } from './modules/learning/learning-reports.service';
import { CertificateVerifyController, LearningFilesController, LmsController } from './modules/learning/lms.controller';
import { CertificatesService } from './modules/learning/certificates.service';
import { LearningStudioService } from './modules/learning/learning-studio.service';
import { LmsService } from './modules/learning/lms.service';
import { ReviewsService } from './modules/talent/reviews.service';
import { EngagementController, GoalsController, LearningController, ReviewsController, TalentPeopleController } from './modules/talent/talent.controller';
import { AnnouncementsService } from './modules/helpdesk/announcements.service';
import { AnnouncementsController, HelpdeskController } from './modules/helpdesk/helpdesk.controller';
import { HelpdeskService } from './modules/helpdesk/helpdesk.service';
import { HelpController, PlatformHelpController, PublicHelpController } from './modules/help/help.controller';
import { ConsoleWebsiteController, PublicPlansController, PublicWebsiteController } from './modules/website/website.controller';
import { WebsiteService } from './modules/website/website.service';
import { HelpContentService } from './modules/help/help-content.service';
import { HelpAnalyticsService } from './modules/help/help-analytics.service';
import { HelpConnectService } from './modules/help/help-connect.service';
import { HelpNoticesService } from './modules/help/help-notices.service';
import { HelpOrgService } from './modules/help/help-org.service';
import { HelpQueriesService } from './modules/help/help-queries.service';
import { CommFilesController, CommunicationController } from './modules/communication/communication.controller';
import { CommunicationService } from './modules/communication/communication.service';
import { CommFilesService } from './modules/communication/files.service';
import { MobileAppAdminController, MobileAppController } from './modules/mobile/mobile-app.controller';
import { MobileController } from './modules/mobile/mobile.controller';
import { AiController } from './modules/ai/ai.controller';
import { AiGatewayService } from './modules/ai/ai-gateway.service';
import { AiService } from './modules/ai/ai.service';
import { AssistantService } from './modules/ai/assistant.service';
import { AutomationController } from './modules/automation/automation.controller';
import { IntegrationsController } from './modules/integrations/integrations.controller';
import { IntegrationHubController, IntegrationInboundController, IntegrationUseController, PlatformIntegrationCatalogueController } from './modules/integration-hub/hub.controller';
import { PlatformSamConnectController, PublicSamConnectController, PublicSamConnectFrameController, SamConnectController } from './modules/sam-connect/sam-connect.controller';
import { SamConnectService as SamConnectProvisioning } from './modules/sam-connect/sam-connect.service';
import { HubAccessService } from './modules/integration-hub/hub-access.service';
import { HubConsoleService } from './modules/integration-hub/hub-console.service';
import { HubService } from './modules/integration-hub/hub.service';
import { SampConnectService } from './modules/integration-hub/sampconnect.service';
import { IdentityController } from './modules/identity/identity.controller';
import { ScimController } from './modules/identity/scim.controller';
import { ScimService } from './modules/identity/scim.service';
import { ScimGroupsService } from './modules/identity/scim-groups.service';
import { SsoService } from './modules/identity/sso.service';
import { SampledgeService } from './modules/identity/sampledge.service';
import { PrivacyController, RetentionController } from './modules/privacy/privacy.controller';
import { PrivacyService } from './modules/privacy/privacy.service';
import { ApiKeysService } from './modules/integrations/api-keys.service';
import { WebhooksService } from './modules/integrations/webhooks.service';
import { ConnectionsService } from './modules/integrations/connections.service';
import { AutomationService } from './modules/automation/automation.service';
import { WorkflowRunnerService } from './modules/automation/workflow-runner.service';
import { InsightsController } from './modules/insights/insights.controller';
import { InsightsService } from './modules/insights/insights.service';
import { MobileAppService } from './modules/mobile/mobile-app.service';
import { MobileService } from './modules/mobile/mobile.service';
import { AuditService } from './platform/audit/audit.service';
import { AuthGuard } from './platform/auth/auth.guard';
import { TokenService } from './platform/auth/token.service';
import { AuthzService } from './platform/authz/authz.service';
import { APP_CONFIG, loadConfig } from './platform/config/config';
import { loadInstanceSecrets } from './platform/config/instance-secrets';
import { MongoService } from './platform/database/mongo.service';
import { EntitlementsService } from './platform/entitlements/entitlements.service';
import { OutboxService } from './platform/events/outbox.service';
import { contextMiddleware } from './platform/http/context.middleware';
import { ErrorEnvelopeFilter } from './platform/http/exception.filter';
import { DeleteAuditInterceptor } from './platform/http/delete-audit.interceptor';
import { DeviceSyncInterceptor } from './platform/http/device-sync.interceptor';
import { IdempotencyInterceptor } from './platform/http/idempotency.interceptor';
import { PlatformIntegrationsService } from './platform/integrations/platform-integrations.service';
import { MailerService } from './platform/notify/mailer.service';
import { NotificationService } from './platform/notify/notification.service';
import { LiveService } from './platform/notify/live.service';
import { PushService } from './platform/notify/push.service';
import { StorageService } from './platform/storage/storage.service';

export const CONTROLLERS = [
  HealthController,
  GeoController,
  EventsController,
  AuthController,
  PasswordResetsController,
  MeController,
  TenancyController,
  SupportAccessController,
  OrganizationController,
  LegalEntitiesController,
  BusinessUnitsController,
  LocationsController,
  DepartmentsController,
  MembersController,
  RolesController,
  AuditController,
  ActivityController,
  EmployeeRecordController,
  EmployeePageAccessController,
  BillingController,
  BillingWebhooksController,
  DesignationsController,
  // Before EmployeesController, so /employees/import is not read as an employee id.
  EmployeeImportController,
  DataImportController,
  EmployeeBulkController,
  MasterDataController,
  EmployeesController,
  EmployeeFiltersController,
  AssetsController,
  AssetsEmployeeController,
  BgvController,
  BgvEmployeeController,
  BgvPortalController,
  CustomFieldsController,
  CustomFieldFilesController,
  HrAdminController,
  HierarchyController,
  WorkspaceLimitsController,
  CommunicationSettingsController,
  EmailTemplatesController,
  MyEmailsController,
  EmailStudioController,
  EmailLinksController,
  ConsoleEmailStudioController,
  WorkspacePermissionsController,
  AccessSyncController,
  PlatformAccessSyncController,
  FeatureFlowController,
  PlatformConfigurationController,
  WorkspaceControlController,
  AdminCentreController,
  OrgHierarchyController,
  HrPoliciesController,
  OfferLettersController,
  OnboardingController,
  TasksController,
  RecordDeletesController,
  DeleteCentreController,
  RecentlyDeletedController,
  ProfileController,
  WorkspaceController,
  AppraisalsController,
  SetupController,
  SignaturesController,
  SignatureAgentController,
  DocumentsController,
  DocumentCenterController,
  OnboardingDocumentsController,
  EmployeeFormController,
  CompensationController,
  SalaryController,
  FormsController,
  LeaveController,
  RequestsController,
  TeamStatusController,
  LeavePenaltiesController,
  ApprovalsController,
  NotificationsController,
  PreferencesController,
  ViewsController,
  BidsController,
  ProposalsPublicController,
  IqController,
  UniverseController,
  LensesController,
  DashboardController,
  HomeController,
  OverviewController,
  AttendanceController,
  AttendanceOverviewController,
  WorkModeController,
  WorkSchedulesController,
  WfhAssignmentsController,
    HolidayCalendarController,
    AttendanceCalendarController,
  KioskController,
  ShiftsController,
  DevicesController,
  ZkPushController,
  DeviceApiController,
  LateComingController,
  RecruitmentController,
  CandidateCrmController,
  CareerEnquiryController,
  CareerIntakeController,
  PlatformCareerController,
  CareersPublicController,
  ResumeFilesController,
  PayrollController,
  PayslipsController,
  ExpensesController,
  ReceiptFilesController,
  GoalsController,
  ReviewsController,
  TalentPeopleController,
  LearningController,
  EngagementController,
  HelpdeskController,
  AnnouncementsController,
  CommunicationController,
  HelpController,
  PlatformHelpController,
  PublicHelpController,
  PublicWebsiteController,
  PublicPlansController,
  ConsoleWebsiteController,
  CommFilesController,
  LmsController,
  CertificateVerifyController,
  LearningFilesController,
  MobileAppController,
  MobileAppAdminController,
  MobileController,
  AiController,
  AutomationController,
  IntegrationsController,
  IntegrationHubController,
  IntegrationUseController,
  IntegrationInboundController,
  PlatformIntegrationCatalogueController,
  SamConnectController,
  PublicSamConnectController,
  PublicSamConnectFrameController,
  PlatformSamConnectController,
  IdentityController,
  ScimController,
  PrivacyController,
  RetentionController,
  InsightsController,
  PlatformAuthController,
  PlatformSetupController,
  PlatformController,
  PlatformIntegrationsController,
  PlatformBillingController,
  ConsoleController,
  MasterLaunchController,
  MasterController,
];

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      // With REDIS_URL the counters are shared by all API servers; without it each server counts on its own, which
      // is only right for a single server (local development, tests, a one-replica install).
      useFactory: () => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: Number(process.env.API_RATE_LIMIT_PER_MINUTE ?? 600) }],
        storage: process.env.REDIS_URL ? new SharedRateLimitStorage(process.env.REDIS_URL) : undefined,
        // Tests switch limits off, except the ones that check them.
        skipIf: () => process.env.CREW_ENV === 'test' && process.env.CREW_TEST_RATE_LIMITS !== 'true',
      }),
    }),
  ],
  controllers: CONTROLLERS,
  providers: [
    // The configuration from the environment (database, addresses, limits) plus the signing keys kept in the database.
    { provide: APP_CONFIG, useFactory: () => loadInstanceSecrets(loadConfig(), (m) => new Logger('Config').warn(m)) },
    MongoService,
    TokenService,
    AuditService,
    OutboxService,
    AuthzService,
    EntitlementsService,
    AuthService,
    PasswordResetService,
    OrganizationService,
    MembersService,
    RolesService,
    BillingService,
    BillingEngine,
    BillingJobsService,
    PlatformBillingService,
    PlatformAuthService,
    PlatformService,
    AccessControlsService,
    PlatformFeaturesService,
    PlansService,
    PlanCatalogueService,
    StatutoryPacksService,
    TenantControlService,
    NotificationService,
    LiveService,
    ConsoleNotifyService,
    ConsoleSettingsService,
    WebsiteService,
    ConsoleNotificationsService,
    ConsoleRolesService,
    CompaniesService,
    CommandCenterService,
    ConsoleAuditService,
    ConsoleSearchService,
    ConsoleReportsService,
    RefundsService,
    PlanImpactService,
    RequestMetricsService,
    SystemStatusService,
    ViewAsService,
    ConsoleRoutes,
    MasterLaunchService,
    MasterConsoleService,
    MasterEmailService, MasterTrialService,
    MasterService,
    PlatformIntegrationsService,
    HubAccessService,
    HubService,
    HubConsoleService,
    SampConnectService,
    SamConnectProvisioning,
    FirstRunService,
    MailerService,
    StorageService,
    ApprovalsService,
    DashboardService,
    HomeService,
    OverviewService,
    BidsService,
    ProposalsPublicService,
    IqService,
    UniverseService,
    LensesService,
    SkillCatalogueService,
    OnboardingService,
    TasksService,
    RecordDeletesService,
    DeleteCentreService,
    ProfileService,
    WorkspaceService,
    AppraisalsService,
    SetupService,
    SignaturesService,
    LeaveService,
    RequestsService,
    RequestEmailsService,
    TeamStatusService,
    EmployeesService,
    EmployeeFiltersService,
    AssetsService,
    BgvService,
    CustomFieldsService,
    HrAdminService,
    HierarchyService,
    WorkspaceLimitsService,
    CommCredentials,
    CommAdminService,
    CommActivityMailService,
    EmailTemplatesService,
    EmailStudioService,
    StudioConsoleService,
    StudioEngineService,
    WorkspacePermissionsService,
    AccessSyncService,
    FeatureFlowService,
    WorkspaceControlService,
    AdminCentreService,
    OrgHierarchyService,
    HrPoliciesService,
    OfferLettersService,
    HrPolicyReportsService,
    HrPolicyJobsService,
    FeatureLevelsService,
    EmployeeImportService,
    DataImportService,
    EmployeeBulkService,
    MasterDataService,
    DocumentsService,
    DocumentCenterService,
    OnboardingDocumentsService,
    EmployeeFormService,
    CompensationService,
    SalaryService,
    SalaryCyclesService,
    SalaryJobsService,
    InvitationsService,
    ConfirmationsService,
    FormsService,
    AttendanceDaysService,
    AttendanceAccessService,
    AttendanceOverviewService,
    DisciplineService,
    AttendanceService,
    WorkModeService,
    WorkSchedulesService,
    HolidayCalendarService,
    AttendanceCalendarService,
    WeeklyOffService,
    WfhAssignmentsService,
    WorkforceService,
    ShiftsService,
    DevicesService,
    RequisitionsService,
    CandidatesService,
    CrmAccessService,
    CrmFieldsService,
    CrmService,
    CrmWorkService,
    CrmImportService,
    CrmJobsService,
    CareerAccessService,
    CareerService,
    CareerSyncService,
    CareerPullService,
    CareerCrmService,
    CareerSettingsService,
    CareerJobsService,
    CareerConsoleService,
    InterviewsService,
    OffersService,
    CareersService,
    PayrollConfigService,
    SalariesService,
    PayrollRunsService,
    PayslipsService,
    ExpensesService,
    GoalsService,
    ReviewsService,
    LearningService,
    LmsService,
    LearnerService,
    LearningStudioService,
    CertificatesService,
    LearningReportsService,
    EngagementService,
    HelpdeskService,
    HelpContentService,
    HelpQueriesService,
    HelpConnectService,
    HelpNoticesService,
    HelpOrgService,
    HelpAnalyticsService,
    CommFilesService,
    CommunicationService,
    AnnouncementsService,
    MobileAppService,
    MobileService,
    AiGatewayService,
    AiService,
    AssistantService,
    AutomationService,
    WorkflowRunnerService,
    ApiKeysService,
    SsoService,
    SampledgeService,
    ScimService,
    ScimGroupsService,
    PrivacyService,
    WebhooksService,
    ConnectionsService,
    InsightsService,
    PushService,
    HrJobsService,
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_INTERCEPTOR, useClass: DeleteAuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: DeviceSyncInterceptor },
    { provide: APP_FILTER, useClass: ErrorEnvelopeFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(contextMiddleware, RequestMetricsMiddleware).forRoutes('*');
  }
}
