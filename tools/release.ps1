# Run after node tools/notices.mjs, node tools/build-vsix.mjs and npm run bundle.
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
$extension = Get-Content -LiteralPath (Join-Path $root 'integrations/vscode/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $config.version -ne $version -or $extension.version -ne $version) {
    throw 'Check project, VS Code extension and tauri.conf.json versions before packaging.'
}
foreach ($manifest in @('src-tauri/Cargo.toml','src-tauri/installer/Cargo.toml')) {
    $text = Get-Content -LiteralPath (Join-Path $root $manifest) -Raw -Encoding UTF8
    if ($text -notmatch '(?m)^version\s*=\s*"([^"]+)"' -or $Matches[1] -ne $version) {
        throw "Version mismatch in $manifest"
    }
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
    "InkFold-$version.vsix" = Join-Path $root "output/integrations/InkFold-$version.vsix"
    'InkFold-Explorer.ps1' = Join-Path $root 'integrations/InkFold-Explorer.ps1'
    'README.md' = Join-Path $root 'README.md'
    "RELEASE-$version.md" = Join-Path $root "RELEASE-$version.md"
    'LICENSE' = Join-Path $root 'LICENSE'
    'THIRD-PARTY-NOTICES.txt' = Join-Path $root 'THIRD-PARTY-NOTICES.txt'
}
$archiveName = "InkFold-$version-source.zip"
foreach ($exe in @($installer.FullName, $copies['InkFold.exe'])) {
    if ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $version) {
        throw "Unexpected executable version in $exe"
    }
}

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
    'README.md','LICENSE','THIRD-PARTY-NOTICES.txt',"RELEASE-$version.md"
    'src-tauri/build.rs','src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/tauri.conf.json'
    Get-InkFoldSources 'src' ($scripts + @('.json','.png','.woff2'))
    Get-InkFoldSources 'src-tauri/src' @('.rs')
    Get-InkFoldSources 'src-tauri/installer' @('.rs','.toml','.lock','.nsi','.nsh','.sha256')
    Get-InkFoldSources 'integrations' ($scripts + @('.json','.ps1'))
    Get-InkFoldSources 'src-tauri/icons' @('.png','.ico','.icns','.xml','.svg')
    Get-InkFoldSources 'src-tauri/capabilities' @('.json','.toml')
    Get-InkFoldSources 'tests' ($scripts + @('.rs','.ps1'))
    Get-InkFoldSources 'examples' ($scripts + @('.json'))
    Get-InkFoldSources 'tools' ($scripts + @('.ps1','.py','.cmd'))
) | Sort-Object
foreach ($item in $sources) {
    if ($item.StartsWith('examples/')) { $copies[$item] = Join-Path $root $item }
}
foreach ($path in @($copies.Values) + @($sources | ForEach-Object { Join-Path $root $_ })) {
    $file = Get-Item -LiteralPath $path -Force
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Expected a regular file: $path"
    }
}

$output = Join-Path $root 'output'
$latest = Join-Path $output 'release'
$packages = Join-Path $output 'packages'
$versions = Join-Path $output 'versions'
$archive = Join-Path $versions $version
$release = Join-Path $output ("stage-$version-" + [guid]::NewGuid().ToString('N'))
foreach ($dir in @($output, $latest, $versions, $packages, $release, (Join-Path $release 'examples'), (Join-Path $latest 'examples'))) {
    if (-not (Test-Path -LiteralPath $dir)) { [void][IO.Directory]::CreateDirectory($dir) }
    $dest = Get-Item -LiteralPath $dir -Force
    if (-not $dest.PSIsContainer -or ($dest.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unsafe destination: $dir"
    }
}
foreach ($name in @($copies.Keys) + @($archiveName,'SHA256SUMS.txt')) {
    $dest = Join-Path $latest $name
    if ((Test-Path -LiteralPath $dest) -and ((Get-Item -LiteralPath $dest -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Linked output file: $dest"
    }
}

# Windows Compress-Archive can generate backslash names and omit dotfiles.
# Write explicit UTF-8, slash-separated entries, including Chinese example names.
function New-InkFoldArchive {
    param([string]$Folder, [string[]]$Entries, [string]$Destination, [string]$Prefix = '')
    $stream = [IO.File]::Open($Destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $true, [Text.Encoding]::UTF8)
        try {
            foreach ($entry in $Entries) {
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                    $zip, (Join-Path $Folder $entry), ($Prefix + $entry), [IO.Compression.CompressionLevel]::Optimal
                )
            }
        } finally { $zip.Dispose() }
    } finally { $stream.Dispose() }

    # Reopen and compare every archived byte stream before publishing checksums.
    $zip = [IO.Compression.ZipFile]::OpenRead($Destination)
    try {
        if ($zip.Entries.Count -ne $Entries.Count) { throw 'Unexpected ZIP entry count.' }
        foreach ($entry in $Entries) {
            $inputStream = $zip.GetEntry($Prefix + $entry).Open()
            try { $actual = (Get-FileHash -Algorithm SHA256 -InputStream $inputStream).Hash }
            finally { $inputStream.Dispose() }
            if ($actual -ne (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Folder $entry)).Hash) {
                throw "Archive mismatch: $entry"
            }
        }
    } finally { $zip.Dispose() }
}

New-InkFoldArchive -Folder $root -Entries $sources -Destination (Join-Path $release $archiveName)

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
# Never overwrite an existing version. Rebuilds with different binaries are
# retained in a separate directory, even if they use the same version number.
if (Test-Path -LiteralPath $archive) {
    $archive = Join-Path $versions ("$version-rebuild-" + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
}
if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($archive)) -ne $versions -or
    [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($release)) -ne $output -or
    (Test-Path -LiteralPath $archive)) { throw 'Invalid archive destination.' }
# Only include the exact release list. The latest directory can contain older
# installers or unrelated files. Do not include build profiles or test logs.
$deliverables = @($copies.Keys) + @($archiveName,'SHA256SUMS.txt')
$bundleName = 'InkFold-' + [IO.Path]::GetFileName($archive) + '-Windows-x64.zip'
$bundle = Join-Path $packages $bundleName
if ((Test-Path -LiteralPath $bundle) -or (Test-Path -LiteralPath "$bundle.sha256")) {
    throw "Refusing to replace the existing download: $bundle"
}
$pending = Join-Path $packages ([guid]::NewGuid().ToString('N') + '.partial')
New-InkFoldArchive -Folder $release -Entries $deliverables -Destination $pending -Prefix "InkFold-$version/"
$bundleHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $pending).Hash.ToLowerInvariant()
[IO.Directory]::Move($release, $archive)
foreach ($name in $deliverables) {
    $src = Join-Path $archive $name
    $dest = Join-Path $latest $name
    Copy-Item -LiteralPath $src -Destination $dest -Force
    if ((Get-FileHash -LiteralPath $src).Hash -ne (Get-FileHash -LiteralPath $dest).Hash) {
        throw "Latest release mismatch: $name"
    }
}
[IO.File]::Move($pending, $bundle)
$checksum = [IO.File]::Open("$bundle.sha256", [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try {
    $line = [Text.Encoding]::UTF8.GetBytes("$bundleHash  $bundleName" + [char]10)
    $checksum.Write($line, 0, $line.Length)
} finally { $checksum.Dispose() }
Write-Output "Verified $($deliverables.Count) entries in $bundle"
Write-Output "$bundleHash  $bundleName"
Write-Output "Installer source: $($installer.FullName)"
Write-Output "Verified $($sources.Count) ZIP entries and $($sums.Count) files in $archive and $latest"
$sums
