import type { AdminCentreView } from '@crew/contracts';
import { EmptyState, PageHeader } from '@crew/ui';
import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { loadOptional } from '@/lib/api';
import { CentreView } from './centre-view';

export const metadata: Metadata = { title: 'Admin Control Centre' };

/**
 * Admin Control Centre (1 December 2026, Kunal): the Super Workspace is the client's super admin. One page with every
 * area it controls for its HR Workspaces and Employee Workspaces (only the services the Console gave the company),
 * each opening its editor, and the switch that lets an HR Workspace change it too.
 */
export default async function ControlCentrePage() {
  const view = await loadOptional<AdminCentreView>('/admin-centre');
  if (!view) {
    return (
      <div className="py-10" data-testid="control-centre-closed">
        <EmptyState icon={<ShieldAlert className="size-6" aria-hidden />} title="The Admin Control Centre belongs to the Super Workspace"
          description="The Super Workspace sets up request types, forms, dashboards, emails, holidays and permissions for everyone. It can hand an area to your HR Workspace." />
      </div>
    );
  }
  return (
    <>
      <PageHeader eyebrow={view.viewer === 'super' ? 'Super Workspace' : 'HR Workspace'} title="Admin Control Centre"
        description={view.viewer === 'super'
          ? `You are the super admin of ${view.company}. Everything your HR Workspaces and Employee Workspaces use is set up here, within the services SampCrew switched on for you. Hand any area to an HR Workspace and it can change it too.`
          : 'The areas your Super Workspace handed to your HR Workspace. Open one to change it; everything else stays with the Super Workspace.'} />
      <CentreView view={view} />
    </>
  );
}
