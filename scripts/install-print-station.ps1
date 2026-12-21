param(
  [string]$Url = "https://h2.chamcongchua.com/print-station",
  [string]$ShortcutName = "H2 Billiards - Tram in",
  [switch]$Launch
)

$ErrorActionPreference = "Stop"

$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (-not $chrome) {
  throw "Không tìm thấy Google Chrome. Hãy cài Chrome trên máy trạm rồi chạy lại."
}

if ($Url -notmatch "^https?://") {
  throw "Url phải bắt đầu bằng http:// hoặc https://."
}

$profile = Join-Path $env:LOCALAPPDATA "H2Billiards\PrintStationProfile"
New-Item -ItemType Directory -Path $profile -Force | Out-Null

$chromeArguments = @(
  "--kiosk-printing",
  "--no-first-run",
  "--no-default-browser-check",
  ('--app="{0}"' -f $Url),
  ('--user-data-dir="{0}"' -f $profile)
) -join " "

$desktop = [Environment]::GetFolderPath('DesktopDirectory', 'Create')
$startup = [Environment]::GetFolderPath('Startup', 'Create')
$shell = New-Object -ComObject WScript.Shell

foreach ($folder in @($desktop, $startup)) {
  if (-not $folder) {
    throw "Không xác định được đường dẫn Desktop hoặc Startup của tài khoản Windows."
  }
  New-Item -ItemType Directory -Path $folder -Force | Out-Null
  $shortcutPath = Join-Path $folder ("$ShortcutName.lnk")
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $chrome
  $shortcut.Arguments = $chromeArguments
  $shortcut.WorkingDirectory = Split-Path -Parent $chrome
  $shortcut.Description = "Mở trạm in bill H2 Billiards và in trực tiếp bằng máy in mặc định"
  $shortcut.Save()
}

if ($Launch) {
  Start-Process -FilePath $chrome -ArgumentList $chromeArguments
}

Write-Host "Đã cài trạm in."
Write-Host "Shortcut Desktop: $desktop\$ShortcutName.lnk"
Write-Host "Tự khởi động cùng Windows: $startup\$ShortcutName.lnk"
Write-Host "Hãy mở shortcut và đăng nhập tài khoản print_station lần đầu."
