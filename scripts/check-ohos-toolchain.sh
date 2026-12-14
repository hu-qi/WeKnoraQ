#!/usr/bin/env bash
# 鸿蒙工具链校验：把 docs/harmony-toolchain.md 的锁定表变成可执行检查。
#
# 用法：
#   scripts/check-ohos-toolchain.sh              # 有缺失项时非零退出
#   scripts/check-ohos-toolchain.sh --advisory   # 只报告，不阻断（CI 用）
#
# 设计原则：检查不到就如实报「缺失」，绝不在缺环境时输出通过。

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADVISORY=0
[ "${1:-}" = "--advisory" ] && ADVISORY=1

PASS=0
FAIL=0
WARN=0

ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$1"; PASS=$((PASS + 1)); }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; FAIL=$((FAIL + 1)); }
warn() { printf '  \033[33mTODO\033[0m  %s\n' "$1"; WARN=$((WARN + 1)); }

echo "== 鸿蒙工具链校验 ($([ $ADVISORY -eq 1 ] && echo advisory || echo strict)) =="
echo

echo "[1] Tauri 版本锁定"
if [ -f "$ROOT/src-tauri/Cargo.lock" ]; then
  TAURI_VER="$(awk '/^name = "tauri"$/{getline; print $3; exit}' "$ROOT/src-tauri/Cargo.lock" | tr -d '"')"
  if [ "$TAURI_VER" = "2.13.1" ]; then
    ok "tauri crate = $TAURI_VER"
  else
    bad "tauri crate = ${TAURI_VER:-unknown}（锁定值应为 2.13.1）"
  fi
else
  bad "缺少 src-tauri/Cargo.lock"
fi

CLI_VER="$(node -e "
const fs=require('fs');
const p=JSON.parse(fs.readFileSync('$ROOT/package.json','utf8'));
const v=(p.devDependencies&&p.devDependencies['@tauri-apps/cli'])||(p.dependencies&&p.dependencies['@tauri-apps/cli'])||'';
console.log(String(v).replace(/^[\^~]/,''));
" 2>/dev/null)"
if [ "$CLI_VER" = "2.13.1" ]; then
  ok "@tauri-apps/cli = $CLI_VER"
else
  bad "@tauri-apps/cli = ${CLI_VER:-未声明}（锁定值应为 2.13.1）"
fi
echo

echo "[2] Rust 目标"
if command -v rustup >/dev/null 2>&1; then
  if rustup target list --installed 2>/dev/null | grep -qx 'aarch64-unknown-linux-ohos'; then
    ok "aarch64-unknown-linux-ohos 已安装"
  else
    warn "aarch64-unknown-linux-ohos 未安装 → rustup +nightly target add aarch64-unknown-linux-ohos"
  fi
  if rustup target list 2>/dev/null | grep -q 'aarch64-unknown-linux-ohos'; then
    ok "工具链认识该目标（Tier 3，需 nightly）"
  else
    bad "当前 rustup 不认识 aarch64-unknown-linux-ohos"
  fi
else
  bad "未安装 rustup"
fi
echo

echo "[3] 产物形态"
if grep -q 'crate-type = \["staticlib", "cdylib", "rlib"\]' "$ROOT/src-tauri/Cargo.toml" 2>/dev/null; then
  ok "crate-type 含 staticlib/cdylib/rlib（鸿蒙需要 staticlib）"
else
  bad "src-tauri/Cargo.toml 的 crate-type 不符合鸿蒙要求"
fi
echo

echo "[4] Node / pnpm"
NODE_MAJOR="$(node -v 2>/dev/null | sed 's/^v\([0-9]*\).*/\1/')"
if [ "$NODE_MAJOR" = "22" ]; then ok "Node $(node -v)"; else bad "Node ${NODE_MAJOR:-missing}（锁定 22.x）"; fi
PNPM_MAJOR="$(pnpm -v 2>/dev/null | cut -d. -f1)"
if [ "$PNPM_MAJOR" = "12" ]; then ok "pnpm $(pnpm -v)"; else bad "pnpm ${PNPM_MAJOR:-missing}（锁定 12.x）"; fi
echo

echo "[5] OpenHarmony SDK（本机实测锁定 API 26 / HarmonyOS 26.0.0）"
SDK_HOME="${DEVECO_SDK_HOME:-${OHOS_SDK_HOME:-/Applications/DevEco-Studio.app/Contents/sdk/default}}"
if [ -n "$SDK_HOME" ] && [ -d "$SDK_HOME" ]; then
  ok "SDK 目录存在：$SDK_HOME"
  PKG=""
  for candidate in "$SDK_HOME"/sdk-pkg.json "$SDK_HOME"/default/sdk-pkg.json \
                   "$SDK_HOME"/*/oh-uni-package.json "$SDK_HOME"/default/oh-uni-package.json \
                   "$SDK_HOME"/openharmony/ets/oh-uni-package.json; do
    [ -f "$candidate" ] && PKG="$candidate" && break
  done
  if [ -n "$PKG" ]; then
    API="$(node -e "try{const j=require('$PKG');const d=j.data||j;console.log(d.apiVersion||'')}catch(e){console.log('')}" 2>/dev/null)"
    if [ -n "$API" ]; then
      if [ "$API" -ge 26 ] 2>/dev/null; then
        ok "SDK apiVersion = $API（锁定 ≥26）"
      elif [ "$API" -ge 14 ] 2>/dev/null; then
        warn "SDK apiVersion = $API（本机实测基线 26，低版本需确认插件兼容）"
      else
        bad "SDK apiVersion = $API（锁定 ≥26）"
      fi
    else
      warn "读不到 apiVersion，请人工核对 $PKG"
    fi
  else
    warn "未找到 sdk-pkg.json / oh-uni-package.json，无法确认 API 版本"
  fi
else
  warn "未找到 DevEco SDK（设置 DEVECO_SDK_HOME 后重试）"
fi

if command -v hvigorw >/dev/null 2>&1; then
  HV="$(hvigorw --version 2>/dev/null | head -1)"
  case "$HV" in
    6.*) ok "hvigorw $HV（锁定 6.x）" ;;
    *)   warn "hvigorw ${HV:-unknown}（本机实测基线 6.24.2）" ;;
  esac
else
  warn "未找到 hvigorw（随 DevEco Studio 提供）"
fi

# 移植仓库 commit 标记：由人工在可达网络下取得后填入
MARKER="$ROOT/docs/harmony-toolchain.md"
REV_LINE="$(grep -m1 '^OHOS_TAURI_REV:' "$MARKER" 2>/dev/null || true)"
if [ -z "$REV_LINE" ]; then
  warn "docs/harmony-toolchain.md 缺少 OHOS_TAURI_REV 标记行"
elif printf '%s' "$REV_LINE" | grep -q '待填入'; then
  warn "Tauri 鸿蒙移植仓库 commit 未锁定（见 docs/harmony-toolchain.md 第二节）"
else
  ok "移植仓库 commit 已记录：$(printf '%s' "$REV_LINE" | cut -d: -f2- | xargs)"
fi
echo

echo "== 小结：PASS=$PASS FAIL=$FAIL TODO=$WARN =="
if [ "$FAIL" -gt 0 ] && [ "$ADVISORY" -eq 0 ]; then
  echo "严格模式下有 $FAIL 项失败。补齐后重跑，或用 --advisory 只看报告。"
  exit 1
fi
if [ "$WARN" -gt 0 ]; then
  echo "有 $WARN 项待锁定/待安装，按上面提示补齐即可（不影响 CI）。"
fi
exit 0
