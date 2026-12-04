import { describe, expect, it } from 'vitest';
import { dayChannels, dayChannelsText, deviceKindFromUserAgent, isPhoneChannel, punchChannelOf } from './punch-channel';

describe('punch channel', () => {
  it('tells phones, tablets and computers apart from the user agent', () => {
    expect(deviceKindFromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe('phone');
    expect(deviceKindFromUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('phone');
    expect(deviceKindFromUserAgent('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('tablet');
    expect(deviceKindFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('computer');
    expect(deviceKindFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15')).toBe('computer');
    expect(deviceKindFromUserAgent(null)).toBe('computer');
  });

  it('maps sources to channels; old web punches count as a laptop', () => {
    expect(punchChannelOf('mobile')).toBe('phone_app');
    expect(punchChannelOf('web')).toBe('computer');
    expect(punchChannelOf('web', 'phone')).toBe('phone_browser');
    expect(punchChannelOf('device')).toBe('biometric');
    expect(punchChannelOf('correction')).toBe('correction');
    expect(punchChannelOf('nope')).toBeNull();
    expect(isPhoneChannel('phone_app')).toBe(true);
    expect(isPhoneChannel('computer')).toBe(false);
  });

  it('finds the check-in and check-out channel of a day', () => {
    const d = dayChannels(
      [
        { at: '2026-12-04T13:00:00.000Z', source: 'web', direction: 'out' },
        { at: '2026-12-04T03:30:00.000Z', source: 'mobile', direction: 'in' },
        { at: '2026-12-04T08:00:00.000Z', source: 'mobile', direction: 'out' },
      ],
      '2026-12-04T03:30:00.000Z',
      '2026-12-04T13:00:00.000Z',
    );
    expect(d).toEqual({ inChannel: 'phone_app', outChannel: 'computer', channels: ['phone_app', 'computer'] });
    expect(dayChannelsText(d)).toBe('In: Phone app · Out: Laptop / web');
    // No exact match: the earliest in, the latest out.
    expect(dayChannels([{ at: '2026-12-04T03:31:00Z', source: 'device', direction: 'in' }], '2026-12-04T03:30:00Z', null)).toEqual({ inChannel: 'biometric', outChannel: null, channels: ['biometric'] });
    expect(dayChannels([], null, null).channels).toEqual([]);
  });
});

describe('push sound', () => {
  it('uses the SampCrew sound from app 0.8.0 and the old channels before', async () => {
    const { pushSoundFor } = await import('./punch-channel');
    expect(pushSoundFor('0.8.0', { silent: false, important: false })).toEqual({ channelId: 'crew_alerts', sound: 'notify.wav' });
    expect(pushSoundFor('1.0', { silent: false, important: true })).toEqual({ channelId: 'crew_important', sound: 'notify.wav' });
    expect(pushSoundFor('0.7.0', { silent: false, important: true })).toEqual({ channelId: 'important', sound: 'default' });
    expect(pushSoundFor(null, { silent: false, important: false })).toEqual({ channelId: 'default', sound: 'default' });
    expect(pushSoundFor('0.9.0', { silent: true, important: true })).toEqual({ channelId: 'silent', sound: null });
  });
});
