/**
 * 对话流：把 SSE 事件翻译成业务增量（文本 / 引用 / 结束 / 错误）。
 *
 * 移动端与桌面端共用同一套解析逻辑，保证“实时流式渲染”和“引用溯源”行为一致。
 */

import { ENDPOINTS } from './endpoints';
import { WeKnoraHttpClient } from './http';
import { SseClient, type SseState } from './sse';

export interface ChatReference {
  readonly id: string;
  readonly title: string;
  readonly knowledgeBaseId?: string;
  readonly documentId?: string;
  readonly score?: number;
  readonly snippet?: string;
  readonly url?: string;
}

export interface ChatDelta {
  readonly type: 'text' | 'reference' | 'done' | 'error';
  readonly text?: string;
  readonly reference?: ChatReference;
  readonly message?: string;
}

export interface ChatRequest {
  readonly sessionId?: string;
  readonly knowledgeBaseIds?: readonly string[];
  readonly agentId?: string;
  readonly query: string;
  readonly stream?: boolean;
}

export interface ChatStreamOptions {
  readonly client: WeKnoraHttpClient;
  readonly request: ChatRequest;
  readonly signal?: AbortSignal;
  readonly maxAttempts?: number;
  readonly onDelta: (delta: ChatDelta) => void;
  readonly onState?: (state: SseState) => void;
  readonly onError?: (error: unknown, attempt: number) => void;
  /** 服务端会话 id：缺失时先创建，并通过此回调回传。 */
  readonly onSession?: (sessionId: string) => void;
  readonly fetchImpl?: typeof fetch;
}

const DONE_EVENTS = new Set(['done', 'complete', 'message_end', 'finish']);
const ERROR_EVENTS = new Set(['error', 'failed']);

/** 把单条 SSE 事件映射成业务增量；无法识别时返回 null。 */
export function toDelta(eventName: string, rawData: string): ChatDelta | null {
  const name = eventName.toLowerCase();
  if (DONE_EVENTS.has(name)) {
    return { type: 'done' };
  }
  if (ERROR_EVENTS.has(name)) {
    return { type: 'error', message: rawData || '服务端返回错误事件' };
  }

  if (rawData === '[DONE]') {
    return { type: 'done' };
  }

  const payload = tryParseJson(rawData);
  if (payload === null) {
    return rawData ? { type: 'text', text: rawData } : null;
  }
  if (typeof payload === 'string') {
    return payload ? { type: 'text', text: payload } : null;
  }
  if (!isRecord(payload)) return null;

  const reference = extractReference(payload);
  if (reference) {
    return { type: 'reference', reference };
  }

  const text =
    pickString(payload, ['content', 'delta', 'text', 'answer']) ??
    pickString(asRecord(payload.data), ['content', 'delta', 'text']);
  if (text) return { type: 'text', text };

  if (payload.done === true || payload.finished === true) {
    return { type: 'done' };
  }
  const errorMessage = pickString(payload, ['error', 'message']);
  if (errorMessage && payload.error) {
    return { type: 'error', message: errorMessage };
  }
  return null;
}

/** 创建会话；真实上游的流式问答必须先有 session_id。 */
export async function createSession(
  client: WeKnoraHttpClient,
  input: { title?: string; description?: string } = {},
): Promise<string> {
  const payload = await client.request<{ data?: { id?: string } }>(ENDPOINTS.sessions, {
    method: 'POST',
    body: {
      title: input.title ?? 'WeKnoraQ 会话',
      description: input.description ?? '',
    },
  });
  const id = payload?.data?.id;
  if (!id) {
    throw new Error('创建会话失败：服务端未返回 session id');
  }
  return id;
}

/**
 * 发起一次流式对话；返回最终状态（closed/failed）。
 *
 * 真实契约：`POST /api/v1/knowledge-chat/{session_id}`（SSE）。
 * 若调用方没给 sessionId，这里先建会话，并通过 `onSession` 回传，
 * 让上层把 id 记住（避免每次提问都新建会话）。
 */
export async function streamChat(options: ChatStreamOptions): Promise<SseState> {
  const { client, request } = options;

  let sessionId = request.sessionId;
  if (!sessionId) {
    sessionId = await createSession(client, { title: request.query.slice(0, 24) });
    options.onSession?.(sessionId);
  }

  const url = client.url(
    request.agentId ? ENDPOINTS.agentChat(sessionId) : ENDPOINTS.knowledgeChat(sessionId),
  );

  const sseClient = new SseClient({
    url,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // SSE 是独立的 fetch 调用，必须显式带上实例凭据与租户头。
      ...client.authHeaders(),
    },
    body: JSON.stringify({
      query: request.query,
      knowledge_base_ids: request.knowledgeBaseIds ?? [],
      knowledge_ids: [],
      agent_enabled: Boolean(request.agentId),
      agent_id: request.agentId ?? '',
    }),
    maxAttempts: options.maxAttempts ?? 3,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    onState: options.onState,
    onError: options.onError,
    onEvent: (event) => {
      const delta = toDelta(event.event, event.data);
      if (delta) options.onDelta(delta);
    },
  });

  return sseClient.connect();
}

function extractReference(payload: Record<string, unknown>): ChatReference | null {
  const candidate =
    asRecord(payload.reference) ??
    asRecord(payload.citation) ??
    asRecord(payload.source) ??
    firstRecord(payload.references) ??
    firstRecord(payload.citations);
  if (!candidate) return null;

  const id = pickString(candidate, ['id', 'chunk_id', 'document_id']);
  const title = pickString(candidate, ['title', 'name', 'document_title']);
  if (!id && !title) return null;

  const score = typeof candidate.score === 'number' ? candidate.score : undefined;
  return {
    id: id ?? title ?? 'unknown',
    title: title ?? id ?? '未命名引用',
    ...(pickString(candidate, ['knowledge_base_id', 'kb_id'])
      ? { knowledgeBaseId: pickString(candidate, ['knowledge_base_id', 'kb_id']) as string }
      : {}),
    ...(pickString(candidate, ['document_id'])
      ? { documentId: pickString(candidate, ['document_id']) as string }
      : {}),
    ...(score === undefined ? {} : { score }),
    ...(pickString(candidate, ['snippet', 'content', 'text'])
      ? { snippet: pickString(candidate, ['snippet', 'content', 'text']) as string }
      : {}),
    ...(pickString(candidate, ['url', 'href'])
      ? { url: pickString(candidate, ['url', 'href']) as string }
      : {}),
  };
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[') && !trimmed.startsWith('"')) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  return asRecord(value[0]);
}

function pickString(source: Record<string, unknown> | null, keys: readonly string[]): string | null {
  if (!source) return null;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return null;
}
