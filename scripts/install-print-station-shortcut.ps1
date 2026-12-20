$launcher = Join-Path $PSScriptRoot "start-print-station.cmd"
$desktop = [Environment]::GetFolderPath("Desktop")
$startup = [Environment]::GetFolderPath("Startup")
$shell = New-Object -ComObject WScript.Shell

foreach ($shortcutPath in @(
  (Join-Path $desktop "H2 Billiards Print Station.lnk"),
  (Join-Path $startup "H2 Billiards Print Station.lnk")
)) {
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $launcher
  $shortcut.WorkingDirectory = Split-Path $launcher
  $shortcut.Description = "Khởi động trạm in bill H2 Billiards"
  $shortcut.Save()
}

Write-Host "Đã tạo shortcut ngoài Desktop và tự khởi động cùng Windows."
