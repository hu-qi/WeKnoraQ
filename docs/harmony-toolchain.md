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
