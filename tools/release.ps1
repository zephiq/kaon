# Fabrique une version distribuable de Kaon à partir de la dernière compilation + « mach package » :
#   C:\kaon-build\release\Kaon-<version>-setup.exe      installateur (sans droits administrateur)
#   C:\kaon-build\release\Kaon-<version>-portable.zip   version portable (clé USB) : Kaon.exe + App\ + Profil\
# Usage : .\tools\mach.ps1 package ; .\tools\release.ps1
#   C:\kaon-build\release\update.json                   fichier de mises à jour À PUBLIER À LA MAIN (copier dans le dépôt, git push) ; jamais publié par ce script
# Refuse de travailler si le paquet « mach package » est plus ancien que la dernière compilation.
param([string]$Notes)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$base = Get-Content (Join-Path $root 'base.json') -Raw | ConvertFrom-Json
$dist = Join-Path $base.objdir 'dist'
$ver = [regex]::Match((Get-Content (Join-Path $root 'prefs\kaon.js') -Raw), 'pref\("kaon\.version",\s*"([\d.]+)"').Groups[1].Value
if (-not $ver) { throw 'kaon.version introuvable dans prefs\kaon.js' }
$zip = Get-ChildItem $dist -Filter 'kaon-*.win64.zip' | Where-Object Name -notmatch 'xpt' | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $zip) { throw 'Paquet introuvable : lancez d''abord .\tools\mach.ps1 package' }
# le paquet doit être postérieur à tout fichier compilé (hors dossier distribution, réécrit par apply.ps1) : sinon il contient une ancienne version
$bin = Join-Path $dist 'bin'
$newest = Get-ChildItem $bin -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike (Join-Path $bin 'distribution\*') } | Sort-Object LastWriteTime | Select-Object -Last 1
if ($newest -and $newest.LastWriteTime -gt $zip.LastWriteTime) {
  throw "Paquet périmé : $($zip.Name) date du $($zip.LastWriteTime) mais $($newest.FullName) a été compilé le $($newest.LastWriteTime). Lancez d'abord .\tools\mach.ps1 package"
}
$out = 'C:\kaon-build\release'
$work = Join-Path $out 'work'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force $work | Out-Null

# 1. programme : paquet de Firefox + dossier distribution de Kaon (règles, pack de langue français)
Expand-Archive $zip.FullName $work
$app = Join-Path $work 'Kaon'
# le dossier du paquet s'appelle déjà « kaon » (Windows ignore la casse)
New-Item -ItemType Directory -Force (Join-Path $app 'distribution\extensions') | Out-Null
Copy-Item (Join-Path $root 'distribution\policies.json') (Join-Path $app 'distribution') -Force
# tous les .xpi du dossier : pack de langue et, s'il a été déposé, uBlock0@raymondhill.net.xpi (uBlock sans réseau)
Copy-Item (Join-Path $root 'distribution\extensions\*') (Join-Path $app 'distribution\extensions') -Force
$ico = Join-Path $root 'branding\kaon\firefox.ico'

# garde-fou : aucun fichier publié (ni archive .ja/.xpi interne) ne doit contenir le nom d'utilisateur Windows (chemins de compilation)
Add-Type -AssemblyName System.IO.Compression
$enc = [Text.Encoding]::GetEncoding(28591)
$who = $env:USERNAME.ToLower()
$pats = @($who, $enc.GetString([Text.Encoding]::Unicode.GetBytes($who)))
function Test-Nom([byte[]]$d) {
  $s = $enc.GetString($d).ToLower()
  foreach ($p in $pats) { if ($s.Contains($p)) { return $true } }
  $false
}
$found = foreach ($f in Get-ChildItem $app -Recurse -File) {
  $d = [IO.File]::ReadAllBytes($f.FullName)
  if (Test-Nom $d) { $f.FullName }
  if ($f.Extension -in '.ja', '.xpi') {
    $z = New-Object IO.Compression.ZipArchive((New-Object IO.MemoryStream(, $d)))
    foreach ($e in $z.Entries) {
      $m = New-Object IO.MemoryStream; $s = $e.Open(); $s.CopyTo($m); $s.Close()
      if (Test-Nom $m.ToArray()) { "$($f.FullName) > $($e.FullName)" }
    }
  }
}
if ($found) { throw "Nom d'utilisateur trouvé dans les fichiers à publier :`n$($found -join "`n")" }

# 2. installateur
$setup = Join-Path $out "Kaon-$ver-setup.exe"
& (Join-Path $base.mozbuild_state 'nsis\makensis.exe') /V2 "/DSRC=$app" "/DVER=$ver" "/DOUT=$setup" "/DICON=$ico" (Join-Path $PSScriptRoot 'kaon-setup.nsi')
if ($LASTEXITCODE) { throw "makensis a échoué ($LASTEXITCODE)" }

# 3. version portable
$port = Join-Path $work 'Kaon-portable'
New-Item -ItemType Directory -Force $port | Out-Null
Move-Item $app (Join-Path $port 'App')
# la version portable ne télécharge pas l'installateur : elle se met à jour en remplaçant son dossier
$pp = Join-Path $port 'App\browser\defaults\preferences'
New-Item -ItemType Directory -Force $pp | Out-Null
Set-Content (Join-Path $pp 'kaon-portable.js') 'pref("kaon.portable", true);' -Encoding ascii
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /optimize "/win32icon:$ico" "/out:$(Join-Path $port 'Kaon.exe')" /r:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'portable-launcher.cs')
if ($LASTEXITCODE) { throw "compilation du lanceur portable échouée ($LASTEXITCODE)" }
$pzip = Join-Path $out "Kaon-$ver-portable.zip"
if (Test-Path $pzip) { Remove-Item $pzip -Force }
Compress-Archive (Join-Path $port '*') $pzip
Remove-Item $work -Recurse -Force

# 4. update.json (lu par Kaon à l'adresse kaon.update.url) : à vérifier puis à publier à la main
$notesOut = $Notes
if (-not $notesOut -and (Test-Path (Join-Path $root 'update.json'))) {
  $old = Get-Content (Join-Path $root 'update.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($old.version -eq $ver) { $notesOut = $old.notes } # même version : on garde les notes déjà écrites
}
if (-not $notesOut) { Write-Warning 'Aucune note de version : relancez avec -Notes "..." ou complétez update.json.' }
$sha = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
$upd = [ordered]@{ version = $ver; url = "https://github.com/zephiq/kaon/releases/download/v$ver/Kaon-$ver-setup.exe"; sha256 = $sha; notes = [string]$notesOut }
$updFile = Join-Path $out 'update.json'
[IO.File]::WriteAllText($updFile, (($upd | ConvertTo-Json) -replace '\\u0027', "'") + "`n", (New-Object System.Text.UTF8Encoding $false))
Write-Host "update.json écrit dans $updFile (non publié : le copier dans le dépôt puis pousser)."
Get-Item $setup, $pzip | Select-Object Name, @{ n = 'Mo'; e = { [math]::Round($_.Length / 1MB) } }
