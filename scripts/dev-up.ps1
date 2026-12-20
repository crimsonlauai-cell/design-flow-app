# Design Flow 本機開發環境 — 一鍵開工 / 收工
#
#   開工：npm run up            （或雙擊 scripts\dev-up.cmd）
#   收工：npm run down
#
# 開工會順序做：
#   1. 檢查 server\.env 同 node_modules
#   2. SSH 通道（3307 → 伺服器 MySQL）：開一個新視窗，由你自己輸入 SSH 密碼
#   3. API（127.0.0.1:8787）：開一個新視窗，睇得到 log
#   4. 網站（localhost:5175/design/）：開一個新視窗
#   5. 健康檢查：MySQL、Nextcloud 一定要通；IT 嘅 Qwen（vLLM）只作提示，唔通都照開
#      （未設定 VLLM_* 會顯示「未設定」）
# 已經行緊嘅部分會跳過，所以重複執行冇問題。
# 呢個 script 唔會讀、唔會印任何 .env 數值或密碼。

param(
  [switch]$Stop,      # 收工：閂晒 5175 / 8787 / 3307 三個 port 上嘅程序
  [switch]$NoBrowser  # 開工但唔自動開瀏覽器（Claude 用 preview 時用）
)

$ErrorActionPreference = 'Stop'
$root   = Split-Path -Parent $PSScriptRoot
$server = Join-Path $root 'server'

$SshTarget = 'design@apptest.kinwing.com.hk'
$SshPort   = 10222
$TunnelPort = 3307
$ApiPort    = 8787
$WebPort    = 5175
$SiteUrl    = "http://localhost:$WebPort/design/"
$HealthUrl  = "http://127.0.0.1:$ApiPort/designapi/health"

# Vite 聽 localhost 會落 IPv6 ::1，API 同 SSH 通道聽 127.0.0.1，兩個都要試。
function Test-Port([int]$port) {
  foreach ($addr in '127.0.0.1', '::1') {
    $c = New-Object Net.Sockets.TcpClient([Net.IPAddress]::Parse($addr).AddressFamily)
    try { $c.Connect($addr, $port); return $true } catch { } finally { $c.Close() }
  }
  return $false
}

function Wait-Port([int]$port, [int]$seconds, [string]$what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Port $port) { return $true }
    Start-Sleep -Milliseconds 700
  }
  Write-Host "  ✗ 等咗 $seconds 秒，$what 仲未起到。" -ForegroundColor Red
  return $false
}

function Open-Window([string]$title, [string]$dir, [string]$command) {
  $cmd = "`$Host.UI.RawUI.WindowTitle = '$title'; Set-Location -LiteralPath '$dir'; $command"
  Start-Process powershell -WorkingDirectory $dir -ArgumentList '-NoExit', '-NoProfile', '-Command', $cmd | Out-Null
}

function Get-PortOwners([int]$port) {
  Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
}

# ---------------------------------------------------------------- 收工
if ($Stop) {
  Write-Host '收工：閂 Design Flow 本機環境' -ForegroundColor Cyan
  foreach ($p in @(@{Port=$WebPort; Name='網站'}, @{Port=$ApiPort; Name='API'}, @{Port=$TunnelPort; Name='SSH 通道'})) {
    $owners = Get-PortOwners $p.Port
    if (-not $owners) { Write-Host "  - $($p.Name)（$($p.Port)）本身冇行緊"; continue }
    foreach ($id in $owners) {
      $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
      Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
      Write-Host "  ✓ 已閂 $($p.Name)（$($p.Port)，$($proc.ProcessName) PID $id）" -ForegroundColor Green
    }
  }
  Write-Host '剩低嘅空白 PowerShell 視窗可以直接閂。'
  exit 0
}

# ---------------------------------------------------------------- 開工
Write-Host '開工：Design Flow 本機環境' -ForegroundColor Cyan

