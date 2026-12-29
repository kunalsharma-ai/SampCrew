'use client';
import { SAM_CONNECT_OPEN_EVENT, readSamConnectFrameMessage, type SamConnectOpenDetail, type SamConnectStatusView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { ExternalLink, Loader2, Maximize2, MessagesSquare, Minimize2, Phone, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { samConnectLaunchAction, samConnectStatusAction } from '@/app/(app)/sam-connect-actions';

/** What the frame may use: calls and meetings need SampConnect's own camera, microphone and screen sharing. */
const FRAME_ALLOW = 'camera; microphone; display-capture; autoplay; clipboard-read; clipboard-write; fullscreen';
/** The frame signs in this long after the page loads, so counts and calls work before anyone opens the panel. */
const AUTO_SIGN_IN_MS = 3_000;
/** No "ready" from the frame after this long: SampConnect may not allow this address yet. */
const SLOW_MS = 20_000;
/** A message card goes after this long (a call card stays until dismissed). */
const CARD_MS = 9_000;

interface Card {
  id: string;
  title: string;
  body: string;
  kind: string;
}

/** Opens the SampConnect panel from anywhere in the portal; with withUserId, wide on my direct chat with that colleague. */
export function openSamConnect(detail: SamConnectOpenDetail = {}) {
  window.dispatchEvent(new CustomEvent<SamConnectOpenDetail>(SAM_CONNECT_OPEN_EVENT, { detail }));
}

/**
 * SampConnect inside SampCrew (master prompt v2, sections 5.4, 7 and 8; Kunal chose "follow v2 fully", 28 December 2026).
 * SampConnect is SampCrew's only chat. One launcher at the bottom right of every page and one SampConnect frame per
 * visit, mounted here at the app shell:
 *
 *  - The frame is signed in 3 seconds after the page loads when the company is READY (otherwise when the panel opens),
 *    with a one-minute, one-use code in the address fragment. Closed is not unmounted: the panel is hidden and inert,
 *    so the count stays live and a call goes on.
 *  - Inside SampCrew SampConnect shows communication only, and only SampCrew's chats. "Open full SampConnect" opens the
 *    whole app in its own tab, on the same chat.
 *  - Notices: SampConnect itself decides who notifies (only colleagues SampCrew linked). While the panel is closed it
 *    sends `sampconnect:notify` and SampCrew shows a card; while it is open SampConnect shows its own. SampCrew never
 *    puts them in its bell, never plays its own sound, never touches the tab title or browser notifications.
 *  - Messages from the frame are read only when they come from SampConnect's origin AND from the frame's own window,
 *    and are posted only to that exact origin.
 */
export function SamConnect({ status: initial }: { status: SamConnectStatusView }) {
  const [status, setStatus] = useState(initial);
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [frameOrigin, setFrameOrigin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tabError, setTabError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [burst, setBurst] = useState(0);
  const [cards, setCards] = useState<Card[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const busy = useRef(false);
  const queued = useRef<{ withUserId?: string; withMembershipId?: string } | null>(null);
  const openRef = useRef(open);
  const conversation = useRef<string | null>(null);
  const lastUnread = useRef(0);
  openRef.current = open;

  useEffect(() => setHost(document.body), []);

  /** Signs the frame in (a fresh one-use code each time: a spent code cannot be reused). */
  const signIn = useCallback(async (colleague?: { withUserId?: string; withMembershipId?: string }) => {
    if (busy.current) {
      // A "Chat" press while the frame is still signing in: open that chat as soon as the first sign-in is done.
      if (colleague) queued.current = colleague;
      return;
    }
    busy.current = true;
    setLoading(true);
    setError(null);
    const r = await samConnectLaunchAction({ view: 'embed', ...(colleague?.withUserId ? { withUserId: colleague.withUserId } : colleague?.withMembershipId ? { withMembershipId: colleague.withMembershipId } : {}) });
    busy.current = false;
    setLoading(false);
    const next = queued.current;
    queued.current = null;
    if (next) return void signIn(next);
    if (r.ok && r.data) {
      setReady(false);
      setSlow(false);
      setFrameOrigin(r.data.origin);
      setSrc(r.data.url);
    } else {
      setError(r.ok ? 'SampConnect could not be opened.' : r.message);
    }
  }, []);

  // A READY company: sign in shortly after the page loads. Otherwise only when someone opens the panel.
  useEffect(() => {
    if (initial.state !== 'READY') return;
    const id = setTimeout(() => void signIn(), AUTO_SIGN_IN_MS);
    return () => clearTimeout(id);
  }, [initial.state, signIn]);
  useEffect(() => {
    if (open && !src && !busy.current && !error) void signIn();
  }, [open, src, error, signIn]);

  // No "ready" within 20 seconds: say so, with a way out.
  useEffect(() => {
    if (!src || ready) return;
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, [src, ready]);

  const post = useCallback(
    (msg: Record<string, unknown>) => {
      const w = frame.current?.contentWindow;
      if (w && frameOrigin) w.postMessage(msg, frameOrigin);
    },
    [frameOrigin],
  );

  // The panel opened or closed: tell SampConnect (it is quiet while closed and sends notify instead), and drop cards.
  useEffect(() => {
    if (ready) post({ type: 'sampconnect:shown', shown: open });
    if (open) setCards([]);
  }, [open, ready, post]);

  useEffect(() => {
    if (!frameOrigin) return;
    const on = (e: MessageEvent) => {
      if (e.origin !== frameOrigin || !frame.current || e.source !== frame.current.contentWindow) return;
      const m = readSamConnectFrameMessage(e.data);
      if (!m) return;
      switch (m.type) {
        case 'sampconnect:ready':
          setReady(true);
          setSlow(false);
          (e.source as Window).postMessage({ type: 'sampconnect:shown', shown: openRef.current }, frameOrigin);
          void samConnectStatusAction().then((r) => r.ok && r.data && setStatus(r.data));
          break;
        case 'sampconnect:unread':
          if (m.count > lastUnread.current) setBurst((b) => b + 1);
          lastUnread.current = m.count;
          setUnread(m.count);
          break;
        case 'sampconnect:notify':
          if (openRef.current) break;
          setCards((cs) => [{ id: m.id, title: m.title, body: m.body, kind: m.kind }, ...cs.filter((c) => c.id !== m.id)].slice(0, 4));
          if (m.kind !== 'call') setTimeout(() => setCards((cs) => cs.filter((c) => c.id !== m.id)), CARD_MS);
          break;
        case 'sampconnect:call':
          // A call that stops ringing takes its card away.
          if (!m.ringing) setCards((cs) => cs.filter((c) => c.kind !== 'call'));
          break;
        case 'sampconnect:conversation':
          conversation.current = m.id;
          break;
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [frameOrigin]);

  // Chat buttons on people, and old addresses (?samconnect=1).
  useEffect(() => {
    const on = (e: Event) => {
      const d = ((e as CustomEvent<SamConnectOpenDetail>).detail ?? {}) as SamConnectOpenDetail;
      setOpen(true);
      if (d.wide) setWide(true);
      if (d.withUserId || d.withMembershipId) void signIn({ withUserId: d.withUserId, withMembershipId: d.withMembershipId });
    };
    window.addEventListener(SAM_CONNECT_OPEN_EVENT, on);
    const url = new URL(window.location.href);
    if (url.searchParams.get('samconnect') === '1') {
      setOpen(true);
      url.searchParams.delete('samconnect');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    return () => window.removeEventListener(SAM_CONNECT_OPEN_EVENT, on);
  }, [signIn]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  /** The whole app in its own tab, on the open chat. The empty tab opens inside the click (no pop-up blocker), cut off from this page. */
  const openFull = async () => {
    setTabError(null);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    const r = await samConnectLaunchAction({ view: 'tab', ...(conversation.current ? { conversationId: conversation.current } : {}) });
    if (r.ok && r.data && tab) tab.location.href = r.data.url;
    else {
      tab?.close();
      setTabError(!tab ? 'Your browser blocked the new tab. Allow pop-ups for SampCrew and try again.' : r.ok ? 'SampConnect could not be opened.' : r.message);
    }
  };

  const openCard = (c: Card) => {
    setCards((cs) => cs.filter((x) => x.id !== c.id));
    setOpen(true);
    post({ type: 'sampconnect:open', id: c.id });
  };

  const count = unread > 99 ? '99+' : String(unread);
  const launcher = (
    <span className={cn('scl-wrap', open && 'scl-wrap-open')} data-testid="sam-connect-launcher">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="scl"
        aria-expanded={open}
        aria-controls="sam-connect-panel"
        aria-label={open ? 'Close SampConnect' : `Open SampConnect, ${unread} unread`}
        title="SampConnect"
        data-testid="sam-connect-button"
        data-signed-in={ready ? 'true' : 'false'}
      >
        <span key={`r1-${burst}`} aria-hidden className="scl-ripple" />
        <span key={`r2-${burst}`} aria-hidden className="scl-ripple scl-ripple-2" />
        <span aria-hidden className="scl-sheen" />
        <span key={`i-${burst}`} aria-hidden className="scl-icon">
          {open ? <X className="size-6" /> : <MessagesSquare className="size-6" />}
        </span>
        <span className="scl-label" data-testid="sam-connect-name">
          SampConnect
        </span>
        {unread > 0 && (
          <span key={`b-${unread}`} className="scl-badge" data-testid="sam-connect-unread">
            {count}
          </span>
        )}
      </button>
    </span>
  );

  const panel = (
    <section
      id="sam-connect-panel"
      role="dialog"
      aria-label="SampConnect"
      aria-hidden={!open}
      inert={!open}
      data-testid="sam-connect-panel"
      data-open={open ? 'true' : 'false'}
      data-size={wide ? 'wide' : 'normal'}
      className={cn('scp', wide && 'scp-wide', open && 'scp-open')}
    >
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
        <MessagesSquare className="size-4 text-accent" aria-hidden />
        <h2 className="mr-auto min-w-0 truncate text-sm font-semibold">SampConnect</h2>
        <button type="button" onClick={() => setWide((v) => !v)} className="hidden rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg sm:inline-flex" aria-label={wide ? 'Make smaller' : 'Make larger'} title={wide ? 'Make smaller' : 'Make larger'} data-testid="sam-connect-size">
          {wide ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        {status.fullApp && (
          <button type="button" onClick={() => void openFull()} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-bg-subtle" data-testid="sam-connect-open-full">
            <ExternalLink className="size-3.5" aria-hidden />
            Open full SampConnect
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg" aria-label="Close" title="Close" data-testid="sam-connect-close">
          <X className="size-4" />
        </button>
      </header>
      {tabError && (
        <div role="alert" className="flex items-center gap-2 border-b border-danger/30 bg-danger-subtle px-3 py-2 text-xs text-danger" data-testid="sam-connect-tab-blocked">
          <span className="mr-auto">{tabError}</span>
          <button type="button" onClick={() => setTabError(null)} className="font-medium underline">
            Dismiss
          </button>
        </div>
      )}
      {slow && (
        <div role="status" className="flex flex-wrap items-center gap-2 border-b border-warning/30 bg-warning-subtle px-3 py-2 text-xs text-fg" data-testid="sam-connect-slow">
          <span className="mr-auto min-w-0 flex-1">SampConnect has not opened here. Your SampConnect may not allow this SampCrew address yet (SampConnect Console &gt; Connected apps), or it needs updating.</span>
          {status.fullApp && (
            <button type="button" onClick={() => void openFull()} className="font-medium underline">
              Open full SampConnect
            </button>
          )}
          <button type="button" onClick={() => void signIn()} className="font-medium underline">
            Try again
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1 bg-bg">
        {src && <iframe ref={frame} key={src} src={src} title="SampConnect" allow={FRAME_ALLOW} referrerPolicy="strict-origin" className="absolute inset-0 size-full border-0 bg-surface" data-testid="sam-connect-frame" />}
        {(!src || (loading && !ready)) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg p-6 text-center text-sm text-fg-muted" data-testid="sam-connect-state">
            {loading || (!error && !src) ? (
              <p>Opening SampConnect…</p>
            ) : (
              <>
                <p className="max-w-sm">{error ?? status.message ?? 'SampConnect could not be opened.'}</p>
                <button type="button" onClick={() => void signIn()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-surface" data-testid="sam-connect-retry">
                  {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
                  Try again
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );

  const stack =
    !open && cards.length ? (
      <div className="scn-stack" aria-live="polite" data-testid="sam-connect-cards">
        {cards.map((c) => (
          <div key={c.id} className="scn-card" data-testid="sam-connect-card" data-kind={c.kind}>
            <button type="button" onClick={() => openCard(c)} className="flex min-w-0 flex-1 items-start gap-3 p-3 text-left">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-subtle text-accent">{c.kind === 'call' ? <Phone className="size-4" aria-hidden /> : <MessagesSquare className="size-4" aria-hidden />}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{c.title}</span>
                {c.body && <span className="line-clamp-2 text-xs text-fg-muted">{c.body}</span>}
                <span className="mt-0.5 block text-[11px] text-fg-subtle">SampConnect</span>
              </span>
            </button>
            <button type="button" onClick={() => setCards((cs) => cs.filter((x) => x.id !== c.id))} className="self-start p-2 text-fg-subtle hover:text-fg" aria-label="Dismiss">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    ) : null;

  return host ? (
    <>
      {createPortal(launcher, host)}
      {createPortal(panel, host)}
      {stack && createPortal(stack, host)}
    </>
  ) : null;
}
