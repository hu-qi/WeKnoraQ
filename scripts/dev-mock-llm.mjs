#!/usr/bin/env node
/**
 * 本地 OpenAI 兼容模拟服务：仅供「真实上游联调」时替代模型供应商。
 *
 * 支持：
 *   POST /v1/chat/completions   （stream / 非 stream）
 *   POST /v1/embeddings         （固定维度向量）
 *   GET  /v1/models
 *
 * 目的不是模拟模型质量，而是让上游 WeKnora 能在无外部 API Key 的环境里
 * 跑通「建知识库 → 上传 → 检索 → 对话」整条链路，从而核对客户端契约。
 *
 * 用法：node scripts/dev-mock-llm.mjs [port]
 */

import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 19001);
const DIMENSION = 768;

function embeddingFor(text) {
  // 稳定、可复现的伪向量：同一文本总得到同一向量，便于检索断言。
  const vec = new Array(DIMENSION).fill(0);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    vec[index % DIMENSION] += ((code % 17) - 8) / 8;
  }
  const norm = Math.sqrt(vec.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vec.map((value) => value / norm);
}

const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const body = chunks.length ? safeJson(Buffer.concat(chunks).toString('utf8')) : {};

    if (req.method === 'GET' && url.pathname.endsWith('/models')) {
      return json(res, 200, {
        object: 'list',
        data: [
          { id: 'mock-chat', object: 'model', owned_by: 'weknoraq' },
          { id: 'mock-embedding', object: 'model', owned_by: 'weknoraq' },
        ],
      });
    }

    if (req.method === 'POST' && url.pathname.endsWith('/embeddings')) {
      const input = body.input;
      const texts = Array.isArray(input) ? input : [input ?? ''];
      return json(res, 200, {
        object: 'list',
        model: body.model ?? 'mock-embedding',
        data: texts.map((text, index) => ({
          object: 'embedding',
          index,
          embedding: embeddingFor(String(text)),
        })),
        usage: { prompt_tokens: 8, total_tokens: 8 },
      });
    }

    if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      const answer = '这是本地模拟模型基于知识库给出的回答。';
      if (body.stream) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        const pieces = ['这是本地模拟模型', '基于知识库', '给出的回答。'];
        for (const piece of pieces) {
          res.write(
            `data: ${JSON.stringify({
              id: 'chatcmpl-mock',
              object: 'chat.completion.chunk',
              choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
            })}\n\n`,
          );
        }
        res.write(
          `data: ${JSON.stringify({
            id: 'chatcmpl-mock',
            object: 'chat.completion.chunk',
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        return res.end();
      }

      return json(res, 200, {
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        model: body.model ?? 'mock-chat',
        choices: [
          { index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' },
        ],
        usage: { prompt_tokens: 16, completion_tokens: 12, total_tokens: 28 },
      });
    }

    return json(res, 404, { error: { message: `unknown path ${url.pathname}` } });
  });
});

function json(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

server.listen(port, '127.0.0.1', () => {
  console.log(`[mock-llm] listening on http://127.0.0.1:${port}/v1 (chat + embeddings, dim=${DIMENSION})`);
});
