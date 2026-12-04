import { redirect } from 'next/navigation';

/** Weekly off moved to the Holiday calendar (issue #145, 4 December 2026): old links land on its Weekly off tab. */
export default function WeeklyOffPage() {
  redirect('/holidays?tab=weekly-off');
}
