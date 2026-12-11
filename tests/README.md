# Tests automatiques de Kaon

Ils pilotent le Kaon compilé par Marionette, sur un profil jetable créé dans `%TEMP%` et supprimé à la fin.
Ils n'utilisent pas le réseau externe : un petit serveur http local (127.0.0.1) sert la page de l'aperçu Glance,
et le fichier de mise à jour est intercepté. Durée : environ 20 s.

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