# 1. 前置檢查
if (-not (Test-Path (Join-Path $server '.env'))) {
  Write-Host '  ✗ 搵唔到 server\.env。由 server\.env.example 複製一份，自己填好數值再試。' -ForegroundColor Red
  exit 1
}
foreach ($d in @($root, $server)) {
  if (-not (Test-Path (Join-Path $d 'node_modules'))) {
    Write-Host "  … $d 未裝套件，執行 npm install"
    Push-Location $d; npm install; Pop-Location
  }
}
Write-Host '  ✓ server\.env 同套件齊備' -ForegroundColor Green

# 2. SSH 通道
if (Test-Port $TunnelPort) {
  Write-Host "  ✓ SSH 通道（$TunnelPort）已經開咗" -ForegroundColor Green
} else {
  Write-Host "  → 開 SSH 通道視窗：請喺嗰個視窗輸入伺服器（SSH）密碼。" -ForegroundColor Yellow
  Write-Host "    打字唔會顯示；入完冇反應即係連咗，唔好閂嗰個視窗。"
  Open-Window 'Design Flow - SSH 通道（唔好閂）' $root "ssh -p $SshPort -N -L ${TunnelPort}:127.0.0.1:3306 $SshTarget"
  if (-not (Wait-Port $TunnelPort 180 'SSH 通道')) {
    Write-Host '    睇吓 SSH 視窗：密碼錯？見到 REMOTE HOST IDENTIFICATION HAS CHANGED 就停手通知 IT。'
    exit 1
  }
  Write-Host '  ✓ SSH 通道已開' -ForegroundColor Green
}

# 3. API
if (Test-Port $ApiPort) {
  Write-Host "  ✓ API（$ApiPort）已經行緊" -ForegroundColor Green
} else {
  Open-Window 'Design Flow - API' $server 'npm start'
  if (-not (Wait-Port $ApiPort 30 'API')) { Write-Host '    睇吓 API 視窗嘅錯誤訊息。'; exit 1 }
  Write-Host '  ✓ API 已起' -ForegroundColor Green
}

# 4. 網站
if (Test-Port $WebPort) {
  Write-Host "  ✓ 網站（$WebPort）已經行緊" -ForegroundColor Green
} else {
  Open-Window 'Design Flow - 網站' $root 'npm run dev'
  if (-not (Wait-Port $WebPort 30 '網站')) { Write-Host '    睇吓網站視窗嘅錯誤訊息。'; exit 1 }
  Write-Host '  ✓ 網站已起' -ForegroundColor Green
}

# 5. 健康檢查
try {
  $h = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 20
} catch {
  Write-Host "  ✗ 健康檢查失敗：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
$dbOk  = $h.db -eq $true
$dmsOk = $h.dms -eq $true
Write-Host ("  {0} MySQL：{1}" -f $(if ($dbOk) {'✓'} else {'✗'}), $h.db) -ForegroundColor $(if ($dbOk) {'Green'} else {'Red'})
Write-Host ("  {0} Nextcloud：{1}" -f $(if ($dmsOk) {'✓'} else {'✗'}), $h.dms) -ForegroundColor $(if ($dmsOk) {'Green'} else {'Red'})
if ($h.llm -eq $true) {
  Write-Host '  ✓ Qwen（vLLM）：True' -ForegroundColor Green
} elseif ($h.llm -eq 'not configured') {
  Write-Host '  - Qwen（vLLM）：未設定（server\.env 未填 VLLM_*）' -ForegroundColor DarkGray
} else {
  Write-Host "  ! Qwen（vLLM）：$($h.llm)（唔影響開工，AI 功能會用唔到）" -ForegroundColor Yellow
}

if ($dbOk -and $dmsOk) {
  Write-Host "全部通過，v$($h.version) → $SiteUrl" -ForegroundColor Cyan
  if (-not $NoBrowser) { Start-Process $SiteUrl }
  exit 0
}
Write-Host '有部分連唔到，睇返上面嘅錯誤再處理。' -ForegroundColor Red
exit 1
