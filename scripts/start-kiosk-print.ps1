param(
  [string]$Url = "https://h2.chamcongchua.com"
)

$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $chrome) {
  throw "Không tìm thấy Google Chrome. Hãy cài Chrome trên máy quầy rồi chạy lại."
}

$profile = Join-Path $env:LOCALAPPDATA "H2Billiards\ChromeProfile"
$separator = if ($Url.Contains("?")) { "&" } else { "?" }
$launchUrl = if ($Url -match '(^|[?&])print=direct(&|$)') { $Url } else { "$Url${separator}print=direct" }
Start-Process -FilePath $chrome -ArgumentList @(
  "--kiosk-printing",
  "--no-first-run",
  "--no-default-browser-check",
  "--app=$launchUrl",
  "--user-data-dir=$profile"
)
