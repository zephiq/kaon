<p align="center">
  <img src="branding/kaon/default256.png" alt="Logo de Kaon" width="96" height="96">
</p>

<p align="center">
  <img src="docs/images/kaon.png" alt="Kaon en thème sombre, avec le panneau de protection ouvert">
</p>

# Kaon

Un Firefox ESR pour Windows que j'ai réglé à ma façon, avec un téléchargeur de vidéos, Tor et des espaces de travail dans le navigateur.

## Pourquoi j'ai fait ça

Je voulais un Firefox sans les services Mozilla et avec les outils que j'installais toujours à côté. Je suis parti de Firefox ESR 153.9 et j'ai tout mis dans une extension intégrée, `kaon-core`.

Le plus pénible a été TikTok : les vidéos HEVC saccadaient. Ce n'était pas ma machine, c'était un bug de Mozilla sur la durée des images (bug 1955763). Mozilla l'a corrigé dans Firefox 163 mais pas dans l'ESR 153. J'ai repris leur correctif et je l'applique moi-même dans [`patches/`](patches/). Je l'enlèverai quand l'ESR le contiendra.

## Ce que ça fait

- **Téléchargeur de vidéos.** Un panneau liste les flux de la page (une image, une durée, une résolution par flux) et télécharge avec yt-dlp et ffmpeg, récupérés au premier usage.
- **Tor en un bouton.** « Fenêtre privée avec Tor » dans les réglages rapides. Le Tor Expert Bundle est téléchargé la première fois.
- **Espaces de travail** pour ranger les onglets par contexte.
- **19 thèmes**, appliqués au navigateur et aux pages, avec arrondis et densité réglables.
- **Aperçu de lien.** Maj+clic ouvre le lien dans un panneau au-dessus de la page.
- Ctrl+K pour la palette de commandes, onglets verticaux ou barre d'outils en bas, uBlock Origin installé d'office.

Côté réglages : HTTPS uniquement, DNS chiffré, protection renforcée contre le pistage, télémétrie coupée, pas de compte Mozilla, de Pocket ni de fonctions d'IA. Tout est dans [`prefs/kaon.js`](prefs/kaon.js) et [`distribution/policies.json`](distribution/policies.json). Kaon a son propre profil dans `%APPDATA%\Mozilla\Kaon`, celui de Firefox n'est pas touché.

## Installer

1. Prenez `Kaon-<version>-setup.exe` (ou le `portable.zip`) dans les [Releases](../../releases).
2. Comparez son SHA-256 avec celui de la release : `Get-FileHash .\Kaon-<version>-setup.exe -Algorithm SHA256`
3. Lancez-le. Pas de droits administrateur nécessaires.

Pour compiler vous-même, voir [docs/building.md](docs/building.md).

## Ce qui ne va pas

- C'est un projet perso, je le maintiens seul et sans promesse de délai.
- Windows 64 bits seulement.
- Les fichiers ne sont pas signés : SmartScreen va protester, d'où la vérification de l'empreinte.
- Pas de mise à jour automatique. Je publie une release quand je reprends une nouvelle version de l'ESR, et vous installez par-dessus.
- Le Tor de Kaon n'est pas Tor Browser. Il fait passer la fenêtre par Tor et ajoute quelques réglages, sans audit indépendant. Pour un besoin d'anonymat sérieux, utilisez Tor Browser.
- La protection contre les sites frauduleux (Safe Browsing) est inactive : elle demande une clé Google que je n'ai pas.

## Divers

Licence [MPL-2.0](LICENSE), composants tiers dans [NOTICE.md](NOTICE.md).
Failles de sécurité : [SECURITY.md](SECURITY.md). Contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
Kaon n'est pas affilié à Mozilla ; « Firefox » est une marque de la Mozilla Foundation.
