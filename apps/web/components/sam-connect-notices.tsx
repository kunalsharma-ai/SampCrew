'use client';
import { SAM_CONNECT_RELATION_LABEL, type SamConnectActivityView, type SamConnectStatusView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { CalendarClock, MessageSquareText, Phone, Video, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { samConnectActivityAction } from '@/app/(app)/sam-connect-actions';

/** How often SampCrew asks for new workplace notices: often while the page is in front (calls ring), rarely behind it. */
const FRONT_MS = 10_000;
const BEHIND_MS = 60_000;
const TOAST_MS = 9_000;

export interface SamConnectNotice {
  id: string;
  kind: 'message' | 'call' | 'meeting';
  title: string;
  body: string;
  media?: 'audio' | 'video';
}

/** A soft two-note chime, made in the browser (no sound file). Browsers play it only after the person used the page. */
function chime(call: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = call ? [660, 880, 660, 880] : [740, 988];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.16);
    });
    setTimeout(() => void ctx.close().catch(() => undefined), notes.length * 200 + 200);
  } catch {
    /* no sound is fine */
  }
}

/**
 * SampConnect workplace notices inside SampCrew (Kunal, 23 December 2026: one SampConnect account, two views; only
 * workplace communication may notify in SampCrew). The API asks SampConnect for this person's activity from verified
 * colleagues only, checks every sender against SampCrew's live records and applies the company's rules and the person's
 * choices (Settings > Notification settings > SampConnect). Personal SampConnect (friends, the Network, games, posts)
 * is never asked for, so it can never show here. Nothing is stored: the launcher's count, a short notice per new item,
 * a chime and a browser notice when SampCrew is in the background, each only where allowed.
 *
 * The first answer after the page opens sets the count without a notice for each old message.
 */
