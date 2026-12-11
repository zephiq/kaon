# Contribuer

C'est un projet perso, mais les propositions sont lues.

- Un sujet par PR, avec ce que vous avez essayé et ce que vous avez vu.
- Testez sur un profil jetable (`-profile C:\kaon-test\profil`), jamais sur votre vrai profil : les outils d'automatisation peuvent laisser des réglages parasites dans `prefs.js`.
- Les fichiers de `overlay/` qui remplacent un fichier de Firefox (comme `nsWindow.cpp`) sont à revérifier à chaque ESR. Dites-le dans la PR si vous en touchez un.
- Ni nom, ni e-mail, ni chemin de votre dossier utilisateur dans le code, les docs ou les captures.

Compiler : [docs/building.md](docs/building.md). Une faille : pas de ticket public, voir [SECURITY.md](SECURITY.md).
