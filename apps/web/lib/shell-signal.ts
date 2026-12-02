'use client';
import type { MemberPreferences } from '@crew/contracts';
import type { ConversationList } from '@/app/(app)/communication/types';

/** Sends a background note from the shell (see app/shell-signal/route.ts). Never throws. */
async function send<T>(body: Record<string, unknown>): Promise<T | null> {
  try {
    const res = await fetch('/shell-signal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
    if (!res.ok) return null;
    const json = (await res.json()) as { ok: boolean; data?: T };
    return json.ok ? (json.data ?? null) : null;
  } catch {
    return null;
  }
}

/** The person is using SampCrew: resets the server's inactivity clock. */
export const signalActivity = () => send<null>({ kind: 'activity' });

/** Adds a page to Recently viewed; answers with the new list. */
export const signalVisit = (href: string, label: string) => send<{ recents: MemberPreferences['recents'] }>({ kind: 'visit', href, label });

/** Chat messages reached this browser (the sender sees "delivered"). */
export const signalDelivered = () => send<null>({ kind: 'delivered' });

/** Unread notices per category and how many ask for action. */
export const liveCounts = () => send<{ byCategory: Record<string, number>; actionNeeded: number }>({ kind: 'counts' });

/** The corner chat's conversation list (read on every page and every minute, so it must not queue behind clicks). */
export const chatList = () => send<ConversationList>({ kind: 'conversations' });
