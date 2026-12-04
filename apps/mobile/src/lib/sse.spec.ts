import { describe, expect, it } from 'vitest';
import { parseSse } from './sse';

describe('parseSse', () => {
  it('reads whole events, skips pings and keeps a half-received one', () => {
    const a = parseSse('event: ready\ndata: {"at":1}\n\n: ping\n\nevent: access.changed\ndata: {"version"');
    expect(a.events).toEqual([{ type: 'ready', data: '{"at":1}' }]);
    const b = parseSse(`${a.rest}:3}\n\n`);
    expect(b.events).toEqual([{ type: 'access.changed', data: '{"version":3}' }]);
    expect(b.rest).toBe('');
  });

  it('accepts CRLF line ends, ids and multi-line data', () => {
    expect(parseSse('id: 7\r\nevent: notification\r\ndata: a\r\ndata: b\r\n\r\n').events).toEqual([{ type: 'notification', data: 'a\nb', id: '7' }]);
  });
});

describe('live events', () => {
  it('delivers events to listeners and backs off reconnects up to 30 seconds', async () => {
    const { emitLive, onLive, reconnectDelay } = await import('./live-events');
    const got: unknown[] = [];
    const stop = onLive('access.changed', (d) => got.push(d));
    emitLive('access.changed', { version: 4 });
    stop();
    emitLive('access.changed', { version: 5 });
    expect(got).toEqual([{ version: 4 }]);
    expect([0, 1, 2, 3, 10].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 30000]);
  });
});
