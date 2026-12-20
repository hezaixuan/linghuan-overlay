$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path $PSScriptRoot 'winapi.cs')

function Write-Line([string]$s) {
  [Console]::Out.WriteLine($s)
  [Console]::Out.Flush()
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()

  if ($line -eq 'PING') {
    Write-Line 'PONG'
  }
  elseif ($line -eq 'CAPTURE') {
    try {
      $h = [WinApiOverlay]::GetForegroundWindow()
      $pidv = [uint32]0
      [void][WinApiOverlay]::GetWindowThreadProcessId($h, [ref]$pidv)
      $p = Get-Process -Id $pidv -ErrorAction SilentlyContinue
      $name = ''
      if ($p) { $name = $p.ProcessName }
      $res = 'CAP|' + $h.ToInt64() + '|' + $pidv + '|' + $name
      Write-Line $res
    } catch { Write-Line 'CAP|0|0|' }
  }
  elseif ($line.StartsWith('FOCUS ')) {
    $hs = $line.Substring(6).Trim()
    $ok = 'FAIL'
    try {
      $hwnd = [IntPtr][int64]$hs
      if ($hwnd -ne [IntPtr]::Zero) {
        [WinApiOverlay]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
        [WinApiOverlay]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        $r = [WinApiOverlay]::SetForegroundWindow($hwnd)
        if ($r) { $ok = 'OK' }
      }
    } catch {}
    Write-Line ('FOC|' + $ok)
  }
  elseif ($line -eq 'FINDGAME') {
    $g = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { ($_.ProcessName -match 'ddnet|qmclient') -and $_.MainWindowHandle -ne 0 })
    if ($g.Count -gt 0) {
      Write-Line ('GAME|' + $g[0].MainWindowHandle.ToInt64() + '|' + $g[0].Id)
    } else {
      Write-Line 'GAME|0|0'
    }
  }
  elseif ($line -eq 'EXIT') {
    Write-Line 'BYE'
    break
  }
}