export function useSamConnectNotices(status: SamConnectStatusView, panelOpen: boolean) {
  const [activity, setActivity] = useState<SamConnectActivityView | null>(null);
  const [notices, setNotices] = useState<SamConnectNotice[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const openRef = useRef(panelOpen);
  openRef.current = panelOpen;

  const dismiss = useCallback((id: string) => setNotices((n) => n.filter((x) => x.id !== id)), []);

  const poll = useCallback(async () => {
    const r = await samConnectActivityAction();
    if (!r.ok || !r.data) return;
    const a = r.data;
    setActivity(a);
    const fresh: SamConnectNotice[] = [];
    const keys = new Set<string>();
    for (const c of a.chats) {
      const key = `m:${c.messageId}`;
      keys.add(key);
      const where = c.kind === 'direct' ? '' : ` in ${c.name ?? 'a group'}`;
      fresh.push({
        id: key,
        kind: 'message',
        title: `${c.sender.name}${where}`,
        body:
          c.preview ??
          `${SAM_CONNECT_RELATION_LABEL[c.sender.relation]} sent ${c.unread === 1 ? 'a message' : `${c.unread > 99 ? '99+' : c.unread} messages`}${c.mentioned ? ' and mentioned you' : ''}`,
      });
    }
    for (const c of a.calls) {
      const key = `c:${c.callId}`;
      keys.add(key);
      fresh.push({
        id: key,
        kind: 'call',
        media: c.media,
        title: `${c.caller.name} is calling`,
        body: `${c.media === 'video' ? 'Video' : 'Voice'} call · ${SAM_CONNECT_RELATION_LABEL[c.caller.relation]}`,
      });
    }
    for (const m of a.meetings) {
      const key = `t:${m.meetingId}:${m.changedAt}`;
      keys.add(key);
      const when = new Date(m.startsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
      fresh.push({
        id: key,
        kind: 'meeting',
        title: m.status === 'cancelled' ? `Cancelled: ${m.title}` : m.response === 'pending' ? `Invitation: ${m.title}` : m.title,
        body: `${when} · from ${m.organizer.name}`,
      });
    }
    // Calls that stopped ringing go away on their own.
    setNotices((n) => {
      const kept = n.filter((x) => x.kind !== 'call' || keys.has(x.id));
      return kept.length === n.length ? n : kept;
    });
    if (!seen.current) {
      seen.current = keys;
      // A call already ringing when the page opens still shows.
      const ringing = fresh.filter((x) => x.kind === 'call');
      if (ringing.length) setNotices((n) => [...ringing, ...n].slice(0, 4));
      return;
    }
    const added = fresh.filter((x) => !seen.current!.has(x.id));
    seen.current = keys;
    if (!added.length) return;
    // The person is in SampConnect already: it shows its own notices there.
    if (!openRef.current) setNotices((n) => [...added.filter((x) => !n.some((y) => y.id === x.id)), ...n].slice(0, 4));
    if (a.deliver.sound && !openRef.current) chime(added.some((x) => x.kind === 'call'));
    if (a.deliver.desktop && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const x of added.slice(0, 3)) {
        try {
          const n = new Notification(x.title, { body: x.body, tag: `sampconnect-${x.id}`, icon: '/favicon.ico' });
          n.onclick = () => {
            window.focus();
            window.dispatchEvent(new Event('sampcrew:open-sam-connect'));
            n.close();
          };
        } catch {
          /* some browsers allow notices only from a service worker */
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!status.on || !status.ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const run = async () => {
      if (stopped) return;
      await poll().catch(() => undefined);
      if (!stopped) timer = setTimeout(run, document.hidden ? BEHIND_MS : FRONT_MS);
    };
    void run();
    const wake = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      void run();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [status.on, status.ready, poll]);

  // Message and meeting notices fade after a few seconds; a call stays while it rings.
  useEffect(() => {
    const quiet = notices.filter((x) => x.kind !== 'call');
    if (!quiet.length) return;
    const t = setTimeout(() => setNotices((n) => n.filter((x) => x.kind === 'call' || x.id !== quiet[quiet.length - 1]!.id)), TOAST_MS);
    return () => clearTimeout(t);
  }, [notices]);

  // Opening SampConnect clears what is showing (it is all there).
  useEffect(() => {
    if (panelOpen) setNotices([]);
  }, [panelOpen]);

  return { activity, notices, dismiss };
}

/** The notices, stacked above the launcher (never over it), newest first. Clicking one opens SampConnect. */
export function SamConnectNoticeStack({ notices, onOpen, onDismiss }: { notices: SamConnectNotice[]; onOpen: () => void; onDismiss: (id: string) => void }) {
  if (!notices.length) return null;
  return (
    <div className="fixed inset-x-3 bottom-24 z-40 flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:w-[22rem]" aria-live="polite" data-testid="sam-connect-notices">
      {notices.map((n) => {
        const Icon = n.kind === 'call' ? (n.media === 'video' ? Video : Phone) : n.kind === 'meeting' ? CalendarClock : MessageSquareText;
        return (
          <div
            key={n.id}
            role={n.kind === 'call' ? 'alert' : 'status'}
            className={cn(
              'sc-notice flex w-full items-start gap-3 rounded-xl border bg-surface/95 p-3 shadow-xl backdrop-blur',
              n.kind === 'call' ? 'border-emerald-400/70 ring-2 ring-emerald-400/30' : 'border-border',
            )}
            data-testid="sam-connect-notice"
            data-kind={n.kind}
          >
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-full text-white',
                n.kind === 'call' ? 'sc-notice-ring bg-emerald-500' : 'bg-gradient-to-br from-violet-600 via-fuchsia-600 to-orange-500',
              )}
              aria-hidden
            >
              <Icon className="size-4" />
            </span>
            <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold text-fg">{n.title}</span>
              <span className="line-clamp-2 break-words text-xs text-fg-muted">{n.body}</span>
              {n.kind === 'call' && <span className="mt-1.5 inline-flex rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white">Answer in SampConnect</span>}
            </button>
            <button
              type="button"
              onClick={() => onDismiss(n.id)}
              className="rounded-md p-1 text-fg-muted hover:bg-bg-subtle hover:text-fg"
              aria-label="Dismiss"
              data-testid="sam-connect-notice-dismiss"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
