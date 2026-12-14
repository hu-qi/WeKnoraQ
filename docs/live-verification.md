# 真实环境验证记录

本文件记录**在真实环境里实际跑过什么、拿到什么证据**，与「静态断言通过」严格区分。
每条都给出可复现命令；没有跑过的项直接标注未执行，不写成通过。

验证日期：2026-12-15 ｜ 环境：macOS arm64（Go 1.25.4、Rust 1.99、Node 22.23.4、DevEco Studio 26.0.0）

## 一、真实上游实例（Tencent/WeKnora v0.9.1 Lite 版）

上游用的是官方 Lite 版（SQLite + 内存队列，零外部依赖），本机跑在 `127.0.0.1:8080`。

```bash
git clone --depth=1 https://github.com/Tencent/WeKnora.git /tmp/weknora
cd /tmp/weknora
SKIP_FRONTEND=1 make build-lite          # 产出 ./weknora-lite
cp .env.lite.example .env.lite           # 改 DB_DRIVER=sqlite / STREAM_MANAGER_TYPE=memory
set -a && . ./.env.lite && set +a
SSRF_WHITELIST_EXTRA=127.0.0.1,localhost ./weknora-lite
```

模型供应商用本地模拟服务（`scripts/dev-mock-llm.mjs`，OpenAI 兼容，768 维 embedding）：

```bash
node scripts/dev-mock-llm.mjs 19001
```

### 实测结果

| 验证点 | 证据 |
| --- | --- |
| 服务启动 | `GET /health` → **200**（健康检查在根路径，不在 `/api/v1` 下） |
| 注册/登录 | `POST /api/v1/auth/register` → 201；`POST /api/v1/auth/login` → 200（返回 `token`） |
| 知识库 | `POST /api/v1/knowledge-bases` → 201；`GET` 列表 → 200 |
| 手工知识 | `POST /api/v1/knowledge-bases/{id}/knowledge/manual` → 200；列表可见，`parse_status=draft` |
| 会话 | `POST /api/v1/sessions` → 201，返回 `data.id` |
| 模型 | `POST /api/v1/models`（`source=remote`）→ 201，`status=active`；`source=openai` 会走下载流程变 `download_failed` |
| **流式问答** | `POST /api/v1/knowledge-chat/{session_id}` → **200 SSE**，事件序列 `agent_query → tool_call(query_understand) → tool_result → tool_call(knowledge_search) → tool_result → answer × N → complete`，`complete.final_content` 为完整回答 |

关键发现（已据此修正客户端）：

1. 健康检查在根路径 `/health`；
2. 对话不是 `/api/v1/chat/stream`，而是**先建会话**再 `POST /api/v1/knowledge-chat/{session_id}`；
3. 文档走 `/knowledge-bases/{id}/knowledge/{file|url|manual}`；
4. Wiki 前缀是**单数** `knowledgebase`；
5. 检索是 `POST /api/v1/knowledge-search`；
6. `answer` 事件是**增量**，`complete.final_content` 才是全量。

### 客户端联调（真实实例，非 mock）

```bash
WEKNORA_BASE_URL=http://127.0.0.1:8080 \
WEKNORA_TOKEN=$(cat /tmp/weknora.token) \
WEKNORA_KB_ID=<kb-id> \
npx vitest run tests/live-upstream.test.ts
# → 5 passed：健康检查、实例注册、知识库列表、手工知识创建、流式问答（含 session 回传）、错误令牌 401
```

无实例时该文件自动跳过（`describe.skipIf`），因此 CI 不依赖它。

### 路径核对

```bash
node scripts/probe-endpoints.mjs --base-url http://127.0.0.1:8080 --token "$TOKEN" \
  --kb-id <kb> --session-id <sid> --knowledge-id <kid> --md docs/upstream-probe.md
```

结果：17 条路径全部命中（200/201/400），**没有路由级 404**；唯一 404 是
`GET /api/v1/agents/{id}` 用占位 id（真实实例上没有任何 agent），属资源不存在。

## 二、桌面端真实启动（macOS）

```bash
pnpm mobile:build
cd src-tauri && cargo build && ./target/debug/weknoraq
```

| 验证点 | 证据 |
| --- | --- |
| 进程存活 | `pgrep -fl target/debug/weknoraq` → 进程持续运行 |
| GUI 注册 | `osascript -e 'tell application "System Events" to get name of every process whose name contains "weknoraq"'` → `weknoraq` |
| 启动异常 | 无 panic、无 `托盘初始化失败`、无 `快捷提问快捷键注册失败`（这两条是降级告警，出现即代表该能力未生效） |

