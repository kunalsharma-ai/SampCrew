import type { CareerCap, CareerStage } from '@crew/contracts';

export interface CareerContext {
  level: 'super' | 'hr';
  caps: CareerCap[];
  canManage: boolean;
  canConfigure: boolean;
  workspaces: { key: string; name: string; scope: 'all' | 'assigned' }[];
  stages: CareerStage[];
  assignees: { membershipId: string; name: string; level: string }[];
  hrWorkspaces: { id: string; name: string }[];
  integration: {
    websiteName: string; websiteUrl: string; enabled: boolean; connected: boolean;
    lastReceivedAt: string | null; lastSuccessAt: string | null; lastError: string | null; lastErrorAt: string | null;
    fetching: boolean; lastFetchAt: string | null; lastFetch: { ok: boolean; message: string; imported: number } | null;
  } | null;
  counts: { total: number; newToday: number; notInCrm: number; unread: number };
}

export interface CareerRow {
  id: string; code: string; kind: 'application' | 'enquiry'; candidateId: string; candidateCode: string | null; name: string; email: string | null; phone: string | null;
  location: string | null; hasPhoto: boolean; position: string | null; department: string | null; stage: string; stageLabel: string; stageKind: string;
  submittedAt: string; lastActivityAt: string | null; stageEnteredAt: string | null; hrName: string | null; hrMembershipId: string | null;
  recruiterName: string | null; recruiterMembershipId: string | null; hrWorkspaceName: string; cvState: string; inCrm: boolean; movedToCrmAt: string | null;
  nextFollowUpAt: string | null; nextInterviewAt: string | null; resubmissions: number; source: string;
}

export interface CareerDashboard {
  cards: { key: string; label: string; count: number }[];
  pipeline: { key: string; label: string; kind: string; count: number }[];
  weeks: { week: string; received: number }[];
  recent: CareerRow[];
  upcomingInterviews: { id: string; applicationId: string; name: string; position: string | null; startsAt: string; type: string; typeLabel: string; interviewer: string | null; meetingLink: string | null }[];
  followUps: { id: string; applicationId: string; name: string; dueAt: string; note: string | null; overdue: boolean }[];
  positions: { position: string; count: number }[];
  options: { positions: string[]; departments: string[] };
  thisWeek: number;
  movedToCrm: number;
  sync: { connected: boolean; enabled: boolean; websiteName: string; lastReceivedAt: string | null; lastSuccessAt: string | null; lastError: string | null; failed: number; pending: number } | null;
}

export interface CareerList { total: number; rows: CareerRow[]; stages: CareerStage[] }

type Shown = { key: string; label: string; value: string };
export interface CareerProfile {
  application: CareerRow & { websiteName: string | null; externalId: string | null; websiteStage: string | null; websiteSyncedAt: string | null; hrWorkspaceId: string | null };
  personal: Shown[];
  applicationInfo: Shown[];
  extra: Shown[];
  crm: { inCrm: boolean; candidateCode: string | null; movedAt: string | null; movedBy: string | null };
  cv: { id: string; fileName: string; contentType: string; size: number; previewable: boolean } | null;
  cvState: string;
  documents: { id: string; fileName: string; contentType: string; size: number }[];
  calls: { id: string; outcome: string; outcomeLabel: string; durationMinutes: number | null; notes: string | null; at: string; by: string | null }[];
  emails: { id: string; subject: string; at: string; by: string | null }[];
  followUps: { id: string; dueAt: string; note: string | null; status: string; assignee: string | null; overdue: boolean }[];
  interviews: {
    id: string; startsAt: string; durationMinutes: number; type: string; typeLabel: string; status: string; interviewer: string | null; interviewerMembershipId: string | null;
    meetingLink: string | null; location: string | null; notes: string | null; feedback: string | null; cancelReason: string | null; rescheduled: number;
  }[];
  notes: { id: string; kind: string; body: string; at: string; by: string | null; inCrm: boolean }[];
  history: { id: string; kind: string; from: string | null; to: string | null; comment: string | null; detail: Record<string, unknown>; at: string; by: string }[];
  otherApplications: CareerRow[];
  can: { manage: boolean; cv: boolean; contact: boolean; interviews: boolean; crm: boolean; assignWorkspace: boolean };
}

export interface CareerInterviewRow {
  id: string; applicationId: string; name: string; code: string; position: string | null; startsAt: string; durationMinutes: number; type: string; typeLabel: string;
  status: string; interviewer: string | null; meetingLink: string | null; location: string | null;
}
