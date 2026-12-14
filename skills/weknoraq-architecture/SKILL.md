---
name: weknoraq-architecture
version: 0.1.0
description: WeKnoraQ 跨平台客户端架构约束。当在本仓库新增原生能力、新增平台适配、改 API 地址解析、或需要判断某功能该放哪个包时使用，确保不破坏共享核心与上游兼容。
tools:
  - grape
---

# WeKnoraQ 跨平台架构

## 何时用

- 要给客户端加一个新原生能力（通知、托盘、剪贴板、文件夹监听…）
- 要新增/修改平台适配（web / wails / tauri / harmony）
- 要改 API 地址解析、鉴权、多实例逻辑
- 要判断一段代码该落在 `packages/*` 还是 `mobile/` / `src-tauri/`

## 分层铁律（依赖只能向下）

```
mobile/ (Vue+TDesign)   frontend/ (上游 Web UI)
        ↓
packages/core  packages/renderer      ← 共享业务
        ↓
packages/api-client                   ← 共享协议（无 DOM / 无框架）
packages/platform                     ← 原生端口（无业务）
        ↓
src-tauri/                            ← 宿主（无业务判断）
```

禁止：
- `api-client` 里出现 `window` / `document` / `localStorage` / `invoke`
- `platform` 里出现知识库、会话、RAG 等业务概念
- `src-tauri` 里判断“是否已登录”“该不该发请求”
- `mobile/` 里直接 `fetch` 拼地址、直接把 API Key 写 localStorage

## 新增原生能力的六步

1. `packages/platform/src/types.ts`：加 `PlatformCapability` 成员与 `PlatformAdapter` 方法
2. 四个适配器分别实现：不支持就返回 `false` / `null`，**不要 throw**（前端据此降级）
3. `src-tauri/src/commands.rs`：加 `#[tauri::command]`，在 `lib.rs` 的 `invoke_handler` 注册
4. `src-tauri/capabilities/default.json`：只补最小权限（不要 `*`）
5. `scripts/acceptance.mjs`：加一条断言（文件存在 + 关键符号）
6. `docs/desktop-parity.md`：更新能力矩阵（未真机验证前不要写 ✅）

命令名必须三处一致：`commands.rs` ↔ `tauri.ts` ↔ 调用点。

## 多实例与凭据

- 实例是核心抽象：`InstanceRegistry`（`packages/api-client/src/instance.ts`）
- `normalizeServerUrl`：补协议、去尾斜杠、拒绝内嵌凭据/查询串/锚点
- 凭据只进 `SecretsVault`，持久化文档里只留 `secretRef`，保证导出实例列表不泄露密钥
- 新增字段时先考虑：它属于实例元数据，还是凭据？（后者走 vault）

## 判定该放哪里

| 问题 | 答案 |
| --- | --- |
| 两个端都要用？ | `packages/core` |
| 只跟协议/网络有关？ | `packages/api-client` |
| 涉及系统能力（文件、通知、窗口）？ | `packages/platform` + `src-tauri` |
| 只是布局/交互差异？ | `mobile/`（桌面端复用上游） |
| 需要改上游页面？ | 不改，改适配层接线点（见 `docs/desktop-parity.md`） |

## 交付前自检

```bash
pnpm typecheck && pnpm test && pnpm acceptance
cd src-tauri && cargo fmt --all -- --check && cargo check --all-targets
```

任一项红都不算完成；不要通过删断言或跳过测试来变绿。
