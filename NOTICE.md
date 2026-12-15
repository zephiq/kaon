# Composants tiers

Kaon est construit à partir de, ou télécharge, les composants suivants. Chacun reste soumis à sa propre licence. Les licences indiquées sont celles annoncées par chaque projet ; vérifiez-les dans leurs dépôts avant toute redistribution.

| Composant | Rôle dans Kaon | Licence | Source |
|---|---|---|---|
| Firefox ESR 153.9.0 | Moteur et interface (compilés à partir des sources, voir `base.json`) | MPL-2.0 (avec des composants sous d'autres licences, détaillées dans l'archive source) | https://www.mozilla.org/firefox/ |
| Paquet de langue français de Firefox | Interface en français, fourni dans `distribution/extensions/` | MPL-2.0 | https://www.mozilla.org/firefox/ |
| uBlock Origin | Bloqueur de publicités et de traqueurs, installé par la règle `distribution/policies.json` depuis addons.mozilla.org | GPL-3.0 | https://github.com/gorhill/uBlock |
| yt-dlp | Téléchargement de vidéos, téléchargé à la première utilisation depuis ses releases GitHub (empreinte SHA-256 vérifiée) | Unlicense (domaine public) | https://github.com/yt-dlp/yt-dlp |
| ffmpeg | Assemblage audio et vidéo : build `ffmpeg-master-latest-win64-gpl-shared` de `yt-dlp/FFmpeg-Builds`, téléchargé à la première utilisation (SHA-256 vérifié) | GPL (build « gpl » : conditions de la GPL, voir le dépôt des builds) | https://github.com/yt-dlp/FFmpeg-Builds |
| Tor (Tor Expert Bundle) | Fenêtres privées avec Tor, téléchargé à la première utilisation depuis `dist.torproject.org` (SHA-256 vérifié) | BSD 3-clauses pour Tor ; les bibliothèques incluses ont leurs propres licences | https://www.torproject.org/ |
| Correctif du bug 1955763 | Rétroportage dans `patches/1955763-hevc-tiktok-frame-durations.patch` (D338964, D341246, D341247) | MPL-2.0, auteur : Mozilla | https://bugzilla.mozilla.org/show_bug.cgi?id=1955763 |
| hls.js 1.7.5 | Lecture des flux HLS dans le lecteur vidéo, inclus dans `overlay/browser/extensions/kaon-core/extension/vendor/` | Apache-2.0 (texte dans le même dossier) | https://github.com/video-dev/hls.js |
| NSIS | Compilation de l'installateur (`tools/kaon-setup.nsi`), fourni par MozillaBuild | zlib/libpng | https://nsis.sourceforge.io/ |

yt-dlp, ffmpeg, Tor et uBlock Origin ne sont pas inclus dans ce dépôt : Kaon les récupère auprès de leurs sources officielles. Seuls les fichiers de ce dépôt et le paquet de langue français sont distribués avec lui.

## Marques

« Firefox » et le logo Firefox sont des marques de la Mozilla Foundation. Kaon n'est pas affilié à Mozilla ni approuvé par elle. La marque Kaon (`branding/kaon`) remplace la marque Firefox dans les compilations.
