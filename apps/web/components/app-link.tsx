import NextLink from 'next/link';
import type { ComponentProps } from 'react';

/**
 * Every link in the Web Portal (1 December 2026, "each section takes two times to load"). Next.js prefetches each
 * link that scrolls into view or is hovered. Every page here is dynamic and there is no loading.tsx (see
 * components/page-pending.tsx), so a prefetch rendered the whole signed-in shell (the person, notifications,
 * approvals, counts: twelve API calls) and the click then loaded the page again anyway. With dozens of menu links
 * on screen that was hundreds of wasted API calls per page, competing with the page the person actually opened.
 * Links here load their page when clicked, once. A link can still ask for prefetching with prefetch={true}.
 */
// 'key' is left out: React never passes it to a component, and two copies of @types/react in the workspace disagree on its type.
export default function Link(props: Omit<ComponentProps<typeof NextLink>, 'key'>) {
  return <NextLink prefetch={false} {...props} />;
}
