import { Badge, Card, CardHeader, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { AlertTriangle, Globe, Inbox, Wifi } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Tile, TileRow } from '@/components/neon';
import { load } from '@/lib/api';
import { hasCap } from '@/lib/caps';
import type { Admin } from '@/lib/types';
import { RetryButton } from './retry-button';

export const metadata: Metadata = { title: 'Career integrations' };

interface Row {
  tenantId: string; company: string; companyStatus: string; websiteName: string; websiteUrl: string; enabled: boolean; connected: boolean; statusUpdates: boolean;
  lastReceivedAt: string | null; lastSuccessAt: string | null; lastError: string | null; lastErrorAt: string | null; received7d: number; total: number; failed: number; pending: number;
  lastTest: { ok: boolean; message: string; at: string } | null;
}

const when = (iso: string | null) => (iso ? `${new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })} UTC` : '—');

/**
 * Which companies have connected a website to Career Enquiry, whether applications are arriving and what is failing,
 * so SAMPLEDGE can help. Only counts and states: candidate details stay with the company.
 */
export default async function CareerIntegrationsPage() {
  const [me, data] = await Promise.all([load<Admin>('/platform/auth/me'), load<{ rows: Row[]; totals: { companies: number; connected: number; failing: number; received7d: number } }>('/platform/career-integrations')]);
  const canRetry = hasCap(me, 'tenants:manage');
  const t = data.totals;
  return (
    <>
      <PageHeader title="Career integrations" description="Companies whose website sends career applications to SampCrew: is it connected, are applications arriving, and what is failing. No candidate details are shown here." />
      <TileRow>
        <Tile tone="violet" icon={<Globe className="size-5" />} label="Companies set up" value={t.companies} />
        <Tile tone="green" icon={<Wifi className="size-5" />} label="Connected" value={t.connected} />
        <Tile tone="orange" icon={<AlertTriangle className="size-5" />} label="With failed sync" value={t.failing} />
        <Tile tone="pink" icon={<Inbox className="size-5" />} label="Applications, 7 days" value={t.received7d} />
      </TileRow>
      <Card className="mt-6">
        <CardHeader title="Websites" description="Retry sends a company’s failed CV downloads and status updates again." />
        {data.rows.length === 0 ? <EmptyState icon={<Globe className="size-5" />} title="No company has connected a website yet" description="A Super Workspace does it in Settings > Career Integration." /> : (
          <Table>
            <THead><TR><TH>Company</TH><TH>Website</TH><TH>Status</TH><TH>Applications</TH><TH>Last received</TH><TH>Sync</TH><TH><span className="sr-only">Retry</span></TH></TR></THead>
            <TBody>
              {data.rows.map((r) => (
                <TR key={r.tenantId} data-testid="career-integration-row">
                  <TD><Link href={`/tenants/${r.tenantId}`} className="font-medium text-accent hover:underline">{r.company}</Link>{r.companyStatus !== 'active' && <span className="block text-xs text-fg-subtle">{r.companyStatus}</span>}</TD>
                  <TD><span className="block">{r.websiteName}</span><span className="block text-xs text-fg-subtle">{r.websiteUrl}</span></TD>
                  <TD>
                    <Badge tone={!r.connected ? 'neutral' : !r.enabled ? 'warning' : r.failed ? 'danger' : 'success'} dot>{!r.connected ? 'No keys yet' : !r.enabled ? 'Paused' : r.failed ? 'Failing' : 'Connected'}</Badge>
                    {r.lastTest && <span className="mt-1 block text-xs text-fg-subtle">Test {r.lastTest.ok ? 'passed' : 'failed'} {when(r.lastTest.at)}</span>}
                  </TD>
                  <TD className="tabular-nums">{r.total}<span className="block text-xs text-fg-subtle">{r.received7d} in 7 days</span></TD>
                  <TD className="text-xs">{when(r.lastReceivedAt)}</TD>
                  <TD className="text-xs">{r.failed ? <span className="text-danger">{r.failed} failed</span> : 'No failures'}{r.pending ? <span className="block text-fg-subtle">{r.pending} waiting</span> : null}{r.lastError && <span className="block max-w-64 truncate text-fg-subtle" title={r.lastError}>{r.lastError}</span>}</TD>
                  <TD>{canRetry && r.failed > 0 && <RetryButton tenantId={r.tenantId} />}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
