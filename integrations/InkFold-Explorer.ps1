#requires -Version 5.1
# Optional, per-user Explorer verb only. No default association or machine keys.
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('Install','Remove','Status')]
    [string]$Action='Status',
    [string]$Executable
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if ($env:OS -ne 'Windows_NT') {throw 'Windows is required.'}
if ($Action -eq 'Install') {
    if (!$Executable) {
        $registered=[Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\Software\InkFold contributors\InkFold','','')
        if ($registered -and $registered -match '^[A-Za-z]:\\') {
            $Executable=Join-Path $registered 'inkfold.exe'
        }
        if (!$Executable -or !(Test-Path -LiteralPath $Executable -PathType Leaf)) {
            $Executable=Join-Path $env:LOCALAPPDATA 'InkFold\inkfold.exe'
        }
        if (!(Test-Path -LiteralPath $Executable -PathType Leaf)) {
            $Executable=Join-Path $PSScriptRoot 'InkFold.exe'
        }
    }
    $item=Get-Item -LiteralPath $Executable -ErrorAction Stop
    if ($item.PSIsContainer -or $item.Name -ine 'InkFold.exe' -or $item.FullName -notmatch '^[A-Za-z]:\\' -or $item.FullName.Contains('"') -or $item.FullName.Contains('%')) {
        throw 'Choose a local InkFold.exe path without percent signs.'
    }
    $exe=$item.FullName
    $command='"'+$exe+'" "%1"'
}
$owner='org.inkfold.editor.open.v1'
$keys=@('md','markdown','mdown','mkd','mkdn','mdwn','mdtxt','mtext','mdx','qmd','rmd','txt') |
    ForEach-Object { "Software\Classes\SystemFileAssociations\.$_\shell\InkFold.Open" }
$keys+= 'Software\Classes\Directory\shell\InkFold.Open'
$keys+='Software\Classes\Directory\Background\shell\InkFold.New'
$keys+='Software\Classes\Directory\shell\InkFold.New'
$user=[Microsoft.Win32.Registry]::CurrentUser
$branches=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$marker='InkFoldCreatedBranch'
foreach ($path in $keys) {
    $existing=$user.OpenSubKey($path)
    try {
        $ours=$null -ne $existing -and $existing.GetValue('InkFoldOwner') -eq $owner
        if ($Action -eq 'Status') {
            [pscustomobject]@{Key=$path;Registered=$ours}
            continue
        }
        if ($null -ne $existing -and !$ours) {throw "Reserved by another program. Unchanged: $path"}
        if ($Action -eq 'Remove' -and !$ours) {continue}
        if ($ours) {
            if (@($existing.GetSubKeyNames() | Where-Object {$_ -ine 'command'}).Count -or
                @($existing.GetValueNames() | Where-Object {$_ -notin @('','Icon','InkFoldOwner','MultiSelectModel')}).Count) {
                throw "Unexpected values. Unchanged: $path"
            }
            $prev=$existing.OpenSubKey('command')
            if ($null -ne $prev) {
                try {
                    if ($prev.SubKeyCount -or @($prev.GetValueNames() | Where-Object {$_ -ne ''}).Count) {
                        throw "Unexpected command. Unchanged: $path"
                    }
                } finally {$prev.Dispose()}
            }
        }
    } finally {if($null -ne $existing){$existing.Dispose()}}
    $target=if ($Action -eq 'Install') {"HKCU\$path -> $exe"} else {"HKCU\$path"}
    if (!$PSCmdlet.ShouldProcess($target, "$Action InkFold Explorer menu")) {continue}
    $parent=$path.Substring(0,$path.LastIndexOf('\'))
    $parts=$parent.Substring('Software\Classes\'.Length).Split('\')
    $at='Software\Classes'
    foreach ($part in $parts) {
        $at+="\$part"
        if (!$branches.Add($at) -or $Action -ne 'Install') {continue}
        $before=$user.OpenSubKey($at)
        if ($null -ne $before) {$before.Dispose(); continue}
        $created=$user.CreateSubKey($at)
        try {$created.SetValue($marker,$owner)} finally {$created.Dispose()}
    }
    if ($Action -eq 'Remove') {
        $user.DeleteSubKey("$path\command",$false)
        $user.DeleteSubKey($path,$false)
        continue
    }
    $verb=$user.CreateSubKey($path)
    try {
        $verb.SetValue('InkFoldOwner',$owner)
        $label='Open with &InkFold'
        $launch=$command
        if($path.EndsWith('InkFold.New')) {
            $label='New &Markdown in InkFold...'
            $argument=if($path.Contains('\Background\')){'%V'}else{'%1'}
            # A trailing dot avoids a drive root's final backslash escaping the quote.
            $launch='"'+$exe+'" --new-in "'+$argument+'\."'
        }
        $verb.SetValue('',$label)
        $verb.SetValue('Icon','"'+$exe+'",0')
        $verb.SetValue('MultiSelectModel','Single')
        $sub=$verb.CreateSubKey('command')
        try {$sub.SetValue('',$launch)} finally {$sub.Dispose()}
    } finally {$verb.Dispose()}
}
if ($Action -eq 'Remove') {
    foreach ($parent in ($branches | Sort-Object Length -Descending)) {
        $branch=$user.OpenSubKey($parent,$true)
        if ($null -eq $branch) {continue}
        try {
            if ($branch.GetValue($marker,'') -ne $owner) {continue}
            $branch.DeleteValue($marker)
            $empty=$branch.SubKeyCount -eq 0 -and $branch.ValueCount -eq 0
        } finally {$branch.Dispose()}
        if ($empty) {$user.DeleteSubKey($parent,$false)}
    }
}

