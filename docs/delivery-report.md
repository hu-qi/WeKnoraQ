# 交付报告

日期：2026-12-15 ｜ 仓库：`huqi/WeKnoraQ`（GitCode 托管）+ `hu-qi/WeKnoraQ`（GitHub 镜像/CI）

## 一、交付内容

基于 Tauri 2 把 WeKnora 扩展为六平台 AI 知识工作台：**移动端对齐并超越微信小程序，桌面端对齐并超越 Web 端**。

| 模块 | 交付物 | 状态 |
| --- | --- | --- |
| 共享协议 | `packages/api-client`：多实例注册表、统一 HTTP、SSE 增量解析 + 退避重连、对话增量归一化 | ✅ |
| 原生端口 | `packages/platform`：`PlatformAdapter` + Web/Wails/Tauri/Harmony 四实现 + 能力矩阵 + 文件字节工具 | ✅ |
| 业务核心 | `packages/core`：知识库服务、上传全链路、会话状态机（流式/引用/重试）、会话快照与缓存 | ✅ |
| 渲染解析 | `packages/renderer`：Markdown / 表格 / Mermaid / 引用序号 | ✅ |
| 移动端 | `mobile/`：Vue 3 + TDesign Mobile，底部导航四页、中英文、真增量流式、会话恢复、桌面增强入口 | ✅ |
| 宿主 | `src-tauri/`：15 个原生命令、最小权限、托盘、全局快捷键、文件夹监听、六平台构建矩阵 | ✅ |
| 工程门禁 | `.github/workflows/ci.yml`：类型 + 单测 + 验收 + 移动端构建 + Rust（fmt/check/test）+ 配置一致性 | ✅ |
| 文档 | 架构、阶段、验收、鸿蒙、桌面接线点、上游核对、平台落地索引、交付报告、AGENTS.md | ✅ |
| 平台资产 | 4 个技能包、2 个场景（1 个已应用）、6 条知识库条目 | ✅ |

### 本轮补齐的三项关键链路

1. **原生文件上传**：`read_file`（Rust，仅普通文件 + 32MB 上限）→ `PlatformAdapter.readFile`
   （Tauri/Wails/鸿蒙各自解码）→ `core.uploadPickedFiles`（选文件→读字节→上传→失败隔离）
   → `KnowledgeView` 真实上传。Web 端在 `selectFiles` 阶段直接拿字节。
2. **会话历史持久化**：`Conversation.snapshot()/restore()` + `ConversationCache`（scope=`conversation`，
   与实例数据隔离）；未完成的流式消息在恢复时降级为 `error`，不会永久停在“生成中”；
   移动端流式过程中 400ms 合并落盘，`reset` 同步清缓存。
3. **桌面端 P1 原生增强**：托盘（显示主窗口/退出）、全局快捷键（`register_shortcut` +
   `weknoraq://shortcut` 事件）、文件夹监听（`notify` + `weknoraq://folder-changed`），
   并在「我的 → 桌面增强」提供可达入口。

## 二、验收结论（19/19 automated 通过）

`pnpm acceptance` → `docs/acceptance-report.md`。三类判定不混算：

| 判定 | 数量 | 结果 |
| --- | --- | --- |
| automated | 19 | ✅ 19/19 通过 |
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
| 8 | 历史会话与异常恢复 | `lastRetryableQuery`、`chat.retry`/`abort`、`ConversationCache` + `hydrate` |

### 桌面端 8 项

| # | 项 | 判定 |
| --- | --- | --- |
| 1 | 鸿蒙 PC/Windows/macOS 可构建 | automated（`tauri.desktop.conf.json` + 构建矩阵） |
| 2 | 完整 Web 路由及页面 | upstream（`frontend/` 同步上游） |
| 3 | 知识库与 Wiki | 接口 automated + 页面 upstream |
| 4 | Agent/Skills/MCP | automated（`endpoints.ts` + `AgentsView.vue`） |
| 5 | 文件上传下载预览 | automated（`read_file`/`readFile`/`uploadPickedFiles` + 7 条断言） |
| 6 | 模型及系统设置 | upstream（上游页面 + `models`/`tenants` 常量） |
| 7 | 鉴权与多租户一致 | automated（`Authorization`/`X-Tenant-ID`） |
| 8 | 终端沙箱与流式通信 | 流式 automated，终端 upstream |

