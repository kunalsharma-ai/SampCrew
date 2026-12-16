import { Alert, buttonClass, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { CustomFieldsCard, type FieldValue } from '@/components/custom-fields-card';
import { ApiError, load, loadOptional } from '@/lib/api';
import type { FullProfile, Me } from '@/lib/types';
import { ProfileView } from './profile-view';

export const metadata: Metadata = { title: 'My profile' };

export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  // Issue #173: the Super Workspace can switch an Employee Workspace's own profile off; say so instead of an error page.
  const [loaded, me] = await Promise.all([
    load<FullProfile>('/profile/me').then((p) => ({ p, off: null }), (e: unknown) => (e instanceof ApiError && e.code === 'own_profile_off' ? { p: null, off: e.message } : Promise.reject(e))),
    load<Me>('/me'),
  ]);
  if (!loaded.p) return (<><PageHeader title="My profile" /><Alert tone="info" title="Your profile is switched off" data-testid="own-profile-off">{loaded.off}</Alert></>);
  const profile = loaded.p;
  const fields = await loadOptional<FieldValue[]>(`/custom-fields/values/employee/${profile.employee.id}`);
  return (
    <>
      <PageHeader
        title={profile.employee.legalName || profile.employee.name}
        description="Your personal, professional, education, bank and identity details. Changes you make go to HR for approval."
        actions={me.permissions['profiles:review'] ? <Link className={buttonClass('secondary')} href="/profile/updates">Profile updates to review</Link> : undefined}
      />
      <ProfileView profile={profile} tab={tab} />
      {fields && fields.length > 0 && <div className="mt-6"><CustomFieldsCard entity="employee" recordId={profile.employee.id} initial={fields} path="/profile" /></div>}
    </>
  );
}
