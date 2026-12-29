'use client';
import { cn } from '@crew/ui';
import { MessagesSquare } from 'lucide-react';
import { openSamConnect } from './sam-connect';

/**
 * "Chat" on a person (master prompt v2, 6.5): opens the SampConnect panel wide, on my direct chat with them. Shown only
 * when SampConnect is on for me (the shell marks the page with .sc-room) and the person has a SampCrew login.
 */
export function SamConnectChatButton({ membershipId, name, className }: { membershipId: string | null | undefined; name: string; className?: string }) {
  if (!membershipId) return null;
  return (
    <button
      type="button"
      onClick={() => openSamConnect({ withMembershipId: membershipId, wide: true })}
      className={cn('sc-chat-btn inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline', className)}
      aria-label={`Chat with ${name} in SampConnect`}
      data-testid="sam-connect-chat-person"
    >
      <MessagesSquare className="size-4" aria-hidden />
      Chat
    </button>
  );
}
