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

# 注意：不能用 `pgrep -f 'target/debug/weknoraq'`——脚本自身的命令行恰好也以该路径结尾，
# 会匹配到自己，kill 之后脚本以 143 退出（首轮就是这么失败的）。
# 这里用「可执行文件名」精确匹配：pidof / pgrep -x 都只认进程名。
APP_PID="$(pidof weknoraq 2>/dev/null | awk '{print $1}' || true)"
[ -z "$APP_PID" ] && APP_PID="$(pgrep -x weknoraq 2>/dev/null | head -1 || true)"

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
# 清理同样用精确进程名（`pkill -f` 会匹配到本脚本的命令行而连带自杀）。
kill -TERM "$APP_PID" 2>/dev/null || true
pkill -x weknoraq 2>/dev/null || true

echo "PASS: 桌面端启动成功（进程存活、无 panic）"
exit 0
