import type { Metadata } from 'next';
import { websitePlans } from '@/lib/site/plans';
import { SignupForm } from './signup-form';

export const metadata: Metadata = { title: 'Create your workspace' };

export const dynamic = 'force-dynamic';

export default async function SignupPage() {
  return <SignupForm trial={(await websitePlans())?.trial ?? null} />;
}
