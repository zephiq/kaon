# Architecture de la partie privilégiée de Kaon

Le code privilégié de Kaon est une API « Experiment » de l'extension intégrée `kaon-core`
(`overlay/browser/extensions/kaon-core/extension/experiments/`).

## Point d'entrée

`parent.js` reste mince. Firefox le charge dans le global de l'API Experiment. Ensuite, je charge
chaque module de `modules/` dans ce même global avec
`Services.scriptloader.loadSubScript(url, globalThis)`, dans l'ordre de la liste `KAON_MODULES`.
Les modules partagent donc une seule portée : une fonction ou une constante déclarée dans un module
est visible dans les suivants et dans `parent.js`, exactement comme quand tout tenait dans un seul fichier.
`parent.js` garde `onStartup`, `getAPI` (les fonctions déclarées dans `schema.json`) et `run()`.

J'ai choisi ce motif plutôt que des `.sys.mjs`, parce que c'est déjà celui de `logic.js` et
`themes.js`, et qu'il ne demande ni exports ni imports : le code n'a pas été réécrit.

Règle à respecter : au chargement, un module ne doit utiliser que ce que déclarent les modules
chargés avant lui. À l'exécution (dans les fonctions), tout est disponible.

## Modules, dans l'ordre de chargement

| Module | Contenu |
| --- | --- |
| `util.js` | modules Firefox importés, listes autorisées (préférences, extensions, boutons), minuteries, `logic()`, `getText` |
| `window-chrome.js` | toujours au premier plan, coins arrondis, zones de redimensionnement (API Windows) |
| `zone.js` | détacher une zone de page dans une mini-fenêtre |
| `shortcuts.js` | raccourcis clavier et leur pause pendant la saisie |
| `tor.js` | Tor des fenêtres privées : installation, lancement, aiguillage réseau, empreinte, bouton. Après la dernière fenêtre Tor, l'aiguillage bloque encore 30 s, puis les réglages communs sont rendus |
| `updates.js` | mises à jour de Kaon, alerte sur la version du moteur |
| `media.js` | téléchargeur : yt-dlp et ffmpeg, repérage des flux, file d'attente, processus |
| `capture.js` | capture d'un flux lu par la page (acteur `KaonCapture`) |
| `media-pages.js` | analyse d'une page vidéo : titre, flux, hauteurs, miniatures ; dossiers temporaires (`tmpDir` : profil, privé ; `workDir` : `%TEMP%`, un par profil) |
| `model3d.js` | téléchargeur de modèles 3D, coupé d'origine (acteur `KaonModel`, `model3d.css`). `modelGet` : toute requête faite au nom d'une page passe par lui, il refuse le réseau local à une page publique |
| `daily.js` | sites jamais en veille, lien sans pistage, page copiée en texte (acteur `KaonText`), calcul dans la palette |
| `shield.js` | bouclier : compteur et panneau |
| `palette.js` | palette Ctrl+K |
| `pages.js` | réinitialisation, bibliothèque et téléchargements en onglet, page de démarrage |
| `spaces.js` | espaces de travail |
| `theme.js` | accent et jetons de thème |
| `tabs.js` | mise en veille, archivage, notes d'onglet |
| `glance.js` | aperçu de lien Glance |
| `boosts.js` | Boosts, CSS personnel par site |
| `zap.js` | « Nettoyer la page » : éléments masqués à la main par site (acteur `KaonZap`) |
| `layout.js` | flèches de disposition, déplacement animé des barres, mode compact |
| `window.js` | actions des boutons, préparation de chaque fenêtre |
| `settings.js` | uBlock Origin, export et import des réglages |

## Empaquetage

`jar.mn` embarque tout le dossier `extension/**` : un nouveau fichier de `modules/` est inclus sans
autre réglage.

## Erreurs

Une erreur est signalée (`console.warn('[kaon] contexte', e)` ou `Cu.reportError`). Quelques `catch {}` vides
restent là où le silence est voulu (acteur déjà enregistré, en-tête absent…) : chacun a un commentaire d'une ligne
qui dit pourquoi. Un nouveau `catch` vide sans ce commentaire n'a pas sa place.
