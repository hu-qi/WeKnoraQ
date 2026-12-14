/**
 * 统一 HTTP 客户端：地址解析、鉴权头、超时、错误归一化。
 *
 * 桌面端（Tauri/Wails）与移动端都走这里，不再各自拼接 BASE_URL。
 */

export interface HttpClientOptions {
  readonly baseUrl: string;
  /** 支持函数形态，便于凭据刷新后无需重建客户端。 */
  readonly credential?: string | null | (() => string | null | undefined);
  readonly tenantId?: string | null;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** 传入即按 raw 处理（用于文件下载、SSE）。 */
  readonly raw?: boolean;
}

export class HttpError extends Error {
  override readonly name = 'HttpError';
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly body: string,
  ) {
    super(message);
  }

  get isUnauthorized(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isRetryable(): boolean {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (!path) return base;
  if (/^https?:\/\//i.test(path)) return path;
  return `${base}/${path.replace(/^\/+/, '')}`;
}

export function buildQuery(
  query: RequestOptions['query'],
): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === '') continue;
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export class WeKnoraHttpClient {
  private readonly options: HttpClientOptions;

  constructor(options: HttpClientOptions) {
    this.options = options;
  }

  get baseUrl(): string {
    return this.options.baseUrl;
  }

  url(path: string, query?: RequestOptions['query']): string {
    return `${joinUrl(this.options.baseUrl, path)}${buildQuery(query)}`;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.send(path, options);
    if (options.raw) {
      return response as unknown as T;
    }
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  /** 供 SSE / 直连请求复用的鉴权头（不含 Content-Type）。 */
  authHeaders(): Record<string, string> {
    const headers: Record<string, string> = { ...this.options.headers };
    const credential = this.resolveCredential();
    if (credential) {
      headers.Authorization = `Bearer ${credential}`;
    }
    const tenantId = this.options.tenantId;
    if (tenantId) {
      headers['X-Tenant-ID'] = tenantId;
    }
    return headers;
  }

  /** 供 SSE / 文件下载使用的原始响应。 */
  async send(path: string, options: RequestOptions = {}): Promise<Response> {
    const fetchImpl = this.options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new Error('当前运行环境缺少 fetch 实现，请通过 fetchImpl 注入');
    }

    const url = this.url(path, options.query);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...this.authHeaders(),
      ...options.headers,
    };

    let body: BodyInit | undefined;
    if (options.body !== undefined && options.body !== null) {
      if (isBodyInit(options.body)) {
        body = options.body as BodyInit;
      } else {
        headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
        body = JSON.stringify(options.body);
      }
    }

    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs ?? 30_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await fetchImpl(url, {
        method: options.method ?? 'GET',
        headers,
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new HttpError(
          `请求失败 ${response.status} ${response.statusText}: ${url}`,
          response.status,
          url,
          detail,
        );
      }
      return response;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (isAbortError(error, controller.signal)) {
        throw new HttpError(`请求超时或被取消: ${url}`, 0, url, '');
      }
      throw error;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  private resolveCredential(): string | null {
    const source = this.options.credential;
    const value = typeof source === 'function' ? source() : source;
    return value ?? null;
  }
}

function isBodyInit(value: unknown): boolean {
  return (
    typeof value === 'string' ||
    (typeof FormData !== 'undefined' && value instanceof FormData) ||
    (typeof Blob !== 'undefined' && value instanceof Blob) ||
    (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams) ||
    (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer)
  );
}

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return error instanceof Error && error.name === 'AbortError';
}
