# Réglages GitHub à faire à la main

Ce que les fichiers du dépôt ne peuvent pas régler se fait sur la page GitHub du dépôt.

## Après la création du dépôt

- [ ] **Remplacer `zephiq/kaon`** dans `README.md` (badge de release) et `.github/ISSUE_TEMPLATE/config.yml` par le nom réel du dépôt.
- [ ] **LICENSE** : remplacer le fichier par le texte officiel de la MPL-2.0 (https://www.mozilla.org/media/MPL/2.0/index.txt). GitHub reconnaîtra alors la licence.
- [ ] **Description** (champ « About ») : par exemple « Navigateur personnel pour Windows basé sur Firefox ESR ».
- [ ] **Topics** : `firefox`, `firefox-esr`, `gecko`, `browser`, `web-browser`, `windows`, `privacy`, `mozilla`, `yt-dlp`, `tor`.
- [ ] **Security Advisories** : Settings > Security > Code security > activer « Private vulnerability reporting » (nécessaire pour [SECURITY.md](../SECURITY.md)).
- [ ] **Issues** : activées ; le formulaire vide est désactivé par `.github/ISSUE_TEMPLATE/config.yml`.
- [ ] **Capture d'écran** : enregistrer une image `docs/images/kaon.png` (fenêtre de Kaon avec la page d'accueil, ou le panneau du téléchargeur ouvert sur une vidéo), puis retirer le commentaire HTML autour de l'image en haut du README. Sous Windows : Maj+Win+S, ou la capture intégrée de Kaon. Fenêtre à environ 1200 px de large, sans onglet ni donnée personnelle visibles.

## Publier une release

1. Compiler et empaqueter ([building.md](building.md)).
2. Calculer les empreintes : `Get-FileHash <fichier> -Algorithm SHA256`.
3. Créer la release (Releases > Draft a new release), joindre l'installateur et le zip portable, coller le modèle [`.github/release-template.md`](../.github/release-template.md) rempli.

## Facultatif

- Protéger la branche principale (Settings > Branches).
- Ajouter une image de présentation (Settings > Social preview), par exemple `branding/kaon/default256.png`.
