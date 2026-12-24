'use client';
import type { HelpSearchResult } from '@crew/contracts';
import { Button, Dialog, KindBadge, buttonClass } from '@crew/ui';
import { BookOpen, LifeBuoy, MessageSquarePlus, PlayCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import Link from '@/components/app-link';
import { moduleHelpAction } from './help/actions';

/**
 * The module help button beside every page title: opens the help articles and FAQs written for this page (the help
 * centre's own search, so people only see what they are allowed to), a way to replay the page's walkthrough, and
 * Submit a Question with the page filled in.
 */
export function ModuleHelp() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<HelpSearchResult['items'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (pathname.startsWith('/help')) return null;
  const show = async () => {
    setOpen(true);
    setBusy(true);
    setError(null);
    const r = await moduleHelpAction('', pathname);
    setBusy(false);
    if (r.ok && r.data) setItems(r.data.items);
    else if (!r.ok) setError(r.message);
  };
  const faqs = items?.filter((a) => a.kind === 'faq') ?? [];
  const rest = items?.filter((a) => a.kind !== 'faq') ?? [];
  const row = (a: HelpSearchResult['items'][number]) => (
    <li key={a.id}>
      <Link href={`/help/articles/${a.slug}`} className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-bg-subtle" data-testid="module-help-article">
        <BookOpen className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-fg">{a.title}</span>
          {a.summary && <span className="block truncate text-xs text-fg-muted">{a.summary}</span>}
        </span>
        <KindBadge kind={a.kind} />
      </Link>
    </li>
  );
  return (
    <>
      <button
        type="button"
        onClick={() => void show()}
        className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-fg-muted hover:border-accent/50 hover:text-accent"
        aria-label="Help for this module"
        data-tour="module-help"
        data-testid="module-help"
      >
        <LifeBuoy className="size-3.5" aria-hidden />
        Help
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Help for this page"
        description="Guides and answers written for this part of SampCrew."
        footer={
          <>
            <Link href={`/help/queries/new?page=${encodeURIComponent(pathname)}`} className={buttonClass('secondary', 'sm')} data-testid="module-help-ask">
              <MessageSquarePlus className="size-3.5" aria-hidden />
              Submit a Question
            </Link>
            <Link href="/help" className={buttonClass('primary', 'sm')}>
              Open Help &amp; Support
            </Link>
          </>
        }
      >
        <div className="grid gap-3" data-testid="module-help-panel">
          {busy && <p className="text-sm text-fg-muted">Looking for help on this page…</p>}
          {error && <p className="text-sm text-danger">{error}</p>}
          {items && !items.length && (
            <p className="text-sm text-fg-muted" data-testid="module-help-empty">
              There are no articles for this page yet. Search Help &amp; Support or submit a question, and the team will answer.
            </p>
          )}
          {rest.length > 0 && (
            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Guides and articles</h3>
              <ul>{rest.slice(0, 8).map(row)}</ul>
            </section>
          )}
          {faqs.length > 0 && (
            <section>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Frequently asked</h3>
              <ul>{faqs.slice(0, 8).map(row)}</ul>
            </section>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="w-fit"
            onClick={() => {
              setOpen(false);
              window.dispatchEvent(new CustomEvent('crew-walkthrough-replay'));
            }}
            data-testid="module-help-tour"
          >
            <PlayCircle className="size-3.5" aria-hidden />
            Show me around this page
          </Button>
        </div>
      </Dialog>
    </>
  );
}
