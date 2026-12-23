'use client';
import { SAM_CONNECT_OPEN_EVENT, isSamConnectCall, isSamConnectUnread, type SamConnectStatusView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { ExternalLink, Loader2, Maximize2, MessagesSquare, Minimize2, PhoneIncoming, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { samConnectLaunchAction } from '@/app/(app)/sam-connect-actions';

/** What the frame may use: calls and meetings need the camera, microphone and screen sharing of SampConnect itself. */
const FRAME_ALLOW = 'camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; fullscreen; picture-in-picture';
const SIZE_KEY = 'crew.samconnect.size';
type Size = 'compact' | 'large';

/** Opens the Sam Connect panel from anywhere in the portal (the old chat pages' "Open Sam Connect" buttons). */
export function openSamConnect() {
  window.dispatchEvent(new Event(SAM_CONNECT_OPEN_EVENT));
}

/**
 * Sam Connect in the top bar (23 December 2026, in place of SampCrew Chat): the whole SampConnect app, signed in as the
 * person, in a panel beside the page, or in its own tab with "Open full Sam Connect". There is no second sign-in: the
 * API gives a one-minute, one-use launch address for this person (never a password or a lasting token), and SampConnect
 * itself only allows SampCrew's address to show it (its frame-ancestors).
 *
 * The frame is loaded a few seconds after the page settles and stays loaded while the panel is closed, so the icon
 * shows SampConnect's unread count and an incoming call brings the panel up. SampCrew never sees a message: SampConnect
 * only posts the count and "a call is ringing" to this page, and only messages from SampConnect's address are read.
 */
export function SamConnect({ status }: { status: SamConnectStatusView }) {
  const [open, setOpen] = useState(false);
  const [size, setSizeState] = useState<Size>('compact');
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [ringing, setRinging] = useState<{ caller: string; media: 'audio' | 'video' } | null>(null);
  const busy = useRef(false);
  const origin = status.origin;

  const setSize = (v: Size) => {
    setSizeState(v);
    try {
      localStorage.setItem(SIZE_KEY, v);
    } catch {
      /* the choice is a convenience only */
    }
  };
  useEffect(() => {
    try {
      if (localStorage.getItem(SIZE_KEY) === 'large') setSizeState('large');
    } catch {
      /* none saved */
    }
  }, []);

  /** Asks for a fresh launch address and points the frame at it (a spent code cannot be reused, so a reload asks again). */
  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    const r = await samConnectLaunchAction('embed');
    busy.current = false;
    setLoading(false);
    if (r.ok && r.data) {
      setSrc(r.data.url);
      setError(null);
    } else {
      setError(r.ok ? 'Sam Connect could not be opened.' : r.message);
    }
  }, []);

  // Load in the background once the page has settled, for the unread count and incoming calls.
  useEffect(() => {
    if (!status.ready || src) return;
    const t = window.setTimeout(() => void load(), 4000);
    return () => window.clearTimeout(t);
  }, [status.ready, src, load]);
  // Opened before it was loaded (or before the account was ready): load now.
  useEffect(() => {
    if (open && !src && !busy.current) void load();
  }, [open, src, load]);

  // Only SampConnect's own address is listened to, and only for the count and the ringing signal.
  useEffect(() => {
    if (!origin) return;
    const on = (e: MessageEvent) => {
      if (e.origin !== origin) return;
      if (isSamConnectUnread(e.data)) setUnread(Math.max(0, e.data.count));
      else if (isSamConnectCall(e.data)) {
        if (e.data.ringing) {
          setRinging({ caller: e.data.caller.slice(0, 80), media: e.data.media });
          setOpen(true);
        } else setRinging(null);
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [origin]);

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(SAM_CONNECT_OPEN_EVENT, on);
    return () => window.removeEventListener(SAM_CONNECT_OPEN_EVENT, on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !ringing && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, ringing]);

  /**
   * The full app in its own tab. The tab is opened at once (inside the click, so no pop-up blocker stops it) and sent
   * to its launch address when the API answers; it is cut off from this page first.
   */
  const openFull = async () => {
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    const r = await samConnectLaunchAction('tab');
    if (r.ok && r.data) {
      if (tab) tab.location.href = r.data.url;
      else window.location.href = r.data.url;
    } else {
      tab?.close();
      setError(r.ok ? 'Sam Connect could not be opened.' : r.message);
      setOpen(true);
    }
  };

  // The panel is placed on the page itself: the top bar's glass effect would otherwise hold it inside the bar.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);

  const count = unread > 99 ? '99+' : String(unread);
  const button = (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      className={cn('relative rounded-md p-2 text-fg-muted hover:bg-bg-subtle hover:text-fg', open && 'bg-bg-subtle text-fg')}
      aria-label={unread ? `Sam Connect, ${count} unread` : 'Sam Connect'}
      aria-expanded={open}
      aria-controls="sam-connect-panel"
      title="Sam Connect: chat, calls, meetings and more"
      data-testid="sam-connect-button"
    >
      {ringing ? <PhoneIncoming className="size-4 text-success motion-safe:animate-pulse" /> : <MessagesSquare className="size-4" />}
      {unread > 0 && (
        <span aria-hidden className="absolute right-0.5 top-0.5 flex">
          <span className="crew-badge relative flex min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold leading-4 text-white" data-testid="sam-connect-unread">
            {count}
          </span>
        </span>
      )}
    </button>
  );
  const panel = (
    <section
      id="sam-connect-panel"
      role="dialog"
      aria-label="Sam Connect"
      aria-hidden={!open}
      data-testid="sam-connect-panel"
      data-size={size}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl transition-[opacity,transform] duration-150',
        size === 'large' ? 'inset-2 sm:inset-x-6 sm:bottom-6 sm:top-16' : 'inset-2 sm:inset-auto sm:bottom-4 sm:right-4 sm:top-16 sm:w-[min(30rem,calc(100vw-2rem))]',
        open ? 'opacity-100' : 'pointer-events-none invisible translate-y-2 opacity-0',
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-3">
        <MessagesSquare className="size-4 text-accent" aria-hidden />
        <h2 className="mr-auto truncate text-sm font-semibold">{ringing ? `${ringing.media === 'video' ? 'Video' : 'Voice'} call from ${ringing.caller}` : 'Sam Connect'}</h2>
        <button
          type="button"
          onClick={() => void openFull()}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-bg-subtle"
          data-testid="sam-connect-open-full"
        >
          <ExternalLink className="size-3.5" aria-hidden />
          Open full Sam Connect
        </button>
        <button
          type="button"
          onClick={() => setSize(size === 'large' ? 'compact' : 'large')}
          className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"
          aria-label={size === 'large' ? 'Make smaller' : 'Make larger'}
          data-testid="sam-connect-size"
        >
          {size === 'large' ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg" aria-label="Close Sam Connect" data-testid="sam-connect-close">
          <X className="size-4" />
        </button>
      </header>
      <div className="relative min-h-0 flex-1 bg-bg-subtle">
        {src && (
          <iframe
            key={src}
            src={src}
            title="Sam Connect"
            allow={FRAME_ALLOW}
            referrerPolicy="strict-origin"
            className="absolute inset-0 size-full border-0 bg-surface"
            data-testid="sam-connect-frame"
          />
        )}
        {!src && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-fg-muted" data-testid="sam-connect-state">
            {loading ? (
              <>
                <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
                Opening Sam Connect…
              </>
            ) : (
              <>
                <p>{error ?? status.reason ?? 'Sam Connect opens here.'}</p>
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-surface"
                  data-testid="sam-connect-retry"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  Try again
                </button>
              </>
            )}
          </div>
        )}
        {src && error && (
          <div role="alert" className="absolute inset-x-0 bottom-0 flex items-center gap-2 border-t border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger">
            <span className="mr-auto">{error}</span>
            <button type="button" onClick={() => void load()} className="font-medium underline">
              Reload
            </button>
          </div>
        )}
      </div>
    </section>
  );
  return (
    <>
      {button}
      {host && createPortal(panel, host)}
    </>
  );
}

/** On the old chat pages once a company has moved: the conversations stay to read, new ones start in Sam Connect. */
export function ChatMovedBanner() {
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-accent/30 bg-accent-subtle px-4 py-3 text-sm" data-testid="chat-moved-banner">
      <MessagesSquare className="size-4 shrink-0 text-accent" aria-hidden />
      <p className="mr-auto min-w-0 flex-1">
        <span className="font-semibold">Chat has moved to Sam Connect.</span> Your SampCrew Chat conversations stay here to read; new messages, calls and meetings happen in Sam Connect.
      </p>
      <button
        type="button"
        onClick={openSamConnect}
        className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:opacity-90"
        data-testid="chat-moved-open"
      >
        Open Sam Connect
      </button>
    </div>
  );
}
