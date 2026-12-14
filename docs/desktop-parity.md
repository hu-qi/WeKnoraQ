# 桌面端对齐 Web 的接线点

桌面端目标：**不删减任何 Web 功能**，并补充原生增强。实现方式是复用上游 `frontend/`，
只改两处适配代码。本文说明这两处怎么改，以及为什么不能改更多。

## 唯一允许的两处改动

### 1. API 地址改由实例注册表提供

上游 `frontend/src/utils/api-base.ts`：

```ts
// 改前：依赖构建期 BASE_URL，只在同源部署时正确
export function getApiBaseUrl(): string {
  return (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '');
}
```

改后：

```ts
import { useInstanceStore } from '@weknoraq/core';

export function getApiBaseUrl(): string {
  const instance = useInstanceStore().activeInstance;
  return instance?.serverUrl ?? '';
}
```

同时 Axios / SSE / WebSocket / 文件下载 / 鉴权请求统一走 `WeKnoraHttpClient`，
避免每处各拼一次地址。

### 2. 原生能力改走适配器端口

上游前端直接调 `frontend/wailsjs` 的 Go 绑定（窗口控制、拖拽、主题同步）。
桌面端不是 Wails，移动端更不是，因此统一收敛：

```ts
// 改前
import { WindowMinimise } from '../../wailsjs/runtime/runtime';
WindowMinimise();

// 改后（容器无关）
import { platform } from '@weknoraq/platform';
await platform.minimize();
```

启动时注入对应桥接对象即可切换容器：

| 容器 | 注入的全局对象 |
| --- | --- |
| Tauri | `window.__WEKNORA_TAURI__ = { invoke }`（`withGlobalTauri` 时自动补齐） |
| Wails | `window.__WEKNORA_WAILS__ = { call }` |
| 鸿蒙 | `window.__WEKNORA_HARMONY__ = { postMessage }` |
| 浏览器 | 无需注入，自动降级 `WebAdapter` |

## 为什么不改业务组件

- 上游每次发版都会动 `views/`、`components/`，改得越多合并冲突越多；
- 适配层是**稳定面**：只要 `PlatformAdapter` 端口不变，上游 UI 怎么改都能用；
- 桌面端验收项 2/3/6（完整路由、Wiki、模型设置）由上游保证，本仓库只保证“能接上”。

## 桌面端原生增强（相对 Web 的能力矩阵）

| 能力 | Web | 桌面目标 | 本仓库状态 |
| --- | --- | --- | --- |
| 多实例管理 | 依赖访问地址 | 原生支持 | ✅ 已实现 |
| 文件拖拽上传 | 浏览器内 | 系统级拖拽 | ✅ 已实现（`tauri://drag-drop` + HTML5 drop） |
| 全局快捷键 | 无 | 系统级唤起 | ✅ 已实现（`register_shortcut` + `weknoraq://shortcut`） |
| 多窗口 | 标签页 | 独立原生窗口 | ✅ 已实现（`open_window`，同产物多窗口） |
| 系统托盘 | 无 | 后台常驻 | ✅ 已实现（显示 / 快捷提问 / 退出） |
| 快捷问答浮窗 | 无 | 任意应用唤起 | ✅ 已实现（⌘⇧Space 置顶小窗 + 失焦隐藏） |
| 本地文件夹监听 | 受限 | 自动同步知识库 | ✅ 已实现（`notify` + `FolderIngestService` 自动入库） |
| 系统通知 | 受限 | 原生通知 | ✅ 已实现（`notify` 命令） |
| 剪贴板采集 | 受限 | 快速收藏 | ✅ 已实现（文本：URL 走导入，其它存为笔记） |
| 屏幕截图问答 | 受限 | 原生截图 + 多模态 | ✅ 已实现（系统工具截图 → 图片入库） |
| 本地 Lite 服务 | 依赖部署 | 一键启动 | `lite` feature 预留（P2） |

已实现的各项都在「我的 → 桌面增强」里有可达入口（快捷键、独立窗口、浮窗、剪贴板、
截图、监听目录 + 自动入库），不是只有接口没有入口。

「能力位已留」= `PlatformCapability` 已声明、适配器 `supports()` 已按平台区分、
但 Tauri 命令尚未实现。补实现时按 `AGENTS.md` 的「新增原生能力」路径走，
并在能力矩阵里改成 ✅ 之前先做真机验证。

## 构建

```bash
# 先同步上游前端
git fetch upstream --depth=1 && git checkout upstream/main -- frontend

pnpm -C frontend install
pnpm -C frontend build

pnpm exec tauri build --config src-tauri/tauri.desktop.conf.json
```

未同步 `frontend/` 时 `scripts/build-matrix.sh desktop <platform>` 以退出码 3 失败，
不会产出空白壳。
