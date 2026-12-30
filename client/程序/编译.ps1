$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$icon = Join-Path $PSScriptRoot 'book.ico'
$src = @((Join-Path $PSScriptRoot 'Tray.cs'),(Join-Path $PSScriptRoot 'PairingForm.cs'),(Join-Path $PSScriptRoot 'GalleryPane.cs'))
$target = Join-Path (Split-Path $PSScriptRoot -Parent) '资料库同步.exe'
$flags = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/r:System.dll','/r:System.Core.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll')
if (-not (Test-Path -LiteralPath $icon)) {
  $stage = Join-Path ([System.IO.Path]::GetTempPath()) ('obr-badge-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage | Out-Null
  $build = Join-Path $stage 'make-badge.exe'
  & $compiler @flags "/out:$build" $src
  if ($LASTEXITCODE -ne 0) {throw 'Failed to build the icon helper.'}
  $process = Start-Process -FilePath $build -ArgumentList '--make-icon' -WindowStyle Hidden -Wait -PassThru
  if ($process.ExitCode -ne 0) {throw 'Failed to generate icon.'}
  Copy-Item -LiteralPath (Join-Path $stage 'book.ico') -Destination $icon
}
& $compiler @flags "/win32icon:$icon" "/out:$target" $src
if ($LASTEXITCODE -ne 0) {throw 'Failed to build tray app.'}
Get-Item -LiteralPath $target | Select-Object FullName,Length
