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

# 给 WebView 初始化留出时间
sleep 12

PID="$(pgrep -f "weknoraq$" | head -1 || true)"
if [ -z "$PID" ]; then
  echo "FAIL: 进程未存活（启动即退出）"
  echo '--- log ---'
  cat "$LOG"
  exit 1
fi
echo "进程存活：PID=$PID"

if grep -qE 'panicked at|error while running' "$LOG"; then
  echo "FAIL: 日志出现 panic"
  echo '--- log ---'
  cat "$LOG"
  kill "$PID" 2>/dev/null || true
  exit 1
fi

echo '--- log（前 40 行）---'
head -40 "$LOG"
echo '--- end ---'

# 清理（appindicator/托盘可能留下子进程）。
# 注意：pkill 可能连带结束本脚本所在的进程组，导致 step 以 143 退出，
# 所以这里只按精确路径清理、全部忽略失败，并显式 exit 0。
kill "$PID" 2>/dev/null || true
sleep 1
pkill -f 'target/debug/weknoraq' 2>/dev/null || true

echo "PASS: 桌面端启动成功（进程存活、无 panic）"
exit 0
