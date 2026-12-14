# 交付报告

日期：2026-12-15 ｜ 仓库：`huqi/WeKnoraQ`（GitCode 托管）+ `hu-qi/WeKnoraQ`（GitHub 镜像/CI）

## 一、交付内容

基于 Tauri 2 把 WeKnora 扩展为六平台 AI 知识工作台：**移动端对齐并超越微信小程序，桌面端对齐并超越 Web 端**。

| 模块 | 交付物 | 状态 |
| --- | --- | --- |
| 共享协议 | `packages/api-client`：多实例注册表、统一 HTTP、SSE 增量解析 + 退避重连、对话增量归一化 | ✅ |
| 原生端口 | `packages/platform`：`PlatformAdapter` + Web/Wails/Tauri/Harmony 四实现 + 能力矩阵 | ✅ |
| 业务核心 | `packages/core`：知识库服务、会话状态机（流式增量 / 引用去重 / 失败可重试） | ✅ |
| 渲染解析 | `packages/renderer`：Markdown / 表格 / Mermaid / 引用序号 | ✅ |
| 移动端 | `mobile/`：Vue 3 + TDesign Mobile，底部导航四页、中英文、真增量流式渲染 | ✅ |
| 宿主 | `src-tauri/`：14 个原生命令、最小权限集、移动端/桌面端双配置、六平台构建矩阵 | ✅ |
| 工程门禁 | `.github/workflows/ci.yml`：类型 + 单测 + 验收 + 移动端构建 + Rust + 配置一致性 | ✅ |
| 文档 | 架构、阶段、验收、鸿蒙、桌面接线点、上游核对、平台落地索引、AGENTS.md | ✅ |
| 平台资产 | 4 个技能包、2 个场景（1 个已应用）、6 条知识库条目 | ✅ |

## 二、验收结论（18/18 automated 通过）

`pnpm acceptance` → `docs/acceptance-report.md`。三类判定不混算：

| 判定 | 数量 | 结果 |
| --- | --- | --- |
| automated | 18 | ✅ 18/18 通过 |
| upstream（由上游 Web 前端保证） | 3 | d2 完整路由 / d3 Wiki 页面 / d6 模型设置界面 |
| manual（需真机） | — | 各 automated 项中的「真机运行」环节，清单见 `docs/acceptance.md` |

### 移动端 8 项

| # | 项 | 落点 |
| --- | --- | --- |
| 1 | 鸿蒙手机/Android/iOS 可构建 | `scripts/build-matrix.sh`、`src-tauri/Cargo.toml`（staticlib/cdylib/rlib） |
| 2 | 服务地址与 API Key（多实例） | `instance.ts`（规范化/去重/凭据分离）、`ConnectView.vue` |
| 3 | 知识库列表及切换 | `KnowledgeService`、`stores/chat.ts` |
| 4 | URL 导入 | `KnowledgeService.importUrl`、`KnowledgeView.vue` |
| 5 | 知识库问答 | `Conversation.send`、`ChatView.vue` |
| 6 | 实时 SSE 流式输出 | `sse.ts`（`parseSseBuffer`/`SseClient`/`backoffDelay`）+ 9 例单测 |
| 7 | 中英文切换 | `i18n/index.ts`（zh-CN/en-US）、`ProfileView.vue` |
| 8 | 历史会话与异常恢复 | `lastRetryableQuery`、`chat.retry`、`abort` |

### 桌面端 8 项

| # | 项 | 判定 |
| --- | --- | --- |
| 1 | 鸿蒙 PC/Windows/macOS 可构建 | automated（`tauri.desktop.conf.json` + 构建矩阵） |
| 2 | 完整 Web 路由及页面 | upstream（`frontend/` 同步上游） |
| 3 | 知识库与 Wiki | 接口 automated + 页面 upstream |
| 4 | Agent/Skills/MCP | automated（`endpoints.ts` + `AgentsView.vue`） |
| 5 | 文件上传下载预览 | automated（`platform` 端口 + `save_file` 命令 + 单测） |
| 6 | 模型及系统设置 | upstream（上游页面 + `models`/`tenants` 常量） |
| 7 | 鉴权与多租户一致 | automated（`Authorization`/`X-Tenant-ID`） |
| 8 | 终端沙箱与流式通信 | 流式 automated，终端 upstream |

## 三、CI 结果

| run | 提交 | 结论 |
| --- | --- | --- |
| [49346491603](https://github.com/hu-qi/WeKnoraQ/actions/runs/49346491603) | `32c9863` 初始化 | ❌ Rust job 失败（`cargo fmt --check`） |
| [49347001065](https://github.com/hu-qi/WeKnoraQ/actions/runs/49347001065) | `bce92df` rustfmt 修复 | ✅ 4/4 job 通过 |

各 job：TypeScript/单测/验收、移动端构建（vue-tsc + vite）、Rust 宿主（fmt + manifest + check + 单测）、构建配置一致性。

单测：7 个文件 72 例全绿（SSE 9 / 实例 10 / HTTP 8 / 对话增量 6 / 平台 18 / 核心 11 / 渲染 10）。

## 四、平台侧（Grape）

| 资产 | 内容 |
| --- | --- |
| 技能 | `weknoraq-architecture`(5645)、`tauri-ohos-build`(5646)、`sse-stream-client`(5647)、`weknoraq-acceptance`(5648) |
| 场景 | 全平台客户端交付 `9b3c58c1…`（已应用，4 节点全部 applied）、鸿蒙构建交付 `b049b3bf…` |
| 知识库 | 技术选型、鸿蒙双路线、SSE 设计、多实例与凭据、验收方法论、上游兼容（6 条，manual） |

详见 `docs/platform-onboarding.md`。

## 五、交付过程中的两次真实修正

1. **SSE 异常被吞**：`SseClient` 重试耗尽后返回 `failed` 而不抛错，导致消息永久停在 `pending`。
   由单测发现，改为透出 `onError` + 上层按最终状态落 `error` 并给可重试入口 —— 修实现，没改测试。
2. **Rust 格式门禁**：CI 首跑 `cargo fmt --check` 失败，用 `cargo fmt --all` 规范化后重跑通过。

## 六、已知缺口（不隐瞒）

1. **原生文件字节上传**：`selectFiles` 返回 URI，未实现把字节读进 `Blob` 的完整链路；
2. **桌面端 P1/P2 能力位**：托盘、全局快捷键、浮窗、文件夹监听、截图、本地 Lite 只有能力声明与配置位，无 Tauri 命令实现；
3. **会话历史持久化**：移动端未做本地缓存，仅内存 + 上游 `/sessions` 接口；
4. **真机未验证**：六平台启动、息屏后 SSE、系统分享、签名均未在真机运行过；
5. **上游未联调**：`endpoints.ts` 的路径需按 `docs/upstream-compat.md` 逐条核对；
6. **鸿蒙工具链版本未锁定**：`feat/open-harmony` 的 CLI/SDK 版本需按社区文档固定。

以上第 4、5、6 项是发布前必须完成的验收动作，不在本仓库单方面宣称通过。

## 七、复现命令

```bash
pnpm install
pnpm verify                 # typecheck + 72 例单测 + 18/18 验收
pnpm mobile:build           # 移动端产物 mobile/dist
cd src-tauri && cargo fmt --all -- --check && cargo check --all-targets && cargo test --lib
scripts/build-matrix.sh mobile ohos    # 六平台构建（需对应工具链）
```
