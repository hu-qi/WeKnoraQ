/**
 * 最小 WeKnora 上游模拟服务（契约联调用）。
 *
 * 目的不是复刻上游实现，而是把 `endpoints.ts` 里约定的路径、
 * 鉴权头、分页参数、multipart 上传、SSE 事件序列固定下来，
 * 让客户端在 CI 里能对真实 HTTP/SSE 跑一次端到端，而不是只测 mock 过的 fetch。
 *
 * 真实实例的核对仍由 scripts/probe-endpoints.mjs 完成；
 * 两者互补：这里验「客户端按契约工作」，那里验「契约与上游一致」。
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface MockUpstreamOptions {
  readonly apiKey?: string;
  readonly knowledgeBases?: readonly { id: string; name: string; documentCount?: number }[];
  /** 流式回答的文本片段，按顺序推送。 */
  readonly answerChunks?: readonly string[];
  readonly references?: readonly { id: string; title: string; score?: number }[];
  readonly agents?: readonly { id: string; name: string; description?: string }[];
}

export interface MockUpstream {
  readonly baseUrl: string;
  readonly requests: { method: string; path: string; authorized: boolean }[];
  readonly uploads: { kbId: string; filename: string; bytes: number }[];
  close(): Promise<void>;
}

const encoder = new TextEncoder();

export async function startMockUpstream(options: MockUpstreamOptions = {}): Promise<MockUpstream> {
  const apiKey = options.apiKey ?? 'sk-test';
  const knowledgeBases =
    options.knowledgeBases ?? [
      { id: 'kb-1', name: '产品手册', documentCount: 3 },
      { id: 'kb-2', name: 'FAQ', documentCount: 1 },
    ];
  const answerChunks = options.answerChunks ?? ['这是', '基于知识库的', '回答。'];
  const references = options.references ?? [{ id: 'chunk-1', title: '产品手册.pdf', score: 0.91 }];
  const agents = options.agents ?? [{ id: 'agent-1', name: '知识助手', description: '检索增强问答' }];

  const requests: MockUpstream['requests'] = [];
  const uploads: MockUpstream['uploads'] = [];

  const server: Server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;
    const auth = req.headers.authorization ?? '';
    const authorized = auth === `Bearer ${apiKey}`;
    requests.push({ method: req.method ?? 'GET', path, authorized });

    if (path === '/api/v1/health') {
      return json(res, 200, { status: 'ok', version: 'mock' });
    }

    if (!authorized) {
      return json(res, 401, { error: 'unauthorized' });
    }

    if (req.method === 'GET' && path === '/api/v1/knowledge-bases') {
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('page_size') ?? '50');
      const start = (page - 1) * pageSize;
      return json(res, 200, { data: knowledgeBases.slice(start, start + pageSize), total: knowledgeBases.length });
    }

    const uploadMatch = /^\/api\/v1\/knowledge-bases\/([^/]+)\/documents$/.exec(path);
    if (req.method === 'POST' && uploadMatch) {
      const body = await readBody(req);
      // 只取 multipart 里的 filename 与总长度，够断言「确实带了文件」。
      const filename = /filename="([^"]+)"/.exec(body.toString('utf8'))?.[1] ?? 'unknown';
      uploads.push({ kbId: decodeURIComponent(uploadMatch[1] ?? ''), filename, bytes: body.length });
      return json(res, 200, { id: `doc-${uploads.length}` });
    }

    const importMatch = /^\/api\/v1\/knowledge-bases\/([^/]+)\/documents\/url$/.exec(path);
    if (req.method === 'POST' && importMatch) {
      const body = await readBody(req);
      const payload = safeJson(body.toString('utf8'));
      if (!payload || typeof payload.url !== 'string') {
        return json(res, 400, { error: 'url required' });
      }
      return json(res, 200, { id: 'doc-url-1' });
    }

    if (req.method === 'GET' && path === '/api/v1/agents') {
      return json(res, 200, { data: agents });
    }

    if (req.method === 'POST' && path === '/api/v1/chat/stream') {
      const body = await readBody(req);
      const payload = safeJson(body.toString('utf8')) as { query?: string } | null;
      if (!payload?.query) {
        return json(res, 400, { error: 'query required' });
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(encoder.encode(': connected\n\n'));

      for (const reference of references) {
        res.write(encoder.encode(`data: ${JSON.stringify({ references: [reference] })}\n\n`));
      }
      for (const chunk of answerChunks) {
        res.write(encoder.encode(`data: ${JSON.stringify({ content: chunk })}\n\n`));
      }
      res.write(encoder.encode('event: done\ndata: \n\n'));
      res.end();
      return;
    }

    return json(res, 404, { error: 'not found', path });
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    uploads,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
