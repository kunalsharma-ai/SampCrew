import type { PersonWeeklyOffView } from '@crew/contracts';
import { Card, CardHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import Link from '@/components/app-link';

const dateText = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The people with their own weekly off (issue #145), each linking to the profile where it is changed. */
export function WeeklyOffPeople({ people }: { people: PersonWeeklyOffView[] }) {
  return (
    <Card data-testid="weekly-off-people">
      <CardHeader title="People with their own weekly off" description="Exceptions to the company or HR Workspace weekly off. Open a person's profile to change theirs, or to give someone their own." />
      {people.length === 0 ? (
        <p className="px-5 pb-5 text-[0.8125rem] text-fg-muted">Nobody has their own weekly off: everyone follows the default.</p>
      ) : (
        <Table>
          <THead><TR><TH>Person</TH><TH>Their weekly off</TH><TH>Default</TH><TH>Since</TH><TH>Set by</TH></TR></THead>
          <TBody>
            {people.map((p) => (
              <TR key={p.employeeId} data-testid={`weekly-off-person-${p.employeeId}`}>
                <TD><Link href={`/employees/${p.employeeId}`} className="font-medium text-accent hover:underline">{p.name}</Link></TD>
                <TD className="font-medium">{p.description}</TD>
                <TD className="text-fg-muted">{p.defaultDescription}</TD>
                <TD className="tabular">{p.own ? dateText(p.own.effectiveFrom) : ''}</TD>
                <TD className="text-fg-muted">{p.own?.setBy ?? '—'}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
