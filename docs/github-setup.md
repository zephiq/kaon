# Réglages GitHub à faire à la main

Ces réglages ne peuvent pas être faits par les fichiers du dépôt. Ils se font sur la page du dépôt, dans l'interface GitHub.

## Après la création du dépôt

- [ ] **Remplacer `zephiq/kaon`** dans `README.md` (badge de release) et `.github/ISSUE_TEMPLATE/config.yml` par le nom réel du dépôt.
- [ ] **LICENSE** : remplacer le fichier par le texte officiel de la MPL-2.0 (https://www.mozilla.org/media/MPL/2.0/index.txt). GitHub reconnaîtra alors la licence.
- [ ] **Description** (champ « About ») : par exemple « Navigateur personnel pour Windows basé sur Firefox ESR ».
- [ ] **Topics** : `firefox`, `firefox-esr`, `gecko`, `browser`, `web-browser`, `windows`, `privacy`, `mozilla`, `yt-dlp`, `tor`.
- [ ] **Security Advisories** : Settings > Security > Code security > activer « Private vulnerability reporting » (nécessaire pour [SECURITY.md](../SECURITY.md)).
- [ ] **Issues** : activées ; le formulaire vide est désactivé par `.github/ISSUE_TEMPLATE/config.yml`.
- [ ] **Captures d'écran** : ajouter des PNG dans `docs/images/` et décommenter le bloc du README.

## Publier une release

1. Compiler et empaqueter ([building.md](building.md)).
2. Calculer les empreintes : `Get-FileHash <fichier> -Algorithm SHA256`.
3. Créer la release (Releases > Draft a new release), joindre l'installateur et le zip portable, coller le modèle [`.github/release-template.md`](../.github/release-template.md) rempli.

## Facultatif

- Protéger la branche principale (Settings > Branches).
- Ajouter une image de présentation (Settings > Social preview), par exemple `branding/kaon/default256.png`.
