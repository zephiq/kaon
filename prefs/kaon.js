// Réglages par défaut de Kaon. Ajoutés au fichier de préférences de la marque par tools/apply.ps1.
// Ce sont des valeurs par défaut : l'utilisateur peut tout changer dans les paramètres.

// --- Langue ---
pref("intl.locale.requested", "fr");                       // interface en français (paquet de langue fourni)
pref("intl.accept_languages", "fr-FR, fr, en-US, en");

// --- Démarrage et accueil ---
pref("browser.startup.page", 3);                           // reprendre la session précédente
pref("browser.startup.homepage", "about:newtab");           // page d'accueil = page Nouvel onglet de Kaon (extension kaon-core)
pref("browser.aboutwelcome.enabled", false);               // pas d'assistant de bienvenue Mozilla
pref("browser.shell.checkDefaultBrowser", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);         // pas d'articles sponsorisés
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false); // pas de raccourcis sponsorisés
pref("browser.newtabpage.activity-stream.feeds.topsites", false);        // pas de raccourcis automatiques (ntpTiles = false)
pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
pref("browser.newtabpage.activity-stream.showWeather", false);
pref("browser.newtabpage.activity-stream.feeds.weatherfeed", false);
pref("browser.urlbar.suggest.quicksuggest.sponsored", false);
pref("browser.urlbar.suggest.quicksuggest.nonsponsored", false);

// --- Pistage et empreinte ---
// protection renforcée contre le pistage (ETP strict) : posée au premier démarrage par kaon-core, Firefox ignore une valeur par défaut
pref("privacy.fingerprintingProtection", true);            // protection contre l'empreinte (antiFingerprint), sans RFP pour ne pas casser les sites
pref("privacy.query_stripping.enabled", true);             // nettoyage des liens (cleanLinks)
pref("privacy.query_stripping.enabled.pbmode", true);
pref("network.http.referer.XOriginTrimmingPolicy", 2);     // référent réduit à l'origine entre sites (trimReferrer)
pref("privacy.globalprivacycontrol.enabled", true);        // signal « ne pas vendre mes données » (GPC)
pref("cookiebanners.service.mode", 0);                     // refus auto des bandeaux cookies désactivé (cookieBanners = false)

// --- Connexion ---
pref("dom.security.https_only_mode", true);                // HTTPS uniquement (httpsOnly)
pref("network.trr.mode", 2);                               // DNS chiffré, avec repli sur le DNS système
pref("network.trr.uri", "https://mozilla.cloudflare-dns.com/dns-query"); // fournisseur Cloudflare (doh)
pref("media.peerconnection.ice.default_address_only", true); // WebRTC : ne pas révéler l'adresse IP locale (webrtcProtect)
pref("media.peerconnection.ice.no_host", true);

// --- Sécurité ---
pref("dom.disable_open_during_load", true);                // bloquer les fenêtres surgissantes (blockPopups)
pref("signon.rememberSignons", true);                      // proposer d'enregistrer les mots de passe (savePasswords)
pref("signon.management.page.os-auth.locked.enabled", true); // code ou mot de passe Windows demandé avant d'afficher, copier ou exporter un mot de passe
pref("extensions.formautofill.creditCards.os-auth.locked.enabled", true);
pref("devtools.chrome.enabled", false);                    // débogage de Kaon lui-même coupé (Firefox ne le coupe que dans ses versions officielles)
pref("devtools.debugger.remote-enabled", false);
pref("signon.management.page.breach-alerts.enabled", true);  // site piraté ou mot de passe réutilisé : liste téléchargée, comparée en local (aucun identifiant envoyé)

// --- Recherche ---
pref("browser.search.suggest.enabled", true);              // suggestions du moteur (searchSuggest)
pref("browser.search.separatePrivateDefault", false);

// --- Vidéo ---
pref("media.videocontrols.picture-in-picture.enabled", true); // incrustation vidéo (videoPip)

