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
[IO.File]::WriteAllText($pref, $cur.TrimEnd() + "`n" + $mark + "`n" + [IO.File]::ReadAllText("$root\prefs\kaon.js") + "`n" + [IO.File]::ReadAllText("$root\prefs\canary.js"), (New-Object System.Text.UTF8Encoding $false))
# marque Canary : nom et images des fenêtres (l'icône du programme : tools\icone.py, une seule fois)
Copy-Item "$root\branding\canary\content\*" "$app\browser\chrome\browser\content\branding" -Force
foreach ($k in 'concerned', 'happy', 'in-circle') { Copy-Item "$root\branding\canary\mascotte.svg" "$app\chrome\toolkit\skin\classic\global\illustrations\kit-$k.svg" -Force }
# pages d'erreur : ni le renard ni ses dessins (la mascotte endormie sans connexion, un bouclier pour un site dangereux)
Copy-Item "$app\chrome\toolkit\skin\classic\global\illustrations\shield-alert.svg" "$app\chrome\toolkit\skin\classic\global\illustrations\security-error.svg" -Force
# listes vides de Firefox (historique, onglets synchronisés, extensions) : la mascotte endormie à la place des dessins de Mozilla
$vide = [IO.File]::ReadAllText("$root\branding\canary\mascotte-vide.svg") -replace '^<svg ', '<svg width="160" height="160" '
[IO.File]::WriteAllText("$app\chrome\toolkit\skin\classic\global\illustrations\no-connection.svg", $vide)
foreach ($f in 'content\browser\firefoxview\history-empty.svg', 'content\browser\firefoxview\synced-tabs-empty.svg', 'skin\classic\browser\addons\extensions-panel-empty-illustration.svg') { [IO.File]::WriteAllText("$app\browser\chrome\browser\$f", $vide) }
$utf8 = New-Object System.Text.UTF8Encoding $false
foreach ($f in 'chrome\browser\builtin-addons\kaon-core\l10n\fr\branding\brand.ftl', 'localization\en-US\branding\brand.ftl', 'chrome\en-US\locale\branding\brand.properties') {
  $t = [IO.File]::ReadAllText("$app\browser\$f")
  [IO.File]::WriteAllText("$app\browser\$f", ($t -replace '(?m)^((?:-brand-(?:short|shortcut|full)-name|brand(?:Short|Full)Name) ?= ?Kaon)(?: Canary)?(\r?)$', '$1 Canary$2'), $utf8)
}
# cache de démarrage : il garderait les anciens scripts (l'identifiant de compilation ne change pas)
# (seulement pour l'application de l'utilisateur : une copie de travail ne touche pas à son profil)
if ($app -eq 'C:\kaon-build\next\app') { Remove-Item 'C:\kaon-build\next\profil\startupCache', "$env:LOCALAPPDATA\Mozilla\Kaon\Profiles\next\startupCache" -Recurse -Force -ErrorAction SilentlyContinue }
'Kaon Next à jour.'
if ($Lancer) { Start-Process "$app\kaon.exe" -ArgumentList '-no-remote', '-profile', 'C:\kaon-build\next\profil' }
