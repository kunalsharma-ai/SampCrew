import type { EmailConnectionsView } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { EmailConnectionsBoard } from './connections-view';

export const metadata: Metadata = { title: 'Email connections' };

/**
 * Email connections (1 December 2026, Kunal's spec): every employee's work email from Add Employee, in one list. Type
 * the mailbox password, press Connect, and the row turns green. Their emails to HR and their reporting manager then go
 * out from their own mailbox. Super Workspace for everyone; an HR Workspace for its own people when allowed.
 */
export default async function EmailConnectionsPage() {
  const me = await load<Me>('/me');
  if (!can(me, 'mail:connect')) {
    return (
      <>
        <PageHeader title="Email connections" />
        <Alert tone="info">Your Super Workspace connects employees&rsquo; work email. Ask them to allow your HR Workspace to do it, under Email connections.</Alert>
      </>
    );
  }
  const view = await load<EmailConnectionsView>('/email-connections');
  return (
    <>
      <PageHeader
        title="Email connections"
        description="Connect each employee's work email once. Their emails to HR and their reporting manager, such as approved-request emails, then go out from their own mailbox."
      />
      <EmailConnectionsBoard view={view} canAddEmployee={can(me, 'employees:create')} />
    </>
  );
}