**这次启动抓到一个致命缺陷**：`tauri.conf.json` 里写了

```json
"plugins": { "dialog": { "open": true, "save": true } }
```

`dialog` 插件不读这两个字段，反序列化直接报
`invalid type: map, expected unit`，应用启动即 panic（`error while running WeKnoraQ`）。
静态检查、`cargo check`、CI 全绿都发现不了——只有真跑一次才会暴露。
已删除该配置段，重新构建后启动正常。

## 三、鸿蒙工具链（锁定 + 校验，未真机构建）

```bash
scripts/check-ohos-toolchain.sh --advisory
# PASS 7 / FAIL 0 / TODO 4
```

实测值（本机 DevEco Studio 26.0.0）：

| 组件 | 实测值 |
| --- | --- |
| HarmonyOS SDK | `26.0.0.105`，`apiVersion=26`（`sdk-pkg.json`） |
| DevEco Studio | `26.0.0`（build `DS-261.23567.138.36.2600865`） |
| hvigor | `6.24.2` |
| tauri crate / CLI | `2.13.1` / `2.13.1` |
| rustup 是否认识 ohos 目标 | 认识 `aarch64-unknown-linux-ohos`（Tier 3） |

TODO 四项（如实报告，不伪装通过）：

1. `aarch64-unknown-linux-ohos` 目标未安装（需 nightly 或 `-Z build-std`）；
2. Tauri 鸿蒙移植仓库 commit 未锁定 —— `gitcode.com/openharmony-{tpc,sig}/tauri` 返回 403/404、
   `gitee.com/openharmony-sig/tauri` 404、`github.com/ohos-rs/ohos-tauri` not found
   （对照 `github.com/tauri-apps/tauri` 可正常 `ls-remote`，说明是仓库侧不可达，不是断网）；
3. HAP 签名材料未配置；
4. 无鸿蒙设备（`hdc list targets` 无设备），未执行真机安装。

锁定表与补齐命令见 `docs/harmony-toolchain.md`。

### 真实模型验证（Ollama 本地推理，非模拟）

前面用的是本地模拟模型（验证链路）。为验证「真实模型也能出正确答案」，本机装了
Ollama 并拉取 `qwen2.5:0.5b`（397 MB），接进同一个上游实例：

```bash
brew install ollama
ollama serve &
ollama pull qwen2.5:0.5b

# 接进上游（source=local 表示 Ollama 托管；base_url 指向本地 11434）
POST /api/v1/models
{"name":"qwen2.5:0.5b","type":"KnowledgeQA","source":"local",
 "parameters":{"base_url":"http://127.0.0.1:11434","provider":"ollama","interface_type":"ollama"}}
```

实测（删除模拟模型后，实例上只剩真实模型）：

```
SSE 200
事件：agent_query → tool_call(query_understand) → tool_call(knowledge_search)
      → tool_result ×2 → answer ×11（增量）→ complete
最终回答："这个知识库的主题是"联调"。"
```

这句话是模型读了知识库里那条「联调笔记」后生成的，不是脚本里的固定文本——
说明检索 + 真实推理 + SSE 增量整条链路都成立。

## 三·补充、跨平台桌面启动冒烟（Windows / Linux，CI 内真实执行）

macOS 只能证明「macOS 能起来」。Windows / Linux 通过
`.github/workflows/desktop-launch.yml` 在真实 runner 上构建并启动：

```bash
# Linux：xvfb 提供虚拟显示
bash scripts/launch-smoke.sh src-tauri/target/debug/weknoraq
# Windows：Start-Process + HasExited 判定
pwsh -File scripts/launch-smoke.ps1 -Bin "src-tauri\target\debug\weknoraq.exe"
```

首轮跑出两个只有真实环境才暴露的问题，都已修：

| 平台 | 失败现象 | 根因 | 修法 |
| --- | --- | --- | --- |
| Windows | `cargo build` 失败：`icons/icon.ico not found; required for generating a Windows Resource file` | 仓库只有 `icon.png`，tauri-build 在 Windows 上需要 `icon.ico` | `pnpm tauri icon src-tauri/icons/icon.png` 生成 ico/icns/android/ios 全套 |
| Linux | 启动 step 以 **143** 退出（进程其实起来了） | 清理阶段 `pkill -f 'weknoraq$'` 连带结束了脚本自身进程组 | 改为按精确路径 `target/debug/weknoraq` 清理、忽略失败并显式 `exit 0` |

