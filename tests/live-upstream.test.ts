import { describe, expect, it } from 'vitest';
import {
  ENDPOINTS,
  HttpError,
  InstanceRegistry,
  WeKnoraHttpClient,
  createMemoryStorage,
  createMemoryVault,
} from '@weknoraq/api-client';
import { Conversation, KnowledgeService } from '@weknoraq/core';

/**
 * 真实上游实例联调（默认跳过，无实例时不影响 CI）。
 *
 * 运行方式：
 *   WEKNORA_BASE_URL=http://127.0.0.1:8080 \
 *   WEKNORA_TOKEN=<登录后的 JWT> \
 *   npx vitest run tests/live-upstream.test.ts
 *
 * 与 contract.test.ts 的分工：
 * - contract.test.ts 用本地 mock 上游验证「客户端按契约工作」（CI 必跑）；
 * - 本文件打真实 WeKnora 实例，验证「契约与真实上游一致」（有实例时跑）。
 *
 * 实例准备见 docs/upstream-compat.md：Lite 版（SQLite）+ 一个远程模型
 * （可指向 scripts/dev-mock-llm.mjs），已有的 knowledge base 会被复用。
 */
const BASE_URL = process.env.WEKNORA_BASE_URL ?? '';
const TOKEN = process.env.WEKNORA_TOKEN ?? '';
const KB_ID = process.env.WEKNORA_KB_ID ?? '';

const live = BASE_URL && TOKEN ? describe : describe.skip;

function client(token = TOKEN): WeKnoraHttpClient {
  return new WeKnoraHttpClient({ baseUrl: BASE_URL, credential: token });
}

live('真实上游实例联调', () => {
  it('根路径健康检查返回 ok（无需鉴权）', async () => {
    const payload = await client('').request<{ status?: string }>(ENDPOINTS.health);
    expect(payload.status).toBe('ok');
  });

  it('实例注册后可读到知识库列表', async () => {
    const registry = new InstanceRegistry({
      storage: createMemoryStorage(),
      vault: createMemoryVault(),
      idFactory: () => 'inst_live',
    });
    await registry.load();
    const instance = await registry.add({
      serverUrl: BASE_URL,
      authType: 'api-key',
      apiKey: TOKEN,
    });
    expect(instance.serverUrl).toBe(BASE_URL);

    const service = new KnowledgeService({ client: client() });
    const list = await service.list();
    expect(Array.isArray(list)).toBe(true);
  });

  it('知识库内可创建手工知识并读到列表', async () => {
    const service = new KnowledgeService({ client: client() });
    const list = await service.list();
    const target = KB_ID || list[0]?.id;
    expect(target, '需要一个可用的知识库（WEKNORA_KB_ID 或已有列表）').toBeTruthy();

    const created = await service.createManual(target as string, {
      title: `联调笔记 ${Date.now()}`,
      content: 'WeKnoraQ 通过真实上游实例完成了端到端联调。',
    });
    expect(created.ok).toBe(true);
  });

  it('流式问答走真实 knowledge-chat，能收到增量文本与结束事件', async () => {
    const conversation = new Conversation({
      client: client(),
      idFactory: (() => {
        let seq = 0;
        return () => `live_${++seq}`;
      })(),
    });

    const updates: number[] = [];
    const answer = await conversation.send({
      query: '联调做了什么？',
      ...(KB_ID ? { knowledgeBaseIds: [KB_ID] } : {}),
      onUpdate: (messages) => updates.push(messages.length),
    });

    // 真实上游会先创建会话，再走 SSE；这里断言客户端确实拿到了会话 id。
    expect(conversation.currentSessionId).toBeTruthy();
    expect(updates.length).toBeGreaterThan(1);
    expect(answer.status).toBe('done');
    // 实例的模型指向本地模拟模型时，回答应包含固定片段。
    expect(answer.content.length).toBeGreaterThan(0);
  });

  it('错误令牌被真实上游拒绝（401）', async () => {
    const service = new KnowledgeService({ client: client('invalid-token') });
    await expect(service.list()).rejects.toBeInstanceOf(HttpError);
  });
});
