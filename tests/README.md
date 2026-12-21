# Tests automatiques de Kaon

Ils pilotent le Kaon compilé par Marionette, sur un profil jetable créé dans `%TEMP%` et supprimé à la fin.
Ils n'utilisent pas le réseau externe : un petit serveur http local (127.0.0.1) sert la page de l'aperçu Glance,
et le fichier de mise à jour est intercepté. Durée : environ 30 s.

## Lancer

```
C:\kaon-build\mozbuild\srcdirs\firefox-153.9.0-b303a236ea15\_virtualenvs\build\Scripts\python.exe tests\run.py
```

Seulement certains tests : `tests\run.py 03 07` (début du nom).
Autre build : variables `KAON_EXE` (chemin de kaon.exe) et `KAON_SRC` (sources Firefox, pour Marionette).

Le résumé affiche OK ou ÉCHEC pour chaque test. Le code de sortie est 1 si un test échoue.
Seul le processus lancé par le script est arrêté (par son PID), même en cas d'erreur.

## Écrire un test

Une fonction `tNN_nom(k, ctx)` ajoutée à `TESTS`. `k.kx("…")` exécute du JavaScript dans la portée des modules
Kaon (`spacesList()`, `logic()`, `checkUpdate()`…, avec `win`, `ok(cond, message)` et `sleep(ms)`) ;
`k.chrome("…")` l'exécute dans la fenêtre du navigateur. Un test remet les préférences qu'il change.

## Ce que couvrent les tests

01-13 : démarrage, API, espaces, raccourcis, archivage, Boosts, Glance, thèmes, bouclier et palette, pages internes, préférences, mises à jour, Tor et téléchargeur.
14 mode compact et flèches de disposition · 15 onglets verticaux · 16 notes d'onglet · 17 export et import des réglages (fichier piégé compris) ·
18 sombre forcé · 19 fenêtre privée sans Tor · 20 restauration de session (espaces) · 21 réglages de qs.html présents dans la liste blanche PREFS ·
22 aucune erreur Kaon dans la console pendant toute la suite (à garder en dernier).

## Tests sans navigateur (Node)

Trois fichiers vérifient de la logique pure, sans lancer Kaon : `node tests/media-net.test.mjs` (yt-dlp et ffmpeg ne sortent jamais en direct),
`node tests/media-pages.test.mjs` (titres, listes, flux) et `node tests/player-resume.test.mjs` (reprise de lecture) ; `node overlay/browser/extensions/kaon-core/extension/logic.js` fait de même pour `logic.js`.
`media-net.test.mjs` fait aussi des essais réels avec yt-dlp et ffmpeg : `KAON_MEDIA` donne le dossier `kaon-media` d'un profil qui les contient ; sans eux, ces essais sont sautés.

Le test 10 injecte d'abord une fausse erreur de page (« sonde ») : si le détecteur ne la voit pas, il échoue au lieu de passer à vide.
