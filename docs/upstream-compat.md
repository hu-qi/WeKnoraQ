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
