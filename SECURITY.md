# Sécurité

## Signaler une faille

Pas de ticket public. Sur la page du dépôt : onglet Security, puis « Report a vulnerability ». Indiquez la version de Kaon, comment reproduire et ce que ça permet.

## Ce qui compte comme faille de Kaon

- le code ajouté par Kaon : extension `kaon-core`, `prefs/`, `distribution/`, `overlay/`, `patches/` ;
- la façon dont Kaon utilise yt-dlp, ffmpeg et Tor (téléchargement, vérification des empreintes, arguments, cookies, fichiers temporaires) ;
- l'installateur, le lanceur portable et `tools/`.

Les failles de Firefox vont chez [Mozilla](https://www.mozilla.org/security/bug-bounty/), celles de yt-dlp, ffmpeg, Tor ou uBlock Origin chez leurs projets. Prévenez-moi aussi si l'une d'elles touche Kaon.

## Délais

Je suis seul. Je vise un accusé de réception sous 7 jours et une première réponse sous 14, sans garantie sur la date du correctif. On se met d'accord sur la divulgation.

## Correctifs

Ils sont annoncés dans la section « Sécurité » des [notes de release](../../releases), avec les avis Mozilla repris. Seule la dernière release reçoit des correctifs.
