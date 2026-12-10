# Passer à une nouvelle version de Firefox ESR

Kaon fixe sa version de base dans [`base.json`](../base.json) (actuellement `153.8.0esr`). Pour reprendre les correctifs de sécurité de Mozilla, il faut recompiler sur la nouvelle version.

## Procédure

1. **Repérer la version.** Consultez les notes de version de Firefox ESR et les avis de sécurité Mozilla (MFSA) : https://www.mozilla.org/security/advisories/ . Notez les MFSA concernés pour les notes de release.
2. **Mettre à jour `base.json`** : `version`, `url`, `sha256` (copié depuis le fichier `SHA256SUMS` officiel indiqué par `sha256_source`) et `srcdir` (nom du dossier des sources).
3. **Extraire la nouvelle archive** dans le nouveau `srcdir`, après avoir vérifié son SHA-256.
4. **Vérifier les correctifs** (voir ci-dessous), puis lancer `.\tools\apply.ps1`.
5. **Compiler, empaqueter, tester** : `.\tools\mach.ps1 build`, `.\tools\mach.ps1 package`, `.\tools\release.ps1` (voir [building.md](building.md)).
6. **Incrémenter `kaon.version`** dans `prefs/kaon.js` et publier la release avec le modèle [`.github/release-template.md`](../.github/release-template.md).

## Patches et fichiers de remplacement

- **`patches/*.patch`** : `apply.ps1` les applique avec `git apply`. Un correctif déjà présent est ignoré ; un correctif qui ne s'applique pas arrête le script. Le correctif du bug 1955763 est à **retirer** dès que l'ESR visée contient la correction de Mozilla (corrigée dans Firefox 163, d'après l'en-tête du fichier).
- **`overlay/`** : les fichiers qui remplacent un fichier de Firefox (`widget/windows/nsWindow.cpp`, `toolkit/actors/PictureInPictureChild.sys.mjs`) ne suivent pas automatiquement les changements de Mozilla. Comparez-les avec les versions de la nouvelle ESR et fusionnez les modifications de Mozilla avant de recompiler, sinon vous écraseriez des correctifs de sécurité. Les nouveaux fichiers de Kaon (`kaon-core`) ne sont pas concernés.
- **`prefs/kaon.js`** : vérifiez que les préférences utilisées existent encore dans la nouvelle version (Mozilla en renomme ou en retire à chaque ESR).

## Vérifications avant de publier

- [ ] `apply.ps1` s'exécute sans erreur sur les sources neuves.
- [ ] La compilation réussit ; Kaon démarre sur un profil jetable.
- [ ] Les fonctions propres à Kaon fonctionnent : Nouvel onglet, Réglages rapides, uBlock Origin, téléchargeur de vidéos, fenêtre privée avec Tor, fenêtre aux coins arrondis, incrustation vidéo.
- [ ] `about:support` indique la bonne version de Firefox.
- [ ] Les empreintes SHA-256 sont dans les notes de release, avec les MFSA repris.
