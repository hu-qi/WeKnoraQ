# 验收说明与当前状态

## 怎么验

```bash
pnpm acceptance     # 生成 docs/acceptance-report.md
pnpm verify         # typecheck + test + acceptance
```

CI 里同一套断言在 `.github/workflows/ci.yml` 的 `js` job 执行，报告作为 artifact 上传。

## 三类判定（这是本仓库的方法论核心）

| 判定 | 含义 | 是否阻塞 CI |
| --- | --- | --- |
| `automated` | CI 能客观断言：文件存在、关键符号导出、配置项正确、单测覆盖行为 | 是（必须全绿） |
| `manual` | 只能真机确认：启动、SSE 长时间连接、系统分享、生物识别、签名 | 否，报告中列出 |
| `upstream` | 由上游 Web 前端保证：完整路由、模型设置界面、Wiki 页面 | 否，报告中列出 |

把 `manual` / `upstream` 混进 `automated` 会让“通过验收”变成一句空话，
所以脚本对三类分别统计，缺文件时直接 FAIL 并打印缺失项。

## 当前状态

见 `docs/acceptance-report.md`（由脚本生成，CI 每次刷新）。基线结论：

- **移动端 8 项**：全部有 automated 断言；其中「真机运行」的启动环节属 manual。
- **桌面端 8 项**：5 项 automated，3 项标记 upstream（完整路由、Wiki 页面、模型设置界面），
  因为这些页面上游已有，本仓库的职责是把它们接上，而不是重写。
- **工程底座 5 项**：平台适配层、共享核心、凭据分离、CI 门禁、上游兼容策略，全部 automated。

## 单测覆盖的行为

| 文件 | 覆盖 |
| --- | --- |
| `tests/instance.test.ts` | 地址规范化、去重、凭据不进持久化文档、重载恢复、删除时清凭据、损坏数据容错 |
| `tests/sse.test.ts` | 跨 chunk 拼接、CRLF、注释心跳、无空行结尾、退避上限、重连次数与状态流转 |
| `tests/http.test.ts` | Bearer / X-Tenant-ID 注入、凭据函数刷新、JSON 序列化、4xx/5xx 归一化、raw 模式 |
| `tests/chat-delta.test.ts` | 文本/引用/结束/错误的归一化，未知事件返回 null |
| `tests/platform.test.ts` | 四适配器能力矩阵、Tauri 命令名、鸿蒙请求响应协议与超时、Web 降级、**read_file 读取字节/超限拒绝、全局快捷键注册与事件、文件夹监听启停** |
| `tests/core.test.ts` | 知识库载荷兼容、分页参数、流式增量合并、引用去重、错误可重试、非流式一致、reset、**选文件→读字节→上传全链路（含失败隔离）**、**会话快照往返与未完成消息降级** |
| `tests/renderer.test.ts` | 代码块/mermaid/表格/列表/引用/分隔线、行内标记、引用序号映射 |
| `src-tauri` 内联测试 | 文件名净化（路径穿越、空名）、快捷键加速键解析（合法/非法） |

## 手工验收（需要在真机执行，逐条打勾后再声称完成）

### 鸿蒙

- [ ] 鸿蒙手机（HarmonyOS 5+）安装并启动，进入连接页
- [ ] 鸿蒙 PC 启动，窗口最小化/最大化/关闭正常
- [ ] SSE 流式对话在息屏 30s 后恢复，不丢消息
- [ ] 系统分享可把当前回答分享到备忘录

### Android / iOS

- [ ] Android 14+ 安装启动，键盘弹起时输入框不被遮挡
- [ ] iOS 17+ 安装启动，安全区（home indicator）不压住底部导航
- [ ] 文件选择可拿到相册/文件管理器内容

### Windows / macOS

- [ ] 完整 Web 路由可达（知识库、Wiki、Agent、Skills、MCP、设置）
- [ ] 文件拖拽上传、导出正常
- [ ] 系统通知在后台可见
- [ ] 多实例切换后 API 请求指向正确实例（抓包确认）

### 服务端联调

- [ ] `docs/upstream-compat.md` 的核对表逐条填完
- [ ] 401 时提示重新登录而不是空白页
- [ ] 配额/限流错误能在 UI 上显示并可重试

## 已知缺口（不隐瞒）

1. 本地 Lite（sidecar）仅预留 `lite` feature（P2）；
2. `apps`/`wiki` 等页面在移动端未实现（桌面端与上游职责）；
3. **真机未验证**：六平台启动、息屏后 SSE、系统分享、托盘/快捷键/浮窗在各桌面环境的表现、
   系统截图工具（macOS `screencapture` / Windows PowerShell / Linux `gnome-screenshot`）的可用性、HAP 签名；
4. **真实上游实例未连接**：契约级联调已自动化（7 例），`scripts/probe-endpoints.mjs` 需在实际实例上跑一次；
5. 剪贴板采集只处理文本（图片剪贴板未接）；截图依赖系统工具，缺失时给出明确错误而不是静默失败。

已完成（此前列为缺口）：原生文件字节上传、会话历史本地持久化、托盘 / 全局快捷键 / 文件夹监听、
多窗口、快捷问答浮窗、剪贴板采集、屏幕截图入库、文件拖拽上传、文件夹监听自动入库、
客户端 ↔ 上游契约联调。
