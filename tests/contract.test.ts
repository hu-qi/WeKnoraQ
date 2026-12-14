import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ENDPOINTS,
  HttpError,
  InstanceRegistry,
  WeKnoraHttpClient,
  createMemoryStorage,
  createMemoryVault,
} from '@weknoraq/api-client';
import { Conversation, KnowledgeService } from '@weknoraq/core';
import { startMockUpstream, type MockUpstream } from './support/mock-upstream';

/**
 * 客户端 ↔ 上游契约联调。
 *
 * 与单测的差别：这里用真实 `fetch` 打到真实 HTTP 服务（本地起的最小上游），
 * 因而同时覆盖地址拼接、鉴权头、查询串、multipart 编码、SSE 逐块解析。
 * mock 掉 fetch 的单测永远发现不了「路径拼错」或「multipart 名写错」。
 */
describe('客户端 ↔ 上游契约', () => {
  let upstream: MockUpstream;

  beforeAll(async () => {
    upstream = await startMockUpstream({ apiKey: 'sk-contract' });
  });

  afterAll(async () => {
    await upstream.close();
  });

  function client(apiKey: string | null = 'sk-contract'): WeKnoraHttpClient {
    return new WeKnoraHttpClient({ baseUrl: upstream.baseUrl, credential: apiKey });
  }

  it('实例注册后可直接访问健康检查（无需凭据）', async () => {
    const registry = new InstanceRegistry({
      storage: createMemoryStorage(),
      vault: createMemoryVault(),
      idFactory: () => 'inst_contract',
    });
    await registry.load();
    const instance = await registry.add({
      serverUrl: upstream.baseUrl,
      authType: 'api-key',
      apiKey: 'sk-contract',
    });

    expect(instance.serverUrl).toBe(upstream.baseUrl);
    const payload = await client(null).request<{ status: string }>(ENDPOINTS.health);
    expect(payload.status).toBe('ok');
  });

  it('知识库列表按分页参数请求，并能解析 data 载荷', async () => {
    const service = new KnowledgeService({ client: client() });
    const list = await service.list({ page: 1, pageSize: 50 });

    expect(list.map((item) => item.id)).toEqual(['kb-1', 'kb-2']);
    expect(list[0]).toMatchObject({ name: '产品手册', documentCount: 3 });

    const last = upstream.requests.at(-1);
    expect(last?.method).toBe('GET');
    expect(last?.path).toBe('/api/v1/knowledge-bases');
    expect(last?.authorized).toBe(true);
  });

  it('URL 导入把 url 送到正确路径并带上鉴权', async () => {
    const service = new KnowledgeService({ client: client() });
    const result = await service.importUrl('kb-1', 'https://example.com/a');

    expect(result).toEqual({ ok: true, documentId: 'doc-url-1' });
    expect(
      upstream.requests.some((item) => item.path === '/api/v1/knowledge-bases/kb-1/knowledge/url'),
    ).toBe(true);
  });

  it('multipart 上传真实到达服务端（字节非空、文件名正确）', async () => {
    const service = new KnowledgeService({ client: client() });
    const bytes = new TextEncoder().encode('# 标题\n\n正文内容');
    const result = await service.uploadDocument('kb-2', {
      name: 'note.md',
      bytes,
      mimeType: 'text/markdown',
    });

    expect(result.ok).toBe(true);
    const upload = upstream.uploads.at(-1);
    expect(upload?.kbId).toBe('kb-2');
    expect(upload?.filename).toBe('note.md');
    // multipart 包装后长度必然大于原始字节
    expect(upload?.bytes).toBeGreaterThan(bytes.byteLength);
  });

  it('流式对话：增量渲染 + 引用收集 + done 收尾', async () => {
    const conversation = new Conversation({ client: client(), idFactory: idFactory() });
    const seen: string[] = [];
    const answer = await conversation.send({
      query: '产品支持哪些平台？',
      knowledgeBaseIds: ['kb-1'],
      onUpdate: (messages) => {
        const last = messages.at(-1);
        if (last?.content) seen.push(last.content);
      },
    });

    // 断言携带 error 字段：流失败时能直接从测试输出看到根因
    expect({ status: answer.status, error: answer.error, content: answer.content }).toEqual({
      status: 'done',
      error: undefined,
      content: '这是基于知识库的回答。',
    });
    expect(answer.references).toEqual([
      { id: 'chunk-1', title: '产品手册.pdf', score: 0.91 },
    ]);
    // 至少有一个中间态，证明是增量而非一次性赋值
    expect(seen.length).toBeGreaterThan(1);
  });

  it('缺少凭据时 401 归一化为 HttpError（不可重试）', async () => {
    const service = new KnowledgeService({ client: client(null) });
    await expect(service.list()).rejects.toBeInstanceOf(HttpError);
    try {
      await service.list();
    } catch (error) {
      expect((error as HttpError).status).toBe(401);
      expect((error as HttpError).isUnauthorized).toBe(true);
      expect((error as HttpError).isRetryable).toBe(false);
    }
  });

  it('错误凭据同样被拒绝，避免「静默空列表」', async () => {
    const service = new KnowledgeService({ client: client('sk-wrong') });
    await expect(service.list()).rejects.toMatchObject({ status: 401 });
  });
});

function idFactory(): () => string {
  let seq = 0;
  return () => `msg_${++seq}`;
}
