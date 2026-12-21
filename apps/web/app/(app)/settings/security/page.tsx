import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import type { Me } from '@/lib/types';
import { type MobileDevice, MobileDevices } from './mobile-devices';
import { SecurityView } from './security-view';

export const metadata: Metadata = { title: 'Security' };

export default async function SecurityPage() {
  const [me, sessions] = await Promise.all([
    load<Me>('/me'),
    load<{ id: string; client: string; ip: string | null; userAgent: string | null; createdAt: string; current: boolean }[]>('/me/sessions'),
  ]);
  const devices = me.features.includes('self_service') ? await loadOptional<MobileDevice[]>('/mobile/devices') : null;
  return (
    <>
      <PageHeader title="Security" description="Change your password, turn optional two-step sign-in on or off, and keep an eye on where you are signed in. A sign-in lasts one day." />
      <SecurityView mfaEnabled={me.user.mfaEnabled} sessionMfa={me.session.mfa} sessions={sessions} />
      {devices && <div className="mt-6"><MobileDevices devices={devices} /></div>}
    </>
  );
}
