# Contribuer à Kaon

Merci de votre intérêt. Quelques règles simples :

1. **Un sujet par demande de fusion (PR).** Une correction ou une fonction à la fois, avec un titre clair.
2. **Décrivez votre test.** Indiquez ce que vous avez essayé et ce que vous avez observé (voir le modèle de PR).
3. **Compilez et testez sur un profil jetable, jamais sur votre profil réel.** Lancez Kaon avec un profil neuf (par exemple `-profile C:\kaon-test\profil`), ou sur une copie. Des outils d'automatisation peuvent modifier `prefs.js` et laisser des réglages parasites.
4. **Ne modifiez pas les fichiers copiés de Firefox sans raison.** Les fichiers de `overlay/` qui remplacent un fichier de Firefox (comme `nsWindow.cpp`) doivent être re-vérifiés à chaque nouvelle ESR ; mentionnez-les dans votre PR.
5. **Pas de données personnelles** (noms, e-mails, chemins de votre dossier utilisateur) dans le code, les documents ou les captures.

Pour compiler : [docs/building.md](docs/building.md). Pour une faille de sécurité, n'ouvrez pas de ticket public : suivez [SECURITY.md](SECURITY.md).
