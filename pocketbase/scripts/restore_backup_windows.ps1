[CmdletBinding(SupportsShouldProcess)]
param(
  [string]$BackupZip,
  [string]$DataDir = (Join-Path $PSScriptRoot '..\pb_data'),
  [string]$TaskName = 'pb_Billiards',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$DataDir = [IO.Path]::GetFullPath($DataDir)
$DataParent = Split-Path -Parent $DataDir
$DataName = Split-Path -Leaf $DataDir
$BackupDir = Join-Path $DataDir 'backups'
$BackupZip = if ($BackupZip) {
  [IO.Path]::GetFullPath($BackupZip)
} else {
  $latest = Get-ChildItem -LiteralPath $BackupDir -Filter '*.zip' -File |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if (-not $latest) { throw "Không tìm thấy backup .zip trong $BackupDir" }
  $latest.FullName
}
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$OldDataDir = Join-Path $DataParent "$DataName-before-restore-$timestamp"
$StagingDir = Join-Path $DataParent ".$DataName-restore-$timestamp"

if (-not (Test-Path -LiteralPath $BackupZip -PathType Leaf)) {
  throw "Không tìm thấy file backup: $BackupZip"
}
if (-not (Test-Path -LiteralPath $DataDir -PathType Container)) {
  throw "Không tìm thấy thư mục dữ liệu: $DataDir"
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Hãy chạy PowerShell bằng quyền Administrator để dừng/khởi động PocketBase.'
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($BackupZip)
try {
  if (-not $archive.GetEntry('data.db')) {
    throw "Backup không hợp lệ: thiếu data.db ($BackupZip)"
  }
} finally {
  $archive.Dispose()
}

$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
$wasRunning = $task.State -eq 'Running'
if (-not $Force) {
  $answer = Read-Host "Restore sẽ thay toàn bộ $DataDir. Backup hiện tại sẽ lưu tại $OldDataDir. Tiếp tục? (y/N)"
  if ($answer -notmatch '^(y|yes)$') { Write-Output 'Đã huỷ.'; exit 0 }
}

try {
  if ($wasRunning) {
    Write-Output "Đang dừng task $TaskName..."
    Stop-ScheduledTask -TaskName $TaskName
    $deadline = (Get-Date).AddSeconds(30)
    do {
      Start-Sleep -Milliseconds 500
      $running = Get-ScheduledTask -TaskName $TaskName | Select-Object -ExpandProperty State
    } while ($running -eq 'Running' -and (Get-Date) -lt $deadline)
    if ($running -eq 'Running') { throw "Không thể dừng task $TaskName trong 30 giây." }
  }

  Write-Output 'Đang giải nén và kiểm tra backup...'
  New-Item -ItemType Directory -Path $StagingDir | Out-Null
  Expand-Archive -LiteralPath $BackupZip -DestinationPath $StagingDir -Force
  if (-not (Test-Path -LiteralPath (Join-Path $StagingDir 'data.db') -PathType Leaf)) {
    throw 'Backup sau khi giải nén không có data.db.'
  }

  Write-Output "Đang lưu dữ liệu cũ tại $OldDataDir..."
  Move-Item -LiteralPath $DataDir -Destination $OldDataDir
  Move-Item -LiteralPath $StagingDir -Destination $DataDir
  $StagingDir = $null

  if ($wasRunning) {
    Write-Output "Đang khởi động task $TaskName..."
    Start-ScheduledTask -TaskName $TaskName
    Start-Sleep -Seconds 2
  }

  $sqlite = Get-Command sqlite3 -ErrorAction SilentlyContinue
  if ($sqlite) {
    $count = (& $sqlite.Source -readonly $([IO.Path]::Combine($DataDir, 'data.db')) 'SELECT COUNT(*) FROM users;').Trim()
    Write-Output "Số rows users sau restore: $count"
  } else {
    Write-Warning 'Không tìm thấy sqlite3 để đếm rows; hãy kiểm tra collection users trong Admin UI.'
  }
  Write-Output "Restore thành công. Dữ liệu cũ: $OldDataDir"
} catch {
  if ($StagingDir -and (Test-Path -LiteralPath $StagingDir)) {
    Write-Warning "Staging còn lại để kiểm tra: $StagingDir"
  }
  if ($wasRunning) {
    Start-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  }
  throw
}
