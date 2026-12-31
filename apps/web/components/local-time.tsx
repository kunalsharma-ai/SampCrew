'use client';

import { formatInZone, useDeviceTimeZone, type TimePreset } from '@/lib/device-time';

/**
 * A date and time shown in the viewer's own device time zone. Usable from server pages: the first render uses
 * `fallbackTimeZone` (the workspace's zone, or UTC) so server and browser agree, then it switches to the device's
 * zone after hydration. Never call toLocaleString() on a date in a rendered component; use this instead.
 */
export function LocalTime({ value, preset = 'dateTime', fallbackTimeZone, className, testId }: {
  value: string;
  preset?: TimePreset;
  fallbackTimeZone?: string | null;
  className?: string;
  testId?: string;
}) {
  const tz = useDeviceTimeZone(fallbackTimeZone);
  return <time dateTime={value} className={className} data-testid={testId} data-time-zone={tz}>{formatInZone(value, tz, preset)}</time>;
}
