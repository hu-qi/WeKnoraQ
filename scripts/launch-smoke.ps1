# Windows 桌面端启动 smoke：真实启动 exe，确认进程存活且没有 panic。
#
# 用法：powershell -ExecutionPolicy Bypass -File scripts/launch-smoke.ps1 [-Bin <path>]

param(
  [string]$Bin = ".\target\debug\weknoraq.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $Bin)) {
  Write-Host "FAIL: 找不到可执行文件 $Bin"
  exit 1
}

$out = Join-Path $PWD "smoke-out.log"
$err = Join-Path $PWD "smoke-err.log"
$log = Join-Path $PWD "smoke-launch.log"

Write-Host "启动 $Bin（日志 $log）"
Remove-Item $out, $err -ErrorAction SilentlyContinue

$process = Start-Process -FilePath (Resolve-Path $Bin) `
  -RedirectStandardOutput $out -RedirectStandardError $err -PassThru

Start-Sleep -Seconds 12

$process.Refresh()
if ($process.HasExited) {
  Write-Host "FAIL: 进程已退出，ExitCode=$($process.ExitCode)"
  foreach ($f in @($out, $err)) {
    if (Test-Path $f) {
      Write-Host "--- $f ---"
      Get-Content $f | Select-Object -First 60
    }
  }
  exit 1
}

$content = ""
foreach ($f in @($out, $err)) {
  if (Test-Path $f) { $content += (Get-Content $f -Raw) }
}
$content | Out-File -FilePath $log -Encoding utf8

if ($content -match "panicked at" -or $content -match "error while running") {
  Write-Host "FAIL: 日志出现 panic"
  Get-Content $log | Select-Object -First 60
  Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
  exit 1
}

Write-Host "--- log（前 40 行）---"
Get-Content $log | Select-Object -First 40
Write-Host "--- end ---"

Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
Write-Host "PASS: 桌面端启动成功（进程存活、无 panic）"
exit 0
