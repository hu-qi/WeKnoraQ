# 鸿蒙工具链版本锁定

本文件把「鸿蒙构建到底依赖哪些版本」写成可核对清单。
**能验证的都给出验证命令与实测值；无法在本仓库环境确认的明确标注为待锁定，不假装通过。**

一键核对：

```bash
scripts/check-ohos-toolchain.sh              # 有 FAIL 时非零退出
scripts/check-ohos-toolchain.sh --advisory   # 只报告（CI 用）
```

## 一、已锁定（本机实测）

实测环境：macOS arm64，DevEco Studio 26.0.0（build `DS-261.23567.138.36.2600865`）。

| 组件 | 锁定值 | 来源 / 校验方式 |
| --- | --- | --- |
| `@tauri-apps/cli` | **2.13.1** | `package.json` devDependency（npm registry 实际版本）；脚本比对 |
| `tauri` crate | **2.13.1** | `src-tauri/Cargo.lock` 固定；脚本比对 |
| `tauri-build` | **2.x** | `src-tauri/Cargo.toml`；`cargo metadata` |
| Rust 目标 | **aarch64-unknown-linux-ohos** | `rustup target list` 认识（Tier 3）；脚本检查安装状态 |
| Rust 目标（备用） | armv7-unknown-linux-ohos / x86_64-unknown-linux-ohos | 同上 |
| HarmonyOS SDK | **26.0.0.105 / API 26** | `/Applications/DevEco-Studio.app/Contents/sdk/default/sdk-pkg.json`（`data.apiVersion=26`）；脚本读取 |
| DevEco Studio | **26.0.0** | `Info.plist` CFBundleShortVersionString |
| hvigor | **6.24.2** | `hvigorw --version`；脚本比对 6.x |
| 产物形态 | `staticlib` + `cdylib` + `rlib` | `src-tauri/Cargo.toml` 的 `[lib] crate-type`；脚本检查 |
| Node | **22.x** | 本机 v22.23.4 与 CI 一致；脚本比对 major |
| pnpm | **12.x** | 本机 12.26.0；脚本比对 major |

Tier 3 说明：`aarch64-unknown-linux-ohos` 不在 stable 预编译目标里，需要
`rustup +nightly target add aarch64-unknown-linux-ohos`，或对本 crate 用 `-Z build-std`。
脚本会在未安装时输出 TODO（而不是伪装成功）。

## 二、待锁定（本仓库环境确实拿不到）

<!-- check-ohos-toolchain.sh 读这一行判断移植仓库是否已锁定 -->
OHOS_TAURI_REV: 待填入

| 项 | 状态 | 为什么拿不到 | 补法 |
| --- | --- | --- | --- |
| Tauri 鸿蒙移植仓库 commit | **未锁定** | 本机网络下 `gitcode.com/openharmony-{tpc,sig}/tauri` 返回 403/404、`gitee.com/openharmony-sig/tauri` 404、`github.com/ohos-rs/ohos-tauri` not found —— 地址或权限不可用（对照：`github.com/tauri-apps/tauri` 可正常 `ls-remote`，说明是仓库侧问题而非断网） | 在可达网络下：`git ls-remote <repo> refs/heads/*` 记 commit，把上面 `OHOS_TAURI_REV` 改成实际值，脚本即判为已锁定 |
| HAP 签名材料 | **未锁定** | 需要华为开发者账号与 .p12 / .cer / .p7b | 按 DevEco 工程配置；凭据不入库 |
| 真机安装验证 | **未执行** | 无鸿蒙设备/模拟器连接（`hdc list targets` 无设备） | 连上设备后 `hdc install -r <hap>`，并在 `docs/acceptance.md` 手工清单打勾 |

## 三、构建流程

### 已实测：未签名 HAP 可构建

本机用 DevEco 命令行工具（hvigorw 6.24.2 + SDK 26.0.0.105）真实构建成功：

```bash
scripts/build-harmony.sh
# …
# > hvigor WARN: No signingConfig found for product default
# > hvigor BUILD SUCCESSFUL in 3 s 255 ms
# 产物：harmony/entry/build/default/outputs/default/entry-default-unsigned.hap（5.9 MB）
```

