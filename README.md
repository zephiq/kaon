<div align="center">

<img src="branding/kaon/default256.png" alt="Logo de Kaon" width="112" height="112">

# Kaon

**Un navigateur pour Windows basé sur Firefox ESR : téléchargeur et lecteur vidéo, thèmes, espaces de travail et fenêtre privée Tor intégrés.**

[![Dernière release](https://img.shields.io/github/v/release/zephiq/kaon?label=release&color=7c6cf2)](https://github.com/zephiq/kaon/releases/latest)
[![Licence MPL-2.0](https://img.shields.io/badge/licence-MPL--2.0-4c566a)](LICENSE)
[![Windows 64 bits](https://img.shields.io/badge/Windows-64%20bits-0f6cbd)](#installation)

[![Télécharger](https://img.shields.io/badge/Télécharger-7c6cf2?style=for-the-badge)](https://github.com/zephiq/kaon/releases/latest)
&nbsp;
[![Compiler](https://img.shields.io/badge/Compiler-2b2b36?style=for-the-badge)](docs/building.md)

<sub>Fichiers non signés : Windows affichera un avertissement SmartScreen, voir [Installation](#installation).</sub>

</div>

<br>

Kaon part de Firefox ESR 153.9. Je l'ai réglé pour couper la télémétrie, les études, le compte Mozilla, Pocket et les suggestions sponsorisées, et j'y ai ajouté les outils que j'installais toujours à côté. Contrairement à Firefox, ils sont déjà là, configurés, sans extension à chercher.

<p align="center">
  <img src="docs/images/hero.png" alt="Kaon avec le thème Prisme : page Nouvel onglet, logo Kaon et champ de recherche sur un fond en dégradé" width="100%">
</p>

## Téléchargeur et lecteur vidéo

Le bouton de la barre d'adresse liste les vidéos de la page (image, durée, résolution). Choisissez la qualité ou l'audio seul : Kaon télécharge avec yt-dlp et ffmpeg, récupérés au premier usage et vérifiés par leur empreinte SHA-256. Quand une vidéo existe en plusieurs langues, elles sont toutes gardées dans le même fichier. Si la page contient plusieurs épisodes, chacun garde son propre nom, et Kaon indique le site d'où vient chaque vidéo.

Les cookies ne sont envoyés qu'au site concerné. Hors des grands sites vidéo (YouTube, Vimeo, Dailymotion, Twitch…), ils ne partent qu'après un clic sur Télécharger.

<img src="docs/images/downloader.png" alt="Panneau du téléchargeur ouvert sur une page d'essai avec trois vidéos détectées" width="100%">

Le bouton ▶ ouvre le **lecteur vidéo de Kaon**, qui affiche la vidéo seule par-dessus la page, sans le site autour :

- flux HLS et fichiers simples, avec choix de la qualité et des langues ;
- sous-titres du site ou importés (.srt, .vtt) ;
- vitesse, image dans l'image, plein écran, aperçu au survol ;
- téléchargement ou ouverture dans un onglet ;
- reprise de la même vidéo là où vous l'aviez laissée.

Il n'est pas disponible dans une fenêtre Tor.

<img src="docs/images/player.png" alt="Lecteur vidéo de Kaon par-dessus une page : la vidéo en grand avec la barre de commandes et le menu de qualité et de langue ouvert" width="100%">

## Nettoyer la page

Cliquez sur un bloc gênant (bandeau, fenêtre qui masque le texte) : il disparaît et reste masqué à chaque visite du site. « Remettre », dans le bouclier, le fait réapparaître.

<img src="docs/images/zap.png" alt="Page d'article avec un bloc surligné en cours de sélection pour le masquer" width="100%">

## Thèmes

20 thèmes, clairs et sombres, qui colorent l'interface et les pages de Kaon. La barre d'outils peut être unie, teintée ou en dégradé, et l'accent, les arrondis et la densité se règlent à part.

<img src="docs/images/themes.png" alt="Six thèmes de Kaon : Aube, Sable, Dragée, Nord, Aurore et Crépuscule" width="100%">

## Espaces de travail

Rangez vos onglets par contexte : un espace pour le travail, un autre pour la lecture. Les pastilles à gauche des onglets passent d'un espace à l'autre, et les onglets épinglés restent visibles partout.

<img src="docs/images/spaces.png" alt="Trois espaces, Perso, Travail et Lecture, avec l'espace Travail actif" width="100%">

## Aperçu de lien et palette Ctrl+K

Maj+clic sur un lien l'ouvre dans un panneau au-dessus de la page. L'adresse du site s'affiche toujours avant le titre de la page, pour voir où vous êtes vraiment. Fermez avec Échap ou ouvrez dans un onglet.

<img src="docs/images/glance.png" alt="Aperçu d'un article ouvert par-dessus la page en cours, adresse du site en haut du panneau" width="100%">

Ctrl+K ouvre une barre unique pour chercher un onglet ouvert ou fermé, un favori, une action du navigateur ou une recherche sur le web. Ctrl+Maj+A limite la recherche aux onglets. « Copier la page en texte » y copie l'article sans les menus ni les publicités, avec son titre et son adresse.

<img src="docs/images/palette.png" alt="Palette de commandes avec les actions qui correspondent à « fenêtre »" width="100%">

## Bouclier et confidentialité

uBlock Origin est installé d'office et le bouclier affiche ce qui a été bloqué sur la page, avec des réglages par site. Les sites de phishing et de virus connus sont bloqués avant de s'ouvrir. HTTPS uniquement, DNS chiffré (avec repli sur le DNS du système si le serveur chiffré ne répond pas : mode 2, pas de blocage), protection stricte contre le pistage, télémétrie coupée. Pas de compte Mozilla, de Pocket ni de fonctions d'IA. Si votre session Windows est protégée, son code PIN ou mot de passe est demandé avant d'afficher un mot de passe enregistré.

<img src="docs/images/shield.png" alt="Panneau du bouclier sur un site, avec quatre éléments bloqués et les réglages du site" width="100%">

## Fenêtre privée avec Tor

Le bouton Tor d'une fenêtre privée fait passer cette fenêtre par le réseau Tor, avec quelques protections en plus : fuseau UTC, anglais, taille d'affichage arrondie, WebRTC coupé. Le Tor Expert Bundle est téléchargé la première fois. Dans cette fenêtre, les téléchargements passent aussi par Tor.

<img src="docs/images/private-tor.png" alt="Fenêtre privée de Kaon avec le bouton Tor dans la barre d'onglets" width="100%">

## Réglages

Tout se règle depuis une seule page en cartes : apparence, onglets et espaces, confidentialité, raccourcis. Les réglages s'exportent dans un fichier et se réimportent sur une autre machine. Kaon vous prévient si un raccourci remplace une touche de Firefox.

<img src="docs/images/settings.png" alt="Page des réglages avec la grille des thèmes ouverte" width="100%">

## Installation

1. Allez dans les [Releases](https://github.com/zephiq/kaon/releases/latest) et prenez `Kaon-<version>-setup.exe` ou le zip portable. L'installateur propose d'installer les nouvelles versions ; la version portable prévient seulement, et il faut remplacer son dossier à la main.
2. Vérifiez l'empreinte. L'empreinte SHA-256 de chaque fichier est dans les notes de la release. Dans PowerShell : `Get-FileHash .\Kaon-<version>-setup.exe -Algorithm SHA256`, puis comparez.
3. Lancez-le. Les fichiers ne sont pas signés : Windows affiche « Windows a protégé votre ordinateur ». Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**. Windows affiche ce message pour les applications non signées et peu connues ; une signature coûte cher et je n'en ai pas. Si l'empreinte de l'étape 2 ne correspond pas, ne le lancez pas.

Pas besoin de droits administrateur. Kaon a son propre profil et ne touche pas à celui de Firefox. Pour compiler vous-même : [docs/building.md](docs/building.md).

## Limites connues

- Fichiers non signés : SmartScreen avertit au premier lancement.
- Windows 64 bits seulement.
- Kaon contacte encore des serveurs : Mozilla (extensions, liste de certificats révoqués), le dépôt GitHub (version), et les sites d'où vous téléchargez yt-dlp, ffmpeg et Tor. Le DNS chiffré passe par Cloudflare par défaut (Quad9 et Mullvad au choix), et retombe sur le DNS du système si ce serveur est injoignable.
- Le blocage des sites frauduleux s'appuie sur des listes publiques, pas sur Google Safe Browsing : une arnaque toute récente peut passer. Il dépend d'uBlock Origin, ne le désactivez pas.
- Le Tor de Kaon n'est pas Tor Browser et n'a pas été audité. Pour un vrai besoin d'anonymat, utilisez Tor Browser.
- C'est un projet personnel, maintenu par une seule personne, sans calendrier promis.

## Sous le capot

- **Firefox ESR à jour.** Kaon suit la branche ESR de Mozilla et reprend chaque version de sécurité.
- **Un correctif que Mozilla n'a pas encore livré en ESR.** Les vidéos HEVC de TikTok saccadaient à cause d'un bug sur la durée des images ([bug 1955763](https://bugzilla.mozilla.org/show_bug.cgi?id=1955763)), corrigé dans Firefox 163 : je rétroporte leur correctif dans [`patches/`](patches/) en attendant l'ESR. Seule la partie du lecteur de fragments (MoofParser) est active : l'autre partie, derrière la préférence `media.mp4.frame-ends-across-fragments.enabled`, est laissée désactivée, car elle faisait figer certaines vidéos (Mozilla l'a coupée aussi hors Nightly).
- **Mises à jour vérifiées.** Kaon signale une nouvelle version et n'accepte l'installateur que s'il vient des versions publiées de ce dépôt et que son empreinte SHA-256 correspond.
- **Tests automatiques** qui pilotent le navigateur compilé ([`tests/`](tests/)).
- **Code en modules** dans l'extension intégrée `kaon-core` ([architecture](docs/architecture.md)).

## Licence

Kaon est sous licence [MPL-2.0](LICENSE), composants tiers dans [NOTICE.md](NOTICE.md). Sécurité : [SECURITY.md](SECURITY.md). Contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
Kaon n'est pas affilié à Mozilla. « Firefox » est une marque de la Mozilla Foundation.