### 工程底座 6 项

平台适配层统一、共享核心、凭据与业务数据分离、CI 门禁、上游兼容策略、
**桌面端 P1 原生增强（托盘/快捷键/文件夹监听）** —— 全部 automated。

## 三、CI 结果

| run | 提交 | 结论 |
| --- | --- | --- |
| [49346491603](https://github.com/hu-qi/WeKnoraQ/actions/runs/49346491603) | `32c9863` 初始化 | ❌ Rust job（`cargo fmt --check`） |
| [49347001065](https://github.com/hu-qi/WeKnoraQ/actions/runs/49347001065) | `bce92df` rustfmt 修复 | ✅ 4/4 job |
| [49350698227](https://github.com/hu-qi/WeKnoraQ/actions/runs/49350698227) | `4f247ec` 交付报告 | ✅ 4/4 job |
| 本次 | 文件上传 / 会话持久化 / P1 增强 | 见仓库 Actions 最新 run |

各 job：TypeScript/单测/验收、移动端构建（vue-tsc + vite）、Rust 宿主（fmt + manifest + check + 单测）、构建配置一致性。

单测：7 个文件 **87 例**全绿（SSE 9 / 实例 10 / HTTP 8 / 对话增量 6 / 平台 23 / 核心 21 / 渲染 10）。

## 四、平台侧（Grape）

| 资产 | 内容 |
| --- | --- |
| 技能 | `weknoraq-architecture`(5645)、`tauri-ohos-build`(5646)、`sse-stream-client`(5647)、`weknoraq-acceptance`(5648) |
| 场景 | 全平台客户端交付 `9b3c58c1…`（已应用，4 节点全部 applied）、鸿蒙构建交付 `b049b3bf…` |
| 知识库 | 技术选型、鸿蒙双路线、SSE 设计、多实例与凭据、验收方法论、上游兼容（6 条，manual） |

详见 `docs/platform-onboarding.md`。

## 五、过程中的真实修正

1. **SSE 异常被吞**：`SseClient` 重试耗尽后返回 `failed` 而不抛错，消息永久停在 `pending`。
   由单测发现 → 透出 `onError` + 上层按终态落 `error` 并给重试入口（修实现，未改测试）。
2. **Rust 格式门禁**：CI 首跑 `cargo fmt --check` 失败 → `cargo fmt --all` 规范化后重跑通过。
3. **技能包结构**：平台要求 zip 顶层目录包裹、SKILL.md 含 `name/version/description/tools`，
   否则返回 `Skill 校验失败`；按规范重新打包后 4 个技能全部上传成功。
4. **pnpm 12 拦截构建脚本**：`ERR_PNPM_IGNORED_BUILDS` → `.npmrc` + `pnpm approve-builds --all`
   放行 esbuild / vue-demi。

## 六、已知缺口（不隐瞒）

1. 桌面端仍有能力位未实现：快速问答浮窗、多窗口、剪贴板采集、屏幕截图问答（P1/P2）；
2. 本地 Lite（sidecar）仅预留 `lite` feature；
3. `apps`/`wiki` 等页面在移动端未实现（属于桌面端与上游职责）；
4. 文件拖拽上传（系统级拖拽）未接，当前走文件选择器；
5. 文件夹监听只做变化通知，尚未自动写入知识库（需去重/解析策略）；
6. **真机未验证**：六平台启动、息屏后 SSE、系统分享、托盘/快捷键在各桌面环境的表现、签名；
7. **上游未联调**：`endpoints.ts` 路径需按 `docs/upstream-compat.md` 逐条核对；
8. **鸿蒙工具链版本未锁定**：`feat/open-harmony` 的 CLI/SDK 需按社区文档固定。

第 6、7、8 项是发布前必须完成的动作，不在本仓库单方面宣称通过。

## 七、复现命令

```bash
pnpm install
pnpm verify                 # typecheck + 87 例单测 + 19/19 验收
pnpm mobile:build           # 移动端产物 mobile/dist
cd src-tauri && cargo fmt --all -- --check && cargo check --all-targets && cargo test --lib
scripts/build-matrix.sh mobile ohos    # 六平台构建（需对应工具链）
```
