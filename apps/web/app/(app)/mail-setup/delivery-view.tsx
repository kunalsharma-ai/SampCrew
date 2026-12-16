'use client';
import { EMAIL_CATEGORY_INFO, type CommActivityPage } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, Input, Select } from '@crew/ui';
import { useMemo, useState } from 'react';
import { ago } from './ui';

const KIND_LABEL: Record<string, string> = { smtp: 'Sending', config: 'Setup' };
const VIA_LABEL: Record<string, string> = { connection: 'category or log connection', company: 'company connection', sampcrew: 'SampCrew’s server', account: 'mailbox (before Mail setup)', own_mailbox: 'own mailbox (before Mail setup)' };
const STATUS_TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = { sent: 'success', failed: 'danger', skipped: 'warning', queued: 'neutral' };

/** Delivery log: the latest emails of the outgoing queue, and every connection change, test and send. */
export function DeliveryTab({ data }: { data: CommActivityPage }) {
  const [kind, setKind] = useState('all');
  const [outcome, setOutcome] = useState('all');
  const [q, setQ] = useState('');
  const rows = useMemo(() => data.rows.filter((r) => (kind === 'all' || r.kind === kind) && (outcome === 'all' || r.outcome === outcome) && (!q || `${r.summary} ${r.connectionName ?? ''} ${r.actor ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [data.rows, kind, outcome, q]);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Latest emails" description="What SampCrew sent for this company, its mail category and the connection it went out through. Never the email’s contents." />
        <CardBody>
          {data.queue.length === 0 ? <p className="text-sm text-fg-muted">No emails yet.</p> : (
            <ul className="divide-y divide-border text-sm" data-testid="delivery-queue">
              {data.queue.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="delivery-row" data-status={m.status} data-category={m.category}>
                  <span className="min-w-0">
                    <span className="font-medium">{m.subject}</span> <span className="text-fg-muted">to {m.to}</span>
                    <span className="block text-xs text-fg-subtle">{EMAIL_CATEGORY_INFO[m.category].label}{m.via ? ` · through the ${VIA_LABEL[m.via] ?? m.via}` : ''}{m.from ? ` · from ${m.from}` : ''}</span>
                    {m.error && <span className="block text-xs text-danger">{m.error}</span>}
                  </span>
                  <span className="text-xs text-fg-muted">{ago(m.at)} <Badge tone={STATUS_TONE[m.status] ?? 'neutral'}>{m.status}</Badge></span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Connection activity" description="Connections added and changed, tests, sends, failures and sign-in problems. Never passwords or email contents." />
        <CardBody>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the activity" />
            <Select className="w-40" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
              <option value="all">Everything</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
            <Select className="w-36" value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome">
              <option value="all">Any outcome</option><option value="ok">Worked</option><option value="failed">Failed</option>
            </Select>
          </div>
          {rows.length === 0 ? <p className="text-sm text-fg-muted">Nothing here yet.</p> : (
            <ul className="divide-y divide-border text-sm" data-testid="activity-list">
              {rows.map((r) => (
                <li key={r.id} className="flex gap-3 py-2" data-testid="activity-row" data-event={r.event}>
                  <span className="w-20 shrink-0 text-xs text-fg-subtle" title={new Date(r.at).toLocaleString()}>{ago(r.at)}</span>
                  <span className="min-w-0 flex-1">
                    <Badge tone={r.outcome === 'failed' ? 'danger' : r.outcome === 'ok' ? 'success' : 'neutral'}>{KIND_LABEL[r.kind] ?? r.kind}</Badge>{' '}
                    <span className={r.outcome === 'failed' ? 'text-danger' : undefined}>{r.summary}</span>
                    <span className="block text-xs text-fg-muted">{[r.connectionName, r.actor ? `by ${r.actor}` : null].filter(Boolean).join(' · ')}</span>
                    {r.detail && <span className="block break-all text-xs text-fg-subtle">{r.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
