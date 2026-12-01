import type { EmployeeWorkspaceDetail } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../../guard';
import { LoginCard, SectionBoard } from '../../ui';

export const metadata: Metadata = { title: 'Employee Workspace' };

/** One Employee Workspace in full: who they are, their login, and every section with where it comes from. */
export default async function EmployeeWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const e = await load<EmployeeWorkspaceDetail>(`/workspace-control/employees/${id}`);
  return (
    <div className="crew-workspaces" data-testid="employee-workspace-detail">
      <PageHeader eyebrow={<Link href="/workspaces/employees" className="hover:underline">Employee Workspaces</Link>} title={e.name}
        description={[e.designation, e.department, e.hrWorkspaceName ?? 'Central group'].filter(Boolean).join(' · ')}
        actions={<Link href={`/employees/${e.employeeId}`} className="text-[0.8125rem] font-medium text-accent hover:underline">Open employee record</Link>} />
      <WorkspacesTabs active="employees" />
      <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-4">
          <Card><CardHeader title="Employee Workspace" description="Employee Workspace" />
            <CardBody className="space-y-1.5 text-[0.8125rem]">
              <div><span className="text-fg-muted">Employee ID:</span> {e.code}</div>
              <div><span className="text-fg-muted">HR Workspace:</span> {e.hrWorkspaceName ?? 'Central group (run by the company)'}</div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge tone="info" data-testid="count-default">{e.defaults} default</Badge>
                <Badge tone="success">{e.added} added</Badge>
                <Badge tone="danger">{e.removed} removed</Badge>
              </div>
            </CardBody>
          </Card>
          <Card><CardHeader title="Login" /><CardBody><LoginCard membershipId={e.membershipId} login={e.loginInfo} name={e.name} /></CardBody></Card>
        </div>
        <Card><CardHeader title="Sections" description="Default: from the Employee Workspace basics. Added or removed: your change for this person only, with who and when." />
          <CardBody><SectionBoard employeeId={e.employeeId} sections={e.sections} version={e.version} hasLogin={Boolean(e.membershipId)} /></CardBody></Card>
      </div>
    </div>
  );
}
