---
name: sse-stream-client
version: 0.1.0
description: 实现与排查 WeKnora/LLM 的 SSE 流式对话客户端。当需要增量渲染、断线重连、引用溯源、异常恢复，或排查“回复一次性出现/卡住不结束/重连风暴”时使用。
tools:
  - grape
---

# SSE 流式客户端

## 何时用

- 要用流式方式渲染大模型回答（不是等完整响应再切分）
- 回答出现“一次性全部出现”“卡在生成中不结束”“断网后不恢复”
- 需要把引用/溯源信息随流推送

## 正确姿势：增量解析

```ts
import { parseSseBuffer, iterateSse, SseClient, toDelta } from '@weknoraq/api-client';

// 手动控制流时可逐块解析
let buffer = '';
for (const chunk of chunks) {
  buffer += chunk;
  const { events, rest } = parseSseBuffer(buffer);   // 跨 chunk 边界安全
  buffer = rest;
  for (const event of events) handle(event);
}

// 常规用法：客户端托管重连
const state = await new SseClient({
  url,
  maxAttempts: 3,
  onEvent: (event) => {
    const delta = toDelta(event.event, event.data);
    if (delta?.type === 'text') append(delta.text);
    if (delta?.type === 'reference') pushReference(delta.reference);
  },
  onError: (error, attempt) => log(error, attempt),
}).connect();   // 'closed' | 'failed'
```

## 必须覆盖的边界

| 场景 | 处理 |
| --- | --- |
| 事件被切在两个 chunk 之间 | `parseSseBuffer` 返回 `rest`，累积到下次 |
| CRLF（`\r\n\r\n`）分隔 | 正则 `\r?\n\r?\n` 已兼容 |
| 注释心跳 `: keep-alive` | 忽略，不当作事件 |
| 多行 `data:` | 用 `\n` 拼接 |
| 流结束时最后一条无空行 | `iterateSse` 收尾时补解析 |
| `[DONE]` / `event: done` / `{done:true}` | 统一归一化为 `{type:'done'}` |
| 网络中断 | `backoffDelay` 指数退避 + 抖动，避免多端同时重连 |

## 常见 bug 与根因

**回复一次性出现**：用了 `await response.text()` 再切分，或 `<pre>` 整块替换。
→ 必须是逐 chunk 读 `response.body` 并增量 append 到同一条消息。

**卡在“生成中”**：状态机只在收到 done 事件时置终态，流异常结束时没有兜底。
→ 结束后检查最终状态；`failed` 也要落到终态并给出可重试入口（`Conversation.lastRetryableQuery`）。

**重连风暴**：固定间隔无上限重试。
→ `maxAttempts` + 指数退避 + 抖动；用户主动 `abort()` 时不再重试。

**引用丢失**：只在最后一个事件里取引用。
→ 引用事件可能分散在流中，要逐条收集并按 id 去重。

## 验收断言

```bash
pnpm test -- tests/sse.test.ts tests/chat-delta.test.ts tests/core.test.ts
```

覆盖：跨 chunk 拼接、CRLF、无空行结尾、退避上限、重连次数与状态流转、
文本/引用/结束/错误归一化、失败后消息标记 error 且可重试。
