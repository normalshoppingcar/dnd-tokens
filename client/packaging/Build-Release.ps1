[CmdletBinding()]
param(
  [string]$NodeArchive,
  [string]$OutputDirectory
)
# Build from an explicit file list. Never copy an installed workspace or its settings.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$source=Split-Path -Parent $PSScriptRoot
$repository=Split-Path -Parent $source
$runtime='node-v22.24.0-win-x64'
$expectedZip='4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
$expectedExe='f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825'
$cc=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$srcDir=Join-Path $source '程序'
$work=Join-Path ([IO.Path]::GetTempPath()) ('scb-build-'+[guid]::NewGuid().ToString('N'))
$build=Join-Path $work 'app\程序'
$base=Join-Path $work 'Shopping-Carts-Bestiary'
$install=Join-Path $base '插件\OBR资料库同步'
$dest=Join-Path $install '程序'
if (!$OutputDirectory) { $OutputDirectory=Join-Path $source 'dist' }
$OutputDirectory=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
foreach ($p in @($OutputDirectory,$build,$install,$dest,"$dest\webp","$dest\runtime","$base\自创NPC",
    "$base\敌人数据\自创敌人\tokens\Tokens","$base\敌人数据\自创敌人\tokens\Portraits")) {
  [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($p)) | Out-Null
}
if (!$NodeArchive) {
  $NodeArchive=Join-Path $work ($runtime+'.zip')
  Invoke-WebRequest "https://nodejs.org/dist/v22.24.0/$runtime.zip" -OutFile $NodeArchive -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $NodeArchive -Algorithm SHA256).Hash -ne $expectedZip) {
  throw 'The Node.js archive differs from the pinned upstream SHA-256.'
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $NodeArchive).Path)
try {
  foreach ($n in 'node.exe','LICENSE') {
    $entry=$zip.GetEntry("$runtime/$n")
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,"$dest\runtime\$n")
  }
} finally { $zip.Dispose() }
if ((Get-FileHash -LiteralPath "$dest\runtime\node.exe" -Algorithm SHA256).Hash -ne $expectedExe) {
  throw 'Unexpected Node.js executable.'
}
foreach ($file in '编译.ps1','book.ico','Tray.cs','PairingForm.cs','GalleryPane.cs') {
  Copy-Item -LiteralPath (Join-Path $srcDir $file) -Destination $build
}
& "$build\编译.ps1" | Out-Null
$tray=Join-Path $work 'app\资料库同步.exe'
Copy-Item -LiteralPath $tray -Destination $install
$opts=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
  '/r:System.dll','/r:System.Core.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll',
  "/win32icon:$build\book.ico","/out:$base\Start.exe")
& $cc @opts (Join-Path $PSScriptRoot 'Start.cs')
if ($LASTEXITCODE) { throw 'Could not build Start.exe.' }
$ver=[Reflection.AssemblyName]::GetAssemblyName($tray).Version
if ([Reflection.AssemblyName]::GetAssemblyName("$base\Start.exe").Version -ne $ver) {
  throw 'Launcher and client assembly versions must match.'
}
foreach ($n in 'build-library.mjs','gallery.mjs','git-store.mjs','pairing.mjs','plan.mjs',
    'repository.mjs','scan.mjs','token-json.mjs','token-rules.json','tokens.mjs','watch.mjs') {
  Copy-Item -LiteralPath (Join-Path $srcDir $n) -Destination $dest
}
foreach ($n in 'LICENSE','NOTICE','libwebp-COPYING','preview.mjs','webp_codec.wasm') {
  Copy-Item -LiteralPath "$srcDir\webp\$n" -Destination "$dest\webp"
}
Copy-Item -LiteralPath "$source\使用说明.txt","$source\README.md" -Destination $install
Copy-Item -LiteralPath "$repository\LICENSE","$PSScriptRoot\START-HERE.txt" -Destination $base
$name='Shopping-Carts-Bestiary-Sync-v'+$ver.ToString(3)+'-win-x64.zip'
$target=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path $name
$sumFile=$target+'.sha256'
if ((Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $sumFile)) { throw 'Use a fresh output directory.' }
[IO.Compression.ZipFile]::CreateFromDirectory($base,$target,[IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)
$sum=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($sumFile,$sum+'  '+$name+[char]10,[Text.Encoding]::ASCII)
Write-Host "Built $target"
Write-Host "SHA-256 $sum"
