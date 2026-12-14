| 常量 | 方法 | 路径 | 状态 | 结论 |
| --- | --- | --- | --- | --- |
| `health` | GET | `/health` | 200 | ✅ 存在 |
| `tenants` | GET | `/api/v1/tenants` | 200 | ✅ 存在 |
| `login` | POST | `/api/v1/auth/login` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `currentUser` | GET | `/api/v1/auth/me` | 200 | ✅ 存在 |
| `knowledgeBases` | GET | `/api/v1/knowledge-bases` | 200 | ✅ 存在 |
| `sessions` | POST | `/api/v1/sessions` | 201 | ✅ 存在 |
| `agents` | GET | `/api/v1/agents` | 200 | ✅ 存在 |
| `models` | GET | `/api/v1/models` | 200 | ✅ 存在 |
| `search` | POST | `/api/v1/knowledge-search` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `knowledgeBase` | GET | `/api/v1/knowledge-bases/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114` | 200 | ✅ 存在 |
| `documents` | GET | `/api/v1/knowledge-bases/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114/knowledge` | 200 | ✅ 存在 |
| `uploadDocument` | POST | `/api/v1/knowledge-bases/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114/knowledge/file` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `importUrl` | POST | `/api/v1/knowledge-bases/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114/knowledge/url` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `manualKnowledge` | POST | `/api/v1/knowledge-bases/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114/knowledge/manual` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `knowledge` | GET | `/api/v1/knowledge/fcf5297d-aed2-4322-9ec2-8b4744b0cbe3` | 200 | ✅ 存在 |
| `chunks` | GET | `/api/v1/chunks/fcf5297d-aed2-4322-9ec2-8b4744b0cbe3` | 200 | ✅ 存在 |
| `session` | GET | `/api/v1/sessions/e06fd7c2-fb68-4274-b798-56348cff74b2` | 200 | ✅ 存在 |
| `knowledgeChat` | POST | `/api/v1/knowledge-chat/probe-id` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `agentChat` | POST | `/api/v1/agent-chat/probe-id` | 400 | ✅ 存在（参数校验拒绝，符合预期） |
| `agent` | GET | `/api/v1/agents/probe-id` | 404 | ⚠️ 资源不存在（路由存在，建议用真实 id 复测） |
| `wiki` | GET | `/api/v1/knowledgebase/97c3fd7e-f1be-4fc2-9c9b-e2e06e16e114/wiki/pages` | 400 | ✅ 存在（参数校验拒绝，符合预期） |

探测时间：2026-12-14T18:11:29.615Z ｜ 目标：`http://127.0.0.1:8080`
