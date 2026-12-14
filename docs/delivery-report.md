# 交付报告

日期：2026-12-15 ｜ 仓库：`huqi/WeKnoraQ`（GitCode 托管）+ `hu-qi/WeKnoraQ`（GitHub 镜像/CI）

## 一、交付内容

基于 Tauri 2 把 WeKnora 扩展为六平台 AI 知识工作台：**移动端对齐并超越微信小程序，桌面端对齐并超越 Web 端**。

| 模块 | 交付物 | 状态 |
| --- | --- | --- |
| 共享协议 | `packages/api-client`：多实例注册表、统一 HTTP（`authHeaders` 统一鉴权）、SSE 增量解析 + 退避重连、对话增量归一化 | ✅ |
| 原生端口 | `packages/platform`：`PlatformAdapter` + Web/Wails/Tauri/Harmony 四实现 + 能力矩阵 + 文件字节工具 | ✅ |
| 业务核心 | `packages/core`：知识库服务、上传全链路、会话状态机、会话快照缓存、**文件夹监听自动入库** | ✅ |
| 渲染解析 | `packages/renderer`：Markdown / 表格 / Mermaid / 引用序号 | ✅ |
| 移动端 | `mobile/`：底部导航四页 + **快捷问答浮窗页** + 中英文 + 真增量流式 + 会话恢复 + 桌面增强面板 | ✅ |
| 宿主 | `src-tauri/`：19 个命令、最小权限、托盘、全局快捷键、文件夹监听、**多窗口**、**浮窗**、**剪贴板**、**截图** | ✅ |
| 工程门禁 | `.github/workflows/ci.yml`：类型 + 单测 + 验收 + 移动端构建 + Rust（fmt/check/test）+ 配置一致性 | ✅ |
| 联调 | `tests/support/mock-upstream.ts` + `tests/contract.test.ts`（真实 HTTP/multipart/SSE）+ `scripts/probe-endpoints.mjs` | ✅ |
| 文档 | 架构、阶段、验收、鸿蒙、桌面接线点、上游核对与联调、平台落地索引、交付报告、AGENTS.md | ✅ |
| 平台资产 | 4 个技能包、2 个场景（1 个已应用）、6 条知识库条目 | ✅ |

### 已落地的桌面端原生增强

| 能力 | 实现 | 入口 |
| --- | --- | --- |
| 系统托盘 | `build_tray`：显示主窗口 / 快速提问 / 退出 | 托盘菜单 |
| 全局快捷键 | `register_shortcut` + `weknoraq://shortcut` | 我的 → 桌面增强 |
| 快捷问答浮窗 | `toggle_quick_ask`：⌘⇧Space 唤起、置顶无边框、失焦隐藏 | 浮窗页 `#/quick` / 托盘 |
| 多窗口 | `open_window`：同一产物多窗口，已存在则聚焦 | 我的 → 新窗口打开对话 |
| 剪贴板采集 | `clipboard_read/write`：URL 走导入，其它存为 Markdown 笔记 | 我的 → 从剪贴板入库 |
| 屏幕截图 | `capture_screenshot`：调系统工具（`screencapture` / PowerShell / `gnome-screenshot`） | 我的 → 区域截图入库 |
| 文件拖拽上传 | `tauri://drag-drop` + HTML5 drop → `readFile` → 上传 | 知识库页拖入即传 |
| 文件夹自动入库 | `FolderIngestService`：白名单 + 临时文件过滤 + 路径去重 + 串行队列 | 我的 → 开始监听 + 自动入库 |

## 二、验收结论（20/20 automated 通过）

`pnpm acceptance` → `docs/acceptance-report.md`。三类判定不混算：

| 判定 | 数量 | 结果 |
| --- | --- | --- |
| automated | 20 | ✅ 20/20 通过 |
| upstream（由上游 Web 前端保证） | 3 | d2 完整路由 / d3 Wiki 页面 / d6 模型设置界面 |
| manual（需真机 + 真实实例） | — | 见 `docs/acceptance.md` 手工清单 |

