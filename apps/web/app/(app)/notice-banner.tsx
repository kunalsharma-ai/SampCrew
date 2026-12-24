'use client';
import type { HelpNoticeView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { AlertTriangle, Wrench, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import Link from '@/components/app-link';
import { helpNoticesAction } from './help/actions';

const KEY = 'crew-notice-dismissed';

/**
 * A strip above the page for a Known issue or Maintenance notice the Console Admin team marked "show as a banner",
 * while it is current and meant for this person's level and company. Closing it hides that notice until it changes.
 */
export function NoticeBanner() {
  const [notices, setNotices] = useState<HelpNoticeView[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    try {
      setHidden(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]);
    } catch {}
    let live = true;
    const load = async () => {
      const r = await helpNoticesAction();
      if (live && r.ok && r.data) setNotices(r.data.filter((n) => n.active && n.banner));
    };
    void load();
    const t = window.setInterval(() => void load(), 5 * 60_000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, []);
  const tag = (n: HelpNoticeView) => `${n.id}:${n.updatedAt}`;
  const show = notices.filter((n) => !hidden.includes(tag(n)));
  if (!show.length) return null;
  const n = show[0]!;
  const close = () => {
    const next = [...hidden.filter((h) => notices.some((x) => tag(x) === h)), tag(n)];
    setHidden(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  const Icon = n.kind === 'maintenance' ? Wrench : AlertTriangle;
  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 border-b px-4 py-2 text-[13px] print:hidden',
        n.severity === 'critical' ? 'border-danger/40 bg-danger-subtle text-danger' : 'border-warning/40 bg-warning-subtle text-fg',
      )}
      data-testid="notice-banner"
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{n.kindLabel}:</span> {n.title}
        {show.length > 1 ? ` (and ${show.length - 1} more)` : ''}
      </span>
      <Link href="/help/status" className="shrink-0 font-medium underline underline-offset-2">
        Details
      </Link>
      <button type="button" onClick={close} aria-label="Hide this notice" className="rounded p-0.5 hover:bg-black/5">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
