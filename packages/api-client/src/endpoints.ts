/**
 * WeKnora 服务端接口路径。
 *
 * **已与真实上游核对**：2026-12-15 用 Tencent/WeKnora v0.9.1 的 Lite 版
 * （SQLite + 内存队列，本机 8080）逐个探测，返回码见 docs/upstream-probe.md。
 *
 * 几处容易踩错的差异（都已在本文件修正）：
 * - 健康检查在根路径 `/health`，不在 `/api/v1` 下；
 * - 对话不是 `/api/v1/chat/stream`，而是**先建会话**再 `POST /api/v1/knowledge-chat/{session_id}`；
 * - 知识库里的文档走 `/knowledge-bases/{id}/knowledge/*`（上传 `/file`、导入 `/url`）；
 * - Wiki 的前缀是单数 `knowledgebase`（`/knowledgebase/{id}/wiki/pages`）；
 * - 检索是 `POST /api/v1/knowledge-search`。
 */

export const ENDPOINTS = {
  /** 根路径健康检查（无鉴权）。 */
  health: '/health',

  tenants: '/api/v1/tenants',
  login: '/api/v1/auth/login',
  currentUser: '/api/v1/auth/me',

  knowledgeBases: '/api/v1/knowledge-bases',
  knowledgeBase: (id: string) => `/api/v1/knowledge-bases/${encodeURIComponent(id)}`,
  /** 某知识库下的文档列表。 */
  documents: (kbId: string) =>
    `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/knowledge`,
  /** multipart 上传文档。 */
  uploadDocument: (kbId: string) =>
    `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/file`,
  /** URL 导入。 */
  importUrl: (kbId: string) =>
    `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/url`,
  /** 手工录入（笔记）——无需 docreader，最适合做链路验证。 */
  manualKnowledge: (kbId: string) =>
    `/api/v1/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/manual`,
  /** 单条知识（文档）详情。 */
  knowledge: (id: string) => `/api/v1/knowledge/${encodeURIComponent(id)}`,
  /** 某文档下的分块。 */
  chunks: (knowledgeId: string) =>
    `/api/v1/chunks/${encodeURIComponent(knowledgeId)}`,

  sessions: '/api/v1/sessions',
  session: (id: string) => `/api/v1/sessions/${encodeURIComponent(id)}`,
  /** 知识库问答（SSE），必须先有 session_id。 */
  knowledgeChat: (sessionId: string) =>
    `/api/v1/knowledge-chat/${encodeURIComponent(sessionId)}`,
  /** 智能体问答（SSE）。 */
  agentChat: (sessionId: string) =>
    `/api/v1/agent-chat/${encodeURIComponent(sessionId)}`,

  agents: '/api/v1/agents',
  agent: (id: string) => `/api/v1/agents/${encodeURIComponent(id)}`,
  models: '/api/v1/models',
  /** 知识检索（POST）。 */
  search: '/api/v1/knowledge-search',
  /** Wiki 页面列表；注意前缀是单数 knowledgebase。 */
  wiki: (kbId: string) =>
    `/api/v1/knowledgebase/${encodeURIComponent(kbId)}/wiki/pages`,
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
