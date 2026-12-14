# 交付报告

日期：2026-12-15 ｜ 仓库：`huqi/WeKnoraQ`（GitCode 托管）+ `hu-qi/WeKnoraQ`（GitHub 镜像/CI）

## 一、交付内容

基于 Tauri 2 把 WeKnora 扩展为六平台 AI 知识工作台：**移动端对齐并超越微信小程序，桌面端对齐并超越 Web 端**。

| 模块 | 交付物 | 状态 |
| --- | --- | --- |
| 共享协议 | `packages/api-client`：多实例注册表、统一 HTTP（`authHeaders`）、SSE 增量 + 退避重连、对话增量归一化、**会话创建（真实上游要求）** | ✅ |
| 原生端口 | `packages/platform`：`PlatformAdapter` + Web/Wails/Tauri/Harmony 四实现 + 能力矩阵 + 文件字节工具 | ✅ |
| 业务核心 | `packages/core`：知识库服务（含手工笔记）、上传全链路、会话状态机、快照缓存、文件夹自动入库 | ✅ |
| 渲染解析 | `packages/renderer`：Markdown / 表格 / Mermaid / 引用序号 | ✅ |
| 移动端 | `mobile/`：底部导航四页 + 快捷问答浮窗页 + i18n + 真增量流式 + 会话恢复 + 桌面增强面板 | ✅ |
| 宿主 | `src-tauri/`：19 个命令、最小权限、托盘、快捷键、文件夹监听、多窗口、浮窗、剪贴板、截图 | ✅ |
| 工程门禁 | `.github/workflows/ci.yml`：类型 + 单测 + 验收 + 移动端构建 + Rust + 配置一致性 | ✅ |
| 联调 | mock 上游（7 例 CI 内）+ **真实上游实例联调（5 例）** + 路径探测脚本 | ✅ |
| 工具链 | `docs/harmony-toolchain.md` 锁定表 + `scripts/check-ohos-toolchain.sh` 可执行校验 | ✅ |
| 文档 | 架构、阶段、验收、鸿蒙工具链、桌面接线、上游核对与探测结果、真实环境验证记录、AGENTS.md | ✅ |
| 平台资产 | 4 个技能包、2 个场景（1 个已应用）、6 条知识库条目 | ✅ |

## 二、本轮的关键进展（真实环境）

### 1. 真实上游实例联调（从「约定」到「已验证」）

本地跑起 **Tencent/WeKnora v0.9.1 Lite 版**（SQLite + 内存队列），模型指向
`scripts/dev-mock-llm.mjs`（OpenAI 兼容），实测打通：

```
/health 200 → 注册 201 → 登录 200 → 建知识库 201 → 手工知识 200
→ 建会话 201 → 建模 201(active) → POST /api/v1/knowledge-chat/{sid} SSE 200
   agent_query → tool_call(query_understand) → tool_call(knowledge_search)
   → answer × N（增量）→ complete（final_content 全量）
```

核对出 5 处「看起来合理但实际不存在」的路径，已全部修正：

| 原常量 | 真实路径 |
| --- | --- |
| `/api/v1/health` | `/health` |
| `POST /api/v1/chat/stream` | `POST /api/v1/sessions` → `POST /api/v1/knowledge-chat/{sid}` |
| `/knowledge-bases/{id}/documents/*` | `/knowledge-bases/{id}/knowledge/{file,url,manual}` |
| `/api/v1/search` | `POST /api/v1/knowledge-search` |
| `/knowledge-bases/{id}/wiki` | `/knowledgebase/{id}/wiki/pages`（单数） |

17 条路径探测全部命中（`docs/upstream-probe.md`），无路由级 404。

### 2. 桌面端真实启动，抓到致命缺陷

`./target/debug/weknoraq` 首次启动直接 panic：

```
PluginInitialization("dialog", "invalid type: map, expected unit")
```

原因：`tauri.conf.json` 里写了 `"plugins": { "dialog": { "open": true, "save": true } }`，
而 dialog 插件不读这两个字段。**`cargo check`、CI、静态断言全绿都发现不了**，只有真跑一次才暴露。
删除该配置后重新构建，启动正常：进程存活、GUI 注册（`osascript` 可见 `weknoraq`）、
无托盘/快捷键降级告警。

### 3. 鸿蒙工具链锁定（实测值，非约定）

本机 DevEco Studio 26.0.0 提供真实版本：HarmonyOS SDK `26.0.0.105` / `apiVersion=26`、
hvigor `6.24.2`、Tauri crate 与 CLI 均 `2.13.1`、rustup 认识 `aarch64-unknown-linux-ohos`（Tier 3）。
`scripts/check-ohos-toolchain.sh` 可一键核对（PASS 7 / FAIL 0 / TODO 4）。

**并已用 hvigorw 真实构建出未签名 HAP**：

```
> hvigor WARN: No signingConfig found for product default
> hvigor BUILD SUCCESSFUL in 3 s 255 ms
产物：harmony/entry/build/default/outputs/default/entry-default-unsigned.hap（5.9 MB）
```

`harmony/` 是 ArkTS 壳工程：一个 `Web` 组件加载 `rawfile/index.html`（即 `mobile/dist` 副本），
业务逻辑与桌面/Web 共用同一份产物，不依赖 Tauri ohos 移植仓库是否可达。
构建中修掉两处 hvigor 6.x schema 真实报错（`arkOptions.runtimeOnly` 不被接受、
`compatibleSdkVersion` 必须与本机 `platformVersion` 对齐为 `26.0.0(26)`）。

TODO 项如实报告：ohos target 未安装、移植仓库 commit 未锁定（三个候选仓库在本机网络下 403/404，
而 `github.com/tauri-apps/tauri` 可正常 `ls-remote`）、签名材料、真机设备。