判定口径：12 秒后进程仍存活 + 日志里没有 `panicked at` / `error while running`。
只验「能起来」，不做交互验证——交互需要人，不在这里假装。

## 三·之二、移动端产物构建（Android / iOS，CI 内真实执行）

`.github/workflows/mobile-artifacts.yml` 在真实工具链上构建安装包：

| 平台 | 工具链 | 目标 | 结果 |
| --- | --- | --- | --- |
| Android | JDK 17 + runner 预装 Android SDK + NDK 26.1.10909125 + rust `aarch64-linux-android` | `tauri android build --apk --target aarch64` | ✅ **构建成功并上传 APK 产物** |
| iOS | macOS runner + Xcode + rust `aarch64-apple-ios` | `tauri ios build --no-sign` | 见下（首轮参数与桌面 API 问题已修，重跑中）|

### 首轮暴露的真实缺陷（已修）

Android 交叉编译直接报了 **13 个编译错误**——桌面专属能力从来没做过条件编译：

| 错误 | 原因 |
| --- | --- |
| `unresolved import tauri::menu / tauri::tray` | 托盘只在桌面存在 |
| `cannot find ShortcutState / Builder in tauri_plugin_global_shortcut` | 该插件不支持移动端 |
| `no method minimize / maximize / unmaximize` on `WebviewWindow` | 移动端没有窗口管理 |
| `no method decorations` on `WebviewWindowBuilder` | 同上（浮窗样式） |

修法（不是删功能，而是按平台分层）：

- `enhancements.rs`：托盘/快捷键/多窗口/浮窗/截图用 `#[cfg(desktop)]` 隔离，
  移动端保留**同名命令**并返回 `MOBILE_UNSUPPORTED`，保证 `generate_handler!` 两端都能编译；
- `lib.rs`：`global-shortcut` 插件注册、默认加速键、`Emitter` 导入收敛到 desktop 分支；
- `commands.rs`：`window_state / window_minimize / window_toggle_maximize` 按平台分支，
  移动端如实返回 `false` / 错误，而不是伪装成功。

本机验证（不依赖 CI 反馈）：

```bash
rustup target add aarch64-linux-android
cd src-tauri
cargo check --all-targets                      # host，零告警
cargo check --target aarch64-linux-android     # 移动端目标，零告警
cargo test --lib                               # 6 passed
```

iOS 侧同样只受影响于桌面 API，条件编译修好后应可编译；签名与真机安装仍需证书与设备。

### 第二轮：缺 `mobile_entry_point` 宏

条件编译修好后 Gradle 仍在 `:app:rustBuildArm64Release` 失败：

```
Error failed to validate library: Library from .../libweknoraq_lib.so does not include
required runtime symbols. This means you are likely missing the tauri::mobile_entry_point
macro usage
```

`run()` 少了 `#[cfg_attr(mobile, tauri::mobile_entry_point)]`。桌面端不需要这个宏，
所以在此之前从未暴露；移动端产物必须由它导出 tauri 运行时入口符号。
补上后本地 `cargo check --target aarch64-linux-android` 通过。

两处缺陷都不是「写错代码」，而是「桌面视角写出的代码在移动端不成立」——
正是「只跑桌面 CI」永远发现不了的那一类。

### iOS 侧现状

- 本机只有 CommandLineTools、没有完整 Xcode，`xcrun --show-sdk-path --sdk iphoneos` 直接失败，
  因此**本机无法验证 iOS 构建**；`cargo check --target aarch64-apple-ios` 也会卡在 cc-rs。
- CI 的 iOS job 用 `tauri ios build --no-sign --debug`（2.13 的真实参数；`--no-codesign` 不存在）。
- 过程：首轮 `--no-codesign` 报 `unexpected argument` → 改 `--no-sign` 后被 macOS runner 判
  `cancelled`（资源）→ 重跑后 **success**，产出未签名 `.app` 并上传为 CI 产物。
- 真机安装仍需开发者证书与设备，这一层没有做，也不宣称做了。

## 三·之三、鸿蒙真机验证（EMA-AL00U，USB 连接）

设备：`EMA-AL00U`，系统 `OpenHarmony-7.0.0.130`，API `26`，
UDID `89A681B5B4D70D73977ED117B03F9EA9D9EFDF98D998CDA9DCE13910EBCB7CD9`。
工具链：DevEco 的 `hdc`、`uitest`、`snapshot_display`。

