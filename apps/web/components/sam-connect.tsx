'use client';
import { SAM_CONNECT_OPEN_EVENT, isSamConnectCall, isSamConnectUnread, type SamConnectStatusView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { ChevronDown, ExternalLink, Loader2, Maximize2, MessagesSquare, Minimize2, PhoneIncoming, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { samConnectLaunchAction } from '@/app/(app)/sam-connect-actions';
import { SamConnectNoticeStack, useSamConnectNotices } from './sam-connect-notices';

/** What the frame may use: calls and meetings need the camera, microphone and screen sharing of SampConnect itself. */
const FRAME_ALLOW = 'camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; fullscreen; picture-in-picture';
const SIZE_KEY = 'crew.samconnect.size';
type Size = 'compact' | 'large';

/** Opens the SampConnect panel from anywhere in the portal (old Communication links arrive with ?samconnect=1). */
export function openSamConnect() {
  window.dispatchEvent(new Event(SAM_CONNECT_OPEN_EVENT));
}

/**
 * SampConnect, the only way to communicate in SampCrew since 23 December 2026: a floating launcher at the bottom right of
 * every page. One SampConnect account, two views (Kunal, 23 December 2026):
 *
 *  - The launcher opens the workplace view in a panel above it: SampConnect signed in as the person, limited by
 *    SampConnect's server to the company (chats, calls, meetings, files with colleagues; no personal Network, friends,
 *    games or social).
 *  - "Open full SampConnect" opens the whole app in its own tab, with the person's own SampConnect settings (when Console,
 *    the company and the person's level allow it).
 *
 * There is no second sign-in: the API gives a one-minute, one-use launch address for this person (never a password or a
 * lasting token), and SampConnect itself only allows SampCrew's address to show it.
 *
 * Notices: only workplace activity from colleagues (useSamConnectNotices) reaches SampCrew, as the launcher's count, a
 * short notice, a chime and a browser notice, each only where the company and the person allow it. The workplace view is
 * not loaded until opened; Minimise keeps it running (calls go on), Close shuts it.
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
  const running = Boolean(src);
  const { activity, notices, dismiss } = useSamConnectNotices(status, open);
  const workplaceUnread = activity?.unread ?? 0;
  const workplaceCall = activity?.calls[0] ?? null;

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
      setError(r.ok ? 'SampConnect could not be opened.' : r.message);
    }
  }, []);

  // SampConnect loads only when the person opens it.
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
    // Escape minimises (a call goes on); only Close shuts SampConnect.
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
      setError(r.ok ? 'SampConnect could not be opened.' : r.message);
      setOpen(true);
    }
  };

  /** Shuts SampConnect here: the frame goes, so nothing from it reaches SampCrew until it is opened again. */
  const close = () => {
    setOpen(false);
    setSrc(null);
    setUnread(0);
    setRinging(null);
    setError(null);
  };

  // Old Communication addresses arrive with ?samconnect=1 (middleware): open it, and tidy the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('samconnect') !== '1') return;
    setOpen(true);
    url.searchParams.delete('samconnect');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);

  // The panel is placed on the page itself: the top bar's glass effect would otherwise hold it inside the bar.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);

  // The count: colleagues' unread messages (checked by SampCrew's API); while the workplace view runs, its own count.
  const shownUnread = running ? Math.max(unread, workplaceUnread) : workplaceUnread;
  const call = ringing ?? (workplaceCall ? { caller: workplaceCall.caller.name, media: workplaceCall.media } : null);
  const count = shownUnread > 99 ? '99+' : String(shownUnread);
  const label = call ? `SampConnect, ${call.media === 'video' ? 'video' : 'voice'} call from ${call.caller}` : shownUnread ? `SampConnect, ${count} unread from colleagues` : 'Open SampConnect';
  const button = (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      className={cn(
        'sc-fab group fixed bottom-4 right-4 z-30 flex items-center gap-3 rounded-full transition-[opacity,transform] duration-200 focus-visible:outline-none sm:bottom-5 sm:right-5',
        'focus-visible:ring-4 focus-visible:ring-fuchsia-400/50 hover:-translate-y-0.5 active:translate-y-0',
        call && 'sc-fab-ringing',
        // On a phone the open panel takes the screen and has its own buttons, so the launcher steps aside.
        open && 'max-sm:pointer-events-none max-sm:opacity-0',
      )}
      aria-label={label}
      aria-expanded={open}
      aria-controls="sam-connect-panel"
      title={call || shownUnread ? label : 'SampConnect: chat, calls and meetings with colleagues'}
      data-testid="sam-connect-button"
      data-running={running ? 'true' : 'false'}
    >
      {/* The name, on screens wide enough for it (never cut: fixed width, one line). */}
      <span
        aria-hidden
        className="sc-fab-shine relative hidden h-11 w-[8.5rem] shrink-0 items-center overflow-hidden rounded-full border border-white/60 bg-surface/95 pl-4 pr-3 text-left shadow-[0_10px_30px_-10px_rgb(124_58_237/0.55)] backdrop-blur md:flex dark:border-white/10"
        data-testid="sam-connect-name"
      >
        <span className="min-w-0">
          <span className="block whitespace-nowrap bg-gradient-to-r from-violet-600 via-fuchsia-600 to-orange-500 bg-clip-text text-[0.875rem] font-bold leading-4 text-transparent dark:from-violet-300 dark:via-fuchsia-300 dark:to-orange-300">SampConnect</span>
          <span className="block whitespace-nowrap text-[0.625rem] font-medium leading-3 text-fg-muted">{call ? 'Incoming call' : open ? 'Click to minimise' : shownUnread ? `${count} new from colleagues` : 'Chat · Calls · Meet'}</span>
        </span>
      </span>
      {/* The orb: a turning colour ring, a breathing halo and the icon. */}
      <span aria-hidden className="relative grid size-14 shrink-0 place-items-center">
        <span className="sc-fab-halo absolute -inset-2 rounded-full" />
        <span className="sc-fab-ring absolute inset-0 rounded-full p-[3px] shadow-[0_12px_28px_-8px_rgb(236_72_153/0.6)]" />
        <span className="sc-fab-orb relative grid size-[3.1rem] place-items-center rounded-full text-white ring-2 ring-white/80 dark:ring-black/20">
          {call ? <PhoneIncoming className="size-6" /> : open ? <ChevronDown className="size-6" /> : <MessagesSquare className="size-6" />}
        </span>
        {shownUnread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[0.6875rem] font-bold leading-5 text-white ring-2 ring-white dark:ring-black/40" data-testid="sam-connect-unread">
            {count}
          </span>
        )}
        {running && !open && !shownUnread && <span className="absolute bottom-0.5 right-0.5 size-3 rounded-full bg-emerald-500 ring-2 ring-white" title="SampConnect is running" data-testid="sam-connect-live" />}
      </span>
    </button>
  );
  const panel = (
    <section
      id="sam-connect-panel"
      role="dialog"
      aria-label="SampConnect"
      aria-hidden={!open}
      data-testid="sam-connect-panel"
      data-size={size}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl transition-[opacity,transform] duration-150',
        // Above the launcher, never over it; a phone gets the whole screen.
        size === 'large' ? 'inset-2 sm:inset-x-6 sm:bottom-24 sm:top-16' : 'inset-2 sm:inset-auto sm:bottom-24 sm:right-5 sm:top-16 sm:w-[min(30rem,calc(100vw-2.5rem))]',
        open ? 'opacity-100' : 'pointer-events-none invisible translate-y-2 opacity-0',
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-3">
        <MessagesSquare className="size-4 text-accent" aria-hidden />
        <h2 className="mr-auto min-w-0 truncate text-sm font-semibold">
          {ringing ? (
            `${ringing.media === 'video' ? 'Video' : 'Voice'} call from ${ringing.caller}`
          ) : (
            <>
              SampConnect <span className="font-normal text-fg-muted">· Workplace</span>
            </>
          )}
        </h2>
        {status.fullApp && (
          <button
            type="button"
            onClick={() => void openFull()}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-bg-subtle"
            title="The whole SampConnect app in its own tab: personal chats, friends, Network and games, with your own SampConnect notifications"
            data-testid="sam-connect-open-full"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            Open full SampConnect
          </button>
        )}
        <button
          type="button"
          onClick={() => setSize(size === 'large' ? 'compact' : 'large')}
          className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg"
          aria-label={size === 'large' ? 'Make smaller' : 'Make larger'}
          data-testid="sam-connect-size"
        >
          {size === 'large' ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg" aria-label="Minimise SampConnect (keeps it running, calls go on)" title="Minimise (keeps it running, calls go on)" data-testid="sam-connect-minimise">
          <ChevronDown className="size-4" />
        </button>
        <button type="button" onClick={close} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg" aria-label="Close SampConnect" title="Close SampConnect (nothing from it shows in SampCrew until you open it again)" data-testid="sam-connect-close">
          <X className="size-4" />
        </button>
      </header>
      <div className="relative min-h-0 flex-1 bg-bg-subtle">
        {src && (
          <iframe
            key={src}
            src={src}
            title="SampConnect"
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
                Opening SampConnect…
              </>
            ) : (
              <>
                <p>{error ?? (status.ready ? 'SampConnect opens here.' : status.reason) ?? 'SampConnect opens here.'}</p>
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
      {host && !open && createPortal(<SamConnectNoticeStack notices={notices} onOpen={() => setOpen(true)} onDismiss={dismiss} />, host)}
    </>
  );
}
