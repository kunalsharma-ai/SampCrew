'use client';
import { advanceWatch, formatTimestamp, type MediaChapter } from '@crew/contracts';
import { Button, cn } from '@crew/ui';
import { CheckCircle2, Circle, ExternalLink, Info, PlayCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerBlock } from '../../types';

export type Report = (block: PlayerBlock, body: { action: 'open' | 'complete' | 'heartbeat'; position?: number; duration?: number; seconds: number }) => Promise<string | null>;

/** How often watching is reported while playing (seconds of real watching). */
const REPORT_EVERY = 15;

/**
 * The bookkeeping shared by every player: what was really watched (skipping ahead does not count), the time spent,
 * and a report every few seconds of watching, on pause and at the end. The server checks the same rules again.
 */
function useWatch(block: PlayerBlock, report: Report, open: boolean) {
  const furthest = useRef(block.state.furthest ?? 0);
  const last = useRef(block.state.furthest ?? 0);
  const since = useRef(0);
  const duration = useRef(0);
  const [reached, setReached] = useState(block.state.furthest ?? 0);
  const enforce = (block.completion === 'full' || block.completion === 'percent') && !block.state.done && open;
  const send = useCallback((ended = false) => {
    if (!duration.current) return;
    const seconds = Math.min(600, Math.round(since.current));
    since.current = 0;
    void report(block, { action: 'heartbeat', position: ended ? duration.current : furthest.current, duration: duration.current, seconds });
  }, [block, report]);
  /** A new playing position; returns where to jump back to when the learner skipped ahead of what they watched. */
  const tick = useCallback((current: number, total: number): number | null => {
    if (total && Number.isFinite(total)) duration.current = total;
    const next = advanceWatch({ furthest: furthest.current, last: last.current }, current);
    furthest.current = next.furthest;
    last.current = next.last;
    since.current += next.watched;
    if (next.watched) setReached(next.furthest);
    if (since.current >= REPORT_EVERY) send();
    if (next.skipped && enforce) {
      last.current = furthest.current;
      return furthest.current;
    }
    return null;
  }, [enforce, send]);
  useEffect(() => () => { if (since.current > 1) send(); }, [send]);
  return { tick, send, furthest, duration, reached, enforce };
}

