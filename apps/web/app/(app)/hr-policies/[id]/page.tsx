import type { MyPolicies, MyPolicyDetail } from '@crew/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { load } from '@/lib/api';
import { PolicyReader } from './policy-reader';

export const metadata: Metadata = { title: 'Policy' };

/** One policy as the signed-in person sees it: the clauses that apply to them, changes, history and concerns. */
export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [policy, mine] = await Promise.all([load<MyPolicyDetail>(`/hr-policies/${id}`), load<MyPolicies>('/hr-policies/mine')]);
  return <PolicyReader policy={policy} declaration={mine.declaration} canManage={mine.can.manage} />;
}
