import { redirect } from 'next/navigation';

/** The authenticator is retired (Kunal, 30 November 2026): this old address goes straight to the Console. */
export default function EnrolPage() {
  redirect('/');
}
