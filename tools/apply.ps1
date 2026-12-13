# Copie les fichiers Kaon (marque, réglages, politiques) dans l'arbre Firefox avant la compilation.
# Sûr à relancer : chaque étape est idempotente. En cas d'échec le script s'arrête (code de sortie 1) sans rien défaire ;
# corriger puis relancer. Chemins toujours entre guillemets : un dossier contenant des espaces est accepté.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$base = Get-Content -LiteralPath "$root\base.json" -Raw | ConvertFrom-Json
if (-not (Test-Path -LiteralPath (Join-Path $base.srcdir 'browser\moz.build'))) { throw "Sources Firefox introuvables dans $($base.srcdir) (voir base.json)" }
# tout ce dont on a besoin est vérifié avant de toucher à l'arbre : pas d'état à moitié appliqué pour un fichier manquant
foreach ($need in 'branding\kaon', 'overlay', 'prefs\kaon.js', 'distribution\policies.json') {
  if (-not (Test-Path -LiteralPath "$root\$need")) { throw "Fichier ou dossier Kaon manquant : $root\$need" }
}
$brand = Join-Path $base.srcdir 'browser\branding\kaon'

if (Test-Path -LiteralPath $brand) { Remove-Item -LiteralPath $brand -Recurse -Force }
Copy-Item -LiteralPath "$root\branding\kaon" $brand -Recurse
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
  $ErrorActionPreference = 'Continue'
  $why = git -C $base.srcdir apply --check $p.FullName 2>&1 | Out-String
  $okCheck = $LASTEXITCODE -eq 0
  if ($okCheck) { git -C $base.srcdir apply $p.FullName 2>&1 | Out-Null }
  $okApply = $LASTEXITCODE -eq 0
  $ErrorActionPreference = 'Stop'
  if (-not $okCheck) { throw "Correctif $($p.Name) : ne s'applique pas sur $($base.srcdir) (déjà appliqué en partie, ou source modifiée) :`n$why" }
  if (-not $okApply) { throw "Correctif $($p.Name) : échec de l'application" }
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