// --- Interface (boutons ajoutés par l'extension intégrée kaon-core) ---
pref("sidebar.revamp", true);                              // nécessaire aux onglets verticaux
pref("sidebar.verticalTabs", false);
pref("sidebar.visibility", "hide-sidebar");                 // pas de barre latérale en onglets horizontaux
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true); // pas de bandeau promotionnel Mozilla dans les onglets verticaux
pref("browser.toolbars.bookmarks.visibility", "never");    // barre de favoris cachée (bookmarksBar = false)
pref("browser.tabs.splitView.enabled", true);              // écran partagé
pref("browser.theme.content-theme", 0);                    // réécrite par Firefox selon le thème ; le thème des pages suit layout.css.prefers-color-scheme.content-override (theme.js)
pref("browser.theme.toolbar-theme", 0);

// --- Onglets ---

// --- Mozilla : télémétrie et études coupées (aussi imposé par policies.json) ---
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("toolkit.telemetry.enabled", false);                   // sans effet (fixée par le canal de compilation) : ce sont les deux précédentes et policies.json qui coupent l'envoi
pref("app.shield.optoutstudies.enabled", false);
pref("app.normandy.enabled", false);
pref("browser.discovery.enabled", false);

// --- Retrait des éléments Mozilla sans utilité pour Kaon ---
pref("identity.fxaccounts.enabled", false);                // pas de compte Mozilla ni de synchronisation
pref("browser.preferences.moreFromMozilla", false);
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.focus.enabled", false);
pref("browser.promo.pin.enabled", false);
pref("browser.ml.chat.enabled", false);                    // pas de chatbot IA intégré
pref("browser.ml.chat.sidebar", false);
pref("browser.tabs.groups.smart.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
pref("messaging-system.askForFeedback", false);
pref("sidebar.main.tools", "history,bookmarks"); // barre latérale : outils utiles seulement (pas de chatbot)
pref("browser.ml.linkPreview.enabled", false);
pref("browser.ml.enable", false);
pref("browser.tabs.groups.smart.userEnabled", false);
pref("browser.urlbar.trending.featureGate", false);
pref("browser.urlbar.addons.featureGate", false);
pref("browser.urlbar.mdn.featureGate", false);
pref("browser.urlbar.weather.featureGate", false);
pref("browser.urlbar.yelp.featureGate", false);
pref("browser.urlbar.fakespot.featureGate", false);
pref("browser.urlbar.quicksuggest.enabled", false);
pref("browser.urlbar.showSearchTerms.enabled", false);
pref("browser.contentblocking.report.lockwise.enabled", false);
pref("browser.contentblocking.report.monitor.enabled", false);
pref("browser.contentblocking.report.mobile-ios.url", "");
pref("browser.contentblocking.report.mobile-android.url", "");
pref("browser.uitour.enabled", false);
pref("browser.profiles.enabled", false);                    // pas du gestionnaire de profils Mozilla
pref("browser.startup.upgradeDialog.enabled", false);
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");
pref("browser.startup.homepage_override.mstone", "ignore"); // pas de page « Quoi de neuf »
pref("app.update.auto", false);
pref("browser.preferences.experimental.hidden", true);    // pas de Firefox Labs
pref("browser.settings-redesign.promo.dismissed", true);
pref("extensions.getAddons.showPane", false);              // pas de page « Recommandations » dans les extensions
pref("extensions.ui.lastCategory", "addons://list/extension"); // la page Extensions s'ouvre sur la liste installée

// --- Fenêtres privées avec Tor (options d'anonymat, réglables dans les réglages rapides) ---
pref("kaon.tor.utc", true);       // fuseau horaire UTC, comme tous les utilisateurs de Tor
pref("kaon.tor.lang", true);      // langue anglaise (pages et en-tête envoyé aux sites)
pref("kaon.tor.letterbox", true); // taille d'affichage arrondie à 100 pixels
pref("kaon.tor.safest", false);   // niveau le plus sûr : JavaScript coupé dans les onglets Tor
pref("kaon.tor.nowebrtc", true);  // WebRTC entièrement coupé pendant une session Tor
pref("kaon.ui.toolbarBottom", false); // barre d'outils (onglets, adresse) en bas de la fenêtre
pref("kaon.shield.total", 0);           // total des blocages affiché par le bouclier
pref("ui.key.menuAccessKeyFocuses", false); // la touche Alt n'affiche plus la barre de menus de Firefox
pref("kaon.pip.toggleOffset", "0,0");    // position du bouton d'incrustation vidéo (déplaçable en le faisant glisser)
pref("kaon.accent", "");        // couleur d'accent de l'interface (réglages rapides)
pref("kaon.sleep.enabled", true);      // mise en veille des onglets inactifs
pref("kaon.sleep.minutes", 30);        // … après ce nombre de minutes sans être affichés
pref("browser.download.autohideButton", false); // bouton Téléchargements toujours visible quand on l'a choisi
pref("kaon.ui.extensionsButton", false); // bouton Extensions masqué dans la barre (réactivable dans les réglages rapides)
pref("kaon.version", "1.3.3");   // version de Kaon (comparée au fichier de mises à jour)
pref("kaon.update.url", "https://raw.githubusercontent.com/zephiq/kaon/main/update.json"); // fichier de version publié avec chaque release (vide = pas de vérification)
// Résolutions DNS anticipées : coupées par défaut (bloc Sécurité plus bas) et forcées coupées pendant une session Tor (torGlobals)
pref("browser.ipProtection.enabled", false); // VPN de Mozilla : retiré
// Réseau un peu plus rapide sur les pages lourdes (réglages éprouvés de Betterfox/Fastfox, sans effet sur la vie privée)
pref("network.http.max-connections", 1800);
pref("network.http.max-persistent-connections-per-server", 10);
pref("network.http.max-urgent-start-excessive-connections-per-host", 5);
pref("network.http.request.max-start-delay", 5);
// Vidéos figées en fenêtre agrandie (YouTube Shorts) avec les cartes NVIDIA récentes : affichage direct des vidéos coupé par défaut
// (mesuré : 3 vidéos figées sur 40 avec, 0 sur 30 sans). Réactivable dans les réglages rapides.
pref("gfx.webrender.dcomp-video-hw-overlay-win", false);
// Vidéos HEVC (TikTok) figées puis images sautées : régression de notre rétroportage 1955763 (bug 2102050), coupée aussi par Mozilla hors Nightly (bug 2103133)
pref("media.mp4.frame-ends-across-fragments.enabled", false);
pref("kaon.theme", "kaon");         // thème (themes.js) ; kaon.accent vide = accent du thème
pref("kaon.theme.tb", "plain");
pref("kaon.theme.nt", "theme");
pref("kaon.theme.radius", 8);
pref("kaon.theme.auto", false);      // suivre le mode clair ou sombre de Windows
pref("kaon.theme.light", "aube");    // … thème du jour
pref("kaon.theme.dark", "kaon");     // … thème de la nuit
pref("kaon.theme.systemDark", true); // mode de Windows, noté par theme.js
pref("kaon.theme.draft", "");        // thème en cours de création (aperçu)
pref("kaon.themes.custom", "[]");    // thèmes créés : [{ id, name, bg, accent, contrast }]
pref("kaon.ui.motion", "normal");    // animations : normal, less, none
pref("kaon.ui.tabShape", "normal");  // forme des onglets : normal, pill, square
pref("kaon.ui.textSize", "normal");  // texte de l'interface : small, normal, large
pref("kaon.spaces", "");             // espaces : [{ id, name, color?, icon?, theme?, accent? }] ; vide = « Perso »
pref("kaon.ntp.tiles", "normal");    // page d'accueil : taille des raccourcis
pref("kaon.ntp.toplinks", true);     // … liens du haut
pref("kaon.ntp.clock", false);       // … horloge
pref("kaon.ntp.message", "");        // … message facultatif (reste sur cet ordinateur)
// bouton d'incrustation des vidéos : toujours la petite icône, sans le texte « Extraire cette vidéo de la page »
pref("media.videocontrols.picture-in-picture.video-toggle.has-used", true);
// Notes d'onglet natives de Firefox (clic droit sur un onglet > Ajouter une note), rangées par adresse
pref("browser.tabs.notes.enabled", true);
pref("kaon.shortcuts", "{}");      // raccourcis modifiés dans les Réglages : { "id": "accel,shift+S" }
pref("kaon.archive.hours", 0);     // fermer les onglets inutilisés après 12, 24 ou 168 h ; 0 = jamais
pref("kaon.model3d.enabled", false); // téléchargeur de modèles 3D, coupé d'origine
pref("kaon.sleep.never", "[]");     // sites jamais mis en veille : ["exemple.fr"]
pref("kaon.forceDark", false);     // sites en sombre (prefers-color-scheme) même avec un thème Kaon clair
pref("kaon.glance.enabled", true); // Maj+clic sur un lien : aperçu dans un panneau
pref("kaon.boosts", "{}");         // CSS par site : { "domaine": { "css": "…", "on": true } }
pref("kaon.zaps", "{}");           // éléments masqués par site : { "domaine": [{ "s": "sélecteur", "l": "nom" }] }

// --- Légèreté (revue 2) --- (Fission intact)
pref("dom.ipc.processPrelaunch.fission.number", 1);        // un seul processus vide préchauffé au lieu de 3
pref("browser.newtab.preload", false);                      // pas de page Nouvel onglet chargée d'avance en arrière-plan
pref("browser.sessionstore.interval", 15000);               // session enregistrée toutes les 15 s : peu perdu après un plantage
pref("browser.sessionstore.max_tabs_undo", 100);             // l'archivage ferme beaucoup d'onglets d'un coup : tous restent récupérables (Firefox : 25)
pref("browser.sessionhistory.max_total_viewers", 4);        // au plus 4 pages gardées en mémoire pour Précédent
pref("browser.cache.memory.capacity", 65536);               // cache mémoire plafonné à 64 Mo
pref("browser.tabs.unloadOnLowMemory", true);               // onglets déchargés quand la mémoire manque
pref("browser.tabs.min_inactive_duration_before_unload", 300000);

// --- Sécurité (revue 2) ---
// Fenêtres Tor : DNS toujours chez le proxy, et jamais de repli « en direct » des requêtes système (OCSP…) si Tor échoue
pref("network.proxy.socks_remote_dns", true);
pref("network.proxy.socks5_remote_dns", true);
pref("network.proxy.failover_direct", false);
pref("media.peerconnection.ice.proxy_only_if_behind_proxy", true);
// Connexions et résolutions anticipées : elles contactent des sites jamais visités (et sortiraient hors de Tor)
pref("network.prefetch-next", false);
pref("network.dns.disablePrefetch", true);
pref("network.dns.disablePrefetchFromHTTPS", true);
pref("network.http.speculative-parallel-limit", 0);
pref("browser.places.speculativeConnect.enabled", false);
pref("browser.urlbar.speculativeConnect.enabled", false);
// TLS et certificats
pref("dom.security.https_only_mode_send_http_background_request", false); // pas de requête HTTP en clair en parallèle
pref("security.tls.enable_0rtt_data", false);               // pas de 0-RTT (rejouable)
pref("security.remote_settings.crlite_filters.enabled", true); // déjà la valeur de Firefox
pref("security.pki.crlite_mode", 2);                         // révocation vérifiée en local (CRLite), sans OCSP ; déjà la valeur de Firefox, gardée explicite
pref("security.ssl.require_safe_negotiation", true);        // peut refuser de très vieux serveurs (renégociation non sûre)
pref("security.cert_pinning.enforcement_level", 2);
// Divers
pref("network.file.disable_unc_paths", true);               // pas de chemin réseau \\serveur (fuite du hachage NTLM de Windows)
pref("geo.provider.ms-windows-location", false);            // pas de position par Windows ; Windows n'a pas d'autre fournisseur : la géolocalisation ne trouve rien
pref("pdfjs.enableScripting", false);                        // pas de JavaScript dans les PDF
pref("network.IDN_show_punycode", true);                     // adresses en caractères trompeurs affichées en xn--…
pref("security.csp.reporting.enabled", false);
pref("browser.download.always_ask_before_handling_new_types", true);
pref("browser.contentanalysis.enabled", false);
pref("security.dialog_enable_delay", 1000);                 // déjà la valeur de Firefox
pref("network.auth.subresource-http-auth-allow", 1);         // pas de fenêtre d'identifiants ouverte par une image d'un autre site
pref("extensions.webcompat-reporter.enabled", false);
pref("security.webauthn.always_allow_direct_attestation", false);
