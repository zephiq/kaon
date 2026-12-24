# Compiler Kaon

Le dépôt ne contient que ce que Kaon ajoute à Firefox : marque, réglages, politiques, extension, correctifs. Les scripts de `tools/` copient ces fichiers dans les sources de Firefox ESR, puis lancent la compilation.

Les chemins ci-dessous sont ceux de [`base.json`](../base.json) et de [`mozconfig.win64`](../mozconfig.win64). Ils sont modifiables, mais `mozconfig.win64` (ligne `MOZ_OBJDIR`) et `base.json` doivent rester d'accord.

## Prérequis

- Windows 64 bits, avec assez d'espace disque pour les sources, le dossier d'objets et les outils (prévoyez plusieurs dizaines de Go).
- [MozillaBuild](https://firefox-source-docs.mozilla.org/setup/windows_build.html), installé dans `C:\mozilla-build\` (chemin attendu par `tools\mach.ps1`).
- Visual Studio avec la charge de travail C++ requise par la documentation de Mozilla pour la version de Firefox compilée.
- Git, disponible dans le `PATH` : `tools\apply.ps1` utilise `git apply` pour les correctifs.
- `sccache` (cache de compilation, demandé par `mozconfig.win64`), installé par le `bootstrap` de Firefox.

## Dossiers de travail

| Rôle | Chemin (`base.json`) |
|---|---|
| Sources de Firefox | `C:\kaon-build\src\firefox-153.9.0` |
| Dossier d'objets | `C:\kaon-build\obj` |
| État de MozillaBuild | `C:\kaon-build\mozbuild` |
| Fichiers produits par `release.ps1` | `C:\kaon-build\release` |

## Étapes

1. **Sources.** Téléchargez l'archive indiquée par `url` dans `base.json`, vérifiez son SHA-256 (champ `sha256`) :
   ```powershell
   Get-FileHash .\firefox-153.9.0esr.source.tar.xz -Algorithm SHA256
   ```
   puis extrayez-la pour que les sources se trouvent dans `C:\kaon-build\src\firefox-153.9.0`.
2. **Outils de compilation (une fois).**
   ```powershell
   .\tools\mach.ps1 bootstrap --application-choice browser --no-interactive
   ```
3. **Appliquer Kaon aux sources.** `tools\apply.ps1` copie `branding/kaon` et `overlay/`, applique les fichiers de `patches/` (un correctif déjà appliqué est ignoré, un correctif qui ne s'applique pas arrête le script), ajoute `prefs/kaon.js` à `firefox.js` et prépare `distribution/` :
   ```powershell
   .\tools\apply.ps1
   ```
4. **Compiler.** `tools\mach.ps1` lance `mach` dans l'environnement MozillaBuild ; `mozconfig.win64` est utilisé automatiquement :
   ```powershell
   .\tools\mach.ps1 build
   ```
   Pour essayer le résultat : `.\tools\mach.ps1 run` (voir plus bas pour le profil).
5. **Paquet et distribution.**
   ```powershell
   .\tools\mach.ps1 package
   .\tools\release.ps1
   ```
   `release.ps1` produit dans `C:\kaon-build\release` : `Kaon-<version>-setup.exe` (installateur NSIS) et `Kaon-<version>-portable.zip`. La version vient de `kaon.version` dans `prefs/kaon.js`.
6. **Empreintes pour la release :**
   ```powershell
   Get-FileHash C:\kaon-build\release\Kaon-*.* -Algorithm SHA256
   ```
   Reportez-les dans les notes de release ([`.github/release-template.md`](../.github/release-template.md)).

## Publier une release

1. Compilez, empaquetez et calculez les empreintes (étapes 4 à 6 ci-dessus).
2. Dans `README.md`, remplacez l'ancien numéro de version (liens de téléchargement, texte du bouton, commande `Get-FileHash`), et faites de même dans `docs/images/bouton.svg`.
3. Sur GitHub, Releases > Draft a new release : créez l'étiquette `v<version>`, joignez l'installateur et le zip portable, puis collez le modèle [`.github/release-template.md`](../.github/release-template.md) rempli.
4. Une fois la release en ligne, publiez le `update.json` produit par `release.ps1` à la racine du dépôt : c'est lui qui annonce la nouvelle version aux Kaon déjà installés.

## Durées

Je ne les ai pas mesurées. La première compilation complète de Firefox prend plusieurs heures sur une machine ordinaire ; les suivantes sont plus courtes grâce à `sccache` et à la compilation incrémentale. Si `apply.ps1` modifie un fichier de moteur (corrigé par un fichier de `patches/`, par exemple `widget/…`), seule la partie concernée est recompilée.

## Tester sans risque

Lancez toujours vos essais sur un profil jetable, jamais sur votre profil réel : un profil de test peut garder des réglages parasites. Par exemple, avec `kaon.exe -profile C:\kaon-test\profil` (dossier vide créé pour l'occasion).

## Si une étape échoue

- `apply.ps1` s'arrête sur un correctif : les sources ne correspondent pas à la version attendue (voir [updating-esr.md](updating-esr.md)).
- `mach` introuvable ou erreurs d'environnement : vérifiez que MozillaBuild est bien dans `C:\mozilla-build\`.
