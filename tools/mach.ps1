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
$env:VSLANG = '1033'   # messages des outils Microsoft en anglais (le journal de mach ne lit que l'UTF-8)
$src = '/' + $base.srcdir.Substring(0, 1).ToLower() + $base.srcdir.Substring(2)  # C:/x → /c/x (chemin MSYS2)
$cmd = "cd '$src' && ./mach " + (($MachArgs | ForEach-Object { "'" + ($_ -replace "'", "'\''") + "'" }) -join ' ')
& 'C:\mozilla-build\msys2\usr\bin\bash.exe' -l -c $cmd
exit $LASTEXITCODE
