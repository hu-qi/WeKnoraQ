# WeKnoraQ · WeKnora Cross Platform

**一套业务代码，多平台客户端。** 基于 [Tauri 2](https://tauri.app) 把腾讯 WeKnora 从 Web AI 知识平台扩展为全终端 AI 知识工作台。

| 终端 | 功能基线 | 产品定位 |
| --- | --- | --- |
| 鸿蒙手机 / Android / iOS | 对齐并超越微信小程序 | 随身 AI 知识助手 |
| 鸿蒙平板 | 移动端 + 部分桌面能力 | 移动知识工作台 |
| 鸿蒙 PC / Windows / macOS / Linux | 对齐并超越 Web 端 | 完整 AI 知识工作台 |

## 为什么不是重写

上游 WeKnora 已有完整的 Vue 3 + TypeScript 前端（含 Markdown、Mermaid、PDF/Office 预览、聊天、终端），重写前端的成本远大于容器化。因此本仓库只做三件事：

1. **抽出共享核心**（`packages/`）：实例管理、HTTP、SSE、知识库、会话状态机、Markdown 解析；
2. **统一原生能力端口**（`PlatformAdapter`）：Web / Wails / Tauri / 鸿蒙四种实现，业务代码不感知容器；
3. **提供 Tauri 宿主**（`src-tauri/`）：六平台构建产物，桌面端复用上游 `frontend/`，移动端使用本仓库 `mobile/`。

## 仓库结构

```
WeKnoraQ/
├── packages/
│   ├── api-client/     # 多实例注册表、HTTP、SSE、对话流、接口路径
│   ├── platform/       # PlatformAdapter：web / wails / tauri / harmony
│   ├── core/           # 知识库服务、会话状态机、应用上下文
│   └── renderer/       # Markdown / 表格 / Mermaid / 引用解析
├── mobile/             # 移动端应用（Vue 3 + TDesign Mobile，底部导航）
├── frontend/           # 上游 Web 前端同步位（桌面端复用，见其 README）
├── src-tauri/          # Tauri 2 宿主：原生命令、权限、六平台配置
├── scripts/            # 构建矩阵、验收脚本
├── tests/              # 共享包单测（Node 环境，无需浏览器）
├── docs/               # 架构、阶段、验收、鸿蒙、上游兼容
└── .github/workflows/  # CI：类型 + 单测 + 验收 + Rust + 配置一致性
```

## 快速开始

```bash
pnpm install

pnpm typecheck        # 共享包类型检查
pnpm test             # 单元测试（SSE / 实例 / 平台 / 会话 / Markdown）
pnpm acceptance       # 8 + 8 MVP 验收清单 → docs/acceptance-report.md
pnpm verify           # 以上三项串联
```

移动端开发：

```bash
pnpm mobile:dev       # http://localhost:5174
pnpm mobile:build     # 产出 mobile/dist，供 Tauri 加载
```

Tauri 宿主：

```bash
pnpm exec tauri dev                              # 移动端形态
pnpm exec tauri dev --config src-tauri/tauri.desktop.conf.json   # 桌面端形态
scripts/build-matrix.sh mobile android           # 六平台构建矩阵
```

## 核心设计决策

**URL 不再依赖同源部署。** 上游用 `import.meta.env.BASE_URL` 推导 API 地址，独立 App 必须支持任意服务地址：

```ts
const registry = new InstanceRegistry({
  storage: platform.createInstanceStorage(),
  vault: platform.createSecretsVault(),   // 凭据与业务数据分离
});
await registry.add({ serverUrl: 'weknora.example.com', authType: 'api-key', apiKey: 'sk-...' });
```

**流式是增量解析，不是整包解析。** 小程序收完整响应后再解析 SSE；这里用逐块解析 + 指数退避重连：

```ts
const { events, rest } = parseSseBuffer(chunk);   // 跨 chunk 边界安全
const state = await new SseClient({ url, maxAttempts: 3, onEvent }).connect();
```

**原生能力走唯一端口。** 业务代码只依赖 `PlatformAdapter`，四种容器各自实现：

```
PlatformAdapter
├── WebAdapter      # 浏览器降级（含 PWA）
├── WailsAdapter    # 保留官方桌面端
├── TauriAdapter    # Windows / macOS / Linux / Android / iOS
└── HarmonyAdapter  # 鸿蒙手机 / 平板 / PC（ArkWeb JSBridge）
```

## 验收

`pnpm acceptance` 把对话中约定的 MVP 清单变成可执行断言，并**诚实区分**三类判定：

- `automated` —— CI 可客观验证（接口、状态机、配置、命令、权限）；
- `manual` —— 必须真机确认（鸿蒙手机/PC 启动、系统分享、生物识别）；
- `upstream` —— 由上游 Web 前端保证（完整路由、模型设置界面）。

报告落在 `docs/acceptance-report.md`，CI 会作为 artifact 上传。当前状态见 [docs/acceptance.md](docs/acceptance.md)。

## 尚未验证的部分

本仓库未与具体上游版本做端到端联调，也未在六平台真机上运行。接口路径（`packages/api-client/src/endpoints.ts`）与鸿蒙工具链都按约定实现，接入真实实例前请先过一遍 [docs/upstream-compat.md](docs/upstream-compat.md) 的核对清单。

## License

与上游保持一致，见仓库根目录 `LICENSE`（同步上游后补入）。
