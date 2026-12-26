# Run from the repository root after "npm run bundle" and "node tools/notices.mjs".
# Compatible with Windows PowerShell 5.1 and PowerShell 7.
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$config = Get-Content -LiteralPath (Join-Path $root 'src-tauri/tauri.conf.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $config.version -ne $version) {
    throw 'Check package.json and tauri.conf.json versions before packaging.'
}

$build = Join-Path $root 'src-tauri/target/release'
$installerPattern = '(?:^|[_ -])' + [regex]::Escape($version) + '[_ -](x64|amd64|x86_64)[_ -]setup\.exe$'
$installer = Get-ChildItem -LiteralPath (Join-Path $build 'bundle/nsis') -File -Recurse |
    Where-Object { $_.Name -match $installerPattern } |
    Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
if ($null -eq $installer) {
    throw "No matching InkFold $version x64 installer. Run npm run bundle first."
}
$copies = [ordered]@{
    "InkFold-$version-x64-setup.exe" = $installer.FullName
    'InkFold.exe' = Join-Path $build 'inkfold.exe'
    'README.md' = Join-Path $root 'README.md'
    'LICENSE' = Join-Path $root 'LICENSE'
    'THIRD-PARTY-NOTICES.txt' = Join-Path $root 'THIRD-PARTY-NOTICES.txt'
}
$archiveName = "InkFold-$version-source.zip"

# Only source trees and explicitly named project files belong in the archive.
# Never traverse links or recursively include output, dependency or cache roots.
function Get-InkFoldSources {
    param([string]$Relative, [string[]]$Extensions)
    $folder = Get-Item -LiteralPath (Join-Path $root $Relative) -Force
    if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked source folder: $Relative" }
    foreach ($item in Get-ChildItem -LiteralPath $folder.FullName -Force) {
        if ($item.Name.StartsWith('.') -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        $entry = "$Relative/$($item.Name)"
        if ($item.PSIsContainer) {
            if ($item.Name -notin @('dist','target','node_modules','coverage','output','evidence','test-results','playwright-report','__pycache__','cache')) {
                Get-InkFoldSources $entry $Extensions
            }
        } elseif ($item.Extension -in $Extensions -and $item.Name -notmatch '\.(local|private|secret)\.') {
            $entry
        }
    }
}
$scripts = @('.js','.cjs','.mjs','.ts','.tsx','.css','.html','.svg','.md')
$sources = @(
    '.gitignore','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts'
    'README.md','LICENSE','THIRD-PARTY-NOTICES.txt'
    'src-tauri/build.rs','src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/tauri.conf.json'
    Get-InkFoldSources 'src' ($scripts + @('.json','.png','.woff2'))
    Get-InkFoldSources 'src-tauri/src' @('.rs')
    Get-InkFoldSources 'src-tauri/icons' @('.png','.ico','.icns','.xml','.svg')
    Get-InkFoldSources 'src-tauri/capabilities' @('.json','.toml')
    Get-InkFoldSources 'tests' ($scripts + @('.rs','.ps1'))
    Get-InkFoldSources 'examples' ($scripts + @('.json'))
    Get-InkFoldSources 'tools' ($scripts + @('.ps1','.py','.cmd'))
) | Sort-Object
foreach ($path in @($copies.Values) + @($sources | ForEach-Object { Join-Path $root $_ })) {
    $file = Get-Item -LiteralPath $path -Force
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Expected a regular file: $path"
    }
}

$output = Join-Path $root 'output'
$release = Join-Path $output 'release'
foreach ($dir in @($output, $release)) {
    if (-not (Test-Path -LiteralPath $dir)) { [void][IO.Directory]::CreateDirectory($dir) }
    $dest = Get-Item -LiteralPath $dir -Force
    if (-not $dest.PSIsContainer -or ($dest.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unsafe destination: $dir"
    }
}
foreach ($name in @($copies.Keys) + @($archiveName,'SHA256SUMS.txt')) {
    $dest = Join-Path $release $name
    if ((Test-Path -LiteralPath $dest) -and ((Get-Item -LiteralPath $dest -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Linked output file: $dest"
    }
}

# Windows Compress-Archive can generate backslash names and omit dotfiles.
# Write explicit UTF-8, slash-separated entries, including Chinese example names.
$archivePath = Join-Path $release $archiveName
$stream = [IO.File]::Open($archivePath, [IO.FileMode]::Create, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $true, [Text.Encoding]::UTF8)
    try {
        foreach ($entry in $sources) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, (Join-Path $root $entry), $entry, [IO.Compression.CompressionLevel]::Optimal
            )
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }

# Reopen and compare every archived byte stream before publishing checksums.
$zip = [IO.Compression.ZipFile]::OpenRead($archivePath)
try {
    if ($zip.Entries.Count -ne $sources.Count) { throw 'Source archive entry count changed.' }
    foreach ($entry in $sources) {
        $inputStream = $zip.GetEntry($entry).Open()
        try { $actual = (Get-FileHash -Algorithm SHA256 -InputStream $inputStream).Hash }
        finally { $inputStream.Dispose() }
        if ($actual -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $root $entry)).Hash) {
            throw "Source archive mismatch: $entry"
        }
    }
} finally { $zip.Dispose() }

$sums = foreach ($name in @($copies.Keys) + @($archiveName)) {
    $dest = Join-Path $release $name
    if ($copies.Contains($name)) {
        Copy-Item -LiteralPath $copies[$name] -Destination $dest -Force
    }
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash.ToLowerInvariant()
    if ($copies.Contains($name) -and $hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $copies[$name]).Hash) {
        throw "Copied file mismatch: $name"
    }
    "$hash  $name"
}
[IO.File]::WriteAllText((Join-Path $release 'SHA256SUMS.txt'), ($sums -join [char]10) + [char]10, [Text.UTF8Encoding]::new($false))
Write-Output "Installer source: $($installer.FullName)"
Write-Output "Verified $($sources.Count) ZIP entries and $($sums.Count) release files in $release"
$sums
