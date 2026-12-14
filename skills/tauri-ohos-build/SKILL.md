---
name: tauri-ohos-build
version: 0.1.0
description: 用 Tauri 2 构建鸿蒙手机/平板/PC 客户端（含 feat/open-harmony 与 ArkTS+ArkWeb 双路线）。当需要把 Vue 前端打包成 HAP、排查鸿蒙原生能力缺失、或切换鸿蒙容器方案时使用。
tools:
  - grape
---

# Tauri 鸿蒙构建与适配

## 两条路线，先试 A

| 路线 | 做法 | 何时用 |
| --- | --- | --- |
| A（首选） | Tauri `feat/open-harmony` 分支（tauri/wry/tao/cargo-mobile2） | 默认先试，成功则零业务改动 |
| B（保底） | ArkTS + ArkWeb 容器，JSBridge 调原生 | A 在流式/文件/安全存储/生命周期不达标时 |

切换不动业务代码，只换容器与注入的桥接对象。

## 路线 A 的构建

```bash
# 1. 按社区文档安装 OHOS SDK + hvigor + Tauri OHOS CLI（版本要锁定，别用 latest）
# 2. 构建前端产物
pnpm --filter @weknoraq/mobile build
# 3. 构建 HAP
pnpm exec tauri ohos build            # 或本仓库封装
scripts/build-matrix.sh mobile ohos
# 4. 装到真机
hdc list targets
hdc install -r src-tauri/gen/ohos/entry/build/default/outputs/default/*-signed.hap
```

`src-tauri/gen/ohos/` 是生成物，不入库。

## 路线 B 的协议

JS 侧已实现（`packages/platform/src/harmony.ts`），ArkTS 侧需要实现这些方法：

```jsonc
// JS → ArkTS
{ "id": "h_1", "method": "secure.set", "args": { "key": "token", "value": "…" } }
// ArkTS → JS（原生回调里调用 adapter.handleResponse）
{ "id": "h_1", "ok": true, "data": null }
{ "id": "h_1", "ok": false, "error": "权限被拒绝" }
```

必须实现的方法：`file.select`、`file.save`、`browser.open`、`secure.get|set|delete`、
`notify.show`、`share.send`、`theme.set`、`store.get|set`（`window.*` 仅 PC）。

超时 15s，超时会 reject —— 原生侧一定要回包，否则前端卡在 pending。

## 能力差异（别一概而论）

| 能力 | 鸿蒙手机 | 平板 | 鸿蒙 PC |
| --- | --- | --- | --- |
| 安全存储 | HUKS / 分布式 KV | ✅ | ✅ |
| 系统分享 | ✅ | ✅ | ❌ |
| 窗口控制 | ❌ | ❌ | ✅ |
| 跨设备接续 | P2 | P2 | P2 |

`HarmonyAdapter.supports()` 已按 `deviceType` 区分，不要在业务层写 `if (isHarmony)`。

## 已知坑（社区记录 + 本项目结论）

1. `tauri-plugin-dialog` / `notification` 在 OHOS 上的可用性需实测，不要假设与桌面一致
2. ArkWeb 长时间 SSE 在后台/息屏可能被挂起：需要 `keepAlive` 或前后台切换时重连
3. `file.save` 用 base64 传大文件有内存压力（>10MB 建议临时 URI）
4. 自动更新、深链、系统托盘在 OHOS 上有适配限制，先不纳入验收
5. HAP 签名需华为开发者证书 —— 属发布期任务，不进 CI

## 验收（真机，逐条打勾才算过）

- [ ] 鸿蒙手机安装启动，进入连接页
- [ ] 鸿蒙 PC 启动，窗口最小化/最大化/关闭正常
- [ ] SSE 流式对话息屏 30s 后恢复，不丢消息
- [ ] 系统分享到备忘录成功
- [ ] 安全存储重启后凭据仍可读，且不出现在普通存储文件里

未完成上述验证前，文档与 PR 里不得写“鸿蒙已适配完成”。
