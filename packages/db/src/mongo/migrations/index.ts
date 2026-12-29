import type { MongoMigration } from '../migrator';
import { m0001Foundation } from './0001_foundation';
import { m0002PlatformAdminPasswordChange } from './0002_platform_admin_password_change';
import { m0020EmployeeWorkspacePermissions } from './0020_employee_workspace_permissions';
import { m0030NotificationCenter } from './0030_notification_center';
import { m0031ApprovalCategories } from './0031_approval_categories';
import { m0032AnnouncementsUpgrade } from './0032_announcements_upgrade';
import { m0033LeaveUpgrade } from './0033_leave_upgrade';
import { m0034RewardPayouts } from './0034_reward_payouts';
import { m0035FeatureManagement } from './0035_feature_management';
import { m0040LeaveRebuild } from './0040_leave_rebuild';
import { m0060DataImport } from './0060_data_import';
import { m0070LearningModules } from './0070_learning_modules';
import { m0080LearningNotifications } from './0080_learning_notifications';
import { m0081ConsoleAlertsSeen } from './0081_console_alerts_seen';
import { m0100DocumentCenter } from './0100_document_center';
import { m0110CandidateCrm } from './0110_candidate_crm';
import { m0130WorkspaceLimits } from './0130_workspace_limits';
import { m0140HelpCentre } from './0140_help_centre';
import { m0150ConsoleCommandCenter } from './0150_console_command_center';
import { m0160SimpleLeavePermissions } from './0160_simple_leave_permissions';
import { m0170NotificationFramework } from './0170_notification_framework';
import { m0180DeletePermissions } from './0180_delete_permissions';
import { m0190WorkModeAttendance } from './0190_work_mode_attendance';
import { m0200Feedback25Nov } from './0200_feedback_25_nov';
import { m0210OnboardingDocuments } from './0210_onboarding_documents';
import { m0230CareerEnquiry } from './0230_career_enquiry';
import { m0260IntegrationHub } from './0260_integration_hub';
import { m0270WorkspaceSections } from './0270_workspace_sections';
import { m0280RequestEmailsTeamStatus } from './0280_request_emails_team_status';
import { m0281DaySessions } from './0281_day_sessions';
import { m0290AddEmployeeRedesign } from './0290_add_employee_redesign';
import { m0310RichAnnouncements } from './0310_rich_announcements';
import { m0320SpeedIndexes } from './0320_speed_indexes';
import { m0360LearningStudio } from './0360_learning_studio';
import { m0361LearningProgramme } from './0361_learning_programme';
import { m0370ProfileUpdateBundles } from './0370_profile_update_bundles';
import { m0380FormFullControl } from './0380_form_full_control';
import { m0390MySalary } from './0390_my_salary';
import { m0400AdminControlCentre } from './0400_admin_control_centre';
import { m0410OrgHierarchy } from './0410_org_hierarchy';
import { m0420AccessSync } from './0420_access_sync';
import { m0440EmployeeListFilters } from './0440_employee_list_filters';
import { m0450DeleteCentre } from './0450_delete_centre';
import { m0460HrPolicies } from './0460_hr_policies';
import { m0500CommunicationSettings } from './0500_communication_settings';
import { m0540LeaveCreditCarry } from './0540_leave_credit_carry';
import { m0560OfferLetters } from './0560_offer_letters';
import { m0580AddEmployeeFields } from './0580_add_employee_fields';
import { m0600OfferLetterSend } from './0600_offer_letter_send';
import { m0610PunchChannel } from './0610_punch_channel';
import { m0620ConfirmationReminders } from './0620_confirmation_reminders';
import { m0620ProfileProofs } from './0620_profile_proofs';
import { m0630ActivityLogEmail } from './0630_activity_log_email';
import { m0640SmtpOnly } from './0640_smtp_only';
import { m0650FeatureFlow } from './0650_feature_flow';
import { m0660OptionalTwoStep } from './0660_optional_two_step';
import { m0670SamConnect } from './0670_sam_connect';
import { m0680EmailStudio } from './0680_email_studio';
import { m0690HelpKnowledgeCentre } from './0690_help_knowledge_centre';
import { m0700SamConnectV2 } from './0700_sam_connect_v2';
import { m0710OfficeNetwork } from './0710_office_network';

/** Every MongoDB migration, in order. Append new ones; never edit or reorder one that has shipped. */
export const MONGO_MIGRATIONS: MongoMigration[] = [
  m0001Foundation,
  m0002PlatformAdminPasswordChange,
  m0020EmployeeWorkspacePermissions,
  m0030NotificationCenter,
  m0031ApprovalCategories,
  m0032AnnouncementsUpgrade,
  m0033LeaveUpgrade,
  m0034RewardPayouts,
  m0035FeatureManagement,
  m0040LeaveRebuild,
  m0060DataImport,
  m0070LearningModules,
  m0080LearningNotifications,
  m0081ConsoleAlertsSeen,
  m0100DocumentCenter,
  m0110CandidateCrm,
  m0130WorkspaceLimits,
  m0140HelpCentre,
  m0150ConsoleCommandCenter,
  m0160SimpleLeavePermissions,
  m0170NotificationFramework,
  m0180DeletePermissions,
  m0190WorkModeAttendance,
  m0200Feedback25Nov,
  m0210OnboardingDocuments,
  m0230CareerEnquiry,
  m0260IntegrationHub,
  m0270WorkspaceSections,
  m0280RequestEmailsTeamStatus,
  m0281DaySessions,
  m0290AddEmployeeRedesign,
  m0310RichAnnouncements,
  m0320SpeedIndexes,
  m0360LearningStudio,
  m0361LearningProgramme,
  m0370ProfileUpdateBundles,
  m0380FormFullControl,
  m0390MySalary,
  m0400AdminControlCentre,
  m0410OrgHierarchy,
  m0420AccessSync,
  m0440EmployeeListFilters,
  m0450DeleteCentre,
  m0460HrPolicies,
  m0500CommunicationSettings,
  m0540LeaveCreditCarry,
  m0560OfferLetters,
  m0580AddEmployeeFields,
  m0600OfferLetterSend,
  m0610PunchChannel,
  m0620ConfirmationReminders,
  m0620ProfileProofs,
  m0630ActivityLogEmail,
  m0640SmtpOnly,
  m0650FeatureFlow,
  m0660OptionalTwoStep,
  m0670SamConnect,
  m0680EmailStudio,
  m0690HelpKnowledgeCentre,
  m0700SamConnectV2,
  m0710OfficeNetwork,
];
