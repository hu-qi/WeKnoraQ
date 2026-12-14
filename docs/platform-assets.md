# grape 平台资产与核实方法

本文件记录 WeKnoraQ 在 grape 平台侧的真实资产、脚本驱动方式，以及**为什么在某个仓库维度可能看不到**。

## 一、仓库接入：只有 GitCode 侧

| 项 | 值 |
| --- | --- |
| 平台托管仓库 | `gitcode:huqi/WeKnoraQ` |
| role / is_hosted | `Admin` / `true` |
| webhook | `ok` |
| `github:` 前缀仓库数 | `0`（**GitHub 侧 hu-qi/WeKnoraQ 未接入平台**） |

核实：

```bash
grape repos managed --json-out | node -e "const j=JSON.parse(require('fs').readFileSync(0,'utf8'));j.repos.filter(r=>/weknoraq/i.test(r.full_name)).forEach(r=>console.log(r.repo_key,r.role,r.is_hosted))"
# → gitcode:huqi/WeKnoraQ Admin true
```

所以在 `hu-qi/WeKnoraQ`（GitHub）下查知识库会直接 403：

```
Error: HTTP 403: 无权访问此仓库的知识库
```

这不是缺资产，而是平台没有该仓库的托管关系。**请在 grape 上选择 GitCode 的 `huqi/WeKnoraQ`**。

## 二、已有资产（全部由 grape CLI 创建）

### 场景（2 个，均已 apply 到仓库）

| scene_id | 名称 | 节点链 |
| --- | --- | --- |
| `9b3c58c1-b4f8-4b75-9d5e-6fd81684f92b` | WeKnoraQ 全平台客户端交付 | vod→coding→qa→sre |
| `b049b3bf-f433-4ecb-831d-eb835035b334` | WeKnoraQ 鸿蒙构建交付 | vod→coding→qa→sre |

节点技能绑定（实测）：

- 全平台交付：vod=`weknoraq-architecture`(5645)、coding=`sse-stream-client`(5647)、qa=`weknoraq-acceptance`(5648)、sre=`deploy-cli`(2758)
- 鸿蒙构建交付：vod=5645、coding=`tauri-ohos-build`(5646)、qa=5648、sre=2758

apply 结果（真实返回）：

```json
{"message":"场景 'WeKnoraQ 全平台客户端交付' 已应用","applied":4,"skipped":0,"failed":0,
 "nodes":[{"agent_type":"vod","skill":"weknoraq-architecture","status":"applied","effective_runtime_id":17596}, ...]}
{"message":"场景 'WeKnoraQ 鸿蒙构建交付' 已应用","applied":4,"skipped":0,"failed":0}
```

### 技能（4 个，repo scope）

| skill_id | 名称 | scope | readable |
| --- | --- | --- | --- |
| 5645 | weknoraq-architecture | repo | true |
| 5646 | tauri-ohos-build | repo | true |
| 5647 | sse-stream-client | repo | true |
| 5648 | weknoraq-acceptance | repo | true |

### 知识库（6 条，scope=member）

| id | 名称 |
| --- | --- |
| 16333 | 技术选型：Tauri 2 统一全平台客户端 |
| 16334 | 鸿蒙适配双路线与能力差异 |
| 16335 | SSE 流式通信与异常恢复设计 |
| 16336 | 多实例与凭据分离存储规范 |
| 16337 | 验收方法论：可执行断言与三类判定 |
| 16338 | 上游兼容与接口核对清单 |

### 需求（1 条）

| 项 | 值 |
| --- | --- |
| issue | `#1`（issue_id 52116） |
| 标题 | WeKnoraQ 全平台客户端交付验收（移动端对齐并超越小程序 / 桌面端对齐并超越 Web） |
| 关联场景 | 9b3c58c1（WeKnoraQ 全平台客户端交付） |
| 节点链路由 | `vod → coding → qa → sre` |
| 触发方式 | 先 `trigger_pipeline=false` 挂单，再 `issues handoff` 推到场景 |
| 当前阶段 | `coding`（owner_agent=coding，events=3，processing） |

## 三、可复现的核实命令

```bash
# 场景 + 节点绑定
grape scenes list --repo huqi/WeKnoraQ --json-out

# 技能（只看 repo scope）
grape skills list --repo huqi/WeKnoraQ --json-out

# 知识库
grape knowledge list --repo huqi/WeKnoraQ --json-out

# 需求与流水线阶段
grape issues list --owner huqi --repo WeKnoraQ --json-out
```

## 四、已知平台侧限制（如实记录）

1. **GitHub 仓库维度不可用**：`github:` 前缀仓库为 0，知识库接口 403；资产只能挂在 GitCode 维度。
2. **知识库 scope 固定为 `member`**：`knowledge update` 仅支持 `content/description/name`，无法改成 `repo` 维度，因此它出现在个人/成员视图而非仓库维度。
3. **技能反向索引为空**：`skills list` 返回 `scene_count=0`、`scenes=[]`，但场景节点里的 `skill_id` 绑定真实存在且 `apply` 成功（引擎 17596/17955 已分配）。这是平台反向统计未刷新，不影响流水线取技能。

## 五、需求驱动方式

```bash
# 1) 建需求并挂到场景（先不触发）
grape issues create --owner huqi --repo WeKnoraQ --json-file req.json   # trigger_pipeline:false
# 2) 推到场景流水线（真实触发）
grape issues handoff --issue_id 52116 --json '{"target_scene_id":"9b3c58c1-b4f8-4b75-9d5e-6fd81684f92b"}'
# → {"status":"ok","seq":246541,"agent":"vod","cross_pipeline":true}
# 3) 看阶段
grape issues list --owner huqi --repo WeKnoraQ --json-out
```
