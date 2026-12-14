# 阶段计划与验收门槛

## 阶段划分

| 阶段 | 交付目标 | 本仓库状态 |
| --- | --- | --- |
| **Phase 0** | Tauri 六平台构建、真机运行验证 | 构建链路与配置就绪；真机运行待人工（见验收 manual 项） |
| **Phase 1** | 移动端完整对齐微信小程序 | 已实现：多实例、鉴权、知识库列表/切换、URL 导入、问答、流式、i18n、历史与恢复 |
| **Phase 2** | 桌面端完整对齐 Web | 接线点与配置就绪；页面由上游 `frontend/` 提供，需同步后构建 |
| **Phase 3** | 移动端增加智能体、实时流式、文件上传、引用溯源 | 智能体列表、流式、引用溯源已实现；原生文件字节上传待真机联调 |
| **Phase 4** | 桌面端全局快捷键、浮窗、托盘、多实例、本地知识采集 | 多实例已完成；托盘/快捷键/浮窗/文件夹监听为规划项（能力矩阵已预留） |
| **Phase 5** | 鸿蒙特色能力、跨设备协同、本地 Lite 服务 | `lite` feature 预留，未实现 |

## 移动端 MVP 验收清单（8 项）

| # | 项 | 判定 | 落点 |
| --- | --- | --- | --- |
| 1 | 鸿蒙手机 / Android / iOS 可构建运行 | 构建 automated，真机 manual | `scripts/build-matrix.sh`、`src-tauri/Cargo.toml` |
| 2 | 服务地址与 API Key 配置 | automated | `packages/api-client/src/instance.ts`、`mobile/src/views/ConnectView.vue` |
| 3 | 知识库列表及切换 | automated | `packages/core` `KnowledgeService`、`mobile/src/stores/chat.ts` |
| 4 | URL 导入 | automated | `KnowledgeService.importUrl`、`mobile/src/views/KnowledgeView.vue` |
| 5 | 知识库问答 | automated | `core.Conversation.send`、`mobile/src/views/ChatView.vue` |
| 6 | 实时 SSE 流式输出 | automated | `packages/api-client/src/sse.ts`、`tests/sse.test.ts` |
| 7 | 中英文切换 | automated | `mobile/src/i18n/index.ts` |
| 8 | 历史会话与异常恢复 | automated | `Conversation.lastRetryableQuery`、`stores/chat.retry` |

## 桌面端 MVP 验收清单（8 项）

| # | 项 | 判定 | 落点 |
| --- | --- | --- | --- |
| 1 | 鸿蒙 PC / Windows / macOS 可构建运行 | 构建 automated，真机 manual | `src-tauri/tauri.desktop.conf.json`、构建矩阵 |
| 2 | 完整 Web 路由及页面可用 | upstream | 上游 `frontend/`，本仓库提供同步流程 |
| 3 | 知识库与 Wiki 功能完整 | upstream + 接口 automated | `endpoints.ts`（`knowledgeBases` / `wiki`） |
| 4 | Agent / Skills / MCP 功能完整 | 接口 automated，界面 upstream | `endpoints.ts`、`AgentsView.vue` |
| 5 | 文件上传、下载及预览 | automated | `platform` 端口、`commands.rs` `save_file` |
| 6 | 模型及系统设置 | upstream | 上游前端页面 + `endpoints.ts` `models`/`tenants` |
| 7 | 鉴权及多租户权限一致 | automated | `http.ts`（`Authorization` / `X-Tenant-ID`） |
| 8 | 终端、沙箱及流式通信 | 流式 automated，终端 upstream | `sse.ts`、`tests/sse.test.ts` |

## 执行方式

```bash
pnpm acceptance          # 生成 docs/acceptance-report.md，automated 项不通过则退出码 1
```

CI（`.github/workflows/ci.yml`）在每次 push / PR 上跑：类型检查、单测、验收、移动端构建、
Rust fmt/manifest/check/test、六平台配置一致性。验收报告作为 artifact 上传。

## 阻塞真实交付的外部依赖

以下不是代码问题，需要环境或决策，**不在本仓库单方面声称完成**：

1. **上游 `frontend/` 同步**：桌面端页面完整性依赖同步上游，未同步时 `build-matrix.sh` 以退出码 3 明确失败；
2. **鸿蒙工具链**：`feat/open-harmony` 分支的 CLI 与 SDK 版本需按社区文档锁定，本仓库未固定版本；
3. **真机**：鸿蒙手机/PC、Android、iOS、Windows、macOS 的启动、SSE、文件能力需人工验证；
4. **上游接口版本**：`endpoints.ts` 的路径需与所连实例的版本核对（见 `upstream-compat.md`）；
5. **应用商店签名**：鸿蒙签名、Apple 证书、Android keystore 属发布期任务，未纳入 CI。
