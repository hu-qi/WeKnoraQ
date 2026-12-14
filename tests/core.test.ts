import { afterEach, describe, expect, it, vi } from 'vitest';
import { WeKnoraHttpClient } from '@weknoraq/api-client';
import {
  Conversation,
  ConversationCache,
  FolderIngestService,
  KnowledgeService,
  createAppContext,
  extractKnowledgeBases,
  uploadPickedFiles,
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

describe('uploadPickedFiles', () => {
  function buildService(fetchMock: unknown): KnowledgeService {
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as typeof fetch,
    });
    return new KnowledgeService({ client });
  }

  function fakePlatform(options: {
    files: readonly { name: string; uri?: string; bytes?: Uint8Array }[];
    supportsRead: boolean;
    readBytes?: Uint8Array;
  }) {
    const readCalls: string[] = [];
    const platform = {
      kind: 'tauri' as const,
      supports: (capability: string) =>
        capability === 'file-read' ? options.supportsRead : false,
      getPlatform: () => 'test',
      getArch: () => 'test',
      getVersion: async () => '0',
      selectFiles: async () =>
        options.files.map((file) => ({
          name: file.name,
          size: file.bytes?.byteLength ?? 0,
          mimeType: 'application/pdf',
          ...(file.uri ? { uri: file.uri } : {}),
          ...(file.bytes ? { bytes: file.bytes } : {}),
        })),
      readFile: async (uri: string) => {
        readCalls.push(uri);
        return {
          name: uri.split('/').pop() ?? uri,
          size: options.readBytes?.byteLength ?? 0,
          mimeType: 'application/pdf',
          uri,
          bytes: options.readBytes ?? new Uint8Array(),
        };
      },
      saveFile: async () => null,
      openExternal: async () => {},
      secureGet: async () => null,
      secureSet: async () => {},
      secureDelete: async () => {},
      notify: async () => {},
      share: async () => false,
      setTheme: async () => {},
      windowState: async () => ({ isMaximized: false, isFullscreen: false }),
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      createInstanceStorage: () => ({ read: async () => null, write: async () => {} }),
      createSecretsVault: () => ({
        get: async () => null,
        set: async () => {},
        delete: async () => {},
      }),
    };
    return { platform: platform as unknown as Parameters<typeof uploadPickedFiles>[0]['platform'], readCalls };
  }

  it('浏览器已带字节时直接上传，不再调用 readFile', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc_1' }));
    const service = buildService(fetchMock);
    const { platform, readCalls } = fakePlatform({
      files: [{ name: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) }],
      supportsRead: false,
    });

    const outcome = await uploadPickedFiles({ platform, service, knowledgeBaseId: 'kb1' });
    expect(outcome.uploaded).toEqual(['a.pdf']);
    expect(outcome.skipped).toEqual([]);
    expect(readCalls).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('原生平台只给 URI 时先读字节再上传', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc_2' }));
    const service = buildService(fetchMock);
    const { platform, readCalls } = fakePlatform({
      files: [{ name: 'b.pdf', uri: '/tmp/b.pdf' }],
      supportsRead: true,
      readBytes: new Uint8Array([9, 9]),
    });

    const outcome = await uploadPickedFiles({ platform, service, knowledgeBaseId: 'kb1' });
    expect(readCalls).toEqual(['/tmp/b.pdf']);
    expect(outcome.uploaded).toEqual(['b.pdf']);
  });

  it('平台不支持读取时记为 skipped 而不是抛错', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc_3' }));
    const service = buildService(fetchMock);
    const { platform } = fakePlatform({
      files: [{ name: 'c.pdf', uri: '/tmp/c.pdf' }],
      supportsRead: false,
    });

    const outcome = await uploadPickedFiles({ platform, service, knowledgeBaseId: 'kb1' });
    expect(outcome.skipped).toEqual(['c.pdf']);
    expect(outcome.uploaded).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('单个文件失败不影响其余文件', async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call === 1) return new Response('bad', { status: 500 });
      return jsonResponse({ id: 'doc_ok' });
    });
    const service = buildService(fetchMock);
    const { platform } = fakePlatform({
      files: [
        { name: 'bad.pdf', bytes: new Uint8Array([1]) },
        { name: 'good.pdf', bytes: new Uint8Array([2]) },
      ],
      supportsRead: false,
    });

    const outcome = await uploadPickedFiles({ platform, service, knowledgeBaseId: 'kb1' });
    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0]?.name).toBe('bad.pdf');
    expect(outcome.uploaded).toEqual(['good.pdf']);
  });
});

