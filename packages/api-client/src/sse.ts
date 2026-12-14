/**
 * SSE 流式通信：解析、增量渲染、断线重连。
 *
 * 移动端必须“实时流式渲染”（小程序是收完整响应再解析），因此这里实现的是
 * 真正的增量解析器 + 带退避的重连策略，而不是把响应体一次性读完再切分。
 */

export interface SseEvent {
  readonly event: string;
  readonly data: string;
  readonly id?: string;
  readonly retry?: number;
}

export interface SseParseResult {
  readonly events: readonly SseEvent[];
  readonly rest: string;
}

const EVENT_BOUNDARY = /\r?\n\r?\n/;

/** 增量解析：喂入一段文本，返回已完成的事件与未完成的残余缓冲。 */
export function parseSseBuffer(buffer: string): SseParseResult {
  const events: SseEvent[] = [];
  let working = buffer;

  for (;;) {
    const match = EVENT_BOUNDARY.exec(working);
    if (!match || match.index === undefined) break;
    const raw = working.slice(0, match.index);
    working = working.slice(match.index + match[0].length);
    const parsed = parseSseBlock(raw);
    if (parsed) events.push(parsed);
  }

  return { events, rest: working };
}

function parseSseBlock(raw: string): SseEvent | null {
  const dataLines: string[] = [];
  let event = 'message';
  let id: string | undefined;
  let retry: number | undefined;
  let hasField = false;

  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    hasField = true;

    switch (field) {
      case 'event':
        event = value || 'message';
        break;
      case 'data':
        dataLines.push(value);
        break;
      case 'id':
        id = value;
        break;
      case 'retry': {
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed)) retry = parsed;
        break;
      }
      default:
        break;
    }
  }

  if (!hasField) return null;
  return {
    event,
    data: dataLines.join('\n'),
    ...(id === undefined ? {} : { id }),
    ...(retry === undefined ? {} : { retry }),
  };
}

export async function* iterateSse(response: Response, signal?: AbortSignal): AsyncGenerator<SseEvent> {
  const body = response.body;
  if (!body) return;

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    for (;;) {
      if (signal?.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = parseSseBuffer(buffer);
      buffer = rest;
      for (const event of events) {
        yield event;
      }
    }

    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail) {
      const { events } = parseSseBuffer(`${tail}\n\n`);
      for (const event of events) yield event;
    }
  } finally {
    reader.releaseLock?.();
    await body.cancel?.().catch(() => undefined);
  }
}

export function backoffDelay(attempt: number, baseDelayMs = 500, maxDelayMs = 8_000): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  // 加入抖动，避免多端同时重连打满服务端。
  const jitter = Math.random() * exponential * 0.25;
  return Math.floor(exponential + jitter);
}

export type SseState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' | 'failed';

export interface SseClientOptions {
  readonly url: string;
  readonly method?: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly fetchImpl?: typeof fetch;
  readonly maxAttempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly signal?: AbortSignal;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly onEvent?: (event: SseEvent) => void;
  readonly onState?: (state: SseState) => void;
  readonly onError?: (error: unknown, attempt: number) => void;
}

/**
 * 单次连接 + 指数退避重连的 SSE 客户端。
 * `connect()` 在流结束或达到重试上限后返回，不会永久悬挂。
 */
export class SseClient {
  private readonly options: SseClientOptions;
  private controller: AbortController | null = null;
  private currentState: SseState = 'idle';
  private attempts = 0;

  constructor(options: SseClientOptions) {
    this.options = options;
  }

  get state(): SseState {
    return this.currentState;
  }

  get attempt(): number {
    return this.attempts;
  }

  async connect(): Promise<SseState> {
    const maxAttempts = this.options.maxAttempts ?? 3;
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const fetchImpl = this.options.fetchImpl ?? globalThis.fetch;

    while (this.attempts < maxAttempts) {
      this.attempts += 1;
      this.setState(this.attempts === 1 ? 'connecting' : 'reconnecting');
      this.controller = new AbortController();
      const abort = () => this.controller?.abort();
      this.options.signal?.addEventListener('abort', abort, { once: true });

      try {
        const response = await fetchImpl(this.options.url, {
          method: this.options.method ?? 'GET',
          headers: {
            Accept: 'text/event-stream',
            ...this.options.headers,
          },
          ...(this.options.body ? { body: this.options.body } : {}),
          signal: this.controller.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE 建连失败: ${response.status} ${response.statusText}`);
        }

        this.setState('open');
        for await (const event of iterateSse(response, this.controller.signal)) {
          this.options.onEvent?.(event);
        }
        this.setState('closed');
        return 'closed';
      } catch (error) {
        this.options.onError?.(error, this.attempts);
        if (this.options.signal?.aborted) {
          this.setState('closed');
          return 'closed';
        }
        if (this.attempts >= maxAttempts) {
          this.setState('failed');
          return 'failed';
        }
        await sleep(backoffDelay(this.attempts, this.options.baseDelayMs, this.options.maxDelayMs));
      } finally {
        this.options.signal?.removeEventListener('abort', abort);
      }
    }

    this.setState('failed');
    return 'failed';
  }

  abort(): void {
    this.controller?.abort();
    this.setState('closed');
  }

  private setState(state: SseState): void {
    this.currentState = state;
    this.options.onState?.(state);
  }
}
