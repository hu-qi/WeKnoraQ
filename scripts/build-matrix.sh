#!/usr/bin/env bash
# 六平台构建矩阵入口。
#
# 用法：
#   scripts/build-matrix.sh mobile <platform>   # android | ios | ohos | windows | macos | linux
#   scripts/build-matrix.sh desktop <platform>
#
# 设计原则：移动端产物来自 mobile/，桌面端产物来自上游 frontend/（需先同步），
# 两者共用同一个 src-tauri 宿主与同一套原生命令。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TARGET="${1:-}"
PLATFORM="${2:-}"

if [[ -z "$TARGET" || -z "$PLATFORM" ]]; then
  echo "usage: $0 <mobile|desktop> <android|ios|ohos|windows|macos|linux>" >&2
  exit 2
fi

CONFIG_ARGS=()
if [[ "$TARGET" == "desktop" ]]; then
  CONFIG_ARGS=(--config src-tauri/tauri.desktop.conf.json)
  if [[ ! -d frontend ]]; then
    echo "frontend/ 不在仓库中：请先同步上游 https://github.com/Tencent/WeKnora 的 frontend 目录" >&2
    exit 3
  fi
fi

build_mobile() {
  pnpm --filter @weknoraq/mobile build
}

case "$TARGET:$PLATFORM" in
  mobile:android)
    build_mobile
    pnpm exec tauri android build "${CONFIG_ARGS[@]}"
    ;;
  mobile:ios)
    build_mobile
    pnpm exec tauri ios build "${CONFIG_ARGS[@]}"
    ;;
  mobile:ohos)
    build_mobile
    # 鸿蒙走社区 feat/open-harmony 分支的工具链；容器与命令保持不变。
    echo "[ohos] 使用 Tauri OHOS 分支工具链构建 HAP（详见 docs/harmony.md）"
    pnpm exec tauri ohos build "${CONFIG_ARGS[@]}"
    ;;
  desktop:windows|desktop:macos|desktop:linux)
    pnpm -C frontend build
    pnpm exec tauri build "${CONFIG_ARGS[@]}"
    ;;
  mobile:windows|mobile:macos|mobile:linux)
    build_mobile
    pnpm exec tauri build "${CONFIG_ARGS[@]}"
    ;;
  desktop:android|desktop:ios|desktop:ohos)
    echo "桌面配置不支持移动目标：请使用 $0 mobile $PLATFORM" >&2
    exit 4
    ;;
  *)
    echo "unknown target/platform: $TARGET/$PLATFORM" >&2
    exit 5
    ;;
esac

echo "[build-matrix] done: $TARGET/$PLATFORM"
