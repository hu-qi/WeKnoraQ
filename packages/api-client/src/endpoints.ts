/**
 * WeKnora 服务端接口路径集中定义。
 *
 * 说明：路径与字段来自对上游 WeKnora Server（internal/handler/router）的约定整理，
 * 但本仓库尚未与具体上游版本进行端到端联调，接入真实实例前请以
 * `docs/upstream-compat.md` 中的核对清单确认，避免把未验证路径当成事实。
 */

export const ENDPOINTS = {
  health: '/api/v1/health',
  tenants: '/api/v1/tenants',
  login: '/api/v1/auth/login',
  currentUser: '/api/v1/auth/me',
  knowledgeBases: '/api/v1/knowledge-bases',
  knowledgeBase: (id: string) => `/api/v1/knowledge-bases/${encodeURIComponent(id)}`,
  documents: (kbId: string) => `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/documents`,
  importUrl: (kbId: string) => `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/documents/url`,
  sessions: '/api/v1/sessions',
  session: (id: string) => `/api/v1/sessions/${encodeURIComponent(id)}`,
  chat: '/api/v1/chat',
  chatStream: '/api/v1/chat/stream',
  agents: '/api/v1/agents',
  agent: (id: string) => `/api/v1/agents/${encodeURIComponent(id)}`,
  models: '/api/v1/models',
  search: '/api/v1/search',
  wiki: (kbId: string) => `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/wiki`,
} as const;

export interface PageQuery {
  readonly page?: number;
  readonly page_size?: number;
}

export function pageQuery(query: PageQuery = {}): Record<string, number> {
  const result: Record<string, number> = {};
  if (query.page !== undefined) result.page = query.page;
  if (query.page_size !== undefined) result.page_size = query.page_size;
  return result;
}