### 4. 跨平台桌面启动（Windows / Linux，CI 内真实执行）

新增 `.github/workflows/desktop-launch.yml`：真实构建后启动二进制，断言 12 秒后进程存活且日志无 panic。

- **Windows：PASS**（`icon.ico` 缺失问题已修 —— tauri-build 在 Windows 上必须要 ico）
- **Linux：PASS**（xvfb 虚拟显示；修掉两版脚本自杀问题：先是 `pkill -f weknoraq$` 结束自身进程组，
  后是 `pgrep -f target/debug/weknoraq$` 匹配到脚本自己的命令行）

### 5. 真实模型验证（Ollama 本地推理）

先接本地模拟模型跑通链路，再换成本机 Ollama `qwen2.5:0.5b`（397 MB）跑真实推理：

```
SSE 200 → agent_query → tool_call(query_understand) → tool_call(knowledge_search)
       → answer ×11（增量）→ complete
最终回答：「这个知识库的主题是"联调"。」
```

回答由知识库内容生成，不是脚本固定文本 —— 检索 + 真实推理 + SSE 增量整条链路成立。

### 6. 移动端产物构建（Android / iOS）

`.github/workflows/mobile-artifacts.yml`：真实 SDK/NDK/Xcode 构建安装包。

- **Android：已成功出 APK**（`tauri android build --apk --target aarch64`，产物已上传）。
  首轮报 **13 个编译错误**（托盘/快捷键插件/窗口 API 在移动端不存在），
  用 `#[cfg(desktop)]` 分层修掉：移动端保留同名命令返回 `MOBILE_UNSUPPORTED`，
  `generate_handler!` 两端都能编译；第二轮又暴露 `libweknoraq_lib.so` 缺运行时符号
  （缺少 `#[cfg_attr(mobile, tauri::mobile_entry_point)]`），补上后通过。
- **iOS：未签名产物已构建成功**（`tauri ios build --no-sign --debug`，`.app` 已上传为 CI 产物）。
  首轮参数写成了 `--no-codesign`（2.13 不存在）已修；中途一次被 macOS runner 判 `cancelled`，
  重跑后通过。真机安装仍需证书与设备。
- 本机 `cargo check --target aarch64-linux-android` 零告警，可作为快速回归。

## 三、验收结论（27/27 automated 通过）

| 判定 | 数量 | 结果 |
| --- | --- | --- |
| automated | 27 | ✅ 27/27 |
| upstream（上游 Web 前端保证） | 3 | d2 完整路由 / d3 Wiki 页面 / d6 模型设置界面 |
| manual（需真机/凭据） | — | 见 `docs/acceptance.md` 手工清单 |

移动端 8 项、桌面端 8 项、工程底座 11 项（a6 原生增强、a7 契约联调、
a8 真实上游联调、a9 鸿蒙工具链锁定、a10 桌面端真实启动、
**a11 鸿蒙 HAP 壳工程**、**a12 跨平台启动冒烟**、**a13 移动端产物构建**、
**a14 桌面能力条件编译**）。

## 四、测试与 CI

| 层 | 数量 | 说明 |
| --- | --- | --- |
| TypeScript 单测 | **105 例 / 8 文件** | SSE 9、实例 10、HTTP 8、对话增量 6、平台 28、核心 27、渲染 10、契约 7 |
| 真实实例联调 | **5 例** | `tests/live-upstream.test.ts`，无实例自动跳过 |
| Rust 内联测试 | 6 例 | 文件名净化、加速键解析（含浮窗默认键） |
| 验收断言 | 23 项 automated | `scripts/acceptance.mjs` |
| CI job | 4 | 类型/单测/验收、移动端构建、Rust 宿主、配置一致性 |

## 五、真实环境证据

全部记录在 `docs/live-verification.md`，含每条命令与返回码，以及**未执行项**：

- 已执行：真实上游实例联调、真实模型（Ollama）推理、macOS 桌面启动、Windows/Linux 桌面启动（CI）、
  鸿蒙未签名 HAP 构建、Android 目标交叉编译验证；
- 未执行：Android/iOS/鸿蒙**真机安装运行**（无设备）、HAP **签名**（需开发者证书）、
  docreader 文档解析（未启动 gRPC 服务，文档走手工知识路径）；
- 原因与补齐条件逐条写明，不写成「通过」。

## 六、平台侧（Grape）

| 资产 | 内容 |
| --- | --- |
| 技能 | `weknoraq-architecture`(5645)、`tauri-ohos-build`(5646)、`sse-stream-client`(5647)、`weknoraq-acceptance`(5648) |
| 场景 | 全平台客户端交付 `9b3c58c1…`（已应用）、鸿蒙构建交付 `b049b3bf…` |
| 知识库 | 技术选型、鸿蒙双路线、SSE 设计、多实例与凭据、验收方法论、上游兼容（6 条） |

## 七、复现命令

```bash
pnpm install
pnpm verify                     # typecheck + 105 例单测 + 23/23 验收

# 真实上游联调（可选，需实例）
cd /tmp && git clone --depth=1 https://github.com/Tencent/WeKnora.git
cd WeKnora && SKIP_FRONTEND=1 make build-lite && cp .env.lite.example .env.lite
node <repo>/scripts/dev-mock-llm.mjs 19001 &
set -a && . ./.env.lite && set +a && SSRF_WHITELIST_EXTRA=127.0.0.1 ./weknora-lite &
WEKNORA_BASE_URL=http://127.0.0.1:8080 WEKNORA_TOKEN=<token> npx vitest run tests/live-upstream.test.ts

# 桌面端真实启动
pnpm mobile:build && cd src-tauri && cargo build && ./target/debug/weknoraq

# 鸿蒙工具链核对
scripts/check-ohos-toolchain.sh --advisory
```
