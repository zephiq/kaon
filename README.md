<div align="center">

<img src="branding/kaon/default256.png" alt="Logo de Kaon" width="96" height="96">

# Kaon

**Un navigateur Windows basé sur Firefox, avec un téléchargeur vidéo, une fenêtre Tor, des espaces et 19 thèmes déjà dedans.**

<a href="https://github.com/zephiq/kaon/releases/download/v1.3.4/Kaon-1.3.4-setup.exe"><img src="docs/images/bouton.svg" alt="Télécharger Kaon 1.3.4 pour Windows (installateur, environ 90 Mo)" width="420"></a>

<a href="https://github.com/zephiq/kaon/releases/download/v1.3.4/Kaon-1.3.4-portable.zip">Version portable</a> (zip, environ 125 Mo) · <a href="https://github.com/zephiq/kaon/releases">Toutes les versions</a>

<sub>Fichiers non signés : Windows affiche un avertissement au premier lancement, <a href="#installer">voici pourquoi</a>.</sub>

</div>

<br>

<p align="center"><picture>
  <source media="(max-width: 600px)" srcset="docs/images/telechargeur.webp">
  <img src="docs/images/accueil.webp" alt="Kaon ouvert sur un site de démonstration, avec le panneau du téléchargeur : la vidéo de la page et trois vidéos détectées, chacune avec sa qualité, un bouton pour la regarder et un bouton pour la télécharger" width="100%">
</picture></p>

Je pars de Firefox ESR 153, la version que Mozilla maintient sur la durée. J'en retire la télémétrie, le compte Mozilla, Pocket, les contenus sponsorisés et les fonctions d'IA, et j'y ajoute les outils que j'installais toujours à côté. L'interface est en français.

