import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { load } from '@/lib/api';
import type { Admin } from '@/lib/types';
import { AuthFrame } from '../auth-frame';
import { ChangePasswordForm } from './change-password-form';

export const metadata: Metadata = { title: 'Change your password' };

export default async function ChangePasswordPage() {
  const me = await load<Admin>('/platform/auth/me');
  return (
    <AuthFrame>
      <ChangePasswordForm email={me.email} required={me.mustChangePassword} />
    </AuthFrame>
  );
}
