import { Card, EmptyState, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { SharedView, type SharedItem } from './shared-view';

export const metadata: Metadata = { title: 'Shared integrations' };

/** Integrations the Super Workspace shared with this person (any level). No details or keys reach this page. */
export default async function SharedIntegrationsPage() {
  const data = await load<{ level: 'super' | 'hr' | 'employee'; items: SharedItem[] }>('/integration-hub/use');
  return (
    <>
      <PageHeader
        title="Shared integrations"
        description={data.level === 'super' ? 'Every connected integration you can use from here. Share them with HR Workspace and Employee Workspace in API & Integrations.' : 'Systems your Super Workspace connected and shared with you. You use them through SampCrew; their keys stay with SampCrew.'}
      />
      {data.items.length ? <SharedView items={data.items} /> : (
        <Card><EmptyState title="Nothing shared with you yet" description="When your Super Workspace shares an integration with you (for example a chat channel or an automation), it appears here." /></Card>
      )}
    </>
  );
}
