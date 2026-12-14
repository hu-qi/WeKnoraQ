# 架构说明

## 分层

```
┌─────────────────────────────────────────────────────────────┐
│  mobile/  (Vue 3 + TDesign Mobile)   frontend/ (上游 Web UI) │  ← 分端 UI
├─────────────────────────────────────────────────────────────┤
│  packages/core      会话状态机 · 知识库服务 · 应用上下文      │  ← 共享业务
│  packages/renderer  Markdown / 表格 / Mermaid / 引用解析      │
├─────────────────────────────────────────────────────────────┤
│  packages/api-client  多实例 · HTTP · SSE · 对话流 · 接口路径  │  ← 共享协议
│  packages/platform    PlatformAdapter × 4（web/wails/tauri/ohos）│
├─────────────────────────────────────────────────────────────┤
│  src-tauri/  原生命令 · 权限 · 六平台构建配置                 │  ← 宿主
├─────────────────────────────────────────────────────────────┤
│  WeKnora Server (Go: RAG · Agent · Wiki · MCP · Skills)      │  ← 上游不动
└─────────────────────────────────────────────────────────────┘
```

依赖方向严格单向：`mobile/frontend → core/renderer → api-client → platform → 容器`。
`api-client` 不知道平台存在，`platform` 不知道业务存在，`src-tauri` 不做业务判断。

## 关键设计

### 1. 服务实例是核心抽象，不是配置项

上游前端把 API 地址交给构建期 `BASE_URL`（`frontend/src/utils/api-base.ts`），这在浏览器里成立，
在独立 App 里必然失败。因此实例被建模为一等公民：

```ts
interface WeKnoraInstance {
  id: string; name: string; serverUrl: string;
  authType: 'password' | 'api-key';
  tenantId?: string;
}
```

- **规范化**：`normalizeServerUrl` 补协议、去尾斜杠、拒绝内嵌凭据与查询串；
- **去重**：同一服务地址不允许重复登记；
- **凭据分离**：明文凭据写入 `SecretsVault`，持久化文档里只有 `secretRef`，
  因此导出实例列表不会带走密钥；
- **持久化端口**：`InstanceStorage` 由平台实现（Web → localStorage，Tauri → `store_*` 命令）。

### 2. SSE 是增量解析器，不是一次性响应

`parseSseBuffer(buffer)` 返回 `{ events, rest }`：跨 chunk 边界、CRLF、多行 `data:`、
注释心跳（`:` 开头）都能正确处理。`iterateSse` 把 `ReadableStream` 转成 async generator，
`SseClient` 负责指数退避重连（`backoffDelay` 带抖动，避免多端同时重连打爆服务端）。

小程序的实现是「收完整响应再解析」，所以移动端只要做到真增量就已经超越。

### 3. 会话状态机与 UI 解耦

`Conversation.send()` 负责消息序列、增量合并、引用去重、错误标记，并保证：

- 流式中途失败 → 最后一条消息标记 `error`，`lastRetryableQuery()` 返回可重试输入；
- `abort()` 保留已收到内容，不丢用户可用的部分结果；
- 非流式（`stream: false`）复用同一条增量通道，行为一致。

移动端 `stores/chat.ts` 与桌面端 store 都只是薄包装，不重复实现状态逻辑。

### 4. 原生能力唯一端口

```ts
interface PlatformAdapter {
  supports(capability): boolean;
  selectFiles / saveFile / openExternal
  secureGet / secureSet / secureDelete
  notify / share / setTheme
  windowState / minimize / toggleMaximize / close
  createInstanceStorage / createSecretsVault
}
```

四种实现的能力集不同，用 `supports()` 显式声明：

| 能力 | Web | Wails | Tauri | Harmony 手机 | Harmony PC |
| --- | --- | --- | --- | --- | --- |
| file-select | ✅ | ✅ | ✅ | ✅ | ✅ |
| file-read | ❌（selectFiles 直读字节） | ✅ | ✅ | ✅ | ✅ |
| file-save | ✅ | ✅ | ✅ | ✅ | ✅ |
| file-drop | ✅（HTML5 drop） | — | ✅（`tauri://drag-drop`） | ❌ | ✅ |
| secure-storage | ❌（降级 localStorage） | ✅ | ✅ | ✅ | ✅ |
| notification | 权限内 | ✅ | ✅ | ✅ | ✅ |
| share | Web Share API | 部分 | ❌（前端降级复制） | ✅ | ❌ |
| clipboard | ✅（受限，需用户手势） | — | ✅（插件） | ✅（原生侧） | ✅ |
| window-control | ❌ | ✅ | ✅ | ❌ | ✅ |
| multi-window | 新标签页降级 | — | ✅（`open_window`） | ❌ | ✅ |
| tray | ❌ | — | ✅ | ❌ | ✅ |
| global-shortcut | ❌ | — | ✅（含 ⌘⇧Space 浮窗） | ❌ | ✅ |
| folder-watch | ❌ | — | ✅（notify + 自动入库） | ❌ | ✅ |
| screenshot | ❌ | — | ✅（系统截图工具） | ❌ | ✅（原生侧） |

`assertMobileBaseline()` 用这张表反过来校验「移动端功能基线是否可达成」——
它会让 WebAdapter 明确失败（缺 secure-storage），从而暴露降级陷阱。

### 5. 鸿蒙的两种落地方式

- **首选**：Tauri `feat/open-harmony` 分支 → 复用 `TauriAdapter`，`kind: 'harmony'`；
- **保底**：ArkTS + ArkWeb 容器 → `HarmonyAdapter`，通过 request/response 消息协议调用原生能力
  （`{ id, method, args }` → `handleResponse({ id, ok, data, error })`），带 15s 超时，
  不支持的窗口能力按 `deviceType` 直接跳过。

两者共用同一份移动端产物，切换容器不需要改业务代码。详见 [harmony.md](harmony.md)。

## 数据流：一次移动端提问

```
ChatView (输入)
  → stores/chat.send(query)
    → core.Conversation.send()
      → api-client.streamChat()
        → SseClient → POST {instance.serverUrl}/api/v1/chat/stream
          ← SSE: {"content":"…"} / {"references":[…]} / event: done
        ← toDelta() 归一化为 {type:'text'|'reference'|'done'|'error'}
      ← 消息增量写回，onUpdate(messages)
    → Pinia ref 更新 → 模板增量重渲染（打字机效果）
  → 引用折叠面板渲染（annotateCitations 生成序号）
```

## 为什么不选 Flutter / React Native

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| Tauri + 鸿蒙适配层 | 推荐 | 复用 Vue 前端与 TDesign 体系，容器轻 |
| Flutter | 不推荐 | 需重写全部 UI（Markdown/Mermaid/Office 预览都要重做） |
| React Native | 不推荐 | 同上，且与 Vue 生态无法复用 |
| Electron | 不推荐 | 移动端覆盖不足、体积大 |

最大优势不是 Rust，而是**直接复用现有 Web 前端**。
