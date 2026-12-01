import type { AssignmentSettings, BlockSource, BlockState, CertificateSettings, ContentBlock, DueState, LearnerQuestion, LearnerStatus, LearningCap, LearningSettings, LearningStage, MediaChapter, QuizQuestion, SubmissionStatus } from '@crew/contracts';

export interface LearningAccessView {
  level: 'super' | 'hr' | 'employee';
  manager: boolean;
  caps: Record<LearningCap, boolean>;
  scopes: { key: string; name: string; caps: LearningCap[] }[];
  learner: boolean;
}

export interface Creator { name: string | null; designation: string | null; workspace: string }

export interface LearningOptions {
  categories: string[];
  customCategories: { id: string; name: string }[];
  skills: string[];
  languages: string[];
  departments: { id: string; name: string }[];
  designations: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  hrWorkspaces: { id: string; name: string }[];
  canAssignCentral: boolean;
  people: { id: string; name: string; code: string; hrWorkspaceId: string | null; departmentId?: string | null; designationId?: string | null; managerId?: string | null }[];
  managers?: { id: string; name: string; code: string; team: number }[];
}

export interface ModuleSummary {
  id: string; title: string; shortDescription: string; category: string; topic: string; skills: string[]; difficulty: string; customDifficulty: string | null;
  durationMinutes: number | null; format: string; status: 'draft' | 'scheduled' | 'published' | 'archived'; version: number; unpublishedChanges: boolean;
  publishedAt: string | null; publishAt: string | null; coverFileId: string | null; tags: string[]; language: string; selfEnrol: boolean; certificate: boolean;
  creator: Creator; createdAt: string; contentKinds: string[]; blockCount: number; assigned: number; completed: number; completionRate: number | null;
  can: { edit: boolean; publish: boolean; assign: boolean };
}

export interface ModuleDetail extends ModuleSummary {
  description: string; customDifficulty: string; creatorName: string; creatorDesignation: string; defaultDueDays: number | null; hrWorkspaceId: string | null;
  objectives: string[]; sourceName: string; sourceUrl: string | null; priority: string; gateAssessment: boolean; instructions: string; expiresOn: string | null;
  blocks: ContentBlock[];
  versions: { version: number; note: string; publishedAt: string; title: string }[];
  audiences: { id: string; description: string; dueOn: string | null; keepEnrolling: boolean; active: boolean; enrolled: number; createdAt: string; options?: AssignOptionsView }[];
}

export interface AssignOptionsView { startsOn?: string | null; mandatory?: boolean; priority?: string | null; reminders?: boolean; remindDaysBefore?: number | null; maxAttempts?: number | null; instructions?: string }

export interface MyItem {
  id: string; moduleId: string; title: string; shortDescription: string; category: string; difficulty: string; durationMinutes: number | null; coverFileId: string | null;
  format: string; creator: Creator; assignedBy: string | null; publishedAt: string | null; version: number; status: LearnerStatus; dueOn: string | null;
  due: { state: DueState; daysLeft: number | null }; progressPercent: number; scorePercent: number | null; passed: boolean | null; completedOn: string | null;
  certificateNo: string | null; itemCount: number; newerVersion: boolean;
  stage: LearningStage; stageLabel: string; contentKinds: string[]; hasAssessment: boolean; passPercent: number | null; certificate: boolean; source: string;
  assignedOn: string | null; startedAt: string | null; lastActivityAt: string | null; priority: string; subject: string;
  mandatory: boolean; startsOn: string | null; expiresOn: string | null;
}

export interface MyCertificate {
  id: string; enrolmentId: string; certificateNo: string; verifyCode: string; courseTitle: string; category: string; completedOn: string; scorePercent: number | null; companyName: string; issuedAt: string | null;
}

export interface MyLearning {
  items: MyItem[];
  available: { id: string; title: string; shortDescription: string; category: string; difficulty: string; durationMinutes: number | null; format: string; coverFileId: string | null; creator: Creator; skills: string[] }[];
  summary: {
    total: number; notStarted: number; inProgress: number; completed: number; overdue: number; averageScore: number | null; timeSpentMinutes: number;
    pendingAssessments: number; passed: number; failed: number; certificates: number;
  };
  certificates: MyCertificate[];
}

