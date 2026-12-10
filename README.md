<p align="center">
  <img src="branding/kaon/default256.png" alt="Logo de Kaon" width="128" height="128">
</p>

<h1 align="center">Kaon</h1>

<p align="center">
  Un navigateur personnel pour Windows, construit sur Firefox ESR 153.8, sans les services Mozilla dont il n'a pas besoin.
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence MPL-2.0" src="https://img.shields.io/badge/licence-MPL--2.0-blue"></a>
  <a href="../../releases/latest"><img alt="Dernière release" src="https://img.shields.io/github/v/release/OWNER/kaon"></a>
</p>

> Remplacez `OWNER/kaon` dans le badge ci-dessus par le nom réel du dépôt une fois publié (voir [docs/github-setup.md](docs/github-setup.md)).

## Pourquoi Kaon

- **Le moteur de Firefox ESR, pas un moteur maison.** Kaon est compilé à partir des sources officielles de Firefox ESR 153.8.0 ; la version et l'empreinte de l'archive source sont fixées dans [`base.json`](base.json).
- **Des réglages de confidentialité déjà faits.** Protection renforcée contre le pistage, HTTPS uniquement, DNS chiffré, télémétrie et études Mozilla coupées, uBlock Origin installé par la règle de distribution. Tout reste modifiable.
- **Aucun service Mozilla actif par défaut.** Pas de compte Mozilla, de Pocket, de contenu sponsorisé, de chatbot, de Firefox View ni de VPN Mozilla (voir [`prefs/kaon.js`](prefs/kaon.js) et [`distribution/policies.json`](distribution/policies.json)).
- **Des outils intégrés par l'extension `kaon-core`.** Téléchargeur de vidéos (yt-dlp et ffmpeg), fenêtres privées passant par Tor, espaces de travail, palette de commandes Ctrl+K, réglages rapides, thèmes.
- **Un profil à part.** Kaon utilise `%APPDATA%\Mozilla\Kaon` : votre profil Firefox n'est pas touché, et l'installateur ne touche jamais au profil Kaon lors d'une mise à jour.

## Différences avec Firefox ESR

