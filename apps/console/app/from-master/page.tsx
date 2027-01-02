import type { Metadata } from 'next';
import { AuthFrame } from '../auth-frame';
import { OpenSession } from './open-session';

export const metadata: Metadata = { title: 'Signing you in', referrer: 'no-referrer' };

/** Where "Open SampCrew console" in the Master Samp Console leads. Everyone else keeps using /login. */
export default function FromMasterPage() {
  return (
    <AuthFrame>
      <OpenSession />
    </AuthFrame>
  );
}
