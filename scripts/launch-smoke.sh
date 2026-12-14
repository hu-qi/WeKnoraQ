#!/usr/bin/env bash
# 桌面端启动 smoke：真实启动二进制，确认进程存活且没有 panic。
#
# 用法：scripts/launch-smoke.sh [二进制路径]（Linux 用 xvfb 提供虚拟显示）
#
# 判定标准：
#   1. 进程在 12 秒后仍存活（不是启动即崩）；
#   2. 日志里没有 "panicked at" / "error while running"；
# 只做「能起来」的验证，不做交互验证——交互需要人，不在 CI 里假装。

set -uo pipefail

BIN="${1:-./target/debug/weknoraq}"
if [ ! -x "$BIN" ]; then
  echo "FAIL: 找不到可执行文件 $BIN"
  exit 1
fi

LOG="$(mktemp -t weknoraq-smoke.XXXXXX.log)"
echo "启动 $BIN（日志 $LOG）"

if command -v xvfb-run >/dev/null 2>&1; then
  echo "使用 xvfb-run 提供虚拟显示"
  xvfb-run -a "$BIN" >"$LOG" 2>&1 &
else
  echo "无 xvfb，直接启动（需要 DISPLAY）"
  "$BIN" >"$LOG" 2>&1 &
fi
WRAPPER_PID=$!

# 给 WebView 初始化留出时间
sleep 12

# 注意：$WRAPPER_PID 是 xvfb-run，不是应用本身；杀掉它会连带终止本脚本（表现为 143）。
# 因此这里按二进制路径找真正的应用进程。
APP_PID="$(pgrep -f "target/debug/weknoraq$" | head -1 || true)"
[ -z "$APP_PID" ] && APP_PID="$(pgrep -f "weknoraq$" | head -1 || true)"

if [ -z "$APP_PID" ]; then
  echo "FAIL: 进程未存活（启动即退出）"
  echo '--- log ---'
  cat "$LOG"
  exit 1
fi
echo "进程存活：PID=$APP_PID"

if grep -qE 'panicked at|error while running' "$LOG"; then
  echo "FAIL: 日志出现 panic"
  echo '--- log ---'
  cat "$LOG"
  kill -TERM "$APP_PID" 2>/dev/null || true
  exit 1
fi

echo '--- log（前 40 行）---'
head -40 "$LOG"
echo '--- end ---'

# 只终止应用本身；xvfb-run 会随应用退出而结束，交给 runner 清理 orphan。
# 这里所有清理都忽略失败，且显式 exit 0，避免清理动作污染判定结果。
kill -TERM "$APP_PID" 2>/dev/null || true
pkill -f 'target/debug/weknoraq' 2>/dev/null || true

echo "PASS: 桌面端启动成功（进程存活、无 panic）"
exit 0
