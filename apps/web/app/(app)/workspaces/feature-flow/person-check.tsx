'use client';
import { FLOW_LEVEL_LABEL, type EmployeeWorkspaceRow, type FeatureFlowRow, type PersonFlowTrace } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, FlowTraceSteps, Input, Select } from '@crew/ui';
import { UserSearch } from 'lucide-react';
import { useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { flowPeopleAction, personFlowAction } from '../actions';

/**
 * Issue #190: "Why can't this person see it?" The level view says whether a page reaches a level; one person can
 * still miss it because of their own HR Workspace, sections removed for them alone, modules withheld from them or
 * their access. This checks one person with the same rules that build their menu, step by step.
 */
export function PersonCheck({ rows }: { rows: FeatureFlowRow[] }) {
  const pages = rows.filter((r) => r.audience !== 'hr').sort((a, b) => a.name.localeCompare(b.name));
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<EmployeeWorkspaceRow[] | null>(null);
  const [person, setPerson] = useState<EmployeeWorkspaceRow | null>(null);
  const [key, setKey] = useState(pages.find((r) => r.key === 'announcements.read')?.key ?? pages[0]?.key ?? '');
  const [trace, setTrace] = useState<PersonFlowTrace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const search = () => start(async () => {
    const r = await flowPeopleAction(q);
    setPeople(r.ok && r.data ? r.data.items : []);
  });
  const check = (who = person, what = key) => who && what && start(async () => {
    setError(null);
    const r = await personFlowAction(who.employeeId, what);
    if (r.ok && r.data) setTrace(r.data);
    else { setTrace(null); setError(r.message ?? 'Could not check this person.'); }
  });
  return (
    <Card data-testid="flow-person">
      <CardHeader title={<span className="flex items-center gap-2"><UserSearch className="size-4" aria-hidden />Check one person</span>}
        description="Someone cannot see a page that is on for their level? Pick them and the page: every setting on their way is listed, including their own HR Workspace and anything changed for them alone." />
      <CardBody className="grid gap-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <label className="grid gap-1 text-xs text-fg-muted">Person
            <Input className="w-64" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or employee code" aria-label="Find a person" data-testid="flow-person-q" />
          </label>
          <Button type="submit" variant="secondary" disabled={pending} data-testid="flow-person-search">Find</Button>
          <label className="grid gap-1 text-xs text-fg-muted">Page
            <Select className="w-64" value={key} aria-label="Page to check" data-testid="flow-person-key" onChange={(e) => { setKey(e.target.value); if (person) check(person, e.target.value); }}>
              {pages.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </Select>
          </label>
        </form>
        {people && (people.length ? (
          <ul className="flex flex-wrap gap-2" data-testid="flow-person-results">
            {people.map((p) => (
              <li key={p.employeeId}>
                <Button size="sm" variant={person?.employeeId === p.employeeId ? 'primary' : 'ghost'} disabled={pending || !p.membershipId} title={p.membershipId ? undefined : 'No SampCrew login yet'}
                  onClick={() => { setPerson(p); check(p, key); }}>
                  {p.name}{p.code ? ` (${p.code})` : ''}{p.hrWorkspaceName ? ` · ${p.hrWorkspaceName}` : ''}
                </Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-fg-muted">Nobody found.</p>)}
        {error && <Alert tone="danger">{error}</Alert>}
        {trace && (
          <div className="grid gap-2" data-testid="flow-person-trace" data-on={trace.on}>
            <Alert tone={trace.on ? 'success' : 'warning'}>
              {trace.on
                ? `${trace.name} reaches ${trace.person.name} (${FLOW_LEVEL_LABEL[trace.person.level]}${trace.person.hrWorkspace ? `, ${trace.person.hrWorkspace.name}` : ''}).`
                : `${trace.name} does not reach ${trace.person.name} (${FLOW_LEVEL_LABEL[trace.person.level]}${trace.person.hrWorkspace ? `, ${trace.person.hrWorkspace.name}` : ''}). The red steps are in the way.`}
            </Alert>
            <FlowTraceSteps trace={trace} linkFor={(href, label) => <Link className="font-medium text-accent hover:underline" href={href}>{label}</Link>} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}