`harmony/` 是**壳工程**：ArkTS 侧只有一个 `Web` 组件加载 `entry/src/main/resources/rawfile/index.html`
（即 `mobile/dist` 的副本，由脚本同步），业务逻辑与桌面端/Web 端共用同一份产物，
不存在「三套实现各写一遍」。因此 HAP 构建**不依赖** Tauri 的 ohos 移植仓库是否可达。

构建中撞到并修掉的两处真实 schema 问题（hvigor 6.x）：

| 错误 | 原因 | 修法 |
| --- | --- | --- |
| `property name must be valid`（`app.products[0].buildOption.arkOptions`） | 6.x 不接受 `arkOptions.runtimeOnly` | 删除该字段 |
| `platform version '6.0.0' and API version '26' … do not match` | `compatibleSdkVersion` 必须与本机 `sdk-pkg.json` 的 `platformVersion` 对齐 | 改成 `"26.0.0(26)"` |

### 真机安装（签名链路已固化，但被设备证书策略阻塞）

```bash
scripts/build-harmony.sh          # 未签名 HAP
scripts/sign-harmony.sh           # 生成绑定设备 UDID 的 debug profile → 签 HAP → 自检 → 安装
scripts/sign-harmony.sh --sign-only   # 只签名不安装
```

实际执行结果（2026-12-15，设备 `EMA-AL00U` / OpenHarmony-7.0.0.130 / API 26）：

| 步骤 | 结果 |
| --- | --- |
| 生成绑定 UDID 的 debug profile | ✅ `sign-profile success` |
| 用 CA 签发叶子证书 + CA + root 组链签 HAP | ✅ `sign-app success`（6.0 MB） |
| 本地自检 | ✅ `verify-app success`（签名块 v3、codesign、permission 全通过） |
| `hdc install -r` | ❌ `code:9568257 fail to verify pkcs7 file` |

设备 hilog 给出的根因：

```
E HapVerify: get cert chain for signInfo failed
E HapVerify: GetCertChains from pkcs7 failed
```

即**商用手机会只信任 Huawei CA 签发的证书链**，OpenHarmony 社区测试根不被接受；
试过 debug / release 两种 profile、2 段与 3 段证书链，结果一致；设备 shell 为普通
`uid=2000(shell)`，无 root，无法绕过验签。

**补齐方式**（需要华为开发者账号，本仓库不持有凭据）：

1. DevEco 登录华为开发者账号 → Project Structure → Signing Configs → 勾选「自动生成签名」
   （按设备 UDID 申请 Huawei debug 证书与 profile）；
2. 把生成的 cert/profile/keystore 填进 `harmony/build-profile.json5` 的 `signingConfigs`，
   或直接用 `scripts/sign-harmony.sh --hap <Huawei 签名后的 HAP>`；
3. `hdc install -r` 即可安装。

顺带修掉一个真实问题：`module.json5` 曾申请 `ohos.permission.GET_NETWORK_INFO`（system_basic 级），
与 profile 的 `apl=normal` 冲突，设备日志报 `verify permission failed`；删掉后只剩
`ohos.permission.INTERNET`（normal 级）。



若要走「Tauri 原生（Rust）而非 Web 容器壳」的路线，需要 §二的移植仓库：

```bash
# 1. 前端产物（Tauri 的 frontendDist 指向 mobile/dist）
pnpm mobile:build

# 2. Rust 静态库（鸿蒙需要 staticlib）
rustup +nightly target add aarch64-unknown-linux-ohos
cd src-tauri
cargo +nightly build --target aarch64-unknown-linux-ohos --release

# 3. 用 Tauri 鸿蒙 CLI 生成/构建 HAP（依赖 §二 的移植仓库）
pnpm tauri ohos build --target aarch64

# 4. 签名安装
hdc install -r <生成的 .hap>
```

第 2 步产物名对应 `[lib] name = "weknoraq_lib"`；若移植仓库要求不同命名，只改 `[lib] name`，不动业务代码。

## 四、与 CI 的关系

CI 不构建 HAP（需要 DevEco + 签名 + 设备，凭据与成本都不适合公开 CI）。CI 只做与鸿蒙相关的两件事：

1. `cargo check --all-targets`（macOS/Linux runner）——保证 Rust 代码可编译；
2. `scripts/check-ohos-toolchain.sh --advisory` —— 报告工具链缺失项，不阻断。

真机构建、签名与安装属于发布前人工步骤，见 `docs/acceptance.md` 手工清单。
