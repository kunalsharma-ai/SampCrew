/**
 * A small parser for server-sent events (text/event-stream), for the app's live updates. Fed chunks as they arrive;
 * returns the complete events and keeps an unfinished one for the next chunk. Comments (": ping") are skipped.
 */
export interface SseEvent {
  type: string;
  data: string;
  id?: string;
}

export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const text = buffer.replace(/\r\n?/g, '\n');
  const blocks = text.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let type = 'message';
    let id: string | undefined;
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i === -1 ? line : line.slice(0, i);
      const value = i === -1 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (field === 'event') type = value;
      else if (field === 'data') data.push(value);
      else if (field === 'id') id = value;
    }
    if (data.length || type !== 'message') events.push({ type, data: data.join('\n'), ...(id ? { id } : {}) });
  }
  return { events, rest };
}
