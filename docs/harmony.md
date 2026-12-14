# 鸿蒙（HarmonyOS）适配说明

鸿蒙手机、鸿蒙平板、鸿蒙 PC 均为一等支持平台，且**纳入首批验收**，不是最后移植。

## 两条路线

### 路线 A（首选）：Tauri feat/open-harmony

Tauri 官方组织的鸿蒙适配分支：`tauri` / `wry` / `tao` / `cargo-mobile2` 均有
`feat/open-harmony`（`feat/ohos`）分支。构建出 HAP 后由 ArkWeb 渲染同一份前端产物。

在本仓库里，路线 A **不需要改业务代码**：`TauriAdapter` 传 `kind: 'harmony'` 即可：

```ts
new TauriAdapter({ invoke, kind: 'harmony', platform: 'harmony-phone' });
```

### 路线 B（保底）：ArkTS + ArkWeb 容器

当路线 A 在流式对话、文件、安全存储、应用生命周期、窗口管理上不达标时切换。
前端与业务代码保持不变，只替换原生侧容器：

```ts
const adapter = new HarmonyAdapter({
  bridge: { postMessage: (msg) => webviewController.postMessage(msg) },
  deviceType: 'phone',   // 'phone' | 'tablet' | 'pc'
});
```

协议（request / response，带 15s 超时）：

```jsonc
// JS → ArkTS
{ "id": "h_1", "method": "secure.set", "args": { "key": "…", "value": "…" } }
// ArkTS → JS（原生回调里调用 adapter.handleResponse）
{ "id": "h_1", "ok": true, "data": null }
{ "id": "h_1", "ok": false, "error": "权限被拒绝" }
```

方法表（ArkTS 侧需实现）：

| method | args | 返回 |
| --- | --- | --- |
| `file.select` | `{ multiple, accept }` | `[{ name, size, mimeType, uri }]` |
| `file.save` | `{ name, base64 }` | 落盘路径 |
| `browser.open` | `{ url }` | null |
| `secure.get` / `secure.set` / `secure.delete` | `{ key, value? }` | string / null |
| `notify.show` | `{ title, body }` | null |
| `share.send` | `{ title, text, url }` | boolean |
| `theme.set` | `{ theme }` | null |
| `store.get` / `store.set` | `{ key, value? }` | string / null |
| `window.state` / `window.minimize` / `window.toggle_maximize` / `window.close` | — | 仅 `deviceType === 'pc'` 可用 |

## 能力差异

| 能力 | 鸿蒙手机 | 鸿蒙平板 | 鸿蒙 PC |
| --- | --- | --- | --- |
| 底部导航（单列） | ✅ | ✅ | 宽屏转双列（CSS 媒体查询 ≥900px） |
| 安全存储 | ✅ 分布式 KV / HUKS | ✅ | ✅ |
| 系统分享 | ✅ | ✅ | ❌ |
| 窗口控制 | ❌ | ❌ | ✅ |
| 剪贴板采集 | ❌ | ❌ | ✅（P1） |
| 跨设备接续 | P2 | P2 | P2 |

## 构建

```bash
# 路线 A（需先按社区文档安装 OHOS SDK 与 Tauri OHOS CLI）
scripts/build-matrix.sh mobile ohos

# 安装 HAP 到真机（hdc 需在 PATH）
hdc install -r src-tauri/gen/ohos/entry/build/default/outputs/default/entry-default-signed.hap
```

`src-tauri/gen/ohos/` 由工具链生成，不入库（见 `.gitignore`）。

## 未验证事项（不要在文档或 PR 里声称已通过）

1. **Tauri OHOS 分支的插件覆盖度**：`tauri-plugin-dialog` / `notification` 在 OHOS 上是否可用需实测，
   社区记录显示自动更新、深链、系统托盘存在适配限制；
2. **ArkWeb 的 SSE 行为**：长时间流式连接在后台/息屏后的行为需真机确认（涉及 `keepAlive`）；
3. **文件字节传输**：`file.save` 用 base64 传大文件会有内存压力，>10MB 建议走临时 URI；
4. **签名**：HAP 签名需华为开发者证书，属发布期任务。

## 参考工程

| 项目 | 参考价值 |
| --- | --- |
| ohos-tauri 组织 | 移植规范与构建流程 |
| DBX | Vue 3 + Vite + Tauri 2 的完整鸿蒙 PC 移植（含 SQLite、文件选择器） |
| TauriTavern | AI 对话类应用的鸿蒙手机适配 |
| CC Switch | Tauri v2 → HAP 的构建链路 |
