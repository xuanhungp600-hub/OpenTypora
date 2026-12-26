# A single disposable smoke run against the actual executable from the NSIS bundle.
# Uses a private WebView2 data directory, a private recovery path, and only sample files.
[CmdletBinding()]
param([string]$Groups='all',[switch]$LeaveOpen)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root
# Only a build that namespaces its single-instance lock by INKFOLD_HOME can be tested.
$version=(Get-Content -Encoding UTF8 -Raw package.json|ConvertFrom-Json).version
$base=Join-Path $root ("output/playwright/field-"+$version+"-"+(Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
$unpack=Join-Path $base 'app'
$profile=Join-Path $base 'profile'
$article=Join-Path $base 'article'
foreach($dir in @($base,$unpack,$profile,$article)){[void](New-Item -ItemType Directory -Path $dir)}
Write-Output "FIELD_DIRECTORY=$base"
$installer=Join-Path $root "src-tauri/target/release/bundle/nsis/InkFold_$($version)_x64-setup.exe"
$original=Join-Path $root 'src-tauri/target/release/inkfold.exe'
$exe=Join-Path $unpack 'inkfold.exe'
if(Get-Command '7z.exe' -ErrorAction SilentlyContinue){
  & 7z.exe e $installer "-o$unpack" '-r' 'inkfold.exe' 'README.md' 'LICENSE' 'THIRD-PARTY-NOTICES.txt' *> (Join-Path $base 'unpack.log')
  if($LASTEXITCODE -ne 0){throw "Failed to read installer"}
}else{Copy-Item -LiteralPath $original -Destination $exe}
$hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash
$standalone=(Get-FileHash -Algorithm SHA256 -LiteralPath $original).Hash
$bytes=[IO.File]::ReadAllBytes($original)
$binary=[Text.Encoding]::ASCII.GetString($bytes)
$marker='__TAURI_BUNDLE_TYPE_VAR_UNK'
$changedMarker=$false
if($standalone -ne $hash){
  # Tauri stamps the installer type in its EXE and restores UNK in the standalone binary.
  # Compare every other byte via an in-memory projection. Never modify either executable.
  $at=$binary.IndexOf($marker,[StringComparison]::Ordinal)
  if($at -lt 0 -or $binary.LastIndexOf($marker,[StringComparison]::Ordinal) -ne $at){throw 'Expected one Tauri bundle marker'}
  [Text.Encoding]::ASCII.GetBytes('NSS').CopyTo($bytes,$at+$marker.Length-3)
  $projected=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
  if($projected -ne $hash){throw 'Executable payload mismatch outside the NSIS marker'}
  $changedMarker=$true
}
@{payload=$hash;standalone=$standalone;markerOnly=$changedMarker;installer=(Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash;version=$version;extracted=(Test-Path (Join-Path $base 'unpack.log'));groups=$Groups} |ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath (Join-Path $base 'build.json')
if(!$binary.Contains('INKFOLD_HOME') -or !$binary.Contains('WEBVIEW2_USER_DATA_FOLDER') -or ![Text.Encoding]::UTF8.GetString($bytes).Contains('配置目录名称无效')) {throw 'No profile isolation in this build. Refusing to start.'}
$env:INKFOLD_HOME=$base
$env:WEBVIEW2_USER_DATA_FOLDER=$profile
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=0 --remote-debugging-address=127.0.0.1 --disable-background-networking'
node tests/field-040.mjs prepare $base
if($LASTEXITCODE -ne 0){throw "Fixture setup failed"}
$start=Join-Path $article 'study.md'
$argsForStart=if($Groups -eq 'all' -or 'startup' -in $Groups.Split(',')){'--goto "'+$start+':2:3"'}else{'"'+$start+'"'}
$process=Start-Process -WindowStyle Hidden -FilePath $exe -WorkingDirectory $unpack -ArgumentList $argsForStart -PassThru
$process.Id|Set-Content -Encoding Ascii (Join-Path $base 'pid.txt')
$port=Join-Path $profile 'EBWebView/DevToolsActivePort'
$time=Get-Date
while(!(Test-Path -LiteralPath $port) -and ((Get-Date)-$time).TotalSeconds -lt 22 -and !$process.HasExited){
    Start-Sleep -Milliseconds 200
}
if(!(Test-Path -LiteralPath $port)){throw 'Isolated WebView2 unavailable'}
node tests/field-040.mjs run $base $Groups $(if($LeaveOpen){'leave'}else{'close'}) *> (Join-Path $base 'run.log')
$code=$LASTEXITCODE
Get-Content -LiteralPath (Join-Path $base 'run.log') -Encoding UTF8 | Select-Object -Last 50
if(!$LeaveOpen){[void]$process.WaitForExit(4200)}
exit $code
