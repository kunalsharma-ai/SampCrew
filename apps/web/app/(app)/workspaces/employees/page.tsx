import type { EmployeeWorkspaceRow, HrWorkspaceCard } from '@crew/contracts';
import { Badge, Card, PageHeader, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';
import { loginLabel, loginTone } from '../login-status';

export const metadata: Metadata = { title: 'Employee Workspaces' };

/** Every Employee Workspace: its HR Workspace, login, and how many sections are default, added or removed. */
export default async function EmployeeWorkspacesPage({ searchParams }: { searchParams: Promise<{ q?: string; hr?: string; overridden?: string; page?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const qs = new URLSearchParams({ limit: '50', offset: String(page * 50), ...(sp.q ? { q: sp.q } : {}), ...(sp.hr ? { hrWorkspaceId: sp.hr } : {}), ...(sp.overridden === 'true' ? { overridden: 'true' } : {}) });
  const [list, spaces] = await Promise.all([
    load<{ items: EmployeeWorkspaceRow[]; total: number }>(`/workspace-control/employees?${qs}`),
    load<{ items: HrWorkspaceCard[] }>('/workspace-control/hr-workspaces'),
  ]);
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ q: sp.q, hr: sp.hr, overridden: sp.overridden, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/workspaces/employees${p.size ? `?${p}` : ''}`;
  };
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="Employee Workspaces" description="Every employee's workspace. They all start with the Employee Workspace basics; open one to give a section or take one away." />
      <WorkspacesTabs active="employees" />
      <form className="mb-4 flex flex-wrap items-center gap-2" action="/workspaces/employees">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="Search name, code or email" aria-label="Search employees" className="h-9 w-64 rounded-lg border border-border bg-surface px-3 text-[0.8125rem]" />
        <select name="hr" defaultValue={sp.hr ?? ''} aria-label="HR Workspace" className="h-9 rounded-lg border border-border bg-surface px-2 text-[0.8125rem]">
          <option value="">Every HR Workspace</option>
          <option value="central">Central group</option>
          {spaces.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[0.8125rem]"><input type="checkbox" name="overridden" value="true" defaultChecked={sp.overridden === 'true'} /> With personal overrides</label>
        <button className="h-9 rounded-lg bg-accent px-3 text-[0.8125rem] font-semibold text-accent-fg">Show</button>
      </form>
      <Card>
        <Table aria-label="Employee Workspaces">
          <THead><TR><TH>Employee</TH><TH>HR Workspace</TH><TH>Login</TH><TH>Default sections</TH><TH>Added</TH><TH>Removed</TH></TR></THead>
          <TBody>
            {list.items.map((e) => (
              <TR key={e.employeeId} data-testid={`employee-row-${e.employeeId}`}>
                <TD><Link href={`/workspaces/employees/${e.employeeId}`} className="font-medium hover:underline">{e.name}</Link><div className="text-[0.6875rem] text-fg-subtle">{e.code}</div></TD>
                <TD className="text-[0.8125rem]">{e.hrWorkspaceName ?? 'Central group'}</TD>
                <TD><Badge tone={loginTone(e.login)}>{loginLabel(e.login)}</Badge></TD>
                <TD className="tabular">{e.defaults}</TD>
                <TD>{e.added ? <Badge tone="success">+{e.added}</Badge> : <span className="text-fg-subtle">0</span>}</TD>
                <TD>{e.removed ? <Badge tone="danger">-{e.removed}</Badge> : <span className="text-fg-subtle">0</span>}</TD>
              </TR>
            ))}
            {!list.items.length && <TR><TD colSpan={6} className="text-center text-fg-muted">No Employee Workspaces match.</TD></TR>}
          </TBody>
        </Table>
      </Card>
      <div className="mt-3 flex items-center justify-between text-[0.75rem] text-fg-muted">
        <span>{list.total} Employee Workspaces</span>
        <span className="flex gap-3">
          {page > 0 && <Link href={link({ page: String(page - 1) })} className="text-accent hover:underline">Previous</Link>}
          {(page + 1) * 50 < list.total && <Link href={link({ page: String(page + 1) })} className="text-accent hover:underline">Next</Link>}
        </span>
      </div>
    </div>
  );
}