[Vidéo](#vidéo) · [Vie privée](#vie-privée) · [Fenêtre Tor](#fenêtre-tor) · [Thèmes et espaces](#thèmes-et-espaces) · [Installer](#installer) · [Limites](#limites)

## Vidéo

Un bouton dans la barre d'adresse liste les vidéos de la page. Vous choisissez la qualité, ou le son seul, et Kaon télécharge. Quand une vidéo existe en plusieurs langues, elles restent toutes dans le même fichier.

Le bouton de lecture ouvre la vidéo dans le lecteur de Kaon, sans le reste du site : choix de la qualité et de la langue, sous-titres du site ou importés, vitesse, image dans l'image, et reprise là où vous étiez.

<img src="docs/images/lecteur.webp" alt="Lecteur de Kaon : la vidéo en grand, la barre de commandes et le menu des langues audio et des sous-titres" width="100%">

Le téléchargement s'appuie sur yt-dlp et ffmpeg, récupérés au premier usage et vérifiés par leur empreinte. Vos cookies ne sont envoyés qu'au site auquel ils appartiennent.

## Vie privée

<img src="docs/images/bouclier.webp" alt="Panneau du bouclier : protection activée sur le site, cinq éléments bloqués sur la page, bouton Nettoyer la page et cinq réglages" width="380" align="right">

Le bouclier montre ce qui a été bloqué sur la page et regroupe les réglages utiles.

- **Pubs et traqueurs** : uBlock Origin est installé d'office, en plus de la protection stricte de Firefox contre le pistage.
- **Sites frauduleux** : le phishing et les sites de virus connus sont bloqués à partir de listes publiques.
- **Connexion** : HTTPS uniquement, et DNS chiffré chez Cloudflare, Quad9 ou Mullvad.
- **Empreinte** : les informations qui permettent de vous reconnaître d'un site à l'autre sont brouillées.
- **Mots de passe** : le code de votre session Windows est demandé avant de les afficher.
- **Nettoyer la page** : cliquez sur un bloc gênant, il reste masqué à chaque visite.

<br clear="all">

## Fenêtre Tor

Dans une fenêtre privée, le bouton Tor fait passer la navigation privée par le réseau Tor, téléchargements compris. Tant que Tor n'est pas connecté, le trafic de la fenêtre est bloqué.

<img src="docs/images/tor.webp" alt="Fenêtre privée de Kaon en bleu, avec le bouton Tor allumé et l'indication « Connecté à Tor »" width="100%">

Les sites voient aussi le fuseau UTC, la langue anglaise et une taille de fenêtre arrondie, et WebRTC est coupé. Tor est téléchargé auprès du projet Tor la première fois. Ce n'est pas Tor Browser : si votre sécurité dépend de votre anonymat, utilisez Tor Browser.

## Thèmes et espaces

Chaque thème colore la fenêtre et les pages de Kaon. La couleur d'accent, les arrondis, la densité et la barre d'outils se règlent à part.

<p align="center"><picture>
  <source media="(max-width: 600px)" srcset="docs/images/themes-mobile.webp">
  <img src="docs/images/themes.webp" alt="Six des 19 thèmes de Kaon : Aube, Dragée et Sable en clair, Nord, Aurore et Crépuscule en sombre" width="100%">
</picture></p>

Les espaces séparent vos onglets par sujet, par exemple Perso, Travail et Lecture. Les pastilles à gauche des onglets passent de l'un à l'autre, et les onglets épinglés restent visibles partout.

## Et aussi

<details>
<summary><b>Ctrl+K</b> : une seule barre pour les onglets, les favoris, les actions et le web</summary>
<br>

Ctrl+Maj+A limite la recherche aux onglets ouverts ou fermés récemment.

<p align="center"><img src="docs/images/palette.webp" alt="Barre Ctrl+K avec la recherche « lec » : un onglet ouvert, trois actions, un favori, une page de l'historique et une recherche sur le web" width="640"></p>

</details>

<details>
<summary><b>Maj+clic sur un lien</b> : l'aperçu s'ouvre par-dessus la page</summary>
<br>

L'adresse du site est toujours écrite avant le titre, pour savoir où vous êtes vraiment. Échap ferme l'aperçu.

<p align="center"><img src="docs/images/apercu.webp" alt="Aperçu d'un article par-dessus la page : l'adresse carnets.example est affichée avant le titre, à côté des boutons Ouvrir dans un onglet et Fermer" width="760"></p>

</details>

<details>
<summary><b>Nettoyer la page</b> : masquer un bloc d'un clic</summary>
<br>

Le bouton « Remettre », dans le bouclier, fait réapparaître ce que vous avez masqué.

<p align="center"><img src="docs/images/nettoyer.webp" alt="Article dont l'encart d'abonnement est surligné, prêt à être masqué, avec la barre « Cliquez sur ce que vous voulez masquer »" width="760"></p>

</details>

- Écran partagé, onglets verticaux, mode compact, fenêtre gardée au premier plan.
- Une zone de page peut se détacher dans une mini-fenêtre.
- Les onglets inactifs depuis 30 minutes sont mis en veille.
- Les raccourcis se changent, et tous les réglages s'exportent dans un fichier.

## Installer

1. **Téléchargez** [l'installateur](https://github.com/zephiq/kaon/releases/download/v1.3.4/Kaon-1.3.4-setup.exe) ou la [version portable](https://github.com/zephiq/kaon/releases/download/v1.3.4/Kaon-1.3.4-portable.zip). Il faut Windows en 64 bits, sans droits administrateur.
2. **Vérifiez l'empreinte** pour être sûr que le fichier est intact. Dans PowerShell, comparez ce résultat à celui des [notes de version](https://github.com/zephiq/kaon/releases/tag/v1.3.4) :
   ```powershell
   Get-FileHash .\Kaon-1.3.4-setup.exe -Algorithm SHA256
   ```
3. **Lancez-le.** Windows affiche « Windows a protégé votre ordinateur », parce qu'une signature coûte cher et que je n'en ai pas. Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**. Si l'empreinte ne correspond pas, ne le lancez pas.

Kaon a son propre profil et ne touche pas à celui de Firefox. La version installée propose les mises à jour et vérifie leur empreinte avant de les lancer. La version portable prévient seulement : il faut remplacer son dossier `App`.

## Limites

- C'est un projet personnel, que je maintiens seul et sans calendrier promis.
- Il n'existe que pour Windows 64 bits, et les fichiers ne sont pas signés.
- La fenêtre Tor n'a pas été auditée et n'offre pas l'anonymat de Tor Browser.
- Le blocage des arnaques dépend de listes publiques et d'uBlock Origin, pas de Google Safe Browsing : un site tout récent peut passer.
- Si le serveur DNS chiffré ne répond pas, Kaon utilise celui de Windows.
- Kaon contacte encore quelques serveurs : Mozilla (extensions, certificats révoqués, dernière version de Firefox ESR), GitHub (nouvelle version de Kaon), les listes de blocage d'uBlock Origin, Cisco et Google pour les modules vidéo OpenH264 et Widevine, et les sites d'où viennent yt-dlp, ffmpeg et Tor.

## Code source

Ce dépôt contient ce que j'ajoute à Firefox : une extension intégrée, des réglages, l'habillage et quelques [correctifs](patches/). L'un d'eux vient de Firefox 163 et évite les saccades de certaines vidéos TikTok.

[Compiler Kaon](docs/building.md) · [Architecture](docs/architecture.md) · [Tests](tests/) · [Contribuer](CONTRIBUTING.md) · [Signaler une faille](SECURITY.md)

## Licence et remerciements

Kaon est sous licence [MPL-2.0](LICENSE). Il n'existerait pas sans Firefox, uBlock Origin, yt-dlp, ffmpeg, Tor et hls.js : leurs licences sont dans [NOTICE.md](NOTICE.md).

Kaon n'est pas affilié à Mozilla. « Firefox » est une marque de la Mozilla Foundation.
