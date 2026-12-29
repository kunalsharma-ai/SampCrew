import { PLATFORM_LEVEL_LABEL } from './hierarchy';

/**
 * Sender identity: the name, level (Super, HR or Employee Workspace, or Console Admin) and workspace shown with a message
 * or reply (help queries, HR case replies). SampCrew Support chat was removed on 28 December 2026 (all chat is in
 * SampConnect); its stored conversations are kept, unread by any screen.
 */
/** What the Console Admin team is called on screen. */
export const CONSOLE_ADMIN_LABEL = 'Console Admin';
export const CONSOLE_TEAM_NAME = 'SampCrew Support';

/** Levels a message sender can have. */
export const SENDER_LEVELS = ['console', 'super', 'hr', 'employee'] as const;
export type SenderLevel = (typeof SENDER_LEVELS)[number];
export const SENDER_LEVEL_LABEL: Record<SenderLevel, string> = {
  console: CONSOLE_ADMIN_LABEL,
  super: PLATFORM_LEVEL_LABEL.super,
  hr: PLATFORM_LEVEL_LABEL.hr,
  employee: PLATFORM_LEVEL_LABEL.employee,
};

/** Who sent a message: name, level and the workspace they belong to (company or HR Workspace name). */
export interface SenderIdentity {
  name: string;
  level: SenderLevel;
  levelLabel: string;
  workspace: string | null;
}

/** "Super Workspace · Acme Corp": the line shown under a sender's name. */
export function senderLine(s: Pick<SenderIdentity, 'levelLabel' | 'workspace'> | null | undefined): string {
  if (!s) return '';
  return s.workspace ? `${s.levelLabel} · ${s.workspace}` : s.levelLabel;
}

export function senderIdentity(name: string, level: SenderLevel, workspace: string | null): SenderIdentity {
  return { name, level, levelLabel: SENDER_LEVEL_LABEL[level], workspace };
}

