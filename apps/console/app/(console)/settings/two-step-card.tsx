'use client';
import { TwoStepSignIn } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { mfaDisableAction, mfaEnableAction, mfaSetupAction } from '../../auth-actions';

/** Console > Settings: the signed-in admin's own optional two-step sign-in. */
export function TwoStepCard({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  return <TwoStepSignIn enabled={enabled} setup={mfaSetupAction} enable={mfaEnableAction} disable={mfaDisableAction} onChanged={() => router.refresh()} where="the Console" />;
}