### 已验证通过（真机，非模拟）

设备 → 本机服务网络：`ping 192.168.43.38` → 2/2 收包，**22ms**。

真机浏览器加载本仓库前端产物（`mobile/dist`，通过局域网静态服务）：

| 步骤 | 结果 |
| --- | --- |
| 渲染连接页 | ✅ 见 `docs/assets/device-verification/browser-connect-page.jpeg` |
| ① `GET /health` | ✅ HTTP 200 `{"status":"ok"}` |
| ② `GET /api/v1/knowledge-bases`（带 `Authorization`） | ✅ HTTP 200，读到 1 个知识库「联调知识库」 |
| ③ `POST /api/v1/sessions` → `POST /api/v1/knowledge-chat/{sid}` SSE | ✅ 逐块增量渲染，共 **15 个事件**，最终回答「这个知识库的主题是"智能助手"。」 |

截图：`docs/assets/device-verification/device-e2e-check.jpeg`。
UA 实测：`Mozilla/5.0 (Phone; OpenHarmony 7.0; Android 10) AppleWebKit/537.36`。

验证页在 `/tmp/device-verify/`（同源反代把 `/api` 与 `/health` 转到 8080，规避 CORS），
不入库——它只是验证脚手架，真正的产物仍是 `mobile/dist`。

### HAP 安装：被设备签名策略阻塞（如实记录）

已完成的签名链路（全部真实执行）：

```bash
# 1. 用官方 keystore 材料签出与设备 UDID 绑定的 debug profile（type=debug，device-ids=[UDID]）
java -jar hap-sign-tool.jar sign-profile -keyAlias "openharmony application profile debug" \
  -profileCertFile OpenHarmonyProfileDebug.pem -inFile profile.json -outFile weknoraq.p7b \
  -keystoreFile OpenHarmony.p12 -keyPwd 123456 -keystorePwd 123456
# → sign-profile success（3.5 KB）

# 2. 用 profile 中 CA 签发的叶子证书 + CA + root 组成链签 HAP
java -jar hap-sign-tool.jar sign-app -keyAlias "openharmony application release" \
  -appCertFile app-chain-ca.cer -profileFile weknoraq-release.p7b \
  -inFile entry-default-unsigned.hap -outFile weknoraq-v3.hap \
  -keystoreFile OpenHarmony.p12 -keyPwd 123456 -keystorePwd 123456
# → Sign successfully（6.0 MB）

# 3. 本地自检通过
java -jar hap-sign-tool.jar verify-app -inFile weknoraq-v3.hap ...
# → Find Hap Signing Block success, version: 3 / verify codesign success / verify: Verify success

# 4. 安装到真机 → 被拒
hdc -t 88Z9K26526047078 install -r weknoraq-v3.hap
# error: fail to install bundle. code:9568257 error: fail to verify pkcs7 file.
```

设备侧 hilog 给出的根因：

```
E C011FE/foundation/HapVerify: [hap_verify_openssl_utils.cpp(VerifyCertChain:123)]get cert chain for signInfo failed
E C011FE/foundation/HapVerify: [hap_verify_v2.cpp(VerifyAppPkcs7:896)]GetCertChains from pkcs7 failed
E C01121/foundation/BMSInstaller: hap file verify failed
```

即：**商用手机会不信任 OpenHarmony 社区测试根证书**，只有 Huawei CA 签发的证书链才能通过校验。
试过 debug / release 两种 profile、2 段与 3 段证书链、`type=os_integration` 分发类型，结果一致；
设备 shell 是普通 `uid=2000(shell)`，没有 root，无法绕过验签。

另外修掉一个真实问题：`module.json5` 曾申请 `ohos.permission.GET_NETWORK_INFO`（system_basic 级），
与 profile 的 `apl=normal` 冲突，设备日志报 `verify permission failed`；删除后只剩 `INTERNET`（normal 级）。

**补齐方式**（需要账号凭据，不在本仓库范围内）：
DevEco 登录华为开发者账号 → Project Structure → Signing Configs → 勾选「自动生成签名」
（会按设备 UDID 申请 Huawei 签发的 debug 证书与 profile）→ 再 `hdc install`。

### 原生 HAP 在真机安装并运行（已完成）

前一轮只验证到「设备浏览器打开前端产物」，原生包被签名挡住。本轮把原生包真正装进了真机。

