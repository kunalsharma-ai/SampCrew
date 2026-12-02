import type { MemberPreferences } from '@crew/contracts';
import type { ConversationList } from '@/app/(app)/communication/types';
import { NextResponse } from 'next/server';
import { ApiError, api } from '@/lib/api';

export const dynamic = 'force-dynamic';

/**
 * Small background notes from the signed-in shell: "the person is active" (resets the inactivity clock) and "this page
 * was viewed" (Recently viewed), "chat messages reached this browser" and the live notice counts. Plain requests rather than server actions (1 December 2026): Next.js runs server
 * actions one at a time in the same queue as page loads, so these notes, sent after every page and every minute of
 * activity, held up the next click on the menu.
 */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host || new URL(origin).host !== host) return NextResponse.json({ ok: false }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { kind?: string; href?: unknown; label?: unknown } | null;
  try {
    if (b?.kind === 'activity') {
      await api('/auth/activity', { method: 'POST' });
      return NextResponse.json({ ok: true });
    }
    if (b?.kind === 'visit' && typeof b.href === 'string' && typeof b.label === 'string') {
      const prefs = await api<MemberPreferences>('/me/preferences/recents', { method: 'POST', body: { href: b.href.slice(0, 200), label: b.label.slice(0, 120) } });
      return NextResponse.json({ ok: true, data: { recents: prefs.recents } });
    }
    if (b?.kind === 'delivered') {
      await api('/communication/delivered', { method: 'POST' });
      return NextResponse.json({ ok: true });
    }
    if (b?.kind === 'conversations') {
      return NextResponse.json({ ok: true, data: await api<ConversationList>('/communication/conversations') });
    }
    if (b?.kind === 'counts') {
      const c = await api<{ categories: { category: string; unread: number }[]; actionNeeded?: number }>('/notifications/summary');
      return NextResponse.json({ ok: true, data: { byCategory: Object.fromEntries(c.categories.filter((x) => x.unread > 0).map((x) => [x.category, x.unread])), actionNeeded: c.actionNeeded ?? 0 } });
    }
    return NextResponse.json({ ok: false }, { status: 400 });
  } catch (e) {
    // Best-effort notes: a refusal (say a page Recently viewed does not keep) is answered, not failed, so the browser
    // does not log it as an error. A lapsed sign-in is still a 401.
    return NextResponse.json({ ok: false, message: e instanceof ApiError ? e.message : 'Not saved' }, { status: e instanceof ApiError && e.status === 401 ? 401 : 200 });
  }
}
