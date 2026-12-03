import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { FinishSignIn } from './finish';

export const metadata: Metadata = { title: 'Finishing the sign-in' };

/**
 * Google or Microsoft sends the person back here with a code (or an error). The code is handed to the API, which
 * swaps it for a refresh token (kept encrypted); the wizard then carries on where it was.
 */
export default async function OAuthReturnPage({ searchParams }: { searchParams: Promise<{ code?: string; state?: string; error?: string; error_description?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <PageHeader title="Finishing the sign-in" />
      <FinishSignIn code={sp.code ?? null} state={sp.state ?? null} error={sp.error_description ?? sp.error ?? null} />
    </>
  );
}
