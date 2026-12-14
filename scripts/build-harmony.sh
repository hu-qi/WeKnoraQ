#!/usr/bin/env bash
# 鸿蒙 HAP 构建：把前端产物塞进 rawfile，再交给 DevEco 的 hvigorw 打包。
#
# 用法：
#   scripts/build-harmony.sh                 # 未签名 HAP（本机可立即验证）
#   HVIGORW=/path/to/hvigorw scripts/build-harmony.sh
#
# 说明：
# - 这里构建的是「Web 容器壳」：业务逻辑全在 mobile/dist，鸿蒙侧只做窗口 + Web 组件；
# - 未签名是预期行为（hvigor 会打印 `No signingConfig found for product default`），
#   真机安装需要 DevEco 里配置 .p12/.cer/.p7b，见 docs/harmony-toolchain.md；
# - 不依赖 Tauri 的 ohos 移植仓库，因此本脚本不阻塞于该仓库是否可达。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HVIGORW="${HVIGORW:-$(command -v hvigorw || echo /Users/huqi/Soft/harmonyos/command-line-tools/bin/hvigorw)}"

if [ ! -x "$HVIGORW" ]; then
  echo "找不到 hvigorw：$HVIGORW（设置 HVIGORW 环境变量指向 DevEco 的命令行工具）" >&2
  exit 1
fi

echo "== 1/3 构建前端产物 =="
pnpm --filter @weknoraq/mobile build

echo "== 2/3 同步 rawfile =="
RAWFILE="$ROOT/harmony/entry/src/main/resources/rawfile"
rm -rf "$RAWFILE"
mkdir -p "$RAWFILE"
cp -R "$ROOT/mobile/dist/." "$RAWFILE/"

# ArkWeb 用 resource://rawfile/ 加载页面，origin 为 null，外部 ESM/CSS 会被 CORS 拦成白屏。
# 把单 chunk 的脚本与样式内联进 index.html（mobile/vite.config.ts 已设 inlineDynamicImports）。
node "$ROOT/scripts/inline-rawfile.mjs" "$RAWFILE"
echo "rawfile 大小：$(du -sh "$RAWFILE" | cut -f1)"

echo "== 3/3 hvigorw assembleHap =="
cd "$ROOT/harmony"
"$HVIGORW" --mode module -p product=default assembleHap --no-daemon

echo
echo "产物："
find "$ROOT/harmony/entry/build" -name '*.hap' -exec ls -lh {} \; 2>/dev/null || echo '未找到 .hap'
echo
echo "未签名 HAP 可用于本机验证打包链路；真机安装需在 DevEco 配置签名后再执行 hdc install。"
