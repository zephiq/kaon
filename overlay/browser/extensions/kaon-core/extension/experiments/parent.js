/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
Cu.importGlobalProperties(['fetch', 'URL', 'crypto', 'btoa', 'atob', 'AbortController', 'TextDecoder', 'TextEncoder']); // pour lire la page d'accueil d'un site (icônes)
// Partie privilégiée de Kaon : point d'entrée de l'API « kaon ». Le code de chaque domaine vit dans modules/ ;
// les modules partagent cette portée globale et sont chargés dans cet ordre (un module utilise ceux d'avant).
const KAON_MODULES = [
  'util',
  'window-chrome',
  'zone',
  'shortcuts',
  'tor',
  'updates',
  'media',
  'capture',
  'media-pages',
  'model3d',
  'daily',
  'shield',
  'palette',
  'pages',
  'spaces',
  'theme',
  'tabs',
  'glance',
  'boosts',
  'zap',
  'layout',
  'window',
  'settings',
];
for (const name of KAON_MODULES) {
  Services.scriptloader.loadSubScript(`resource://builtin-addons/kaon-core/experiments/modules/${name}.js`, globalThis);
}
let started = false;
this.kaon = class extends ExtensionAPI {
  onStartup() {
    if (started) return;
    started = true;
    // anti-pistage strict : Firefox n'applique une catégorie que si elle est posée (une valeur par défaut est ignorée). Une seule fois :
    // l'utilisateur peut ensuite le couper dans les réglages.
    if (!Services.prefs.getBoolPref('kaon.etp.set', false)) {
      Services.prefs.setStringPref('browser.contentblocking.category', 'strict');
      Services.prefs.setBoolPref('kaon.etp.set', true);
    }
    const css = this.extension.rootURI.resolve('chrome.css');
    kaonCss = css;
    for (const id of WIDGETS) {
      try {
        CustomizableUI.createWidget({
          id, label: LABELS[id], tooltiptext: TIPS()[id], defaultArea: CustomizableUI.AREA_NAVBAR,
          // la fenêtre est vue à travers un filtre (Xray) qui masque gBrowser : on le lève pour appeler le navigateur
          onCommand: (e) => {
            try {
              ACTIONS[id](Cu.waiveXrays(e.target.ownerGlobal || Services.wm.getMostRecentWindow('navigator:browser')));
            }
            catch (err) {
              Cu.reportError(err);
            }
          },
          onCreated: (node) => paint(Cu.waiveXrays(node.ownerDocument.defaultView)),
        });
      } catch {} // déjà créé
    }
    // une fois la fenêtre prête : le bouton de capture d'écran de Firefox n'existe qu'à ce moment-là
    const placeLater = (w) => w.setTimeout(placeOnce, 1500);
    brandFirst(this.extension.rootURI.resolve('l10n/{locale}/'));
    // feuille de style des pages internes (paramètres, extensions), active dans tout le navigateur
    const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
    const pages = Services.io.newURI(this.extension.rootURI.resolve('pages.css'));
    // feuille « utilisateur » : seule à accepter @-moz-document
    if (!sss.sheetRegistered(pages, sss.USER_SHEET)) sss.loadAndRegisterSheet(pages, sss.USER_SHEET);
    // Kaon autorisé en navigation privée (sa page Nouvel onglet remplace celle de Firefox) : aussi pour les profils existants
    const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
    ExtensionPermissions.add(
      this.extension.id,
      { permissions: ['internal:privateBrowsingAllowed'], origins: [] },
      this.extension
    ).catch((e) => Cu.reportError(e));
    Services.obs.addObserver(shieldObserver, 'http-on-stop-request');
    // « Une extension, Kaon, a modifié la page… » : messages de Firefox sur Kaon lui-même, marqués comme déjà acceptés
    (async () => {
      const { ExtensionSettingsStore } = ChromeUtils.importESModule('resource://gre/modules/ExtensionSettingsStore.sys.mjs');
      await ExtensionSettingsStore.initialize();
      for (const type of ['newTabNotification', 'homepageNotification', 'tabHideNotification']) {
        if (!ExtensionSettingsStore.getSetting(type, this.extension.id)?.value)
          await ExtensionSettingsStore.addSetting(this.extension.id, type, this.extension.id, true, () => false);
      }
    })().catch((e) => Cu.reportError(e));
    // modules de la capture : adresse resource:// (seule acceptée pour du code privilégié) ; une erreur ici ne bloque pas Kaon
    try {
      registerCapture('resource://builtin-addons/kaon-core/');
    } catch (e) {
      Cu.reportError(e);
    }
    const extBtn = () => {
      for (const w of Services.wm.getEnumerator('navigator:browser'))
        w.document.documentElement.toggleAttribute('kaon-extbtn', Services.prefs.getBoolPref('kaon.ui.extensionsButton', false));
    };
    Services.prefs.addObserver('kaon.ui.extensionsButton', extBtn);
    for (const n of ['kaon.ui.toolbarBottom', 'sidebar.position_start', 'sidebar.verticalTabs']) Services.prefs.addObserver(n, () => {
      for (const w of Services.wm.getEnumerator('navigator:browser')) layoutAttrs(w);
    });
    const repaint = () => {
      for (const w of Services.wm.getEnumerator('navigator:browser')) applyAccent(Cu.waiveXrays(w));
    };
    for (const n of THEME_PREFS) Services.prefs.addObserver(n, repaint);
    try {
      model3dInit(this.extension.rootURI.spec);
    } catch (e) {
      Cu.reportError(e);
    }
    scheduleSleep();
    Services.prefs.addObserver('kaon.sleep.', scheduleSleep);
    scheduleArchive();
    Services.prefs.addObserver('kaon.archive.hours', scheduleArchive);
    Services.prefs.addObserver('kaon.forceDark', repaint);
    Services.prefs.addObserver('kaon.shortcuts', () => {
      for (const w of Services.wm.getEnumerator('navigator:browser')) addShortcuts(w);
    });
    try {
      applyBoosts();
    } catch (e) {
      Cu.reportError(e);
    }
    registerZap('resource://builtin-addons/kaon-core/');
    registerText('resource://builtin-addons/kaon-core/');
    for (const n of ['kaon.boosts', 'kaon.zaps']) Services.prefs.addObserver(n, () => {
      try {
        applyBoosts();
      } catch (e) {
        Cu.reportError(e);
      }
    });
    // aperçus et analyses de la navigation privée : effacés avec elle ; tout vidé si la mémoire manque
    Services.obs.addObserver(() => {
      for (const m of [analyses, thumbs]) for (const k of [...m.keys()]) if (k.startsWith('p|')) m.delete(k);
      // échecs privés : leurs fichiers temporaires (titre, début de vidéo, capture) ne restent pas sur le disque
      for (const j of media.jobs) if (j.priv && j.state === 'error') removeParts(j);
      media.jobs = media.jobs.filter((j) => !j.priv || ['queued', 'preparing', 'running'].includes(j.state));
    }, 'last-pb-context-exited');
    Services.obs.addObserver(() => {
      analyses.clear();
      thumbs.clear();
    }, 'memory-pressure');
    // historique effacé (fenêtre « Effacer les données », à la fermeture, bouton Oublier) : les positions de lecture aussi.
    // La préférence garde la demande si Kaon se ferme avant la fin : elle est reprise au démarrage suivant.
    const forget = () => forgetPositions(this.extension).catch((e) => Cu.reportError(e));
    Services.obs.addObserver((s, t, since) => {
      Services.prefs.setStringPref('kaon.player.forget', since || '0'); // en microsecondes ; sans date : tout
      forget();
    }, 'browser:purge-session-history');
    if (Services.prefs.prefHasUserValue('kaon.player.forget')) setTimeout(forget, 2000);
    setTimeout(() => checkUblock().catch((e) => Cu.reportError(e)), 60000);
    // premier lancement (kaon.firstrun.done à false dans prefs/canary.js) : écran de bienvenue, une seule fois, à la place du nouvel onglet
    const welcome = (tries = 0) => {
      if (Services.prefs.getBoolPref('kaon.firstrun.done', true)) return;
      const w = Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser'));
      if (!w?.gBrowserInit?.delayedStartupFinished || PrivateBrowsingUtils.isWindowPrivate(w)) {
        if (tries < 20) setTimeout(() => welcome(tries + 1), 1000);
        return;
      }
      Services.prefs.setBoolPref('kaon.firstrun.done', true);
      const blank = /^about:(blank|home|newtab)|\/newtab\.html$/.test(w.gBrowser.currentURI.spec);
      w.openTrustedLinkIn(kaonPage('firstrun.html'), blank ? 'current' : 'tab');
    };
    setTimeout(welcome, 1500);
    setTimeout(() => scheduleUpdateCheck(true), 10000); // chaque lancement de Kaon : recherche de mise à jour
    // fichiers de cookies laissés par un arrêt brutal (ils contiennent des cookies, parfois de navigation privée)
    // fichiers de cookies laissés par un plantage
    IOUtils.remove(PathUtils.join(PathUtils.profileDir, 'kaon-tmp'), { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] fichiers temporaires', e));
    IOUtils.profileBeforeChange.addBlocker('Kaon : fichiers temporaires', () => clearTmp().catch((e) => Cu.reportError(e))); // et à la fermeture
    IOUtils.remove(workDir(), { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] fichiers temporaires', e)); // téléchargements coupés par un plantage
    IOUtils.getChildren(PathUtils.tempDir).then((l) => {
      for (const f of l) {
        const name = PathUtils.filename(f), old = /^kaon-dl-\d+-\d+$/.test(name); // téléchargements de Kaon 1.3.3 et avant
        if (!old && !/^(kaon-cookies-.*\.txt|kaon-capture-.*\.bin)$/.test(name)) continue;
        // un ancien Kaon ouvert à côté peut encore s'en servir : effacés après un jour
        IOUtils.stat(f).then((st) => (old && Date.now() - st.lastModified < 86400000) || IOUtils.remove(f, { recursive: true })).catch((e) => console.warn('[kaon] fichiers temporaires', e));
      }
    }).catch((e) => console.warn('[kaon] fichiers temporaires', e));
    try {
      torGlobals(false);
    } catch (e) {
      Cu.reportError(e);
    } // restes d'un arrêt brutal pendant une session Tor
    // position du bouton d'incrustation vidéo, déplacé par l'utilisateur dans une page (mémorisée pour toutes les vidéos)
    // message d'un processus de page : décalage borné
    Services.ppmm.addMessageListener('Kaon:PipToggleOffset', ({ data }) => {
      if (Math.abs(data?.x) <= 2000 && Math.abs(data?.y) <= 2000) Services.prefs.setStringPref('kaon.pip.toggleOffset', `${Math.round(data.x)},${Math.round(data.y)}`);
    });
    Services.obs.addObserver(mediaObserver, 'http-on-examine-response');
    Services.obs.addObserver(mediaObserver, 'http-on-examine-cached-response');
    Services.prefs.addObserver('kaon.tor.', (s, t, name) => {
      if (name === 'kaon.tor.webrtcSet' || name === 'kaon.tor.globalsSet' || name === 'kaon.tor.saved') return;
      for (const w of torWindows()) torFP(w);
      if (name === 'kaon.tor.nowebrtc') torGlobals(torWindows().length > 0);
    });
    Services.obs.addObserver(mediaQuitCheck, 'quit-application-requested'); // téléchargement en cours : confirmation avant de quitter
    Services.obs.addObserver(() => {
      torStop();
      torGlobals(false);
      // arbre entier : yt-dlp et le ffmpeg qu'il a lancé
      for (const j of media.jobs) if (j.proc) killTree(j.proc).catch(() => { /* processus déjà terminé */ }); else if (j.state === 'error') removeParts(j); // partiels gardés pour « Réessayer »
      Services.prefs.setIntPref('kaon.shield.total', shield.total);
    }, 'quit-application');
    const onWin = (win) => {
      setupWindow(win, css);
      placeLater(win);
    };
    // fenêtres déjà prêtes seulement : une fenêtre encore en chargement sera préparée par le signal ci-dessous
    // (préparée trop tôt, il lui manquait des éléments, comme les flèches, et elle n'était jamais complétée)
    for (const win of Services.wm.getEnumerator('navigator:browser'))
      if (Cu.waiveXrays(win).gBrowserInit?.delayedStartupFinished) onWin(win);
    Services.obs.addObserver((win) => onWin(win), 'browser-delayed-startup-finished');
    // autres fenêtres du navigateur (Bibliothèque : historique, téléchargements, favoris…) : mêmes couleurs que Kaon
    const themeOther = (w) => {
      const t = w.document?.documentElement?.getAttribute('windowtype') || '';
      if (!w.__kaonTheme && /^(Places:Organizer|Browser:page-info|Toolkit:PictureInPicture)$/.test(t)) {
        w.__kaonTheme = true;
        w.windowUtils.loadSheetUsingURIString(css, w.windowUtils.AUTHOR_SHEET);
        applyAccent(w);
      }
    };
    for (const w of Services.wm.getEnumerator(null)) themeOther(Cu.waiveXrays(w));
    Services.ww.registerNotification((subject, topic) => {
      if (topic === 'domwindowopened') {
        const w = Cu.waiveXrays(subject);
        w.addEventListener('load', () => themeOther(w), { once: true });
      }
    });
    // onglets verticaux (bouton ou réglages rapides) : barre latérale seulement dans ce mode, pastilles replacées
    const sideMode = () => Services.prefs.setStringPref(
      'sidebar.visibility',
      Services.prefs.getBoolPref('sidebar.verticalTabs', false) ? 'expand-on-hover' : 'hide-sidebar'
    );
    // jamais au démarrage : le choix fait ensuite dans Firefox (barre toujours affichée) serait effacé à chaque lancement
    Services.prefs.addObserver('sidebar.verticalTabs', () => {
      sideMode();
      for (const w of Services.wm.getEnumerator('navigator:browser')) {
        const x = Cu.waiveXrays(w);
        paint(x);
        placePills(x);
      }
    });
  }

  getAPI(context) {
    const tabBrowser = (tabId) => context.extension.tabManager.get(tabId).nativeTab;
    return {
      kaon: {
        // Icônes déclarées par la page d'accueil d'un site (<link rel="icon">), sans cookies ; la plus grande d'abord
        async siteIcons(host) {
          if (!/^[a-z0-9.-]+$/i.test(host)) return [];
          // fenêtre privée : aucune requête depuis Kaon lui-même (elle ne passerait pas par Tor) ; l'icône standard suffit
          if (context.incognito) return [`https://${host}/apple-touch-icon.png`];
          try {
            const html = await siteText(`https://${host}/`, { credentials: 'omit' });
            const links = [...html.matchAll(/<link\b[^<>]*>/gi)].map((x) => x[0]).filter((l) => /rel=["']?[^"'>]*icon/i.test(l));
            const attr = (l, a) => (l.match(new RegExp(`${a}=["']?([^"'\\s>]+)`, 'i')) || [])[1] || '';
            const size = (l) => parseInt(attr(l, 'sizes')) || 0;
            links.sort((a, b) => (/apple-touch/i.test(b) - /apple-touch/i.test(a)) || size(b) - size(a));
            return [...links.map((l) => attr(l, 'href')).filter(Boolean).map((h) => new URL(h.replace(/&amp;/g, '&'), `https://${host}/`).href), `https://${host}/apple-touch-icon.png`];
          } catch (err) {
            Cu.reportError(err);
            return [`https://${host}/apple-touch-icon.png`];
          }
        },        // ---- téléchargeur ----
        async mediaInfo(tabId) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser;
          const title = tab.label || b.contentTitle || '';
          const win = Cu.waiveXrays(b.ownerDocument.defaultView), pi = await pageInfo(b);
          // ce qui ne sert pas (doublons, sous-listes, morceaux) n'est pas supprimé : rangé dans « Autres éléments détectés »
          // vidéo directe d'un lecteur (adresse http) pas encore vue passer sur le réseau : ajoutée
          const vids = await pageVideos(b), all = [...(media.found.get(b)?.values() || [])];
          // épisode précédent (navigation interne) : rangé à part avant tout regroupement, sauf s'il est lu en ce moment
          const old = new Set(all.filter((s) => staleStream(s, b) && !vids.some((v) => v.playing && v.src === s.url)));
          for (const s of nameStreams(b, all.filter((x) => !old.has(x)), vids, pi.name)) old.add(s);
          const { list, hidden } = pickLists(all.filter((s) => !old.has(s)));
          hidden.push(...old);
          for (const v of vids) {
            const known = v.src && all.find((s) => s.url === v.src);
            if (known && v.playing) known.page = b.currentURI.spec; // lue en ce moment : c'est bien la vidéo de cette page
            if (!v.src || known || lanFromWeb(v.src, v.frame || b.currentURI.spec)) continue;
            const s = {
              url: v.src,
              type: (v.src.match(/\.(mp4|webm|m3u8|mpd|mov|mkv)(\?|$)/i)?.[1] || 'vidéo').toUpperCase().replace('M3U8', 'HLS').replace('MPD', 'DASH'),
              size: 0,
              headers: { Referer: refererFor(v.frame, v.src) },
              page: b.currentURI.spec,
              at: Date.now(),
              win: v.win,
              frame: v.top ? '' : v.frame
            };
            nameStreams(b, [s], vids, pi.name);
            let fl = media.found.get(b);
            if (!fl) media.found.set(b, (fl = new Map()));
            fl.set(v.src, s);
            list.push(s);
          }
          list.forEach((s) => hlsHeights(s, win, b.contentPrincipal));
          // une liste principale (avec ses qualités) couvre tout ce qui est rangé sous son dossier : sous-listes, pistes, morceaux
          const masters = list.filter((s) => s.heights?.length).map((s) => s.url.split('?')[0].replace(/[^/]*$/, ''));
          for (let i = list.length - 1; i >= 0; i--) {
            const s = list[i], u = s.url.split('?')[0];
            if (!s.heights?.length && masters.some((d) => u.startsWith(d))) hidden.push(...list.splice(i, 1));
          }
          // nom retenu tant que la page est la sienne : un flux de l'épisode précédent ne prend pas le nom du suivant
          for (const s of [...list, ...hidden]) if (pi.name && s.page === pi.url) s.name = pi.name;
          const view = (s) => ({ url: s.url, type: s.type, size: s.size, heights: s.heights || [], audios: s.audios || [], subs: s.subs || [], name: streamName(s, b, pi.name) || title, from: baseName(s.frame || s.page || b.currentURI.spec) });
          const items = list.map(view), others = hidden.map(view);
          // les téléchargements d'une fenêtre privée ne sont visibles que depuis une fenêtre privée (et inversement)
          const priv = PrivateBrowsingUtils.isWindowPrivate(b.ownerDocument.defaultView);
          // vidéo en cours de lecture (change sans recharger la page sur TikTok), déjà lue par pageVideos
          const target = KNOWN_VIDEO.test(vids.playing || '') ? vids.playing : b.currentURI.spec;
          return { url: b.currentURI.spec, target, title, name: pi.name, image: lanFromWeb(pi.image, b.currentURI.spec) ? '' : pi.image, items, others, jobs: media.jobs.filter((j) => !!j.priv === priv).map(mediaPublic), status: media.status };
        },
        async mediaDownload(tabId, { url, stream, preset, subs, title: name, audioUrl, lang }) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          const s = stream ? media.found.get(b)?.get([...media.found.get(b).keys()].find((k) => media.found.get(b).get(k).url === url)) : null;
          if (stream && !s) throw new ExtensionUtils.ExtensionError('Flux introuvable.');
          const sound = stream && audioUrl ? [...media.found.get(b).values()].find((x) => x.url === audioUrl) : null;
          if (stream && audioUrl && !sound) throw new ExtensionUtils.ExtensionError('Le son de cette vidéo est introuvable. Relancez la lecture puis réessayez.'); // jamais une vidéo muette
          const page = stream ? '' : await playingTarget(b);
          const target = stream ? s.url : (await analyzePage(win, page, b)).target || page; // vidéo en cours de lecture, page ou lecteur intégré reconnu
          const id = await mediaStart(win, b, { url: target, preset, headers: stream ? s.headers : target !== b.currentURI.spec ? { Referer: refererFor(b.currentURI.spec, target) } : {}, title: streamName(s, b, (await pageInfo(b)).name) || tab.label });
          const job = media.jobs.find((j) => j.id === id);
          job.subs = !!subs;
          job.lang = /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(lang || '') ? lang : ''; // langue audio choisie
          job.stream = !!stream;
          job.page = s?.page || ''; // page du flux : décide de l'envoi des cookies
          if (sound) Object.assign(job, { audio: sound, video: s }); // image + son séparés
          if (name) job.title = name;
          job.kind = preset === 'audio' ? 'MP3' : 'MP4';
          // image de la vidéo, affichée dans la liste des téléchargements
          job.thumb = win.__kaonTor ? '' : (!stream && (await analyzePage(win, page, b).catch(() => ({})))?.thumb) || (await pageInfo(b)).image || '';
          return id;
        },
        // lecteur Kaon par-dessus la page : la vidéo repérée seule, sans le site autour
        async mediaWatch(tabId, { src, sources, title }) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          if (win.__kaonTor) throw new ExtensionUtils.ExtensionError('Lecteur indisponible dans une fenêtre Tor : utilisez le téléchargeur.');
          const list = (Array.isArray(sources) ? sources : []).filter((x) => /^https?:\/\//i.test(x?.u || '')).slice(0, 12);
          if (!/^https?:\/\//i.test(src || '')) throw new ExtensionUtils.ExtensionError('Adresse de vidéo invalide.');
          const found = [...(media.found.get(b)?.values() || [])].find((x) => x.url === src);
          let referer = b.currentURI.spec;
          try { referer = Services.io.newURI(found?.headers?.Referer || referer).spec; } catch {}
          if (win.gBrowser.selectedBrowser !== b) win.gBrowser.selectedTab = tab;
          // le lecteur du site a pu afficher son titre après l'ouverture du panneau : relu maintenant
          if (found && !found.real) nameStreams(b, [found], await pageVideos(b), (await pageInfo(b)).name);
          const name = String(found?.real || found?.ep || title || '').slice(0, 200);
          const from = baseName(found?.frame || found?.page || b.currentURI.spec); // site du lecteur d'où vient la vidéo
          const url = context.extension.baseURI.resolve('player.html') + '?' + Object.entries({ tab: tabId, src, t: name, q: JSON.stringify(list.map((x) => ({ u: x.u, l: String(x.l || '').slice(0, 40) }))), ...(found?.type === 'HLS' ? { hls: 1 } : {}) }).map(([k, x]) => k + '=' + encodeURIComponent(x)).join('&');
          openGlance(win, url, { player: true, title: [name, from].filter(Boolean).join(' · ') || 'Lecteur Kaon', referer: /^https?:/.test(referer) ? referer : '', userContextId: +tab.getAttribute('usercontextid') || 0 });
        },
        // plein écran du lecteur, demandé par la page du lecteur elle-même
        async playerFull(on) {
          const back = context.xulBrowser?.closest?.('#kaon-glance');
          return back?.__full ? back.__full(!!on) : false; // dans un onglet : le lecteur utilise le plein écran normal des pages
        },
        // menu du lecteur ouvert : Échap le ferme, au lieu de fermer tout le lecteur
        async playerMenu(open) {
          const back = context.xulBrowser?.closest?.('#kaon-glance');
          if (back) back.__menu = open;
        },
        // lecteur du cadre rouvert dans un onglet, à la même position
        async playerTab({ at }) {
          const back = context.xulBrowser?.closest?.('#kaon-glance');
          if (!back?.__tab) throw new ExtensionUtils.ExtensionError('Réservé au lecteur Kaon.');
          if (!Number.isFinite(at) || at < 0 || at > 1e6) throw new ExtensionUtils.ExtensionError('Position de lecture invalide.');
          back.__tab(Math.round(at * 10) / 10);
        },
        async mediaThumb(tabId, url) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          if (!url) return analyzePage(win, await playingTarget(b), b);
          if (win.__kaonTor) return { img: '', duration: 0 }; // fenêtre Tor : aucune requête hors de Tor pour un aperçu
          const s = [...(media.found.get(b)?.values() || [])].find((x) => x.url === url);
          return s ? streamThumb(s, cookieSpace(b)) : { img: '', duration: 0 };
        },
        async mediaAction(id, action) {
          if (action === 'folder') return (await Downloads.getPreferredDownloadsDirectory()) && new FileUtils.File(await Downloads.getPreferredDownloadsDirectory()).launch();
          if (action === 'clear') {
            for (const x of media.jobs) if (x.state === 'error') removeParts(x);
            media.jobs = media.jobs.filter((j) => ['queued', 'preparing', 'running'].includes(j.state));
            return;
          }
          const j = media.jobs.find((x) => x.id === id);
          if (!j) return;
          if (action === 'cancel' && !['queued', 'preparing', 'running'].includes(j.state)) return; // jamais sur un téléchargement terminé
          if (action === 'cancel') {
            await cancelJob(j);
          }
          if (action === 'retry' && j.state === 'error' && j.tracks) captureJoin(j); // capture : ses morceaux sont toujours là
          else if (action === 'retry' && j.state === 'error' && j.url) {
            j.state = 'queued';
            j.error = '';
            mediaPump();
          } // reprend le fichier partiel
          if ((action === 'open' || action === 'reveal') && j.file && !(await IOUtils.exists(j.file))) throw new ExtensionUtils.ExtensionError('Fichier introuvable.');
          // seulement un fichier vidéo ou audio (jamais un programme), sinon on montre le dossier
          if (action === 'open' && j.file) {
            const f = new FileUtils.File(j.file);
            if (/\.(mp4|mkv|webm|mp3|m4a|mov|opus|aac|flac|ogg|wav)$/i.test(j.file)) f.launch();
            else f.reveal();
          }
          if (action === 'reveal' && j.file) new FileUtils.File(j.file).reveal();
        },        // ---- proxy (comme l'ancien Kaon) : aucun, celui du système, ou un proxy SOCKS5 / HTTP choisi (les fenêtres Tor passent toujours par Tor) ----
        async getProxy() {
          const type = Services.prefs.getIntPref('network.proxy.type', 5);
          const socks = Services.prefs.getStringPref('network.proxy.socks', '');
          return { mode: type === 1 ? 'manual' : type === 0 ? 'none' : 'system', kind: socks ? 'socks' : 'http',
            host: socks || Services.prefs.getStringPref('network.proxy.http', ''),
            port: socks ? Services.prefs.getIntPref('network.proxy.socks_port', 0) : Services.prefs.getIntPref('network.proxy.http_port', 0),
            bypass: Services.prefs.getStringPref('network.proxy.no_proxies_on', '') };
        },
        async setProxy({ mode, kind, host, port, bypass }) {
          const P = Services.prefs;
          if (mode === 'none') return P.setIntPref('network.proxy.type', 0);
          if (mode !== 'manual') return P.setIntPref('network.proxy.type', 5);
          host = String(host || '').trim();
          port = parseInt(port, 10);
          if (!/^[a-z0-9.\-:\[\]]+$/i.test(host) || !(port > 0 && port < 65536)) throw new ExtensionUtils.ExtensionError('Adresse ou port du proxy invalide.'); // message transmis au panneau
          // tout est contrôlé avant la première écriture : un proxy déjà actif ne change jamais à moitié
          if (typeof bypass === 'string' && (!/^[a-z0-9.*\-:\[\]\/,\s<>]*$/i.test(bypass) || bypass.length > 2000)) throw new ExtensionUtils.ExtensionError('Liste d\'exceptions invalide.');
          for (const k of ['socks', 'http', 'ssl']) {
            P.setStringPref(`network.proxy.${k}`, '');
            P.setIntPref(`network.proxy.${k}_port`, 0);
          }
          if (kind === 'socks') {
            P.setStringPref('network.proxy.socks', host);
            P.setIntPref('network.proxy.socks_port', port);
            P.setIntPref('network.proxy.socks_version', 5);
            P.setBoolPref('network.proxy.socks_remote_dns', true); // DNS par le proxy aussi
          } else {
            for (const k of ['http', 'ssl']) {
              P.setStringPref(`network.proxy.${k}`, host);
              P.setIntPref(`network.proxy.${k}_port`, port);
            }
          }
          // sites joints sans proxy (séparés par des virgules), ex. « localhost, 192.168.0.0/16, .intranet »
          if (typeof bypass === 'string') {
            if (bypass.trim()) P.setStringPref('network.proxy.no_proxies_on', bypass.trim());
            else P.clearUserPref('network.proxy.no_proxies_on');
          }
          P.setIntPref('network.proxy.type', 1);
        },
        // ---- page des téléchargements de vidéos : ceux de la même sorte de fenêtre (privée ou non) ----
        async mediaJobs() {
          return media.jobs.filter((j) => !!j.priv === !!context.incognito).map(mediaPublic);
        },
        // ---- relancer la détection (bouton ⟳ du panneau) : nouvelle analyse, nom, qualités et aperçus recalculés ----
        async mediaRefresh(tabId) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, url = b.currentURI.spec;
          for (const k of [...analyses.keys()]) if (k.endsWith('|' + url) || k.includes('|page|')) analyses.delete(k);
          pageInfos.delete(b);
          for (const s of media.found.get(b)?.values() || []) {
            delete s.heights;
            for (const k of [...thumbs.keys()]) if (k.endsWith('|' + s.url)) thumbs.delete(k);
          }
          return true;
        },
        // ---- capture en direct ----
        async mediaCapture(tabId, action) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          // outils installés pendant la capture ; sans eux dans une fenêtre Tor, l'assemblage échouerait : refusé avant de commencer
          if (action === 'start') {
            const ready = mediaReady(win);
            if (win.__kaonTor) await ready.catch((e) => { throw new ExtensionUtils.ExtensionError(e.message); });
            else ready.catch((e) => console.warn('[kaon] outils vidéo', e)); // nouvel essai à l'assemblage
          }
          if (action === 'start') captureStart(win, b, (await pageInfo(b)).name || tab.label);
          if (action === 'stop') await captureStop(b);
          const st = capture.byBrowser.get(b);
          return { on: !!st?.on, bytes: st?.bytes || 0 };
        },
        // ---- icônes de la barre, au choix (réglages rapides) ----
        async getToolbarItems() {
          return TOOLBAR_CHOICES.map(([id, label]) => ({ id, label, on: id === 'unified-extensions-button' ? Services.prefs.getBoolPref('kaon.ui.extensionsButton', false) : CustomizableUI.getPlacementOfWidget(id)?.area === CustomizableUI.AREA_NAVBAR }));
        },
        async setToolbarItem(id, on) {
          if (!TOOLBAR_CHOICES.some(([x]) => x === id)) return;
          // le bouton Extensions de Firefox ne peut pas être retiré : il est masqué ou affiché
          if (id === 'unified-extensions-button') return Services.prefs.setBoolPref('kaon.ui.extensionsButton', !!on);
          if (!on) return CustomizableUI.removeWidgetFromArea(id);
          // remise à sa place habituelle : avant le panneau de réglages rapides
          const qs = CustomizableUI.getPlacementOfWidget(QS)?.position;
          CustomizableUI.addWidgetToArea(id, CustomizableUI.AREA_NAVBAR, qs ?? undefined);
        },
        async getTor() {
          const w = Services.wm.getMostRecentWindow('navigator:browser'), win = w && Cu.waiveXrays(w);
          return { private: !!win && PrivateBrowsingUtils.isWindowPrivate(win), on: !!win?.__kaonTor, state: tor.state, pct: tor.pct, message: tor.message };
        },        async getPrefs(names) {
          const out = {};
          for (const n of names) {
            if (n === 'kaon.theme.space') { // apparence de l'espace de la fenêtre qui demande : la page suit ses voisines
              const w = context.xulBrowser?.ownerDocument.defaultView;
              out[n] = JSON.stringify(w ? spaceLook(Cu.waiveXrays(w)) : null);
              continue;
            }
            if (!PREFS.has(n)) continue;
            const t = Services.prefs.getPrefType(n);
            out[n] = t === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(n) : t === Services.prefs.PREF_INT ? Services.prefs.getIntPref(n) : t === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(n) : null;
          }
          return out;
        },
        async setPref(name, value) {
          if (!PREFS.has(name)) throw new ExtensionUtils.ExtensionError('Réglage non autorisé : ' + name + '.');
          if (name === 'network.trr.uri' && value !== null && !DOH_OK.includes(value)) throw new ExtensionUtils.ExtensionError('Fournisseur DNS non proposé : ' + value + '.');
          if (name === 'kaon.spaces' && value !== null && !validSpaces(value)) throw new ExtensionUtils.ExtensionError('Liste des espaces refusée.');
          if (name === 'privacy.trackingprotection.enabled') throw new ExtensionUtils.ExtensionError('Réglage en lecture seule : ' + name + '.'); // lu seulement, pour l'état d'Anti-pistage
          // fenêtres privées : même valeur que les fenêtres normales (comme le panneau Bouclier), sinon l'interrupteur mentirait
          const twins = ['privacy.fingerprintingProtection', 'privacy.query_stripping.enabled'].includes(name) ? [name, name + '.pbmode'] : [name];
          for (const n of twins) {
            if (value === null) Services.prefs.clearUserPref(n); // retour à la valeur par défaut
            else if (typeof value === 'boolean') Services.prefs.setBoolPref(n, value);
            else if (Number.isInteger(value)) Services.prefs.setIntPref(n, value);
            else Services.prefs.setStringPref(n, String(value));
          }
        },
        async getEngines() {
          await SearchService.init();
          const def = await SearchService.getDefault();
          return { current: def.name, list: (await SearchService.getVisibleEngines()).map((e) => e.name) };
        },
        // Import (lecture seule) de l'ancien Kaon : %APPDATA%\Kaon, rien n'y est modifié
        async importOld() {
          const base = PathUtils.join(Services.dirsvc.get('AppData', Ci.nsIFile).path, 'Kaon');
          if (!(await IOUtils.exists(PathUtils.join(base, 'settings.json')))) return { found: false };
          const { readLocalStorage } = ChromeUtils.importESModule('resource://builtin-addons/kaon-core/olddata.mjs');
          const dir = PathUtils.join(base, 'Local Storage', 'leveldb');
          const files = [];
          for (const f of (await IOUtils.exists(dir)) ? await IOUtils.getChildren(dir) : []) {
            if (/\.(ldb|log)$/.test(f)) try {
              files.push({ name: PathUtils.filename(f), bytes: await IOUtils.read(f) });
            } catch {
              // fichier verrouillé ou illisible : ignoré, l'import continue
            }
          }
          const ls = readLocalStorage(files);
          const arr = (k) => {
            try {
              const v = JSON.parse(ls[k] || '[]');
              return Array.isArray(v) ? v : [];
            } catch {
              return [];
            }
          };
          const web = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
          const r = { found: true, bookmarks: 0, history: 0, settings: 0 };
          // favoris : dans la barre de favoris, sans doublon
          for (const b of arr('bookmarks')) {
            try {
              if (!web(b.url) || (await PlacesUtils.bookmarks.fetch({ url: b.url }))) continue;
              await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: b.url, title: String(b.title || b.url).slice(0, 500) });
              r.bookmarks++;
            } catch (e) {
              Cu.reportError(e);
            } // une entrée refusée n'arrête pas l'import
          }
          const hist = arr('history').filter((h) => web(h.url) && h.url.length <= 65536 && URL.canParse(h.url)).map((h) => ({ url: h.url, title: String(h.title || '').slice(0, 500), visits: [{ date: new Date(Number.isFinite(h.time) && h.time > 0 ? Math.min(h.time, Date.now()) : Date.now()) }] }));
          // historique importé une seule fois (sinon chaque import doublerait les visites)
          if (hist.length && !Services.prefs.getBoolPref('kaon.import.historyDone', false)) {
            let n = 0;
            try {
              await PlacesUtils.history.insertMany(hist, () => n++, (e) => Cu.reportError(e));
            } catch (e) {
              Cu.reportError(e); // refus immédiat compris : les réglages et raccourcis sont importés quand même
            }
            r.history = n;
            if (n) Services.prefs.setBoolPref('kaon.import.historyDone', true);
          }
          // réglages qui existent dans les deux Kaon
          let st = {};
          try {
            st = JSON.parse(await IOUtils.readUTF8(PathUtils.join(base, 'settings.json')));
          } catch {
            // settings.json absent ou illisible
          }
          const set = (ok, fn) => {
            if (ok) {
              try {
                fn();
                r.settings++;
              } catch (e) {
                Cu.reportError(e);
              }
            }
          };
          set(/^#[0-9a-f]{6}$/i.test(st.accentColor || ''), () => Services.prefs.setStringPref('kaon.accent', st.accentColor));
          set(typeof st.verticalTabs === 'boolean', () => Services.prefs.setBoolPref('sidebar.verticalTabs', st.verticalTabs));
          set(typeof st.bookmarksBar === 'boolean', () => Services.prefs.setStringPref('browser.toolbars.bookmarks.visibility', st.bookmarksBar ? 'always' : 'never'));
          set(typeof st.searchSuggest === 'boolean', () => Services.prefs.setBoolPref('browser.search.suggest.enabled', st.searchSuggest));
          set(typeof st.httpsOnly === 'boolean', () => Services.prefs.setBoolPref('dom.security.https_only_mode', st.httpsOnly));
          set([10, 30, 60, 120].includes(st.sleepMinutes), () => Services.prefs.setIntPref('kaon.sleep.minutes', st.sleepMinutes));
          const ENG = { google: 'Google', duckduckgo: 'DuckDuckGo', brave: 'Brave', startpage: 'Startpage' };
          if (ENG[st.searchEngine]) {
            await SearchService.init();
            const e = SearchService.getEngineByName(ENG[st.searchEngine]);
            if (e) {
              await SearchService.setDefault(e, SearchService.CHANGE_REASON.USER);
              r.settings++;
            }
          }
          // raccourcis et applications de la page d'accueil : rangés par la page de réglages (stockage de l'extension)
          r.pins = arr('ntpPins').filter((p) => web(p.url)).map((p) => ({ name: String(p.name || '').slice(0, 100), url: p.url }));
          r.apps = arr('apps').filter((p) => web(p.url)).map((p) => ({ name: String(p.name || '').slice(0, 100), url: p.url }));
          return r;
        },
        // ---- export / import des réglages (fichier choisi par l'utilisateur) ----
        async exportSettings(storage) {
          const file = await pickFile(true);
          if (!file) return false;
          const P = Services.prefs, prefs = {};
          for (const n of [...PREFS, ...EXPORT_EXTRA]) {
            if (!exportable(n) || !P.prefHasUserValue(n)) continue; // valeurs par défaut : rien à exporter
            const t = P.getPrefType(n);
            prefs[n] = t === P.PREF_BOOL ? P.getBoolPref(n) : t === P.PREF_INT ? P.getIntPref(n) : P.getStringPref(n);
          }
          const st = {};
          for (const k of STORE_KEYS) if (storage && storage[k] !== undefined) st[k] = storage[k];
          await IOUtils.writeUTF8(file, JSON.stringify({ kaon: 'reglages', version: 1, prefs, storage: st }, null, 2));
          return true;
        },
        // le panneau se ferme souvent pendant le choix du fichier : la partie « page d'accueil » est gardée en attente
        // (kaon.import.pending) et appliquée par le panneau ou la page Nouvel onglet via takeImported()
        async importSettings() {
          const file = await pickFile(false);
          if (!file) return null;
          let data;
          try {
            data = JSON.parse(await IOUtils.readUTF8(file));
          } catch {
            throw new ExtensionUtils.ExtensionError('Fichier illisible : ce n\'est pas un fichier de réglages Kaon.');
          }
          if (data?.kaon !== 'reglages') throw new ExtensionUtils.ExtensionError('Ce fichier n\'est pas un fichier de réglages Kaon.');
          const { prefs, storage, ignored } = readSettings(data), P = Services.prefs;
          for (const n of absentPrefs(data)) P.clearUserPref(n); // le fichier ne les contient pas : retour au défaut
          for (const [n, v] of prefs) {
            try {
              if (typeof v === 'boolean') P.setBoolPref(n, v);
              else if (Number.isInteger(v)) P.setIntPref(n, v);
              else P.setStringPref(n, v);
            } catch (e) {
              Cu.reportError(e);
            }
          }
          // page d'accueil : une clé absente du fichier est remise à zéro (null), comme les préférences
          if (data.storage && typeof data.storage === 'object') {
            const pend = { ...storage };
            for (const k of STORE_KEYS) if (!(k in pend)) pend[k] = null;
            P.setStringPref('kaon.import.pending', JSON.stringify(pend));
          }
          for (const w of Services.wm.getEnumerator('navigator:browser')) {
            try {
              applySpace(Cu.waiveXrays(w));
            } catch (e) {
              console.warn('[kaon] espace de travail', e);
            }
          }
          return { prefs: prefs.length, storage: Object.keys(storage).length, ignored };
        },
        async takeImported() {
          const v = Services.prefs.getStringPref('kaon.import.pending', '');
          if (!v) return null;
          Services.prefs.clearUserPref('kaon.import.pending');
          try {
            const p = JSON.parse(v), st = readSettings({ storage: p }).storage;
            for (const k of STORE_KEYS) if (p[k] === null) st[k] = null; // remise à zéro demandée par l'import
            return st;
          } catch {
            return null;
          }
        },
        async isDefaultBrowser() {
          try {
            return Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser')).ShellService.isDefaultBrowser(false, false);
          } catch {
            return null;
          }
        },
        async checkUpdate() {
          return checkUpdate();
        },
        async installUpdate() {
          return installUpdate();
        },
        async setEngine(name) {
          await SearchService.init();
          const e = SearchService.getEngineByName(name);
          if (e) await SearchService.setDefault(e, SearchService.CHANGE_REASON.USER);
        },
        async getAddonEnabled(id) {
          if (!ADDONS.has(id)) return null;
          const a = await AddonManager.getAddonByID(id);
          return a ? !a.userDisabled : null;
        },
        async setAddonEnabled(id, on) {
          if (!ADDONS.has(id)) return;
          const a = await AddonManager.getAddonByID(id);
          if (a) await (on ? a.enable() : a.disable());
        },
        // raccourcis de Kaon pour les réglages : nom, combinaison par défaut et actuelle
        async getShortcuts() {
          const cur = effectiveShortcuts(), L = logic();
          return SHORTCUTS.map((s, i) => ({ id: s.id, label: s.label, def: L.comboOf(s), cur: L.comboOf(cur[i]) }));
        },
        // touche de Firefox que cette combinaison désactiverait (identifiant de sa balise <key>), ou '' si elle est libre
        async shortcutClash(combo) {
          const p = logic().parseCombo(combo), w = Services.wm.getMostRecentWindow('navigator:browser');
          if (!p || !w) return '';
          for (const k of w.document.querySelectorAll('key')) {
            if (k.closest('#kaon-keyset') || k.getAttribute('disabled') === 'true') continue;
            const same = p.key ? (k.getAttribute('key') || '').toUpperCase() === p.key.toUpperCase() : k.getAttribute('keycode') === p.keycode;
            if (same && normMods(k.getAttribute('modifiers')) === normMods(p.mods)) return k.id || k.getAttribute('command') || 'touche de Firefox';
          }
          return '';
        },
        async run(command) {
          const win = Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser'));
          if (!win) return;
          switch (command) {
            case 'private': win.OpenBrowserWindow({ private: true });
            break;
            case 'tor': openTorWindow(win);
            break;
            case 'torToggle': await setTor(win, !win.__kaonTor);
            break;
            case 'torNew': await torNewIdentity(); // onglets recréés (pas de simple rechargement : sessionStorage, window.name)
            break;
            case 'clear': win.Sanitizer.showUI(win);
            break;
            case 'settings': win.openPreferences();
            break;
            case 'privacy': win.openPreferences('privacy');
            break;
            case 'passwords': win.openTrustedLinkIn('about:logins', 'tab');
            break;
            case 'addons': win.BrowserAddonUI.openAddonsMgr();
            break;
            // page about: tapée dans la barre du nouvel onglet (une page d'extension ne peut pas y naviguer elle-même)
            default: if (/^open:about:[a-z-]+$/i.test(command)) win.openTrustedLinkIn(command.slice(5), 'tab');
            break;
            case 'migrate': win.MigrationUtils.showMigrationWizard(win, { entrypoint: win.MigrationUtils.MIGRATION_ENTRYPOINTS.FILE_MENU });
            break;
            case 'default': await win.ShellService.setDefaultBrowser(false);
            break; // Windows : ouvre au besoin les Paramètres du système
            case 'clearPrivate': if (PrivateBrowsingUtils.isWindowPrivate(win)) await torRenewTabs(privateWindows(), clearPrivateData);
            break;
            case 'reset': {
              const { ResetProfile } = ChromeUtils.importESModule('resource://gre/modules/ResetProfile.sys.mjs');
              ResetProfile.openConfirmationDialog(win);
              break;
            }
            case 'resetAll': await resetAll();
            break;
            case 'keysPause': pauseShortcuts(true);
            break;
            case 'keysResume': pauseShortcuts(false);
            break;
          }
        },
      },
    };
  }
};
