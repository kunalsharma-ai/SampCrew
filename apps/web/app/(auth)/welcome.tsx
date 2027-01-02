'use client';
import { pickWelcomeScene, UNIFIED_SIGN_IN_COPY } from '@crew/contracts';
import { SignInFrame } from '@crew/ui';

/**
 * The sign-in pages' frame: one welcome and one sign-in card for every client workspace. Super, HR and Employee
 * Workspaces share this page (2 January 2027): it never names a level, offers no level links and reads no level from
 * the address, so there is exactly one sign-in address for the Web Portal. The workspace that opens after sign-in is
 * decided by the API from the account (its levels), never by the page.
 *
 * The animated picture follows the last workspace this browser signed in to (a cookie the signed-in shell writes), only
 * for its look; the words stay the same for everyone.
 */
export function AuthShell({ remembered, footer, children }: { remembered: string | null; footer: React.ReactNode; children: React.ReactNode }) {
  const scene = pickWelcomeScene(null, remembered);
  return <SignInFrame scene={scene} copy={UNIFIED_SIGN_IN_COPY} footer={footer} helpHref="/help-and-support">{children}</SignInFrame>;
}
