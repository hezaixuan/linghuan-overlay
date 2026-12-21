param(
  [string]$Action = 'focusgame',
  [string]$Value = ''
)

$ErrorActionPreference = 'Stop'
$csPath = Join-Path $PSScriptRoot 'winapi.cs'
try { Add-Type -Path $csPath -ErrorAction SilentlyContinue } catch {}

function Find-Game {
  $procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { ($_.ProcessName -match 'ddnet|qmclient') -and $_.MainWindowHandle -ne 0 })
  if ($procs.Count -gt 0) { return $procs[0] }
  return $null
}

# 激活指定进程/窗口：ALT 键突破前台锁 + SetForegroundWindow + COM AppActivate 兜底
function Activate-Process {
  param($Proc)
  if ($null -eq $Proc) { return $false }
  $ok = $false
  $hwnd = $Proc.MainWindowHandle
  try {
    [WinApiOverlay]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    [WinApiOverlay]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    if ($hwnd -ne [IntPtr]::Zero) {
      [WinApiOverlay]::ShowWindow($hwnd, 9) | Out-Null
      [WinApiOverlay]::BringWindowToTop($hwnd) | Out-Null
      $ok = [WinApiOverlay]::SetForegroundWindow($hwnd)
    }
  } catch {}
  if (-not $ok) {
    try {
      $ws = New-Object -ComObject WScript.Shell
      $ok = $ws.AppActivate([int]$Proc.Id)
    } catch { $ok = $false }
  }
  if (-not $ok) {
    try {
      $ws = New-Object -ComObject WScript.Shell
      $ok = $ws.AppActivate($Proc.MainWindowTitle)
    } catch { $ok = $false }
  }
  return $ok
}

if ($Action -eq 'capture') {
  # 记录当前前台窗口的进程 PID（供关闭小窗时归还焦点）
  try {
    $h = [WinApiOverlay]::GetForegroundWindow()
    $pidv = [uint32]0
    [void][WinApiOverlay]::GetWindowThreadProcessId($h, [ref]$pidv)
    $p = Get-Process -Id $pidv -ErrorAction SilentlyContinue
    $name = ''
    if ($p) { $name = $p.ProcessName }
    Write-Output ("{0}|{1}|{2}" -f $pidv, $h.ToInt64(), $name)
  } catch { Write-Output '0|0|' }
}
elseif ($Action -eq 'findgame') {
  $g = Find-Game
  if ($null -ne $g) {
    Write-Output ("{0}|{1}|{2}" -f $g.Id, $g.MainWindowHandle.ToInt64(), $g.ProcessName)
  } else {
    Write-Output '0|0|'
  }
}
elseif ($Action -eq 'focusgame') {
  $g = Find-Game
  if ($null -eq $g) { Write-Output 'NOGAME'; exit }
  if (Activate-Process $g) { Write-Output 'OK' } else { Write-Output 'FAIL' }
}
elseif ($Action -eq 'focuspid') {
  $n = 0
  if ([int]::TryParse($Value, [ref]$n) -and $n -gt 0) {
    $p = Get-Process -Id $n -ErrorAction SilentlyContinue
    if ($null -ne $p -and $p.MainWindowHandle -ne 0) {
      if (Activate-Process $p) { Write-Output 'OK' } else { Write-Output 'FAIL' }
    } else { Write-Output 'NOPID' }
  } else { Write-Output 'BADVAL' }
}
else {
  Write-Output 'UNKNOWN'
}