describe('FolderIngestService', () => {
  interface Harness {
    service: KnowledgeService;
    platform: unknown;
    emit: (paths: readonly string[]) => void;
    uploads: string[];
    stopped: () => boolean;
  }

  function buildHarness(options: {
    readBytes?: Record<string, Uint8Array | null>;
    failUploadFor?: string;
  } = {}): Harness {
    const uploads: string[] = [];
    let emit: (paths: readonly string[]) => void = () => {};
    let stopped = false;

    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc' }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const service = new KnowledgeService({ client });

    // 记录上传了哪些文件名（拦截 uploadDocument 的成本比解析 FormData 低）。
    const originalUpload = service.uploadDocument.bind(service);
    service.uploadDocument = async (kbId, file) => {
      const name = 'blob' in file ? file.name : file.name;
      if (options.failUploadFor && name === options.failUploadFor) {
        throw new Error('上传被拒绝');
      }
      uploads.push(name);
      return originalUpload(kbId, file);
    };

    const platform = {
      kind: 'tauri' as const,
      supports: (capability: string) => capability === 'file-read',
      watchFolder: async (_id: string, _path: string, handler: (event: {
        kind: string;
        paths: readonly string[];
      }) => void) => {
        emit = (paths) => handler({ kind: 'Modify', paths });
        return async () => {
          stopped = true;
        };
      },
      readFile: async (uri: string) => {
        const name = uri.split('/').pop() ?? uri;
        const provided = options.readBytes?.[uri];
        const bytes = provided === undefined ? new Uint8Array([1, 2]) : provided;
        if (bytes === null) throw new Error('读取失败');
        return { name, size: bytes.byteLength, mimeType: 'text/markdown', uri, bytes };
      },
    };

    return {
      service,
      platform,
      emit: (paths) => emit(paths),
      uploads,
      stopped: () => stopped,
    };
  }

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

  it('只入库白名单扩展名，临时文件被跳过', async () => {
    const harness = buildHarness();
    const events: string[] = [];
    const ingest = new FolderIngestService({
      platform: harness.platform as never,
      service: harness.service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
      onEvent: (event) => events.push(`${event.type}:${event.path}`),
    });

    await ingest.start();
    harness.emit(['/tmp/vault/a.md', '/tmp/vault/b.tmp', '/tmp/vault/c.png']);
    await flush();

    expect(harness.uploads.sort()).toEqual(['a.md', 'c.png']);
    expect(events).toContain('skipped:/tmp/vault/b.tmp');
    expect(ingest.stats).toEqual({ uploaded: 2, skipped: 1, failed: 0 });
  });

  it('同一路径重复事件只入库一次', async () => {
    const harness = buildHarness();
    const ingest = new FolderIngestService({
      platform: harness.platform as never,
      service: harness.service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
    });

    await ingest.start();
    harness.emit(['/tmp/vault/a.md']);
    harness.emit(['/tmp/vault/a.md']);
    await flush();
    expect(harness.uploads).toEqual(['a.md']);
  });

  it('上传失败计入 failed，且后续事件会重试（不拉黑）', async () => {
    const harness = buildHarness({ failUploadFor: 'bad.md' });
    const ingest = new FolderIngestService({
      platform: harness.platform as never,
      service: harness.service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
    });

    await ingest.start();
    harness.emit(['/tmp/vault/bad.md']);
    await flush();
    expect(ingest.stats.failed).toBe(1);

    // 第二次事件应重新尝试（seen 已回滚）
    harness.emit(['/tmp/vault/bad.md']);
    await flush();
    expect(ingest.stats.failed).toBe(2);
  });

  it('读取失败记为 failed，空文件记为 skipped', async () => {
    const harness = buildHarness({
      readBytes: { '/tmp/vault/broken.md': null, '/tmp/vault/empty.md': new Uint8Array() },
    });
    const ingest = new FolderIngestService({
      platform: harness.platform as never,
      service: harness.service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
    });

    await ingest.start();
    harness.emit(['/tmp/vault/broken.md', '/tmp/vault/empty.md']);
    await flush();

    // 读取抛错属于失败（用户需要知道权限/文件问题）；空文件只是没内容，算跳过。
    expect(ingest.stats.failed).toBe(1);
    expect(ingest.stats.skipped).toBe(1);
    expect(harness.uploads).toEqual([]);
  });

  it('stop 会取消平台订阅', async () => {
    const harness = buildHarness();
    const ingest = new FolderIngestService({
      platform: harness.platform as never,
      service: harness.service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
    });

    await ingest.start();
    expect(ingest.isRunning).toBe(true);
    await ingest.stop();
    expect(ingest.isRunning).toBe(false);
    expect(harness.stopped()).toBe(true);
  });

  it('平台不支持监听时抛错而不是静默失败', async () => {
    const ingest = new FolderIngestService({
      platform: { supports: () => false } as never,
      service: buildHarness().service,
      knowledgeBaseId: 'kb1',
      watchPath: '/tmp/vault',
    });
    await expect(ingest.start()).rejects.toThrow(/不支持文件夹监听/);
  });
});