移动端 8 项（含 SSE 真增量、会话恢复、i18n）与桌面端 8 项（含文件上传全链路、鉴权多租户、
流式通信）全部有 automated 断言；工程底座 7 项覆盖平台适配、共享核心、凭据分离、CI 门禁、
上游兼容、**P1 原生增强**、**契约联调**。

## 三、测试与 CI

| 层 | 数量 | 说明 |
| --- | --- | --- |
| TypeScript 单测 | **105 例 / 8 文件** | SSE 9、实例 10、HTTP 8、对话增量 6、平台 28、核心 27、渲染 10、契约 7 |
| Rust 内联测试 | 6 例 | 文件名净化（3）、加速键解析（3，含浮窗默认键） |
| 验收断言 | 20 项 automated | `scripts/acceptance.mjs` |
| CI job | 4 | 类型/单测/验收、移动端构建、Rust 宿主、配置一致性 |

### 契约联调抓到的真实缺陷

`streamChat` 起初只带了 `Content-Type`，**没有把实例凭据带到 SSE 请求上**。
mock fetch 的单测完全掩盖了它（假 fetch 不校验鉴权），打到真实本地 HTTP 服务立刻 401。
修复：`WeKnoraHttpClient.authHeaders()` 统一产出鉴权头，SSE 与普通请求共用；
`tests/contract.test.ts` 用真实 HTTP 服务锁住这个行为。

### 其它过程中的真实修正

- SSE 重试耗尽后不抛错、消息停在 `pending` → 透出 `onError` + 按终态落 `error`（修实现，不改测试）。
- `cargo fmt --check` 首跑失败 → `cargo fmt --all` 规范化。
- 技能包需 zip 顶层目录包裹 + `SKILL.md` 含 `name/version/description/tools`，否则 `Skill 校验失败`。
- pnpm 12 拦截依赖构建脚本 → `.npmrc` + `pnpm approve-builds --all` 放行 esbuild / vue-demi。

## 四、平台侧（Grape）

| 资产 | 内容 |
| --- | --- |
| 技能 | `weknoraq-architecture`(5645)、`tauri-ohos-build`(5646)、`sse-stream-client`(5647)、`weknoraq-acceptance`(5648) |
| 场景 | 全平台客户端交付 `9b3c58c1…`（已应用，4 节点全部 applied）、鸿蒙构建交付 `b049b3bf…` |
| 知识库 | 技术选型、鸿蒙双路线、SSE 设计、多实例与凭据、验收方法论、上游兼容（6 条，manual） |

详见 `docs/platform-onboarding.md`。

## 五、已知缺口（不隐瞒）

1. **真实上游实例未连接**：契约级联调已自动化通过，但 `endpoints.ts` 的路径尚未与真实
   WeKnora 实例核对 —— 需要接手方跑一次 `scripts/probe-endpoints.mjs --base-url … --token …`；
2. **真机未验证**：六平台启动、息屏后 SSE、系统分享、托盘/快捷键/浮窗在各桌面环境的表现、
   系统截图工具的可用性、HAP 签名；
3. **本地 Lite（sidecar）**：仅预留 `lite` feature（P2）；
4. **移动端页面范围**：`apps`/`wiki` 等管理页面只在桌面端（复用上游前端）；
5. **剪贴板**只处理文本，图片剪贴板未接；**截图**依赖系统工具，缺失时明确报错而非静默失败；
6. **鸿蒙工具链版本未锁定**：`feat/open-harmony` 的 CLI/SDK 需按社区文档固定。

第 1、2、6 项是发布前必须完成的动作，不在本仓库单方面宣称通过。

## 六、复现命令

```bash
pnpm install
pnpm verify                 # typecheck + 105 例单测（含契约联调）+ 20/20 验收
pnpm mobile:build           # 移动端产物 mobile/dist
cd src-tauri && cargo fmt --all -- --check && cargo check --all-targets && cargo test --lib
scripts/build-matrix.sh mobile ohos                      # 六平台构建（需对应工具链）
node scripts/probe-endpoints.mjs --base-url … --token …  # 真实实例核对
```
