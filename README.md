<div align="center">

<img src="branding/kaon/default256.png" alt="Logo de Kaon" width="112" height="112">

# Kaon

**Un navigateur pour Windows basé sur Firefox ESR, avec ses outils intégrés et sans services en ligne.**

[![Dernière release](https://img.shields.io/github/v/release/zephiq/kaon?label=release&color=7c6cf2)](https://github.com/zephiq/kaon/releases/latest)
[![Licence MPL-2.0](https://img.shields.io/badge/licence-MPL--2.0-4c566a)](LICENSE)
[![Windows 64 bits](https://img.shields.io/badge/Windows-64%20bits-0f6cbd)](#installation)

[![Télécharger](https://img.shields.io/badge/Télécharger-7c6cf2?style=for-the-badge)](https://github.com/zephiq/kaon/releases/latest)
&nbsp;
[![Compiler](https://img.shields.io/badge/Compiler-2b2b36?style=for-the-badge)](docs/building.md)

</div>

<br>

<p align="center">
  <img src="docs/images/hero.png" alt="Kaon avec le thème Prisme : page Nouvel onglet, logo et champ de recherche sur un fond en dégradé" width="100%">
</p>

<br>

Kaon part de Firefox ESR 153.9. Je l'ai réglé pour qu'il n'appelle aucun service Mozilla et j'y ai ajouté les outils que j'installais toujours à côté : un téléchargeur de vidéos, des thèmes, des espaces de travail et une fenêtre privée qui passe par Tor. Tout tient dans une extension intégrée, `kaon-core`, et un fichier de préférences.

## Téléchargeur de vidéos

Le bouton de la barre d'adresse liste les vidéos de la page, avec une image, la durée et la résolution de chacune. Choisissez la qualité ou l'audio seul, Kaon télécharge avec yt-dlp et ffmpeg. Les deux outils sont récupérés au premier usage et leur empreinte SHA-256 est vérifiée.

<img src="docs/images/downloader.png" alt="Panneau du téléchargeur ouvert sur une page avec trois vidéos détectées" width="100%">

## Thèmes

19 thèmes, clairs et sombres, qui colorent l'interface et les pages de Kaon. La barre d'outils peut être unie, teintée ou en dégradé, et l'accent, les arrondis et la densité se règlent à part.

<img src="docs/images/themes.png" alt="Six thèmes de Kaon : Aube, Sable, Dragée, Nord, Aurore et Crépuscule" width="100%">

## Espaces de travail

Rangez vos onglets par contexte : un espace pour le travail, un autre pour la lecture. Les pastilles à gauche des onglets passent d'un espace à l'autre, et les onglets épinglés restent visibles partout.

<img src="docs/images/spaces.png" alt="Trois espaces, Perso, Travail et Lecture, avec l'espace Travail actif" width="100%">

## Aperçu de lien

Maj+clic sur un lien l'ouvre dans un panneau au-dessus de la page. Vous le lisez, puis vous le fermez avec Échap ou vous l'ouvrez dans un onglet.

<img src="docs/images/glance.png" alt="Aperçu d'un article ouvert par-dessus la page en cours" width="100%">

## Palette Ctrl+K

Une seule barre pour chercher un onglet ouvert ou fermé, un favori, une action du navigateur ou une recherche sur le web. Ctrl+Maj+A limite la recherche aux onglets.

<img src="docs/images/palette.png" alt="Palette de commandes avec les actions qui correspondent à « fenêtre »" width="100%">

## Bouclier et confidentialité

uBlock Origin est installé d'office et le bouclier affiche ce qui a été bloqué sur la page, avec des réglages par site. HTTPS uniquement, DNS chiffré, protection renforcée contre le pistage et télémétrie coupée. Pas de compte Mozilla, de Pocket ni de fonctions d'IA.

<img src="docs/images/shield.png" alt="Panneau du bouclier sur un site, avec quatre éléments bloqués et les réglages du site" width="100%">

## Fenêtre privée avec Tor

Le bouton Tor d'une fenêtre privée fait passer cette fenêtre par le réseau Tor, avec quelques protections en plus : fuseau UTC, anglais, taille d'affichage arrondie, WebRTC coupé. Le Tor Expert Bundle est téléchargé la première fois.

<img src="docs/images/private-tor.png" alt="Fenêtre privée de Kaon avec le bouton Tor dans la barre d'onglets" width="100%">

## Réglages

Tout se règle depuis une seule page en cartes : apparence, onglets et espaces, confidentialité, raccourcis. Les réglages s'exportent dans un fichier et se réimportent sur une autre machine.

<img src="docs/images/settings.png" alt="Page des réglages avec la grille des thèmes ouverte" width="100%">

## Sous le capot

- **Firefox ESR à jour.** Kaon suit la branche ESR de Mozilla et reprend chaque version de sécurité.
- **Un correctif que Mozilla n'a pas encore livré en ESR.** Les vidéos HEVC de TikTok saccadaient à cause d'un bug sur la durée des images ([bug 1955763](https://bugzilla.mozilla.org/show_bug.cgi?id=1955763)), corrigé dans Firefox 163 : j'applique leur correctif dans [`patches/`](patches/) en attendant l'ESR.
- **Mises à jour vérifiées.** Kaon signale une nouvelle version et refuse l'installateur si son empreinte SHA-256 ne correspond pas à celle publiée.
- **Tests automatiques.** Une batterie de tests pilote le navigateur compilé ([`tests/`](tests/)).
- **Code en modules.** La partie privilégiée est découpée par fonction ([architecture](docs/architecture.md)). Les réglages sont dans [`prefs/kaon.js`](prefs/kaon.js) et [`distribution/policies.json`](distribution/policies.json).

## Installation

1. Prenez `Kaon-<version>-setup.exe` ou le zip portable dans les [Releases](https://github.com/zephiq/kaon/releases/latest).
2. Vérifiez son empreinte : `Get-FileHash .\Kaon-<version>-setup.exe -Algorithm SHA256`, à comparer avec celle de la release.
3. Lancez-le. Pas besoin de droits administrateur. Kaon a son propre profil et ne touche pas à celui de Firefox.

Pour compiler vous-même : [docs/building.md](docs/building.md).

## Limites connues

- Les fichiers ne sont pas signés : SmartScreen avertira au premier lancement.
- Windows 64 bits seulement.
- Pas de protection contre les sites frauduleux (Safe Browsing) : elle demande une clé Google que je n'ai pas.
- Le Tor de Kaon n'est pas Tor Browser et n'a pas été audité. Pour un vrai besoin d'anonymat, utilisez Tor Browser.
- C'est un projet personnel, maintenu par une seule personne, sans calendrier promis.

## Licence

Kaon est sous licence [MPL-2.0](LICENSE), composants tiers dans [NOTICE.md](NOTICE.md). Sécurité : [SECURITY.md](SECURITY.md). Contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
Kaon n'est pas affilié à Mozilla. « Firefox » est une marque de la Mozilla Foundation.