describe('ConversationCache', () => {
  function memoryStorage(initial: unknown = null) {
    let current: unknown = initial;
    return {
      read: async () => current,
      write: async (value: unknown) => {
        current = value;
      },
      peek: () => current,
    };
  }

  it('保存后可按原样读回快照', async () => {
    const storage = memoryStorage();
    const cache = new ConversationCache(storage);
    const snapshot = {
      version: 1 as const,
      sessionId: 's1',
      messages: [
        {
          id: 'm1',
          role: 'user' as const,
          content: '你好',
          references: [],
          status: 'done' as const,
          createdAt: 1,
        },
      ],
      savedAt: 2,
    };

    await cache.save(snapshot);
    const loaded = await cache.load();
    expect(loaded?.sessionId).toBe('s1');
    expect(loaded?.messages).toHaveLength(1);
    expect(storage.peek()).toEqual(snapshot);
  });

  it('版本不符或结构损坏时返回 null，不抛异常', async () => {
    const cache = new ConversationCache(memoryStorage({ version: 2, messages: [] }));
    expect(await cache.load()).toBeNull();

    const broken = new ConversationCache(memoryStorage('not-an-object'));
    expect(await broken.load()).toBeNull();
  });

  it('clear 后读回为空', async () => {
    const storage = memoryStorage();
    const cache = new ConversationCache(storage);
    await cache.save({ version: 1, sessionId: null, messages: [], savedAt: 1 });
    await cache.clear();
    expect(await cache.load()).toBeNull();
  });
});