export interface Attempt {
  id: string; attemptNo: number; status: string; percent: number | null; passed: boolean | null; submittedAt: string | null; deadlineAt: string | null;
  earned?: number | null; total?: number | null; correct?: number | null; incorrect?: number | null; unanswered?: number | null;
  feedback?: string | null; remarks?: { question: string; remark: string; earned: number | null; marks: number }[];
}
export interface Submission {
  id: string; status: SubmissionStatus; text: string; link: string | null; fileIds: string[]; score: number | null; passed: boolean | null; feedback: string | null;
  reviewer: string | null; submittedAt: string | null; reviewedAt: string | null;
}

export interface PlayerBlock {
  id: string; kind: ContentBlock['kind']; title: string; description: string; required: boolean; state: BlockState;
  subject?: string; keynotes?: string; instructions?: string; comments?: string; reference?: string;
  body?: string; attachmentFileIds?: string[]; completion?: string; source?: BlockSource; embed?: string | null; durationMinutes?: number | null; minPercent?: number;
  caption?: string; url?: string; questionCount?: number; totalMarks?: number; questionTypes?: string[];
  settings?: Partial<AssignmentSettings> & {
    passPercent?: number; passMarks?: number | null; maxAttempts?: number; timeLimitMinutes?: number; allowRetake?: boolean; showScore?: boolean; showCorrectAnswers?: boolean; finalAssessment?: boolean;
    negativeMarking?: number; resultRelease?: 'auto' | 'manual';
  };
  attempts?: Attempt[]; submissions?: Submission[];
  /** Video and audio: chapters, where it comes from, and whether the player reports watching or the learner confirms it. */
  chapters?: MediaChapter[]; provider?: string; tracking?: 'player' | 'confirm'; coverFileId?: string | null;
  /** A quiz or assignment waiting for the learning items to be done. */
  locked?: boolean;
}

export interface PlayerView {
  id: string; moduleId: string; title: string; description: string; category: string; difficulty: string; durationMinutes: number | null; language: string; skills: string[];
  coverFileId: string | null; creator: Creator; publishedAt: string | null; assignedBy: string | null; assignedOn: string | null; version: number; status: LearnerStatus;
  dueOn: string | null; due: { state: DueState; daysLeft: number | null }; progressPercent: number; done: string[]; remaining: string[]; scorePercent: number | null;
  passed: boolean | null; completedOn: string | null; completedAt: string | null; certificateNo: string | null; timeSpentMinutes: number; classroom: boolean; blocks: PlayerBlock[];
  objectives: string[]; sourceName: string | null; sourceUrl: string | null; priority: string; subject: string; stage: LearningStage; stageLabel: string;
  gateAssessment: boolean; contentDone: boolean; certificate: boolean; certificateCode: string | null;
  instructions: string; assignNote: string | null; mandatory: boolean; startsOn: string | null; maxAttempts: number | null;
}

export interface AttemptStart { attemptId: string; attemptNo: number; deadlineAt: string | null; questions: LearnerQuestion[]; answers: Record<string, string | string[]> }
export interface AttemptResult {
  attemptNo: number; late: boolean; pendingReview: boolean; held?: boolean; percent: number | null; passed: boolean | null; passPercent: number; earned: number | null; total: number;
  penalty?: number | null; correct?: number | null; incorrect?: number | null; unanswered?: number | null;
  questions: { id: string; text: string; correct: boolean | null; earned: number; marks: number; explanation: string; answer: string[] }[] | null;
  enrolment: PlayerView;
}

export interface Certificate {
  employeeName: string; employeeCode: string | null; moduleTitle: string; version: number; completedOn: string; completedAt: string | null; scorePercent: number | null;
  passed: boolean | null; certificateNo: string | null; issuedBy: string; creator: Creator; durationMinutes: number | null; timeSpentMinutes: number;
}

