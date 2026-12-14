# 平台侧落地（Grape / GitCode 托管）

本仓库在 Grape 平台上的资产登记与维护方式。**所有内容以平台返回的 id 为准**，
本文件是索引，不是事实源；变更后用 `grape` 命令核对。

## 托管仓库

| 项 | 值 |
| --- | --- |
| 平台仓库 | `huqi/WeKnoraQ`（GitCode） |
| 仓库 id | 11615718 |
| 托管状态 | webhook 已就绪（`grape repos repair host` 自愈过一次） |
| GitHub 镜像 | `hu-qi/WeKnoraQ`（CI 与 Actions 的承载方） |

首次创建时托管报 `webhook_missing`（机器人权限不足），用
`grape repos repair host --owner huqi --repo WeKnoraQ --provider gitcode` 修复。

## 技能包（repo scope）

源码在仓库 `skills/` 下，打包时**必须用顶层目录包裹**（`zip -r x.zip <skill-name>`），
否则平台返回 `Skill 校验失败`；SKILL.md 的 frontmatter 需要 `name` / `version` / `description` / `tools`。

| 技能 | id | agent_type | 作用 |
| --- | --- | --- | --- |
| `weknoraq-architecture` | 5645 | coding | 分层铁律、新增原生能力六步、放置判定 |
| `tauri-ohos-build` | 5646 | coding | 鸿蒙双路线、JSBridge 协议、已知坑 |
| `sse-stream-client` | 5647 | coding | 增量解析、重连、异常恢复 |
| `weknoraq-acceptance` | 5648 | qa | automated/manual/upstream 三类判定 |

重新上传：

```bash
cd skills && zip -q -r /tmp/wkq-skill-<name>.zip <name> && cd ..
grape skills upload --file /tmp/wkq-skill-<name>.zip \
  --scope repo --repo huqi/WeKnoraQ --agent_type coding --display_name "<中文名>"
```

## 场景（repo scope）

| 场景 | scene_id | 节点链路 |
| --- | --- | --- |
| WeKnoraQ 全平台客户端交付（已应用） | `9b3c58c1-b4f8-4b75-9d5e-6fd81684f92b` | vod(架构) → coding(SSE) → qa(验收) → sre(deploy-cli) |
| WeKnoraQ 鸿蒙构建交付 | `b049b3bf-f433-4ecb-831d-eb835035b334` | vod(架构) → coding(鸿蒙构建) → qa(验收) → sre(deploy-cli) |

约束（平台校验）：节点 `id` 必须是角色名（chat / coding / issue / qa / sre / vod），
`work_branch` 不是 `POST /api/scenes` 的合法字段（传了会 400）。

应用场景：

```bash
grape scenes apply --owner huqi --repo WeKnoraQ --json '{"scene_id":"<id>"}'
```

主场景应用结果：4 节点全部 `applied`（vod/coding/qa 走 engine 17596，sre 走 17955）。

## 知识库（manual）

| id | 条目标题 |
| --- | --- |
| 16333 | 技术选型：Tauri 2 统一全平台客户端 |
| 16334 | 鸿蒙适配双路线与能力差异 |
| 16335 | SSE 流式通信与异常恢复设计 |
| 16336 | 多实例与凭据分离存储规范 |
| 16337 | 验收方法论：可执行断言与三类判定 |
| 16338 | 上游兼容与接口核对清单 |

写入方式：`grape knowledge entry create --json-file <payload.json> --json-out`
（字段：`name` / `description` / `content` / `repo` / `agent_type` / `agent_types`）。

核对：

```bash
grape knowledge stats --repo huqi/WeKnoraQ     # manual 应为 6
grape skills list --repo huqi/WeKnoraQ | grep repo
grape scenes list --repo huqi/WeKnoraQ
```

## 注意

- 平台侧 `huqi/WeKnoraQ` 与 GitHub 侧 `hu-qi/WeKnoraQ` 是**同一份代码的两个远端**；
  代码以 Git 为准，场景/技能/知识库只存在于平台侧，不进 Git（但 `skills/` 源文件进 Git，便于重建）。
- 平台仓库知识库的 `content` 上限 5MB；条目按主题拆分，不要塞成一篇大文档。
- 知识条目绑定 `agent_types`，qa 侧条目不要写成 coding `/sre`
  否则对应角色的 Agent 检索不到。
