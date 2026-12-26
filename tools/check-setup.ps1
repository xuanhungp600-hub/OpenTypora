#requires -Version 7
# Compile an isolated variant of the same Tauri-generated NSIS wizard. No
# mutation of the user's real install, file associations, profiles or shortcuts.
[CmdletBinding()]
param([string]$MakeNsis, [ValidateSet('All','Remove','Upgrade','Protect','Package')][string]$Only='All')
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root
$version=(Get-Content -Raw -Encoding UTF8 package.json | ConvertFrom-Json).version
$build=Join-Path $root 'src-tauri\target\release'
$source=Join-Path $build 'nsis\x64\installer.nsi'
$setup=Join-Path $build "bundle\nsis\InkFold_$($version)_x64-setup.exe"
$uid=[guid]::NewGuid().ToString('N')
$reg="Software\InkFoldSetupChecks\$uid"
$base=Join-Path $root ('output\setup\'+$uid)
$phase=Join-Path $base 'check.exe'
$user=[Microsoft.Win32.RegistryKey]::OpenBaseKey('CurrentUser','Registry64')
$report=[ordered]@{version=$version;installer=(Get-FileHash -LiteralPath $setup).Hash;key=$uid;mode=$Only;passed=$false;checks=@()}
if (!$MakeNsis) {
    $nsis=Get-ChildItem -Path "$env:USERPROFILE\AppData\Local\tauri\NSIS-*\makensis.exe" -File |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (!$nsis) {throw 'Provide -MakeNsis for the NSIS compiler.'}
    $MakeNsis=$nsis.FullName
}
$script=Get-Content -LiteralPath $source -Raw -Encoding UTF8
if ($script.Contains('{{') -or !$script.Contains('!ifdef INKFOLD_FIXTURE') -or !$script.Contains('Software\InkFoldSetupChecks\') -or
    !$script.Contains('OutFile "'+[char]36+'{INKFOLD_FIXTURE}\check.exe"') -or
    !$script.Contains('!define VER "'+$version+'"')) {throw 'Build the current InkFold package first.'}
if ((Test-Path -LiteralPath $base) -or $null -ne $user.OpenSubKey($reg)) { throw 'Fixture is not new.' }
foreach ($d in @('','input','Desktop','Start','Local','Roaming')) {
    $dir=Join-Path $base $d
    [void][IO.Directory]::CreateDirectory($dir)
}
Write-Output "SETUP_FIELD=$base"
function Confirm-InkResult([string]$Title,[bool]$Condition) {
    if (!$Condition) {throw $Title}
    Write-Output "PASS $Title"
    $report.checks+=$Title
}
function Get-InkInstallValue([string]$Name) {
    $key=$user.OpenSubKey("$reg\Uninstall\InkFold")
    if ($null -eq $key) {return ''}
    try {return $key.GetValue($Name,'')} finally {$key.Dispose()}
}
function Invoke-InkField([string]$Selection,[string]$Folder='', [int]$Expect=0) {
    $arguments='/S /TEST='+$Selection
    if($Folder){
        if(!$Folder.StartsWith("$base\",[StringComparison]::OrdinalIgnoreCase)) {throw 'Wrong fixture path.'}
        $arguments+=' /D='+$Folder
    }
    $run=$phase
    if ($Selection -eq 'purge-package') {
        $run=Join-Path $base '墨栖 安装包副本.exe'
        Copy-Item -LiteralPath $phase -Destination $run
    }
    $p=Start-Process -FilePath $run -ArgumentList $arguments -WorkingDirectory $base -PassThru -WindowStyle Hidden
    if (!$p.WaitForExit(45000)) {throw "Setup timed out $Selection"}
    if ($p.ExitCode -ne $Expect){throw "Unexpected setup result $Selection $($p.ExitCode), expected $Expect"}
    if ($Selection -eq 'purge-package') {
        $limit=[DateTime]::UtcNow.AddSeconds(7)
        while ([IO.File]::Exists($run) -and [DateTime]::UtcNow -lt $limit) {Start-Sleep -Milliseconds 160}
        Confirm-InkResult 'Opt-in cleanup removes only the running setup copy' (![IO.File]::Exists($run) -and [IO.File]::Exists($phase) -and
          (Get-FileHash -LiteralPath $setup).Hash -eq $report.installer)
    }
}
function Measure-InkVerbs {
    $found=0
    $verbs=@('md','markdown','mdown','mkd','mkdn','mdwn','mdtxt','mtext','mdx','qmd','rmd','txt') |
        ForEach-Object { "SystemFileAssociations\.$_\shell\InkFold.Open" }
    $verbs+=@('Directory\shell\InkFold.Open','Directory\shell\InkFold.New','Directory\Background\shell\InkFold.New')
    foreach ($verb in $verbs) {
        $key=$user.OpenSubKey("$reg\Classes\$verb")
        if ($null -eq $key){continue}
        try {
            if ($key.GetValue('InkFoldOwner','') -ne 'org.inkfold.editor.open.v1'){throw "Unexpected verb $verb"}
            $sub=$key.OpenSubKey('command')
            try { if (!$sub -or !$sub.GetValue('','').StartsWith('"'+(Get-InkInstallValue InstallLocation)+'\inkfold.exe" ')) {throw "Wrong target $verb"} }
            finally { if ($sub){$sub.Dispose()} }
            $found++
        } finally {$key.Dispose()}
    }
    return $found
}
function Test-InkUnregistered {
    return (!(Get-InkInstallValue UninstallString) -and !$user.OpenSubKey("$reg\Publisher\InkFold") -and
      !(Test-Path -LiteralPath "$base\Desktop\InkFold.lnk") -and !(Test-Path -LiteralPath "$base\Start\InkFold.lnk") -and (Measure-InkVerbs) -eq 0)
}
function Add-InkData {
    foreach ($path in @($local,$roaming)) {
        [void][IO.Directory]::CreateDirectory("$path\EBWebView\Default\Cache")
        [IO.File]::WriteAllText("$path\EBWebView\Default\Cache\test.bin",'test')
        [IO.File]::WriteAllText("$path\session.json",'{"items":[]}')
        [IO.File]::WriteAllText("$path\session-aux-1234.json",'{"clean":false}')
    }
}
$local="$base\Local\org.inkfold.editor"
$roaming="$base\Roaming\org.inkfold.editor"
$initial="$base\墨栖 自选位置"
$moved="$base\自选目录 2"
$sample="$base\文档.md"
$expected='用户自己的文件必须完整保留。'
[IO.File]::WriteAllText($sample,$expected)
try {
    & 7z.exe e $setup "-o$base\input" -r 'inkfold.exe' 'care.exe' *> "$base\extract.log"
    if ($LASTEXITCODE -ne 0) {throw 'Unable to read application payload.'}
    $helper=Join-Path $root 'src-tauri\target\setup-tools\release\inkfold-maintenance.exe'
    Confirm-InkResult 'Packaged Rust maintenance binary equals build' ((Get-FileHash -LiteralPath "$base\input\care.exe").Hash -eq (Get-FileHash -LiteralPath $helper).Hash)
    & $MakeNsis '/V3' '/INPUTCHARSET' 'UTF8' "/DINKFOLD_FIXTURE=$base" "/DINKFOLD_TEST_ID=$uid" $source *> "$base\compile.log"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $phase)) {
        Get-Content -LiteralPath "$base\compile.log" -Tail 14
        throw 'Isolated template did not build.'
    }
    if($Only -in @('All','Protect')){
        $busy="$base\别的目录"
        [void][IO.Directory]::CreateDirectory($busy)
        [IO.File]::WriteAllText("$busy\README.md",$expected)
        Invoke-InkField full $busy 11
        Confirm-InkResult 'Refuse occupied directory without changing files' ([IO.File]::ReadAllText("$busy\README.md") -eq $expected -and (Test-InkUnregistered))
        $longFolder=$base+'\' + ('a' * (204-$base.Length))
        Invoke-InkField full ($longFolder+'b') 10
        Confirm-InkResult 'Reject paths beyond 205 UTF-16 units before writing files' (!(Test-Path -LiteralPath ($longFolder+'b')) -and (Test-InkUnregistered))
        Invoke-InkField full $longFolder
        Confirm-InkResult 'Accept 205-unit folder with its bundled subdirectory' ((Get-InkInstallValue InstallLocation) -eq $longFolder -and
            (Test-Path -LiteralPath "$longFolder\examples\代码与写作对照.md"))
        Invoke-InkField remove
        Confirm-InkResult 'Remove long-path install with no leftover directory' (!(Test-Path -LiteralPath $longFolder) -and (Test-InkUnregistered))
        $emptyBefore="$reg\Classes\SystemFileAssociations\.txt\shell"
        $user.CreateSubKey($emptyBefore).Dispose()
        $foreign="$reg\Classes\Directory\Background\shell\InkFold.New"
        $other=$user.CreateSubKey($foreign)
        $other.SetValue('Foreign','unchanged')
        $other.Dispose()
        Invoke-InkField full $initial 23
        $other=$user.OpenSubKey($foreign)
        Confirm-InkResult 'Late menu conflict rolls back partial registration and staged files' (
            !(Test-Path $initial) -and !(Get-InkInstallValue UninstallString) -and
            !$user.OpenSubKey("$reg\Publisher\InkFold") -and !$user.OpenSubKey("$reg\Classes\SystemFileAssociations\.md") -and
            $other.GetValue('Foreign') -eq 'unchanged')
        $other.Dispose()
        $user.DeleteSubKey($foreign)
    }
    if($Only -in @('All','Remove','Protect')){
        Invoke-InkField full $initial
        Confirm-InkResult 'Custom Chinese path, spaces and registration' ((Get-InkInstallValue InstallLocation) -eq $initial -and
          (Get-InkInstallValue DisplayVersion) -eq $version -and (Get-FileHash "$initial\inkfold.exe").Hash -eq (Get-FileHash "$base\input\inkfold.exe").Hash)
        Confirm-InkResult 'Both shortcuts and all 15 Explorer commands' ((Test-Path "$base\Desktop\InkFold.lnk") -and (Test-Path "$base\Start\InkFold.lnk") -and (Measure-InkVerbs) -eq 15)
        $manifest=Get-Content -LiteralPath "$initial\.inkfold-files" -Encoding UTF8
        Confirm-InkResult 'Installed inventory includes eight payload files' ($manifest.Count -eq 9 -and (Test-Path "$initial\examples\代码与写作对照.md"))
        Add-InkData
        if($Only -in @('All','Protect')){
            $cacheLock=[IO.File]::Open("$local\EBWebView\Default\Cache\test.bin",'Open','Read','None')
            try { Invoke-InkField purge '' 15 } finally {$cacheLock.Dispose()}
            Confirm-InkResult 'Locked cache restores editor, uninstaller, registration, drafts and menus' (
              [IO.File]::Exists("$initial\inkfold.exe") -and [IO.File]::Exists("$initial\uninstall.exe") -and
              [IO.File]::Exists("$local\session.json") -and (Get-InkInstallValue InstallLocation) -eq $initial -and (Measure-InkVerbs) -eq 15)
            Add-InkData
            $lock=[IO.File]::Open("$initial\inkfold.exe",'Open','Read','Read')
            try { Invoke-InkField purge '' 12 } finally {$lock.Dispose()}
            Confirm-InkResult 'Blocked cleanup preserves drafts and registration while locked' ((Test-Path "$local\session.json") -and (Get-InkInstallValue InstallLocation) -eq $initial)
            $guard=[IO.File]::Open("$local\.inkfold-running",'CreateNew','Write','None')
            try { Invoke-InkField purge '' 12 } finally {
                $guard.Dispose()
                [IO.File]::Delete("$local\.inkfold-running")
            }
            Confirm-InkResult 'Shared portable profile in use prevents draft removal' ((Test-Path "$local\session.json") -and (Test-Path "$initial\inkfold.exe"))
            [IO.File]::WriteAllText("$initial\我的文章.md",$expected)
            [IO.File]::WriteAllText("$initial\examples\代码与写作对照.md",$expected)
            Invoke-InkField full $initial 16
            Invoke-InkField full $moved
            Confirm-InkResult 'Move preserves edited examples and personal notes' ([IO.File]::ReadAllText("$initial\examples\代码与写作对照.md") -eq $expected -and
                [IO.File]::ReadAllText("$initial\我的文章.md") -eq $expected -and !(Test-Path "$initial\inkfold.exe"))
            Confirm-InkResult 'New location, new shortcuts and intact drafts' ((Get-InkInstallValue InstallLocation) -eq $moved -and (Measure-InkVerbs) -eq 15 -and (Test-Path "$local\session.json"))
            $initial=$moved
        }
        Invoke-InkField purge
        Confirm-InkResult 'Full removal from setup deletes app, uninstaller and default data' (!(Test-Path $initial) -and !(Test-Path $local) -and !(Test-Path $roaming))
        Confirm-InkResult 'No app registration, shortcuts or Explorer verbs remain' (Test-InkUnregistered)
        Confirm-InkResult 'Setup copy retained by default' (Test-Path -LiteralPath $phase)
        if($Only -in @('All','Protect')){
            $existing=$user.OpenSubKey($emptyBefore)
            Confirm-InkResult 'Empty parents created by setup are gone and prior empty keys survive' (
                !$user.OpenSubKey("$reg\Classes\SystemFileAssociations\.md") -and !$user.OpenSubKey("$reg\Classes\Directory\shell") -and
                $null -ne $existing -and $existing.SubKeyCount -eq 0 -and $existing.ValueCount -eq 0)
            $existing.Dispose()
        }
    }
    if ($Only -in @('All','Upgrade')) {
        $older='output\versions\0.3.0'
        $previous="$base\prior"
        if (Test-Path "$older\InkFold.exe") {
            [void][IO.Directory]::CreateDirectory("$previous\examples")
            foreach ($name in @('InkFold.exe','README.md','LICENSE','THIRD-PARTY-NOTICES.txt')) {
                Copy-Item -LiteralPath "$older\$name" -Destination "$previous\$name"
            }
            Copy-Item -LiteralPath 'examples\靛青.css','examples\清理行尾空格.js' -Destination "$previous\examples"
            $p=$user.CreateSubKey("$reg\Publisher\InkFold")
            $p.SetValue('',$previous)
            $p.Dispose()
            $p=$user.CreateSubKey("$reg\Uninstall\InkFold")
            $p.SetValue('UninstallString','"'+$previous+'\uninstall.exe"')
            $p.SetValue('MainBinaryName','inkfold.exe')
            $p.SetValue('DisplayVersion','0.3.0')
            $p.SetValue('Publisher','InkFold contributors')
            $p.Dispose()
            Invoke-InkField full
            Confirm-InkResult 'Recognize archived 0.3.0 files and repair missing uninstaller' ((Get-InkInstallValue InstallLocation) -eq $previous -and (Test-Path "$previous\uninstall.exe"))
        } else {Invoke-InkField full $previous}
        Add-InkData
        $un=Start-Process -FilePath "$previous\uninstall.exe" -ArgumentList '/S' -WorkingDirectory $base -WindowStyle Hidden -PassThru -Wait
        if ($un.ExitCode -ne 0) {throw "Uninstaller failed $($un.ExitCode)"}
        Confirm-InkResult 'Windows uninstall entry keeps drafts by default' ((Test-InkUnregistered) -and !(Test-Path $previous) -and (Test-Path "$local\session.json"))
        Invoke-InkField residual
        Confirm-InkResult 'Setup clears previously retained profiles' (!(Test-Path $local) -and !(Test-Path $roaming))
    }
    if ($Only -in @('All','Package')) {
        Invoke-InkField full "$base\package-cleanup"
        Invoke-InkField purge-package
        Confirm-InkResult 'No app or uninstall entry remains after removing the setup copy' ((Test-InkUnregistered) -and !(Test-Path "$base\package-cleanup"))
    }
    Confirm-InkResult 'Personal file outside installation is byte-for-byte intact' ([IO.File]::ReadAllText($sample) -eq $expected)
    $report.passed=$true
} catch {
    $report.failure=$_.Exception.Message
    throw
} finally {
    # This invocation created the GUID. No recursive operation on real app keys.
    if ($uid -cmatch '^[0-9a-f]{32}$' -and $reg -ceq "Software\InkFoldSetupChecks\$uid") {
        $user.DeleteSubKeyTree($reg,$false)
        $key=$user.OpenSubKey('Software\InkFoldSetupChecks')
        if ($null -ne $key) {
            $empty=$key.SubKeyCount -eq 0 -and $key.ValueCount -eq 0
            $key.Dispose()
            if ($empty) {$user.DeleteSubKey('Software\InkFoldSetupChecks',$false)}
        }
    }
    $user.Dispose()
    $report|ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 "$base\result.json"
}

