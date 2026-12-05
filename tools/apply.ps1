# Copie les fichiers Kaon (marque, réglages, politiques) dans l'arbre Firefox avant la compilation.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$base = Get-Content "$root\base.json" -Raw | ConvertFrom-Json
$brand = Join-Path $base.srcdir 'browser\branding\kaon'

if (Test-Path $brand) { Remove-Item $brand -Recurse -Force }
Copy-Item "$root\branding\kaon" $brand -Recurse
# Nouveaux fichiers de Kaon (extension intégrée…), copiés tels quels dans l'arbre
Copy-Item "$root\overlay\*" $base.srcdir -Recurse -Force
# Copy-Item garde la date d'origine : on date les fichiers d'aujourd'hui sinon la compilation peut ne pas les reprendre
Get-ChildItem "$root\overlay" -Recurse -File | % { (Get-Item (Join-Path $base.srcdir $_.FullName.Substring("$root\overlay\".Length))).LastWriteTime = Get-Date }
# Correctifs Firefox (patches\*.patch) appliqués à l'arbre source ; déjà appliqué = ignoré, ne s'applique pas = arrêt net
foreach ($p in Get-ChildItem "$root\patches\*.patch" | Sort-Object Name) {
  $ErrorActionPreference = 'Continue' # PowerShell 5.1 : la sortie d'erreur de git ne doit pas arrêter le script ici
  git -C $base.srcdir apply --reverse --check $p.FullName 2>$null
  $applied = $LASTEXITCODE -eq 0
  $ErrorActionPreference = 'Stop'
  if ($applied) { continue }
  git -C $base.srcdir apply --check $p.FullName
  if ($LASTEXITCODE) { throw "Correctif $($p.Name) : ne s'applique pas sur $($base.srcdir)" }
  git -C $base.srcdir apply $p.FullName
  if ($LASTEXITCODE) { throw "Correctif $($p.Name) : échec de l'application" }
}
$ext = Join-Path $base.srcdir 'browser\extensions\moz.build'
$t = [IO.File]::ReadAllText($ext)
if ($t -notmatch '"kaon-core"') { [IO.File]::WriteAllText($ext, $t.Replace('DIRS += [', "DIRS += [`n    `"kaon-core`",")) }
# Réglages Kaon ajoutés à la fin de firefox.js : ce fichier est lu après celui de la marque, il écraserait sinon nos valeurs
$utf8 = New-Object System.Text.UTF8Encoding $false
$pref = Join-Path $base.srcdir 'browser\app\profile\firefox.js'
$mark = '// ===== KAON ====='
$cur = [IO.File]::ReadAllText($pref); $i = $cur.IndexOf($mark); if ($i -ge 0) { $cur = $cur.Substring(0, $i) }
[IO.File]::WriteAllText($pref, $cur + $mark + "`n" + [IO.File]::ReadAllText("$root\prefs\kaon.js"), $utf8)

# Politiques à côté de l'exécutable (build de développement ; l'installateur les reprendra en Phase 7)
$dist = Join-Path $base.objdir 'dist\bin\distribution'
New-Item -ItemType Directory -Force $dist | Out-Null
Copy-Item "$root\distribution\policies.json" $dist -Force
# Paquet de langue français fourni avec Kaon (installé au premier démarrage, sans téléchargement)
# et uBlock Origin si distribution\extensions\uBlock0@raymondhill.net.xpi a été déposé (facultatif : sinon téléchargé par la règle)
New-Item -ItemType Directory -Force (Join-Path $dist 'extensions') | Out-Null
Copy-Item "$root\distribution\extensions\*" (Join-Path $dist 'extensions') -Force
'Fichiers Kaon appliqués.'
