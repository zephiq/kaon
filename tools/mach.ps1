# Lance une commande « mach » de Firefox dans l'environnement MozillaBuild, sans fenêtre interactive.
# Exemples : .\mach.ps1 bootstrap --application-choice browser --no-interactive
#            .\mach.ps1 build          .\mach.ps1 run
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$MachArgs)

$base = Get-Content (Join-Path $PSScriptRoot '..\base.json') -Raw | ConvertFrom-Json
$env:MOZILLABUILD = 'C:\mozilla-build\'
$env:MOZBUILD_STATE_PATH = $base.mozbuild_state
$env:MOZCONFIG = ((Resolve-Path (Join-Path $PSScriptRoot '..\mozconfig.win64')).Path -replace '\\', '/')
$env:MSYS2_PATH_TYPE = 'inherit'
$env:CHERE_INVOKING = '1'
$src = ($base.srcdir -replace '^([A-Za-z]):', { '/' + $_.Groups[1].Value.ToLower() })
$cmd = "cd '$src' && ./mach " + (($MachArgs | ForEach-Object { "'" + ($_ -replace "'", "'\''") + "'" }) -join ' ')
& 'C:\mozilla-build\msys2\usr\bin\bash.exe' -l -c $cmd
exit $LASTEXITCODE