| Catégorie | Ce que Kaon change | Où le voir |
|---|---|---|
| Réglages | Interface en français, session précédente rouverte au démarrage, ETP strict, protection anti-empreinte (sans `resistFingerprinting`), nettoyage des liens, HTTPS uniquement, DNS chiffré (Cloudflare par défaut, avec repli sur le DNS système), WebRTC sans adresse locale, Brave comme moteur par défaut, mises à jour de Firefox désactivées | [`prefs/kaon.js`](prefs/kaon.js), [`distribution/policies.json`](distribution/policies.json) |
| Retraits | Compte Mozilla et synchronisation, Pocket, Firefox View, VPN, chatbot et fonctions d'IA, suggestions sponsorisées, pages d'accueil et « Quoi de neuf », rapports de plantage, agent « navigateur par défaut » | idem, et [`mozconfig.win64`](mozconfig.win64) |
| Correctifs du moteur | Rétroportage du correctif Mozilla du bug 1955763 (vidéos HEVC de TikTok qui perdent des images) ; fenêtre sans bordure aux coins arrondis (`nsWindow.cpp`) ; adaptation de `PictureInPictureChild.sys.mjs` | [`patches/`](patches/), [`overlay/`](overlay/) |
| Ajouts | Extension intégrée `kaon-core` : page Nouvel onglet, réglages rapides, téléchargeur de vidéos, Tor, espaces de travail, palette Ctrl+K, captures, thèmes, import de l'ancien Kaon, export et import des réglages, mise en veille des onglets | [`overlay/browser/extensions/kaon-core/`](overlay/browser/extensions/kaon-core/) |
| Distribution | Installateur NSIS sans droits administrateur, version portable (`Kaon.exe` + `App\` + `Profil\`), paquet de langue français fourni | [`tools/`](tools/) |

Les « Réglages rapides » regroupent notamment : apparence et thèmes, barre d'outils ou onglets en bas, onglets verticaux, bloqueur de publicités, protections de confidentialité, Tor, proxy (système, SOCKS5, HTTP), mises à jour, réinitialisation.

## Captures d'écran

<!-- Ajoutez vos captures dans docs/images/ puis décommentez les lignes ci-dessous.
![Page Nouvel onglet](docs/images/newtab.png)
![Réglages rapides](docs/images/quick-settings.png)
![Téléchargeur de vidéos](docs/images/media-panel.png)
-->

*Les captures ne sont pas encore ajoutées. Déposez des fichiers PNG dans [`docs/images/`](docs/images/) (par exemple `newtab.png`, `quick-settings.png`, `media-panel.png`), puis décommentez les lignes du bloc ci-dessus dans ce fichier.*

## Installation

Kaon est prévu pour **Windows 64 bits**. Rendez-vous dans les [Releases](../../releases) et choisissez :

- `Kaon-<version>-setup.exe` : installateur, sans droits administrateur (installation dans `%LOCALAPPDATA%\Programs\Kaon`) ;
- `Kaon-<version>-portable.zip` : version portable, à décompresser où vous voulez (clé USB comprise).

Les fichiers ne sont pas signés numériquement : Windows peut afficher un avertissement SmartScreen. Vérifiez donc l'empreinte SHA-256 avant de lancer le fichier. Elle figure dans la description de chaque release :

```powershell
Get-FileHash .\Kaon-<version>-setup.exe -Algorithm SHA256
```

Comparez la valeur affichée à celle de la release ; en cas de différence, ne lancez pas le fichier.

## Compilation

Compiler Kaon demande les outils de compilation de Firefox (MozillaBuild, Visual Studio) et plusieurs heures la première fois. Le détail est dans [docs/building.md](docs/building.md). En résumé, une fois les sources de Firefox extraites dans le dossier indiqué par `base.json` :

```powershell
.\tools\apply.ps1; .\tools\mach.ps1 build; .\tools\mach.ps1 package; .\tools\release.ps1
```

## Mises à jour et sécurité

- **Suivi des ESR.** Kaon suit la branche Firefox ESR. La version de base est indiquée dans [`base.json`](base.json) ; le passage à une nouvelle version est décrit dans [docs/updating-esr.md](docs/updating-esr.md). Les correctifs de sécurité de Mozilla n'arrivent dans Kaon que lorsqu'une nouvelle release est publiée : les [notes de release](.github/release-template.md) indiquent les avis Mozilla (MFSA) repris.
- **Pas de mise à jour automatique du moteur.** La mise à jour de Firefox est désactivée (`DisableAppUpdate`). Pour mettre à jour, lancez le nouvel installateur par-dessus l'ancien (le profil est conservé) ou remplacez le dossier de la version portable. Une vérification de nouvelle version existe dans les Réglages rapides, mais elle reste inactive tant qu'aucune adresse n'est renseignée (`kaon.update.url`) ; l'installateur téléchargé est alors vérifié par SHA-256.
- **Correctif Mozilla rétroporté.** Le correctif du bug 1955763 (vidéos HEVC de TikTok) est corrigé par Mozilla dans Firefox 163 mais pas dans l'ESR 153 ; Kaon l'applique lui-même. Ce n'est pas un correctif de sécurité. Il sera retiré dès que l'ESR utilisée l'intègre.
- **Signaler une faille :** voir [SECURITY.md](SECURITY.md).

## FAQ

**Kaon est-il un fork de Firefox ?**
C'est Firefox ESR compilé avec une marque, des réglages, une extension intégrée et quelques correctifs. Les changements du moteur se limitent à ce qui figure dans `patches/` et `overlay/`.

**Mon profil Firefox sera-t-il modifié ?**
Non. Kaon utilise son propre profil, dans `%APPDATA%\Mozilla\Kaon`.

**Puis-je reprendre mes données de Firefox, Chrome ou Edge ?**
Oui : les Réglages rapides proposent l'import depuis un autre navigateur, et l'import de l'ancien Kaon (historique, favoris, raccourcis, réglages). L'ancien Kaon n'est pas modifié.

**D'où viennent yt-dlp, ffmpeg et Tor ?**
Ils ne sont pas dans l'installateur. Ils sont téléchargés à la première utilisation : yt-dlp et ffmpeg depuis les dépôts GitHub officiels de yt-dlp, Tor (« Tor Expert Bundle ») depuis `dist.torproject.org`. L'empreinte SHA-256 est vérifiée avant utilisation. Voir [NOTICE.md](NOTICE.md).

**Les fenêtres privées avec Tor sont-elles aussi sûres que Tor Browser ?**
Non, ne les présentez pas comme équivalentes. Kaon fait passer la fenêtre par Tor et ajoute des options (fuseau UTC, langue anglaise, taille de fenêtre arrondie, WebRTC coupé, mode le plus sûr), mais ce n'est pas Tor Browser et il n'a pas fait l'objet d'un audit indépendant. Pour un besoin d'anonymat fort, utilisez Tor Browser.

**Pourquoi Windows seulement ?**
La configuration de compilation (`mozconfig.win64`), l'installateur et le lanceur portable ne ciblent que Windows 64 bits.

**Comment réinitialiser Kaon ?**
Réglages rapides, section « Réinitialisation » : Kaon repart de zéro et met vos anciennes données de côté dans un dossier à côté du profil.

**Pourquoi Brave comme moteur de recherche ?**
C'est le moteur par défaut défini dans `distribution/policies.json` (Startpage est aussi ajouté). Vous pouvez en changer dans les réglages.

## Contribuer

Les contributions sont bienvenues : lisez [CONTRIBUTING.md](CONTRIBUTING.md). Un sujet par demande de fusion, avec la description de votre test, et des essais toujours faits sur un profil jetable.

## Licence et remerciements

Le code propre à Kaon est publié sous licence [MPL-2.0](LICENSE), comme Firefox. Les composants tiers et leurs licences sont listés dans [NOTICE.md](NOTICE.md).

Kaon n'est **pas affilié à Mozilla**. « Firefox » et le logo Firefox sont des marques de la Mozilla Foundation ; Kaon utilise sa propre marque (`branding/kaon`) et ne distribue pas les marques Firefox. Merci à Mozilla pour Firefox, à Raymond Hill pour uBlock Origin, aux contributeurs de yt-dlp, de FFmpeg et du Tor Project.
