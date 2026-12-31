import type { ReactNode } from 'react';
import { isPhoneChannel, PUNCH_CHANNEL_LABEL, PUNCH_CHANNEL_SHORT, type PunchChannel } from '@crew/contracts';
import { Fingerprint, Laptop, PenLine, QrCode, Smartphone, Upload } from 'lucide-react';

const ICON: Record<PunchChannel, typeof Smartphone> = {
  phone_app: Smartphone,
  phone_browser: Smartphone,
  computer: Laptop,
  biometric: Fingerprint,
  qr: QrCode,
  correction: PenLine,
  import: Upload,
};

const TONE: Record<PunchChannel, string> = {
  phone_app: 'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-500/15 dark:text-violet-200 dark:ring-violet-400/40',
  phone_browser: 'bg-fuchsia-100 text-fuchsia-800 ring-fuchsia-300 dark:bg-fuchsia-500/15 dark:text-fuchsia-200 dark:ring-fuchsia-400/40',
  computer: 'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-500/15 dark:text-sky-200 dark:ring-sky-400/40',
  biometric: 'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-200 dark:ring-emerald-400/40',
  qr: 'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-400/40',
  correction: 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-500/15 dark:text-slate-200 dark:ring-slate-400/40',
  import: 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-500/15 dark:text-slate-200 dark:ring-slate-400/40',
};

/**
 * How a punch was made, as a small coloured badge with an icon: Mobile (phone app), Mobile web, Laptop, Biometric...
 * (Kunal, 4 December 2026: whoever manages attendance sees at a glance who punched from a phone and who from a laptop).
 * `iconOnly` keeps tight places (a register cell, a time in a table) to the icon, with the words in its title.
 */
export function ChannelBadge({ channel, iconOnly, prefix, className = '' }: { channel: PunchChannel | null | undefined; iconOnly?: boolean; prefix?: string; className?: string }) {
  if (!channel) return null;
  const Icon = ICON[channel];
  const label = `${prefix ? `${prefix}: ` : ''}${PUNCH_CHANNEL_LABEL[channel]}`;
  return (
    <span
      data-testid={`channel-${channel}`}
      data-channel={channel}
      title={label}
      aria-label={label}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 align-middle text-[11px] font-semibold ring-1 ring-inset ${TONE[channel]} ${className}`}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      {iconOnly ? <span className="sr-only">{label}</span> : PUNCH_CHANNEL_SHORT[channel]}
    </span>
  );
}

/** A time with the badge of how it was punched next to it ("09:31 [Mobile]"). */
export function PunchTime({ time, channel }: { time: ReactNode; channel: PunchChannel | null | undefined }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="tabular">{time}</span>
      <ChannelBadge channel={channel} />
    </span>
  );
}

/** One line for a day's channels when check-in and check-out are shown together. */
export function DayChannelBadges({ inChannel, outChannel }: { inChannel?: PunchChannel | null; outChannel?: PunchChannel | null }) {
  if (!inChannel && !outChannel) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <ChannelBadge channel={inChannel} prefix="Check-in" />
      {outChannel && outChannel !== inChannel ? <ChannelBadge channel={outChannel} prefix="Check-out" /> : null}
    </span>
  );
}

export { isPhoneChannel };
