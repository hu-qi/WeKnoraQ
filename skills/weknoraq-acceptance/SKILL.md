---
name: weknoraq-acceptance
version: 0.1.0
description: 用可执行断言给跨平台客户端做验收，并把“无法自动验证”的项诚实标记为 manual/upstream。当需要判定交付是否通过、补验收断言、或避免“口头通过”时使用。
tools:
  - grape
---

# WeKnoraQ 验收方法论

## 核心原则：三类判定，不混算

| 判定 | 含义 | 阻塞 CI |
| --- | --- | --- |
| `automated` | CI 能客观断言（文件、导出符号、配置项、单测行为） | 是 |
| `manual` | 只能真机确认（启动、息屏后 SSE、系统分享、签名） | 否 |
| `upstream` | 由上游 Web 前端保证（完整路由、模型设置界面） | 否 |

把 manual/upstream 混进 automated，会让“验收通过”变成一句空话。

## 执行

```bash
pnpm acceptance     # → docs/acceptance-report.md，automated 未通过则退出码 1
pnpm verify         # typecheck + test + acceptance
```

## 写一条验收断言的格式

在 `scripts/acceptance.mjs` 的 `ITEMS` 里追加：

```js
{
  id: 'm9',
  scope: 'mobile',          // mobile | desktop | arch
  title: '离线缓存最近会话',
  mode: 'automated',        // 必须真实可判定
  checks: [
    { file: 'packages/core/src/index.ts', contains: ['cacheSessions'] },
    { file: 'tests/core.test.ts', contains: ['离线缓存'] },
  ],
}
```

规则：
- `contains` 只选**承载语义的锚点**（导出名、命令名、配置键），不要选注释里的词
- 断言要能覆盖“行为”就加单测，而不是只查字符串
- 做不到自动判定就老实标 `manual` / `upstream`，并在 `note` 里写清谁来验

## 拒绝虚假通过

以下行为一律视为破坏验收：
- 为让 CI 变绿删除/放宽断言
- 把真机项标成 automated
- 在文档里把“未验证”写成“已验证”
- 只跑 acceptance 不跑单测（行为回归查不出来）

## 当前基线

- 移动端 8 项：全部有 automated 断言（真机启动的“运行”环节属 manual）
- 桌面端 8 项：5 automated + 3 upstream
- 工程底座 5 项：全部 automated
- 单测 72 个用例覆盖 SSE / 实例 / HTTP / 平台适配 / 会话状态机 / Markdown 解析

## 交付话术

通过时说清三件事：
1. automated 全部通过（数字）
2. 哪些项仍是 manual / upstream，由谁在什么条件下验
3. 已知缺口（例如原生文件字节上传链路未完成），不隐瞒