describe('Conversation snapshot / restore', () => {
  it('未完成的流式消息在恢复后降级为 error', () => {
    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 10 });

    conversation.restore({
      version: 1,
      sessionId: 's1',
      savedAt: 10,
      messages: [
        { id: 'm1', role: 'user', content: '问题', references: [], status: 'done', createdAt: 1 },
        {
          id: 'm2',
          role: 'assistant',
          content: '半截回答',
          references: [],
          status: 'streaming',
          createdAt: 2,
        },
      ],
    });

    const history = conversation.history;
    expect(history).toHaveLength(2);
    expect(history[1]?.content).toBe('半截回答');
    expect(history[1]?.status).toBe('error');
    expect(conversation.lastRetryableQuery()).toBe('问题');
  });

  it('非法消息被过滤，恢复不污染当前状态', () => {
    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 10 });

    conversation.restore({
      version: 1,
      sessionId: null,
      savedAt: 1,
      messages: [
        { id: 'ok', role: 'user', content: 'a', references: [], status: 'done', createdAt: 1 },
        { id: 'bad-role', role: 'system', content: 'x', references: [], status: 'done' },
        { role: 'user', content: '缺 id' },
      ],
    });

    expect(conversation.history.map((message) => message.id)).toEqual(['ok']);
  });

  it('snapshot 与 restore 往返一致', () => {
    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const source = new Conversation({ client, idFactory: makeIdFactory(), now: () => 10 });
    source.restore({
      version: 1,
      sessionId: 's9',
      savedAt: 5,
      messages: [
        { id: 'm1', role: 'user', content: 'Q', references: [], status: 'done', createdAt: 1 },
      ],
    });

    const target = new Conversation({ client, idFactory: makeIdFactory(), now: () => 20 });
    target.restore(source.snapshot());
    expect(target.history).toEqual(source.history);
    expect(target.currentSessionId).toBe('s9');
  });
});

/**
 * 真实契约下流式问答是「先 POST /api/v1/sessions 建会话，再走 knowledge-chat 的 SSE」。
 * 因此测试里的 fetch 必须按 URL 分派：会话创建返回 JSON，对话返回 SSE。
 */
function chatFetch(chunks: readonly string[]) {
  return vi.fn(async (input: unknown) => {
    const url = typeof input === 'string' ? input : String((input as Request)?.url ?? input);
    if (url.includes('/api/v1/sessions')) {
      return jsonResponse({ data: { id: 'sess-test' } });
    }
    return sseResponse([...chunks]);
  });
}

describe('Conversation', () => {
  it('流式增量写入同一条 assistant 消息', async () => {
    vi.stubGlobal(
      'fetch',
      chatFetch([
        'data: {"content":"你好"}\n\n',
        'data: {"content":"，世界"}\n\n',
        'event: done\ndata: \n\n',
      ]),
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
      chatFetch([
        'data: {"references":[{"id":"c1","title":"手册"}]}\n\n',
        'data: {"references":[{"id":"c1","title":"手册"}]}\n\n',
        'data: {"references":[{"id":"c2","title":"FAQ"}]}\n\n',
      ]),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: '出处' });
    expect(answer.references.map((item) => item.id)).toEqual(['c1', 'c2']);
  });

  it('服务端返回错误事件时消息标记 error 并可重试', async () => {
    vi.stubGlobal('fetch', chatFetch(['event: error\ndata: 配额已用尽\n\n']));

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
      vi.fn(async (input: unknown) => {
        const url = typeof input === 'string' ? input : String((input as Request)?.url ?? input);
        if (url.includes('/api/v1/sessions')) {
          return jsonResponse({ data: { id: 'sess-test' } });
        }
        throw new Error('network down');
      }),
    );

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const answer = await conversation.send({ query: 'hi' });

    expect(answer.status).toBe('error');
    expect(conversation.state).toBe('failed');
  });

  it('非流式模式收完流再返回，过程中不回调 onUpdate', async () => {
    vi.stubGlobal('fetch', chatFetch(['data: {"content":"完整回答"}\n\n']));

    const client = new WeKnoraHttpClient({ baseUrl: 'https://a.example.com' });
    const conversation = new Conversation({ client, idFactory: makeIdFactory(), now: () => 1 });
    const updates: number[] = [];
    const answer = await conversation.send({
      query: 'hi',
      stream: false,
      onUpdate: (messages) => updates.push(messages.length),
    });

    expect(answer.content).toBe('完整回答');
    expect(answer.status).toBe('done');
    // 真实上游只有 SSE：stream=false 只是不把中间态推给 UI。
    expect(updates).toHaveLength(0);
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
