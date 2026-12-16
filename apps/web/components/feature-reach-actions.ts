'use server';
import { act, api } from '@/lib/api';

export interface LevelReach { on: boolean; why: string | null; fix: string | null; href: string | null }

/** Issue #174: whether a page reaches the Employee Workspace and HR Workspace levels, and where it is off if not. */
export async function levelReachAction(part: string, permission?: string) {
  const q = new URLSearchParams({ part, ...(permission ? { permission } : {}) });
  return act(() => api<{ employee: LevelReach; hr: LevelReach }>(`/access/level-reach?${q}`));
}
