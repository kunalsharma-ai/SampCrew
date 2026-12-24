'use client';
import { HelpCentreProvider, type HelpActions } from '@crew/ui';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  helpFeedbackAction, helpProgressAction, helpSuggestAction, helpUploadAction, inboxAssignAction, inboxConnectAction, inboxEscalateAction, inboxReplyAction, inboxStatusAction,
  myConnectAction, myReplyAction, myStatusAction, raiseQueryAction, rateQueryAction,
} from './actions';

const READER: HelpActions = { feedback: helpFeedbackAction, suggest: helpSuggestAction, progress: helpProgressAction, upload: helpUploadAction, raise: raiseQueryAction };
const MINE: HelpActions = { ...READER, reply: myReplyAction, status: myStatusAction, rate: rateQueryAction, connect: myConnectAction };
const INBOX: HelpActions = { upload: helpUploadAction, reply: inboxReplyAction, status: inboxStatusAction, assign: inboxAssignAction, escalate: inboxEscalateAction, connect: inboxConnectAction };

/** The shared help centre screens wired to the Web Portal: next/link, the router and this app's server actions. */
export function WebHelp({ mode = 'mine', children }: { mode?: 'mine' | 'inbox'; children: ReactNode }) {
  const router = useRouter();
  return (
    <HelpCentreProvider value={{ base: '/help', queriesBase: '/help/queries', inboxBase: '/help/inbox', Link, refresh: () => router.refresh(), push: (h) => router.push(h), actions: mode === 'inbox' ? INBOX : MINE }}>
      {children}
    </HelpCentreProvider>
  );
}
