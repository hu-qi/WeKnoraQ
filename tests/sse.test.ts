import { describe, expect, it, vi } from 'vitest';
import {
  SseClient,
  backoffDelay,
  iterateSse,
  parseSseBuffer,
} from '@weknoraq/api-client';

const encoder = new TextEncoder();

function streamFrom(chunks: readonly string[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[index] ?? ''));
      index += 1;
    },
  });
}

describe('parseSseBuffer', () => {
  it('解析事件名与多行 data', () => {
    const { events, rest } = parseSseBuffer('event: delta\ndata: a\ndata: b\n\n');
    expect(rest).toBe('');
    expect(events).toEqual([{ event: 'delta', data: 'a\nb' }]);
  });

  it('不完整事件留在残余缓冲中', () => {
    const first = parseSseBuffer('event: delta\ndata: par');
    expect(first.events).toEqual([]);
    expect(first.rest).toBe('event: delta\ndata: par');

    const second = parseSseBuffer(`${first.rest}t\n\n`);
    expect(second.events).toEqual([{ event: 'delta', data: 'part' }]);
  });

  it('忽略注释行并支持 id / retry', () => {
    const { events } = parseSseBuffer(': keep-alive\nid: 7\nretry: 1500\ndata: x\n\n');
    expect(events[0]).toMatchObject({ data: 'x', id: '7', retry: 1500 });
  });

  it('兼容 CRLF 分隔', () => {
    const { events } = parseSseBuffer('data: one\r\n\r\ndata: two\r\n\r\n');
    expect(events.map((event) => event.data)).toEqual(['one', 'two']);
  });
});

describe('iterateSse', () => {
  it('跨 chunk 边界拼接事件', async () => {
    const response = new Response(streamFrom(['data: he', 'llo\n', '\ndata: world\n\n']), {
      headers: { 'content-type': 'text/event-stream' },
    });

    const received: string[] = [];
    for await (const event of iterateSse(response)) {
      received.push(event.data);
    }
    expect(received).toEqual(['hello', 'world']);
  });

  it('流结束时补发没有空行结尾的最后一条事件', async () => {
    const response = new Response(streamFrom(['data: tail']));
    const received: string[] = [];
    for await (const event of iterateSse(response)) received.push(event.data);
    expect(received).toEqual(['tail']);
  });
});

describe('backoffDelay', () => {
  it('指数增长且不超过上限', () => {
    const first = backoffDelay(1, 100, 1000);
    expect(first).toBeGreaterThanOrEqual(100);
    expect(first).toBeLessThanOrEqual(125);

    const fifth = backoffDelay(5, 100, 1000);
    expect(fifth).toBeLessThanOrEqual(1250);
  });
});

describe('SseClient', () => {
  it('断流后按次数重连并最终失败', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('connection reset');
    });
    const states: string[] = [];
    const client = new SseClient({
      url: 'https://example.com/stream',
      fetchImpl: fetchMock as unknown as typeof fetch,
      maxAttempts: 3,
      sleep: async () => {},
      onState: (state) => states.push(state),
    });

    const finalState = await client.connect();
    expect(finalState).toBe('failed');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(states).toEqual(['connecting', 'reconnecting', 'reconnecting', 'failed']);
  });

  it('正常收到事件后以 closed 结束', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(streamFrom(['data: hello\n\n']), { status: 200 });
    });
    const received: string[] = [];
    const client = new SseClient({
      url: 'https://example.com/stream',
      fetchImpl: fetchMock as unknown as typeof fetch,
      maxAttempts: 1,
      sleep: async () => {},
      onEvent: (event) => received.push(event.data),
    });

    expect(await client.connect()).toBe('closed');
    expect(received).toEqual(['hello']);
    expect(client.attempt).toBe(1);
  });
});
