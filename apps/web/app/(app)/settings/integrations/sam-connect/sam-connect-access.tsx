'use client';
import type { SamConnectAccessView } from '@crew/contracts';
import { Alert, Badge, Card, CardBody, CardHeader, Switch, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { useMemo, useState, useTransition } from 'react';
import { samConnectAccessAction } from '@/app/(app)/sam-connect-actions';

const LEVEL: Record<string, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };
const ACCOUNT: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' | 'info' }> = {
  synced: { label: 'Has an account', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  deactivated: { label: 'Deactivated', tone: 'neutral' },
  pending: { label: 'Waiting', tone: 'info' },
};

/** SampConnect off or on, per person or per team. Switched off: the account is deactivated (kept), not deleted. */
export function SamConnectAccess({ initial }: { initial: SamConnectAccessView }) {
  const [view, setView] = useState(initial);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (body: { membershipIds?: string[]; departmentIds?: string[]; off: boolean }) =>
    start(async () => {
      const r = await samConnectAccessAction(body);
      if (r.ok && r.data) {
        setView(r.data);
        setError(null);
      } else setError(r.ok ? 'That did not work.' : r.message);
    });
  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? view.people.filter((p) => `${p.name} ${p.email} ${p.departmentName ?? ''}`.toLowerCase().includes(q)) : view.people;
  }, [view.people, query]);

  return (
    <div className="grid gap-4" data-testid="sam-connect-access">
      {error && <Alert tone="danger">{error}</Alert>}
      {view.teams.length > 0 && (
        <Card>
          <CardHeader title="Teams" description="Switch SampConnect off or on for everyone in a team." />
          <CardBody className="grid gap-1">
            {view.teams.map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-1.5" data-testid="sam-connect-team">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{t.name}</div>
                  <div className="text-xs text-fg-muted">
                    {t.people} {t.people === 1 ? 'person' : 'people'}
                    {t.off ? ` · off for ${t.off}` : ''}
                  </div>
                </div>
                <Switch label={`SampConnect for ${t.name}`} checked={t.off < t.people} disabled={pending} onChange={(on) => save({ departmentIds: [t.id], off: !on })} testId={`sam-connect-team-${t.id}`} />
              </div>
            ))}
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader
          title="People"
          description="Switched off, the person's SampConnect account is deactivated and kept; their messages stay."
          action={<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a person" aria-label="Find a person" className="h-8 rounded-md border border-border bg-surface px-2 text-xs" />}
        />
        <Table aria-label="SampConnect for each person">
          <THead>
            <TR>
              <TH>Person</TH>
              <TH>Level</TH>
              <TH>Account</TH>
              <TH>SampConnect</TH>
            </TR>
          </THead>
          <TBody>
            {people.map((p) => (
              <TR key={p.membershipId} data-testid="sam-connect-access-person">
                <TD className="text-sm">
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-fg-subtle">
                    {p.email}
                    {p.departmentName ? ` · ${p.departmentName}` : ''}
                  </div>
                </TD>
                <TD className="text-sm">{LEVEL[p.level] ?? p.level}</TD>
                <TD className="text-sm">{p.account ? <Badge tone={ACCOUNT[p.account]?.tone ?? 'neutral'} dot>{ACCOUNT[p.account]?.label ?? p.account}</Badge> : <span className="text-fg-subtle">Not yet</span>}</TD>
                <TD>
                  <Switch label={`SampConnect for ${p.name}`} checked={!p.off} disabled={pending} onChange={(on) => save({ membershipIds: [p.membershipId], off: !on })} testId={`sam-connect-person-${p.membershipId}`} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
