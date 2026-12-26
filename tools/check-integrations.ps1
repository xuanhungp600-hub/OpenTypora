#requires -Version 7
# Read real installation metadata only. All extensions and CLI state are disposable.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root
$extension=Get-Content -Encoding UTF8 -Raw -LiteralPath 'integrations/vscode/package.json' | ConvertFrom-Json
$version=$extension.version
$vsix=(Resolve-Path -LiteralPath "output/integrations/InkFold-$version.vsix").Path
$dir=Join-Path $root ('output/integrations/field-'+[guid]::NewGuid().ToString('N'))
$data=Join-Path $dir 'user'
$extensions=Join-Path $dir 'extensions'
$exe=(Resolve-Path -LiteralPath 'src-tauri/target/release/inkfold.exe').Path
$explorer=Join-Path $root 'integrations/InkFold-Explorer.ps1'
foreach($folder in @($dir,$data,$extensions)){[void](New-Item -ItemType Directory -Path $folder)}
Write-Output "INTEGRATIONS_FIELD=$dir"
$checks=[ordered]@{version=$version;vsix=(Get-FileHash -LiteralPath $vsix).Hash;passed=$false}
try {
    $before=@(& $explorer -Action Status)
    $before | ConvertTo-Json | Set-Content -LiteralPath "$dir/status.json" -Encoding UTF8
    if ($before.Count -ne 15){throw 'Expected 15 Explorer entries.'}
    $checks.status=$before.Count
    # No registration is permitted in this test.
    $dry=@(& pwsh -NoProfile -File $explorer -Action Install -Executable $exe -WhatIf)
    $dry | Set-Content -LiteralPath "$dir/whatif.txt" -Encoding UTF8
    if ($LASTEXITCODE -ne 0 -or @($dry | Where-Object { $_.Contains('InkFold Explorer menu') -and $_.Contains($exe) }).Count -ne 15) {
        throw 'Missing Explorer commands in WhatIf output.'
    }
    $after=@(& $explorer -Action Status)
    if (($before|ConvertTo-Json) -ne ($after|ConvertTo-Json)) { throw 'Explorer state changed.' }
    $checks.whatIf=15
    $id=$extension.publisher+'.'+$extension.name+'-'+$version
    $env:VSCODE_CLI_DISABLE_TELEMETRY='1'
    $env:VSCODE_IPC_HOOK_CLI=$null
    & code.cmd --user-data-dir $data --extensions-dir $extensions --disable-telemetry --install-extension $vsix *> "$dir/install.log"
    if($LASTEXITCODE -ne 0){throw 'Isolated VSIX installation failed.'}
    $installed=Join-Path $extensions $id
    $checks.verified=@()
    foreach($file in @('extension.js','lookup.js','README.md')){
        if ((Get-FileHash -LiteralPath "$installed/$file").Hash -ne (Get-FileHash -LiteralPath "integrations/vscode/$file").Hash) {
            throw "VSIX source mismatch: $file"
        }
        $checks.verified+=$file
    }
    $manifest=Get-Content -Raw -Encoding UTF8 -LiteralPath "$installed/package.json" | ConvertFrom-Json
    if ($manifest.version -ne $version -or $manifest.main -ne './extension.js' -or
        $manifest.contributes.commands[0].command -ne 'inkfold.open'){throw 'Wrong manifest'}
    $checks.extension=$id
    $probe=& node -e "const x=require(process.argv[1]); x.installedEditor().then(p=>console.log(JSON.stringify({registered:x.localEditor(p),portable:x.localEditor(process.argv[2]),reject:x.localEditor(process.execPath)===false})))" "$installed/lookup.js" $exe
    if($LASTEXITCODE -ne 0){throw 'Lookup check failed.'}
    $checks.lookup=($probe | ConvertFrom-Json)
    if (!$checks.lookup.portable -or !$checks.lookup.reject){throw 'Wrong executable selection.'}
    $checks.passed=$true
} finally {
    $checks | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$dir/result.json" -Encoding UTF8
    Get-Content -Encoding UTF8 -LiteralPath "$dir/result.json"
}
