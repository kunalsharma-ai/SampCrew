import { afterEach, describe, expect, it, vi } from 'vitest';
import { emitLive, followLive, SYNC_DELAY_MS, SYNC_GAP_MS, wantsReload } from './live-events';

/** Issue #157: phone screens load again when something changed on the Web Portal (or HR changed it). */
describe('two-way sync with the Web Portal', () => {
  afterEach(() => vi.useRealTimers());

  it('reloads for changes made elsewhere, never for the phone’s own change', () => {
    expect(wantsReload('sync.changed', { area: 'attendance', self: false })).toBe(true);
    expect(wantsReload('sync.changed', { area: 'attendance', self: true })).toBe(false);
    expect(wantsReload('attendance.changed', { employeeId: 'e1' })).toBe(true);
    expect(wantsReload('notification', { self: true })).toBe(false);
    expect(wantsReload('resync', {})).toBe(true);
    expect(wantsReload('chat.message', {})).toBe(false);
  });

  it('reloads once after a burst of events, then at most every few seconds', () => {
    vi.useFakeTimers();
    let now = 0;
    const reload = vi.fn();
    const stop = followLive(reload, () => now);
    // A break started on the Web Portal: the stream says so, and the screen reloads shortly after.
    emitLive('sync.changed', { area: 'attendance', self: false });
    emitLive('attendance.changed', {});
    vi.advanceTimersByTime(SYNC_DELAY_MS);
    now += SYNC_DELAY_MS;
    expect(reload).toHaveBeenCalledTimes(1);
    // The phone's own punch does not reload the screen it was made on.
    emitLive('sync.changed', { area: 'attendance', self: true });
    vi.advanceTimersByTime(SYNC_GAP_MS);
    expect(reload).toHaveBeenCalledTimes(1);
    // Fifty colleagues checking in: one more reload, not fifty.
    for (let i = 0; i < 50; i++) emitLive('attendance.changed', { employeeId: `e${i}` });
    vi.advanceTimersByTime(SYNC_GAP_MS);
    expect(reload).toHaveBeenCalledTimes(2);
    stop();
    emitLive('sync.changed', { area: 'leave' });
    vi.advanceTimersByTime(SYNC_GAP_MS);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
