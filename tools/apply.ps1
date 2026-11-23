# Copie les fichiers Kaon (marque, réglages, politiques) dans l'arbre Firefox avant la compilation.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$base = Get-Content "$root\base.json" -Raw | ConvertFrom-Json
$brand = Join-Path $base.srcdir 'browser\branding\kaon'

if (Test-Path $brand) { Remove-Item $brand -Recurse -Force }
Copy-Item "$root\branding\kaon" $brand -Recurse
# Nouveaux fichiers de Kaon (extension intégrée…), copiés tels quels dans l'arbre
Copy-Item "$root\overlay\*" $base.srcdir -Recurse -Force
$ext = Join-Path $base.srcdir 'browser\extensions\moz.build'
$t = [IO.File]::ReadAllText($ext)
if ($t -notmatch '"kaon-core"') { [IO.File]::WriteAllText($ext, $t.Replace('DIRS += [', "DIRS += [`n    `"kaon-core`",")) }
# Réglages Kaon ajoutés aux préférences de la marque (fichier livré avec le navigateur)
$utf8 = New-Object System.Text.UTF8Encoding $false
$pref = Join-Path $brand 'pref\firefox-branding.js'
[IO.File]::WriteAllText($pref, [IO.File]::ReadAllText($pref) + "`n" + [IO.File]::ReadAllText("$root\prefs\kaon.js"), $utf8)

# Politiques à côté de l'exécutable (build de développement ; l'installateur les reprendra en Phase 7)
$dist = Join-Path $base.objdir 'dist\bin\distribution'
New-Item -ItemType Directory -Force $dist | Out-Null
Copy-Item "$root\distribution\policies.json" $dist -Force
'Fichiers Kaon appliqués.'
