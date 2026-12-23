$ErrorActionPreference = 'Stop'
try {
  $dir = Split-Path -Parent $MyInvocation.MyCommand.Path
  $bat = Join-Path $dir '启动灵幻悬浮窗.bat'
  if (-not (Test-Path -LiteralPath $bat)) { throw "找不到启动文件：$bat" }
  $exe = Join-Path $dir 'node_modules\electron\dist\electron.exe'
  $ico = Join-Path $dir 'icon.ico'
  $desktop = [Environment]::GetFolderPath('Desktop')
  $lnk = Join-Path $desktop '灵幻悬浮窗.lnk'
  $ws = New-Object -ComObject WScript.Shell
  $sc = $ws.CreateShortcut($lnk)
  # 直接指向 Electron，绕开 bat 的 cmd 控制台，避免启动时弹出黑色空窗口
  if (Test-Path -LiteralPath $exe) {
    $sc.TargetPath = $exe
    $sc.Arguments = '.'
  } else {
    $sc.TargetPath = $bat
    $sc.Arguments = ''
  }
  $sc.WorkingDirectory = $dir
  if (Test-Path -LiteralPath $ico) { $sc.IconLocation = "$ico,0" }
  $sc.WindowStyle = 7
  $sc.Description = '灵幻悬浮小窗 · 全局热键 Ctrl+Alt+D'
  $sc.Save()
  Write-Host ''
  Write-Host '  已创建桌面快捷方式：灵幻悬浮窗' -ForegroundColor Green
  Write-Host '  以后双击桌面上的「灵幻悬浮窗」图标即可启动，不会弹出黑色命令行窗口。'
  Write-Host ''
} catch {
  Write-Host ''
  Write-Host ("  创建失败：" + $_.Exception.Message) -ForegroundColor Red
  Write-Host '  手动方法：右键「启动灵幻悬浮窗.bat」→ 发送到 → 桌面快捷方式，'
  Write-Host '  再右键桌面快捷方式 → 属性 → 更改图标，选择本文件夹里的 icon.ico。'
  Write-Host ''
}
