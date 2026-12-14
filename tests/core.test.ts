import { afterEach, describe, expect, it, vi } from 'vitest';
import { WeKnoraHttpClient } from '@weknoraq/api-client';
import {
  Conversation,
  KnowledgeService,
  createAppContext,
  extractKnowledgeBases,
} from '@weknoraq/core';
import { WebAdapter } from '@weknoraq/platform';

const encoder = new TextEncoder();

function sseResponse(chunks: readonly string[]): Response {
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[index] ?? ''));
      index += 1;
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('extractKnowledgeBases', () => {
  it('兼容 data / items 两种载荷', () => {
    expect(extractKnowledgeBases({ data: [{ id: 'kb1', name: '手册' }] })).toEqual([
      { id: 'kb1', name: '手册' },
    ]);
    expect(extractKnowledgeBases({ items: [{ id: 'kb2', name: 'FAQ', documentCount: 3 }] })).toEqual([
      { id: 'kb2', name: 'FAQ', documentCount: 3 },
    ]);
  });

  it('过滤非法条目', () => {
    expect(extractKnowledgeBases({ data: [{ name: '没有 id' }, null, { id: 'ok' }] })).toEqual([
      { id: 'ok', name: 'ok' },
    ]);
    expect(extractKnowledgeBases(null)).toEqual([]);
  });
});

describe('KnowledgeService', () => {
  it('列表请求带分页参数', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ data: [{ id: 'kb', name: 'KB' }] }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const service = new KnowledgeService({ client });
    const list = await service.list({ page: 2, pageSize: 10 });
    expect(list).toHaveLength(1);
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain('/api/v1/knowledge-bases');
    expect(url).toContain('page=2');
    expect(url).toContain('page_size=10');
  });

  it('URL 导入走文档接口', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc_1' }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const service = new KnowledgeService({ client });
    expect(await service.importUrl('kb1', 'https://example.com/a')).toEqual({
      ok: true,
      documentId: 'doc_1',
    });
  });
});

describe('createAppContext', () => {
  it('注册表与客户端按实例组装', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as unknown as Storage;

    const platform = new WebAdapter({ storage });
    const context = await createAppContext(platform);
    const instance = await context.registry.add({
      serverUrl: 'https://a.example.com',
      authType: 'api-key',
      apiKey: 'sk',
    });
    const client = context.clientFor(instance, 'sk');
    expect(client.baseUrl).toBe('https://a.example.com');
  });
});

describe('Conversation', () => {
  it('流式增量写入同一条 assistant 消息', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          'data: {"content":"你好"}\n\n',
          'data: {"content":"，世界"}\n\n',
          'event: done\ndata: \n\n',
        ]),
      ),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const updates: number[] = [];

    const answer = await conversation.send({
      query: '你好吗',
      knowledgeBaseIds: ['kb1'],
      onUpdate: (messages) => updates.push(messages.length),
    });

    expect(answer.role).toBe('assistant');
    expect(answer.content).toBe('你好，世界');
    expect(answer.status).toBe('done');
    expect(conversation.history).toHaveLength(2);
    expect(updates.length).toBeGreaterThan(0);
  });

  it('收集引用并去重', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          'data: {"references":[{"id":"c1","title":"手册"}]}\n\n',
          'data: {"references":[{"id":"c1","title":"手册"}]}\n\n',
          'data: {"references":[{"id":"c2","title":"FAQ"}]}\n\n',
        ]),
      ),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: '出处' });
    expect(answer.references.map((item) => item.id)).toEqual(['c1', 'c2']);
  });

  it('服务端返回错误事件时消息标记 error 并可重试', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse(['event: error\ndata: 配额已用尽\n\n'])),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: '再来一次' });

    expect(answer.status).toBe('error');
    expect(answer.error).toBe('配额已用尽');
    expect(conversation.lastRetryableQuery()).toBe('再来一次');
  });

  it('流失败且达到重试上限后标记 error（不吞异常）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: 'hi' });

    expect(answer.status).toBe('error');
    expect(conversation.state).toBe('failed');
  });

  it('非流式模式一次性取回答案', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ content: '完整回答' })));

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: 'hi', stream: false });

    expect(answer.content).toBe('完整回答');
    expect(answer.status).toBe('done');
  });

  it('reset 清空会话状态', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse(['data: {"content":"x"}\n\n'])));
    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    await conversation.send({ query: 'q' });
    conversation.reset();
    expect(conversation.history).toHaveLength(0);
    expect(conversation.lastRetryableQuery()).toBeNull();
  });
});

function makeIdFactory(): () => string {
  let seq = 0;
  return () => `id_${++seq}`;
}
