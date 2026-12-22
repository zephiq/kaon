# Kaon Next : copie de travail séparée (C:\kaon-build\next), sans compilation.
# Copie l'extension kaon-core, les réglages et les politiques du dépôt dans l'application dupliquée.
# Ne touche ni à C:\kaon-build\obj (le Kaon de tous les jours) ni à son profil.
param([switch]$Lancer, [string]$app = 'C:\kaon-build\next\app')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (-not (Test-Path "$app\kaon.exe")) { throw "Copie de l'application absente : $app" }
robocopy "$root\overlay\browser\extensions\kaon-core\extension" "$app\browser\chrome\browser\builtin-addons\kaon-core" /MIR /NJH /NJS /NDL /NFL /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy : $LASTEXITCODE" }
Copy-Item "$root\overlay\browser\extensions\kaon-core\zone.xhtml" "$app\browser\chrome\browser\content\browser\kaon-zone.xhtml" -Force
Copy-Item "$root\distribution\policies.json" "$app\distribution" -Force
# mêmes réglages, ajoutés une seconde fois à la fin : la dernière valeur l'emporte
$pref = "$app\browser\defaults\preferences\firefox.js"
$mark = '// ===== KAON NEXT ====='
$cur = [IO.File]::ReadAllText($pref); $i = $cur.IndexOf($mark); if ($i -ge 0) { $cur = $cur.Substring(0, $i) }
[IO.File]::WriteAllText($pref, $cur.TrimEnd() + "`n" + $mark + "`n" + [IO.File]::ReadAllText("$root\prefs\kaon.js"), (New-Object System.Text.UTF8Encoding $false))
# cache de démarrage : il garderait les anciens scripts (l'identifiant de compilation ne change pas)
Remove-Item 'C:\kaon-build\next\profil\startupCache', "$env:LOCALAPPDATA\Mozilla\Kaon\Profiles\next\startupCache" -Recurse -Force -ErrorAction SilentlyContinue
'Kaon Next à jour.'
if ($Lancer) { Start-Process "$app\kaon.exe" -ArgumentList '-no-remote', '-profile', 'C:\kaon-build\next\profil' }
