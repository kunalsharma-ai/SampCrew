'use client';
import { STUDIO_CATEGORY_INFO, type StudioCategory, type StudioLogRow } from '@crew/contracts';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState } from '@crew/ui';
import { Mail } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { savePreferencesAction } from '../actions';
import { NoteLine } from '../studio-views';
import { LabeledSwitch } from '../labeled-switch';

const TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = { sent: 'success', failed: 'danger', bounced: 'danger', skipped: 'warning', queued: 'neutral' };
const LABEL: Record<string, string> = { sent: 'Delivered', failed: 'Failed', bounced: 'Bounced', skipped: 'Not sent', cancelled: 'Cancelled', queued: 'Waiting' };

export function MyEmails({ history, prefs }: { history: { rows: StudioLogRow[]; total: number; page: number; pages: number }; prefs: { category: string; optional: number; subscribed: boolean }[] }) {
  const router = useRouter();
  const [state, setState] = useState(prefs);
  const [note, setNote] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await savePreferencesAction(state.map((c) => ({ category: c.category, subscribed: c.subscribed })));
      setNote(r.ok ? { tone: 'success', text: 'Saved.' } : { tone: 'danger', text: r.message });
      router.refresh();
    });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <Card>
        <CardHeader title={`Emails to me (${history.total})`} description="“Delivered” means your mail server accepted it. Look in spam if you cannot find one." />
        <CardBody>
          {history.rows.length === 0 ? (
            <EmptyState icon={<Mail className="size-6" />} title="No emails yet" />
          ) : (
            <ul className="divide-y divide-border text-sm" data-testid="my-emails">
              {history.rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2" data-status={r.status}>
                  <span className="min-w-0">
                    <span className="block font-medium">{r.subject}</span>
                    <span className="block text-xs text-fg-muted">
                      {new Date(r.at).toLocaleString()}
                      {r.category ? ` · ${STUDIO_CATEGORY_INFO[r.category as StudioCategory]?.label ?? r.category}` : ''}
                    </span>
                    {r.error && r.status !== 'sent' && <span className="block text-xs text-danger">{r.error}</span>}
                  </span>
                  <Badge tone={TONE[r.status] ?? 'neutral'}>{LABEL[r.status] ?? r.status}</Badge>
                </li>
              ))}
            </ul>
          )}
          {history.pages > 1 && (
            <div className="mt-3 flex gap-3 text-sm">
              {history.page > 1 && (
                <Link className="text-accent" href={`/email-studio/mine?page=${history.page - 1}`}>
                  Newer
                </Link>
              )}
              <span className="text-fg-muted">
                Page {history.page} of {history.pages}
              </span>
              {history.page < history.pages && (
                <Link className="text-accent" href={`/email-studio/mine?page=${history.page + 1}`}>
                  Older
                </Link>
              )}
            </div>
          )}
        </CardBody>
      </Card>
      <Card className="h-fit">
        <CardHeader title="Optional emails" description="Security, account and work emails always come. You can stop the optional ones." />
        <CardBody className="space-y-3">
          {state.map((c, i) => (
            <LabeledSwitch
              key={c.category}
              checked={c.subscribed}
              onChange={(v) => setState(state.map((x, j) => (j === i ? { ...x, subscribed: v } : x)))}
              label={`${STUDIO_CATEGORY_INFO[c.category as StudioCategory]?.label ?? c.category} (${c.optional})`}
              testId={`pref-${c.category}`}
            />
          ))}
          <NoteLine note={note} />
          <Button onClick={save} loading={pending} data-testid="pref-save">
            Save
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}
