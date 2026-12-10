# Politique de sécurité

## Signaler une vulnérabilité

Ne la décrivez pas dans un ticket public. Utilisez le signalement privé de GitHub : onglet **Security**, puis **Report a vulnerability** (GitHub Security Advisories). Indiquez la version de Kaon, les étapes pour reproduire le problème et son impact.

## Périmètre

Dans le périmètre :

- le code propre à Kaon : extension `kaon-core` (`overlay/browser/extensions/kaon-core/`), réglages (`prefs/`), politiques (`distribution/`), fichiers de remplacement du moteur (`overlay/`) et correctifs (`patches/`) ;
- l'intégration de yt-dlp et de ffmpeg (téléchargement, vérification d'empreinte, arguments de ligne de commande, cookies, fichiers temporaires) ;
- l'intégration de Tor (téléchargement, vérification, configuration, fenêtres privées avec Tor) ;
- l'installateur (`tools/kaon-setup.nsi`), le lanceur portable et les scripts de `tools/`.

Hors périmètre : les failles de Firefox lui-même, à signaler à Mozilla (https://www.mozilla.org/security/bug-bounty/), et celles de yt-dlp, ffmpeg, Tor ou uBlock Origin, à signaler à leurs projets. Si une faille d'un de ces composants touche Kaon, vous pouvez aussi nous prévenir.

## Délais visés

Il s'agit d'un projet personnel, sans équipe dédiée. Nous visons un accusé de réception sous 7 jours et une première évaluation sous 14 jours, sans pouvoir garantir un délai de correction. Nous vous tiendrons informé de l'avancement et conviendrons avec vous d'une date de divulgation.

## Annonce des correctifs

Les correctifs sont publiés dans les [Releases](../../releases), dans la section « Sécurité » des notes de release, avec les avis Mozilla (MFSA) repris le cas échéant.

## Versions prises en charge

Seule la dernière release est corrigée.
