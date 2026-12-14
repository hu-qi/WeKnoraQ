import { describe, expect, it, vi } from 'vitest';
import { HttpError, WeKnoraHttpClient, buildQuery, joinUrl } from '@weknoraq/api-client';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('joinUrl / buildQuery', () => {
  it('拼接地址时消除重复斜杠', () => {
    expect(joinUrl('https://a.example.com/', '/api/v1/health')).toBe(
      'https://a.example.com/api/v1/health',
    );
    expect(joinUrl('https://a.example.com/weknora', 'api/v1')).toBe(
      'https://a.example.com/weknora/api/v1',
    );
    expect(joinUrl('https://a.example.com', 'https://other.example.com/x')).toBe(
      'https://other.example.com/x',
    );
  });

  it('查询串跳过空值', () => {
    expect(buildQuery({ page: 1, page_size: 20, q: null, empty: '' })).toBe('?page=1&page_size=20');
    expect(buildQuery({})).toBe('');
  });
});

describe('WeKnoraHttpClient', () => {
  it('注入 Bearer 凭据与租户头', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      credential: 'sk-test',
      tenantId: 'tenant-1',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await client.request('/api/v1/health');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test');
    expect(headers['X-Tenant-ID']).toBe('tenant-1');
  });

  it('凭据函数形态支持运行时刷新', async () => {
    let token = 'first';
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      credential: () => token,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await client.request('/api/v1/health');
    token = 'second';
    await client.request('/api/v1/health');

    const firstCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const secondCall = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((firstCall[1].headers as Record<string, string>).Authorization).toBe('Bearer first');
    expect((secondCall[1].headers as Record<string, string>).Authorization).toBe('Bearer second');
  });

  it('POST JSON 自动设置 Content-Type', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'doc_1' }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await client.request<{ id: string }>('/api/v1/chat', {
      method: 'POST',
      body: { query: 'hi' },
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"query":"hi"}');
    expect(result.id).toBe('doc_1');
  });

  it('4xx/5xx 归一化为 HttpError', async () => {
    const fetchMock = vi.fn(async () => new Response('boom', { status: 503 }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(client.request('/api/v1/health')).rejects.toBeInstanceOf(HttpError);
    try {
      await client.request('/api/v1/health');
    } catch (error) {
      const httpError = error as HttpError;
      expect(httpError.status).toBe(503);
      expect(httpError.isRetryable).toBe(true);
      expect(httpError.isUnauthorized).toBe(false);
      expect(httpError.body).toBe('boom');
    }
  });

  it('401 标记为鉴权失败且不可重试', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 401 }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    try {
      await client.request('/api/v1/sessions');
    } catch (error) {
      expect((error as HttpError).isUnauthorized).toBe(true);
      expect((error as HttpError).isRetryable).toBe(false);
    }
  });

  it('raw 模式返回原始 Response 供 SSE 使用', async () => {
    const fetchMock = vi.fn(async () => new Response('stream', { status: 200 }));
    const client = new WeKnoraHttpClient({
      baseUrl: 'https://a.example.com',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const response = await client.request<Response>('/api/v1/chat/stream', { raw: true });
    expect(response).toBeInstanceOf(Response);
  });
});