function ChapterList({ chapters, reached, duration, onSeek, enforce }: { chapters: MediaChapter[]; reached: number; duration: number; onSeek: (at: number) => void; enforce: boolean }) {
  if (!chapters.length) return null;
  return (
    <ol className="grid gap-1 rounded-xl border border-border p-2" aria-label="Chapters" data-testid="chapters">
      {chapters.map((c, i) => {
        const end = chapters[i + 1]?.at ?? duration;
        const done = duration > 0 && reached >= Math.max(0, end - 2);
        const locked = enforce && c.at > reached + 1;
        return (
          <li key={`${c.at}-${i}`}>
            <button type="button" disabled={locked} onClick={() => onSeek(c.at)}
              className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[0.8125rem] transition-colors', locked ? 'cursor-not-allowed opacity-50' : 'hover:bg-bg-subtle')}>
              {done ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Watched" /> : <Circle className="size-4 shrink-0 opacity-50" aria-label="Not watched yet" />}
              <span className="w-12 shrink-0 font-mono text-xs text-fg-muted">{formatTimestamp(c.at)}</span>
              <span className="flex-1">{c.title}</span>
              {c.required && <span className="text-[0.6875rem] text-fg-subtle">required</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function WatchNote({ block, reached, duration, enforce }: { block: PlayerBlock; reached: number; duration: number; enforce: boolean }) {
  if (!enforce) return null;
  const percent = duration ? Math.min(100, Math.round((reached / duration) * 100)) : block.state.percent ?? 0;
  const verb = block.kind === 'video' ? 'Watch' : 'Listen to';
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-subtle"><span className="block h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }} /></span>
        <span className="text-xs tabular-nums text-fg-muted" data-testid="watched-percent">{percent}%</span>
      </div>
      <p className="text-xs text-fg-muted">
        {block.completion === 'full' ? `${verb} it to the end to complete this item.` : `${verb} at least ${block.minPercent}% to complete this item.`} Skipping ahead does not count{block.state.furthest ? '; it carries on from where you stopped' : ''}.
      </p>
    </div>
  );
}

/** Uploaded files and direct links to video or audio files, in the browser's own player. */
export function FileMedia({ block, src, report, open }: { block: PlayerBlock; src: string; report: Report; open: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const w = useWatch(block, report, open);
  const [duration, setDuration] = useState(0);
  const seek = (at: number) => { if (ref.current) { ref.current.currentTime = at; void ref.current.play().catch(() => undefined); } };
  const common = {
    ref, src, controls: true, preload: 'metadata' as const, className: block.kind === 'video' ? 'aspect-video w-full rounded-xl bg-black' : 'w-full',
    'data-testid': `media-${block.id}`,
    onLoadedMetadata: () => {
      const el = ref.current;
      if (!el) return;
      setDuration(el.duration);
      // Carry on from where they stopped.
      if (w.furthest.current > 5 && w.furthest.current < el.duration - 5 && !block.state.done) el.currentTime = w.furthest.current;
    },
    onTimeUpdate: () => {
      const el = ref.current;
      if (!el) return;
      const back = w.tick(el.currentTime, el.duration);
      if (back !== null) el.currentTime = back;
    },
    onPause: () => w.send(),
    onEnded: () => {
      const el = ref.current;
      if (el && w.furthest.current >= el.duration - 3) { w.furthest.current = el.duration; w.send(true); } else w.send();
    },
  };
  return (
    <div className="grid gap-3">
      {block.kind === 'video' ? <video {...common} /> : <audio {...common} />}
      <WatchNote block={block} reached={w.reached} duration={duration} enforce={w.enforce} />
      <ChapterList chapters={block.chapters ?? []} reached={block.state.done ? Infinity : w.reached} duration={duration} onSeek={seek} enforce={w.enforce} />
    </div>
  );
}

/**
 * YouTube and Vimeo, in their own player without loading their scripts: the page talks to the player through
 * postMessage (YouTube's IFrame API "listening" channel and Vimeo's player API), so it knows the playing position and
 * can jump to a chapter. Watching is counted the same way as for uploaded videos.
 */
export function EmbedMedia({ block, report, open }: { block: PlayerBlock; report: Report; open: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const w = useWatch(block, report, open);
  const [duration, setDuration] = useState(0);
  const [connected, setConnected] = useState(false);
  const youtube = block.provider === 'youtube' || /youtube/.test(block.embed ?? '');
  const embed = block.embed!;
  const origin = new URL(embed).origin;
  const resume = !block.state.done && (block.state.furthest ?? 0) > 5 ? Math.floor(block.state.furthest!) : 0;
  const [src] = useState(() => {
    const u = new URL(embed);
    if (youtube) {
      u.searchParams.set('enablejsapi', '1');
      u.searchParams.set('rel', '0');
      u.searchParams.set('modestbranding', '1');
      if (typeof window !== 'undefined') u.searchParams.set('origin', window.location.origin);
      if (resume) u.searchParams.set('start', String(resume));
      return u.toString();
    }
    u.searchParams.set('api', '1');
    u.searchParams.set('dnt', '1');
    return `${u.toString()}${resume ? `#t=${resume}s` : ''}`;
  });
  const post = useCallback((msg: unknown) => frame.current?.contentWindow?.postMessage(JSON.stringify(msg), origin), [origin]);
  const seek = useCallback((at: number) => {
    if (youtube) { post({ event: 'command', func: 'seekTo', args: [at, true] }); post({ event: 'command', func: 'playVideo', args: [] }); }
    else { post({ method: 'setCurrentTime', value: at }); post({ method: 'play' }); }
  }, [post, youtube]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      let d: Record<string, unknown>;
      try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (!d || typeof d !== 'object') return;
      setConnected(true);
      let current: number | null = null;
      let total = 0;
      let paused = false;
      let ended = false;
      if (youtube && d.event === 'infoDelivery' && d.info && typeof d.info === 'object') {
        const info = d.info as { currentTime?: number; duration?: number; playerState?: number };
        if (typeof info.duration === 'number' && info.duration > 0) total = info.duration;
        if (typeof info.currentTime === 'number') current = info.currentTime;
        if (info.playerState === 2) paused = true;
        if (info.playerState === 0) ended = true;
      } else if (!youtube && d.event === 'ready') {
        for (const ev of ['timeupdate', 'pause', 'ended']) post({ method: 'addEventListener', value: ev });
      } else if (!youtube && (d.event === 'timeupdate' || d.event === 'pause' || d.event === 'ended') && d.data && typeof d.data === 'object') {
        const data = d.data as { seconds?: number; duration?: number };
        if (typeof data.duration === 'number') total = data.duration;
        if (typeof data.seconds === 'number') current = data.seconds;
        paused = d.event === 'pause';
        ended = d.event === 'ended';
      }
      if (total) setDuration((x) => (x === total ? x : total));
      if (current !== null && total) {
        const back = w.tick(current, total);
        if (back !== null) seek(back);
      }
      if (ended) {
        if (total && w.furthest.current >= total - 3) { w.furthest.current = total; w.send(true); } else w.send();
      } else if (paused) w.send();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, youtube, post, seek, w]);

  // YouTube starts sending its position once told the page is listening (repeat until it answers).
  const hello = useCallback(() => {
    if (youtube) post({ event: 'listening', id: block.id, channel: 'widget' });
    else post({ method: 'addEventListener', value: 'timeupdate' });
  }, [youtube, post, block.id]);
  useEffect(() => {
    if (connected) return;
    const t = setInterval(hello, 1000);
    return () => clearInterval(t);
  }, [connected, hello]);

  return (
    <div className="grid gap-3">
      <div className="relative overflow-hidden rounded-xl bg-black shadow-lg">
        <iframe ref={frame} title={block.title} src={src} onLoad={hello} data-testid={`embed-${block.id}`} className="aspect-video w-full border-0"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" />
      </div>
      <WatchNote block={block} reached={w.reached} duration={duration} enforce={w.enforce} />
      {w.enforce && !connected && <p className="flex items-center gap-1.5 text-xs text-fg-subtle"><Info className="size-3.5" aria-hidden />Press play. Your progress is saved as you watch.</p>}
      <ChapterList chapters={block.chapters ?? []} reached={block.state.done ? Infinity : w.reached} duration={duration || (block.durationMinutes ?? 0) * 60} onSeek={seek} enforce={w.enforce} />
    </div>
  );
}

/**
 * A video on a site SampCrew cannot see into (anything other than YouTube, Vimeo or a direct file): it opens there,
 * and the learner confirms they watched it. Said plainly, so nobody thinks it is tracked.
 */
export function LinkMedia({ block, url, report, open }: { block: PlayerBlock; url: string; report: Report; open: boolean }) {
  return (
    <div className="grid gap-3">
      <a href={url} target="_blank" rel="noreferrer noopener" onClick={() => void report(block, { action: 'open', seconds: 0 })}
        className="ln-card group relative grid aspect-video w-full place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-slate-800 to-slate-950 text-white">
        <span className="grid justify-items-center gap-2">
          <PlayCircle className="size-14 opacity-90 transition-transform group-hover:scale-110 motion-reduce:transition-none" aria-hidden />
          <span className="inline-flex items-center gap-1 text-sm font-medium">Open the {block.kind === 'video' ? 'video' : 'recording'}<ExternalLink className="size-3.5" aria-hidden /></span>
          <span className="text-xs opacity-70">{new URL(url).hostname.replace(/^www\./, '')}</span>
        </span>
      </a>
      {open && !block.state.done && (
        <p className="flex items-start gap-1.5 rounded-lg bg-bg-subtle p-3 text-xs text-fg-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />SampCrew cannot see how much of a video on this site you watched. When you have finished it, confirm below.
        </p>
      )}
      <ChapterList chapters={block.chapters ?? []} reached={block.state.done ? Infinity : 0} duration={(block.durationMinutes ?? 0) * 60} onSeek={() => window.open(url, '_blank', 'noopener')} enforce={false} />
    </div>
  );
}

export function ConfirmWatched({ onConfirm, pending }: { onConfirm: () => void; pending: boolean }) {
  return <Button className="w-fit" variant="secondary" loading={pending} onClick={onConfirm} data-testid="confirm-watched"><CheckCircle2 className="size-4" aria-hidden />I have watched it</Button>;
}