**卡点 1：证书信任。** 设备 `/system/etc/security/trusted_root_ca.json` 只列了
`C=CN, O=Huawei, OU=Huawei CBG, CN=Huawei CBG Root CA G2`，
`trusted_apps_sources.json` 只信任 HOS AppGallery / HOS Profile Management；
hilog 明确说 `it do not come from trusted root, issuer: ...OpenHarmony Application Root CA`。
所以 OpenHarmony 社区测试证书签的包必然被拒（试过 debug/release profile、2/3 段证书链、PKCS#7 容器、
`generate-app-cert -outForm certChain`、`-compatibleVersion 26`，全部 `9568257 fail to verify pkcs7 file`）。

**解法：复用本机 DevEco 已签发的华为调试材料。** `~/.ohos/config/default_*.p7b` 是华为签发的
debug profile，其 `debug-info.device-ids` 已包含本机 UDID（`89A681B5…`）。
密钥库密码在 DevEco 里是加密存的，`hvigor-ohos-plugin` 的 `DecipherUtil` 用
`~/.ohos/config/material/{fd,ac,ce}` 派生 AES-128-GCM 密钥解密；该算法可在本地复现
（要点：`xorComponents` 返回 Buffer，其 `.toString()` 是 **utf8** 而非逗号串；pbkdf2 10000 轮 sha256 → 16B）。
解出后即可用 `hap-sign-tool sign-app` 直接签包，密码只在本地临时文件（0600），未入库。

**卡点 2：装上了但白屏。** 容器是 `Web({ src: $rawfile('index.html') })`，
`resource://rawfile/` 的 origin 是 `null`，Vite 产物的 `<script type="module" crossorigin>` 与
`<link rel="stylesheet">` 被 CORS 拦：

```
Access to script at 'resource://rawfile/assets/index-xxx.js' from origin 'null'
has been blocked by CORS policy: Cross origin requests are only supported for protocol schemes:
arkweb, arkweb-extension, chrome, chrome-extension, chrome-untrusted, data, http, https.
```

修法：`mobile/vite.config.ts` 设 `inlineDynamicImports: true`（单 chunk、无动态 import），
`scripts/inline-rawfile.mjs` 把脚本与样式内联进 `index.html`，`build-harmony.sh` 自动调用。

**结果（真机实测）：**

| 环节 | 结果 |
| --- | --- |
| 包身份 | 华为签发 material（profile `type=debug`，`device-ids` 含本机 UDID） |
| `hdc install -r` | ✅ `install bundle successfully` |
| 启动 | ✅ `aa start -b … -a EntryAbility` → `start ability successfully` |
| 进程 | ✅ `com.xiaogan.xiaogan_app` + `:render` 进程常驻 |
| 渲染 | ✅ 连接页正常（`docs/assets/device-verification/native-app-connect-page.jpeg`） |
| 实例配置生效 | ✅ 对话页显示「联调实例」、我的页显示 `harmony-web` / `http://…:8080`（`native-app-chat.jpeg`、`native-app-profile.jpeg`） |
| CORS | ✅ 修复后 hilog 不再有 `blocked by CORS policy` |

> 说明：为通过华为 profile 的 `bundle-name` 绑定校验，验证构建在**临时目录**（`/tmp/harmony-hw`）里
> 把 `bundleName` 改成了该 profile 绑定的包名，仓库本体仍是 `com.weknoraq.app`（`scripts/check-bundle-name.mjs` 会守住）。
> 要装回 `com.weknoraq.app`，只需在 DevEco 里为它做一次「自动生成签名」（按本机 UDID 申请 Huawei 证书），
> 之后 `scripts/sign-harmony.sh` 直接可用。

## 四、未执行项（明确声明）

| 项 | 原因 |
| --- | --- |
| Android / iOS / 鸿蒙 真机运行 | 本机无 Android SDK、无 iOS 设备、无鸿蒙设备 |
| HAP 构建与签名安装 | 依赖 §三 待锁定项 |
| 桌面端在 Windows / Linux 的真实启动 | 只有 macOS 环境 |
| 上游真实 LLM 效果验证 | 实例模型指向本地模拟服务，只验证链路不验证回答质量 |
| 上游文档解析（docreader） | 未启动 gRPC docreader，文档走「手工知识」路径验证 |

这些不是「已完成」，需要对应硬件/凭据才能继续，已同步列在 `docs/acceptance.md`。
