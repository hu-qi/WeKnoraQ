# AGENTS.md

本文件是给 AI Coding Agent（Codex / AtomCode / 其它）的工程约束。**改动前请先读完**。

## 项目定位

WeKnoraQ = WeKnora Cross Platform。基于 Tauri 2 的全平台 AI 知识工作台：

- **移动端**（鸿蒙手机 / Android / iOS）：对齐并超越微信小程序；
- **桌面端**（鸿蒙 PC / Windows / macOS / Linux）：对齐并超越 Web 端。

## 六条硬约束

1. **Upstream Friendly**：不重写官方 Vue 前端，不复制 `frontend/` 进来长期分叉。
   桌面端通过 `frontend/` 同步位复用上游产物；接线点只在适配层。
2. **Tauri First**：所有平台共用同一个 `src-tauri` 宿主与同一套原生命令；
   鸿蒙优先使用 Tauri `feat/open-harmony` 分支，保底方案才是 ArkTS + ArkWeb。
3. **HarmonyOS First-Class**：鸿蒙手机与鸿蒙 PC 是首批验收目标，不是最后移植。
   任何新增原生能力都必须同时考虑 `HarmonyAdapter` 的实现或降级。
4. **不维护两套业务逻辑**：移动端与桌面端共享 `packages/` 下的 api-client / core / renderer；
   分端只允许差异在 **布局** 与 **原生增强**。
5. **第一版只做远程连接模式**（Server-Client）。本地 Lite sidecar 属于 P2，
   通过 `src-tauri` 的 `lite` feature 开关，默认关闭。
6. **验收必须可判定**：新增能力要在 `scripts/acceptance.mjs` 里落一条断言，
   或明确标注为 `manual` / `upstream`，不允许“口头通过”。

## 分层与边界

| 层 | 目录 | 允许依赖 | 禁止 |
| --- | --- | --- | --- |
| 共享协议 | `packages/api-client` | 无（纯 TS） | DOM、Vue、Tauri API |
| 原生端口 | `packages/platform` | api-client | 业务逻辑、Vue 组件 |
| 业务核心 | `packages/core` | api-client、platform | 直接调 `invoke` / 直接读 `localStorage` |
| 渲染解析 | `packages/renderer` | 无 | DOM 操作 |
| 移动端 UI | `mobile/` | 以上全部 + TDesign Mobile | 直接拼 HTTP / 直接加密钥 |
| 宿主 | `src-tauri/` | — | 业务判断（只做能力暴露） |

`packages/*` 必须能在 Node 环境跑单测：这是 `pnpm test` 不需要浏览器就能覆盖 SSE 与平台适配的原因。

## 命名与代码风格

- TypeScript strict + `noUncheckedIndexedAccess`；不给 `any`，跨包边界用 `unknown` + 收窄函数。
- 包内相对导入**不带 `.js` 后缀**（tsc `Bundler` 解析 + vite 直接消费源码）。
- Tauri 命令名、平台适配方法名、`invoke` 参数名三者必须一致，改一处要同步三处：
  `src-tauri/src/commands.rs` ↔ `packages/platform/src/tauri.ts` ↔ `mobile/src/*`。
- 注释只解释「为什么」，不解释「做了什么」；中文注释与既有风格保持一致。

## 常见改动路径

**新增一个原生能力**（例如剪贴板监听）

1. `packages/platform/src/types.ts`：加 `PlatformCapability` 与 `PlatformAdapter` 方法；
2. 四个适配器各自实现，不支持就降级（返回 `false` / `null`，不要 throw）；
3. `src-tauri/src/commands.rs`：加 `#[tauri::command]`，在 `lib.rs` 注册；
4. `src-tauri/capabilities/default.json`：补最小权限；
5. `scripts/acceptance.mjs`：加断言；
6. `docs/desktop-parity.md`：更新能力矩阵。

**新增一个接口**：改 `packages/api-client/src/endpoints.ts`，并在 `docs/upstream-compat.md` 标注核对状态。

**新增页面（移动端）**：`mobile/src/views/` + `mobile/src/router/index.ts` + `mobile/src/i18n/index.ts` 补词条（zh-CN 与 en-US 都要）。

## 禁止事项

- 不要把 API Key 写进 `localStorage` 的明文键：走 `SecretsVault` / `secure_*`。
- 不要用 `unsafe-inline` 扩 CSP，也不要在生产 CSP 里加 `*`。
- 不要在 `src-tauri` 里做业务判断（例如“是否已登录”）。
- 不要为了让 CI 变绿而删除验收断言或跳过测试。
- 不要把未在真机验证的能力写成“已验证”。

## 验证命令

```bash
pnpm typecheck    # 共享包类型
pnpm test         # 单测
pnpm acceptance   # 8 + 8 清单
cd src-tauri && cargo fmt --all -- --check && cargo check --all-targets
```

真机验收（需人工）：见 `docs/acceptance.md` 的 manual 项。
