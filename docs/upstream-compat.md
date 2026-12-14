# 上游兼容与接口核对清单

本仓库**没有**与具体上游版本做端到端联调。`packages/api-client/src/endpoints.ts` 里的路径
是按 WeKnora Server 的路由约定整理的，接入真实实例前请逐条核对。

## 为什么需要核对

上游 `internal/` 的路由随版本变化，且租户/鉴权模型可能调整。把未验证路径当成事实，
会在真机上表现为 404/401 而不是编译错误 —— 这类问题只有联调能发现。

## 核对方法

```bash
# 1. 启动一个真实 WeKnora 实例（或连现有测试环境）
# 2. 带上凭据探测关键路径
TOKEN="<tenant api key>"
BASE="https://your-weknora.example.com"

curl -sS -o /dev/null -w '%{http_code} GET  /api/v1/health\n'        "$BASE/api/v1/health"
curl -sS -o /dev/null -w '%{http_code} GET  /api/v1/knowledge-bases\n' -H "Authorization: Bearer $TOKEN" "$BASE/api/v1/knowledge-bases"
curl -sS -o /dev/null -w '%{http_code} POST /api/v1/chat/stream\n' -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"query":"ping","stream":true}' "$BASE/api/v1/chat/stream"
```

返回 200/4xx（而非 404）说明路径存在；404 表示需要修正 `endpoints.ts`。

## 逐项核对表

| 常量 | 路径 | 用途 | 核对状态 |
| --- | --- | --- | --- |
| `health` | `GET /api/v1/health` | 连接校验 | ☐ 待核对 |
| `tenants` | `/api/v1/tenants` | 租户/多租户隔离 | ☐ 待核对 |
| `login` | `POST /api/v1/auth/login` | 账号密码登录 | ☐ 待核对 |
| `currentUser` | `GET /api/v1/auth/me` | 当前用户 | ☐ 待核对 |
| `knowledgeBases` | `GET /api/v1/knowledge-bases` | 知识库列表 | ☐ 待核对 |
| `documents(kbId)` | `POST /api/v1/knowledge-bases/{id}/documents` | 文件上传 | ☐ 待核对 |
| `importUrl(kbId)` | `POST …/{id}/documents/url` | URL 导入 | ☐ 待核对 |
| `sessions` | `/api/v1/sessions` | 会话历史 | ☐ 待核对 |
| `chatStream` | `POST /api/v1/chat/stream` | 流式问答 | ☐ 待核对 |
| `chat` | `POST /api/v1/chat` | 非流式问答 | ☐ 待核对 |
| `agents` | `GET /api/v1/agents` | 智能体列表 | ☐ 待核对 |
| `models` | `/api/v1/models` | 模型配置 | ☐ 待核对 |
| `search` | `/api/v1/search` | 全局检索 | ☐ 待核对 |
| `wiki(kbId)` | `/api/v1/knowledge-bases/{id}/wiki` | Wiki | ☐ 待核对 |

把结果回填到「核对状态」列（✅ / ❌ + 实际路径），并同步修正 `endpoints.ts`。

## SSE 事件字段核对

`packages/api-client/src/chat.ts` 的 `toDelta()` 已兼容多种字段命名
（`content` / `delta` / `text` / `answer`，引用来自 `references` / `citations` / `source`）。
若上游实际字段不在其中，只需在 `toDelta` 增加一个 pick 键，不改上层逻辑。

## 同步上游

```bash
git remote add upstream https://github.com/Tencent/WeKnora.git 2>/dev/null || true
git fetch upstream --depth=1
# 只同步前端（桌面端复用），或按需同步 internal/ 参考实现
git checkout upstream/main -- frontend
```

同步后在 PR 描述中记录：上游 tag/commit、本次核对结论、`endpoints.ts` 是否变化。

## 契约联调（CI 内已自动化）

真实实例核对之前，先用**契约联调**锁住「客户端按约定工作」这一半：

```bash
npx vitest run tests/contract.test.ts      # 7 例，跑真实 HTTP / multipart / SSE
```

`tests/support/mock-upstream.ts` 起一个最小上游（Node http，无依赖），实现
`/api/v1/health`、知识库列表（含分页）、multipart 上传、URL 导入、`/api/v1/chat/stream`（SSE：引用 → 文本分片 → done）、
`/api/v1/agents`，并对缺失凭据返回 401。

它验证的是：地址拼接、`Authorization` / `X-Tenant-ID` 注入、查询串、
multipart 编码（filename 与字节真的到达服务端）、SSE 逐块解析与引用收集。

这一层已经抓到一个真实缺陷：`streamChat` 起初没把鉴权头带到 SSE 请求上，
被 mock fetch 的单测完全掩盖，只有打到真实 HTTP 服务才暴露（401）。现在
`WeKnoraHttpClient.authHeaders()` 统一提供鉴权头，SSE 与普通请求共用。

## 真实实例核对（需人工执行一次）

```bash
# 只读探测，逐条打印 200/400/401/404，并给出结论
node scripts/probe-endpoints.mjs --base-url https://your-weknora.example.com --token "$TOKEN"

# 把结果直接写成 Markdown 表格，替换掉上面的「逐项核对表」
node scripts/probe-endpoints.mjs --base-url ... --token ... --md docs/upstream-probe.md
```

脚本从 `packages/api-client/src/endpoints.ts` **解析**路径常量（不复制一份路径表），
因此修正常量后重跑即可看到差异。判定规则：

| 返回 | 含义 |
| --- | --- |
| 404 | 路径不存在 → 必须修正常量 |
| 401 / 403 | 鉴权失败 → 先查 token / 租户头，不是路径问题 |
| 400 / 422 | 路径存在，只是参数缺失（GET 了只接受 POST 的路径也算正常） |
| 2xx | 存在且可用 |
| 5xx | 服务端错误，与客户端契约无关 |

当前状态：**已用真实实例核对通过**。2026-12-15 本地跑起 Tencent/WeKnora v0.9.1
Lite 版（SQLite + 内存队列），逐个探测 17 条路径：全部命中 200/201/400，
无路由级 404（唯一 404 是 `GET /agents/{id}` 用了占位 id，实例上并无 agent）。
结果表见 `docs/upstream-probe.md`，完整证据与未执行项见 `docs/live-verification.md`。

核对后修正的真实差异（都是「看起来合理但实际不存在」的坑）：

| 原常量 | 真实路径 |
| --- | --- |
| `/api/v1/health` | **`/health`**（根路径） |
| `POST /api/v1/chat/stream` | **先 `POST /api/v1/sessions`，再 `POST /api/v1/knowledge-chat/{session_id}`** |
| `/api/v1/knowledge-bases/{id}/documents/*` | **`/knowledge-bases/{id}/knowledge/{file,url,manual}`** |
| `/api/v1/search` | **`POST /api/v1/knowledge-search`** |
| `/api/v1/knowledge-bases/{id}/wiki` | **`/api/v1/knowledgebase/{id}/wiki/pages`**（单数前缀） |

改动落在 `packages/api-client/src/endpoints.ts` 与 `chat.ts`（新增 `createSession`、
`onSession` 回传），并由 `tests/live-upstream.test.ts`（5 例，真实实例）与
`tests/contract.test.ts`（7 例，CI 内 mock 上游）两层锁住。


