'use server';
import { act, api } from '@/lib/api';

export interface LevelReach { on: boolean; why: string | null; fix: string | null; href: string | null; fixable?: boolean; owner?: string | null }

/** Issue #174: whether a page reaches the Employee Workspace and HR Workspace levels, and where it is off if not. */
export async function levelReachAction(part: string, permission?: string) {
  const q = new URLSearchParams({ part, ...(permission ? { permission } : {}) });
  return act(() => api<{ employee: LevelReach; hr: LevelReach }>(`/access/level-reach?${q}`));
}

/** Feature flow (17 December 2026): the Super Workspace turns the page on for a level through every setting in the way. */
export async function turnOnForLevelAction(part: string, level: 'hr' | 'employee') {
  return act(() => api<{ changed: string[] }>('/access/flow/switch', { method: 'POST', body: { key: part, level, on: true } }), 'Turned on for that level.');
}
