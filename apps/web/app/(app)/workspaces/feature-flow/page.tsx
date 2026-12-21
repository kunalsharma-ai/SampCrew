import type { FeatureFlowView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';
import { FlowView } from './flow-view';
import { PersonCheck } from './person-check';

export const metadata: Metadata = { title: 'Feature flow' };

/**
 * Feature flow (17 December 2026): every module and page the Console gave the company, and whether it reaches the
 * Super Workspace, the HR Workspaces and the Employee Workspaces. An Off cell names the one setting in the way and
 * turns the feature on through every setting below the Console with one button.
 */
export default async function FeatureFlowPage({ searchParams }: { searchParams: Promise<{ hr?: string; q?: string }> }) {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const sp = await searchParams;
  const hr = sp.hr && /^[0-9a-f-]{36}$/.test(sp.hr) ? sp.hr : null;
  const view = await load<FeatureFlowView>(`/access/flow${hr ? `?hrWorkspaceId=${hr}` : ''}`);
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="Feature flow"
        description="Everything the Console Admin gave your company, and whether it reaches each level. Off shows the one setting in the way; open it to see the whole path and turn the feature on for that level everywhere at once." />
      <WorkspacesTabs active="flow" />
      <FlowView view={view} />
      <PersonCheck rows={view.rows} />
    </div>
  );
}