export interface EnrolmentRow {
  id: string; moduleId: string; moduleTitle: string; version: number; employeeId: string; employeeName: string; employeeCode: string; hrWorkspace: string | null;
  hrWorkspaceId: string | null; department: string | null; designation: string | null; status: LearnerStatus; rawStatus: string; progressPercent: number;
  scorePercent: number | null; passed: boolean | null; dueOn: string | null; due: { state: DueState; daysLeft: number | null }; assignedOn: string | null;
  completedOn: string | null; completedAt: string | null; timeSpentMinutes: number; certificateNo: string | null; source: string;
  stage: LearningStage; creatorMembershipId: string | null;
}

export interface Tally { assigned: number; completed: number; inProgress: number; notStarted: number; overdue: number; averageScore: number | null; completionRate: number | null; passed?: number; failed?: number; certificates?: number; pendingAssessments?: number; submitted?: number }
export type Group = Tally & { name: string };

export interface LearningDashboard extends Tally {
  scope: string;
  modules: { total: number; published: number; draft: number; scheduled: number; archived: number };
  learners: number; pendingSubmissions: number; pendingQuizReviews: number;
  split: { completed: number | null; inProgress: number | null; notStarted: number | null; overdue: number | null };
  byHrWorkspace: Group[]; byDepartment: Group[]; byDesignation: Group[]; byModule: Group[];
  quizResults: { module: string; quiz: string; attempts: number; averagePercent: number | null; passRate: number | null }[];
  recentCompletions: EnrolmentRow[]; overdueList: EnrolmentRow[];
}

export interface ReviewSubmission {
  id: string; enrolmentId: string; employeeId: string; employeeName: string; employeeCode: string; hrWorkspace: string; department: string | null; moduleTitle: string;
  assignmentTitle: string; settings: AssignmentSettings | null; status: SubmissionStatus; text: string; link: string | null; fileIds: string[]; score: number | null;
  passed: boolean | null; feedback: string | null; reviewer: string | null; submittedAt: string | null; reviewedAt: string | null;
}

export interface PendingAttempt {
  id: string; employeeName: string; hrWorkspace: string; moduleTitle: string; quizTitle: string; attemptNo: number; submittedAt: string | null;
  questions: { id: string; text: string; marks: number; answer: string }[];
}

export interface PermissionRow { hrWorkspaceId: string | null; name: string; status: string; employees: number; caps: LearningCap[]; customised: boolean; updatedAt: string | null }

export interface LearnerProfile {
  employee: { id: string; name: string; code: string; department: string | null; designation: string | null; hrWorkspace: string; level: string; status: string };
  summary: Tally & { cancelled: number; timeSpentMinutes: number };
  rows: EnrolmentRow[];
}

export interface EnrolmentDetail extends EnrolmentRow {
  items: { id: string; kind: string; title: string; required: boolean; state: BlockState; attempts: { id: string; attemptNo: number; status: string; percent: number | null; passed: boolean | null; submittedAt: string | null }[]; submissions: { id: string; status: string; score: number | null; submittedAt: string | null }[] }[];
  certificate: Certificate | null;
}

/** The views of My learning (a plain module, so server pages can read the list). */
export const MY_TABS = ['all', 'assigned', 'in_progress', 'completed', 'pending', 'retry', 'upcoming', 'certificates', 'history', 'library'] as const;

export interface StudioSettings {
  settings: LearningSettings; certificate: CertificateSettings; canEdit: boolean;
  company: { name: string; brandColor: string; signatureLogo: boolean };
  ai: { available: boolean; reason: string | null; questions: boolean; marking: boolean };
}

/** Questions read from a paste, a file or the AI, for the author to check before adding. */
export interface QuestionImport { questions: QuizQuestion[]; warnings: string[]; source?: string; interactionId?: string }

export interface IssuedCertificate {
  id: string; enrolmentId: string; certificateNo: string; verifyCode: string; verifyUrl: string; employeeId: string; employeeName: string; courseTitle: string; category: string;
  completedOn: string; scorePercent: number | null; issuedAt: string | null; revokedAt: string | null; revokedReason: string | null;
}

export interface HeldResult {
  id: string; employeeName: string; department: string | null; moduleTitle: string; quizTitle: string; attemptNo: number; submittedAt: string | null; percent: number | null;
  passed: boolean | null; earned: number | null; total: number | null; correct: number | null; incorrect: number | null; unanswered: number | null; passPercent: number | null;
}
export type MyTab = (typeof MY_TABS)[number];
