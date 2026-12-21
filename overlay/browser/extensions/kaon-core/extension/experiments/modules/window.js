/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, actions des boutons et préparation de chaque fenêtre.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
const ACTIONS = {
  'kaon-split': (win) => (win.gBrowser.selectedTab.splitview ? win.BrowserCommands.separateTabSplitView() : win.BrowserCommands.addTabSplitView()),
  'kaon-vtabs': () => Services.prefs.setBoolPref('sidebar.verticalTabs', !Services.prefs.getBoolPref('sidebar.verticalTabs', false)),
  'kaon-ontop': (win) => {
    const on = !win.document.documentElement.hasAttribute('kaon-ontop');
    win.document.documentElement.toggleAttribute('kaon-ontop', on);
    topmost(win, on);
    paint(win);
  },
  'kaon-compact': (win) => toggleCompact(win),
  'kaon-zone': (win) => selectZone(win),
  'kaon-shield': (win) => openShield(win),
  'kaon-tor': (win) => setTor(win, !win.__kaonTor),
};
const LABELS = {
  'kaon-split': 'Écran partagé', 'kaon-vtabs': 'Onglets verticaux', 'kaon-ontop': 'Toujours au premier plan', 'kaon-compact': 'Mode compact', 'kaon-zone': 'Détacher une zone', 'kaon-shield': 'Bouclier', 'kaon-tor': 'Tor',
};
// fonction : la touche affichée suit le raccourci personnalisé (lue à la création des boutons)
const TIPS = () => ({
  'kaon-split': `Écran partagé : afficher deux onglets côte à côte (${shortcutText('split')})`, 'kaon-vtabs': 'Onglets verticaux / horizontaux',
  'kaon-ontop': `Garder cette fenêtre au premier plan (${shortcutText('ontop')})`, 'kaon-compact': `Mode compact : seule une fine bande reste en haut (${shortcutText('compact')})`,
  'kaon-zone': 'Détacher une zone de la page dans une mini-fenêtre qui reste au premier plan',
  'kaon-shield': 'Bouclier', 'kaon-tor': 'Faire passer cette fenêtre privée par le réseau Tor', // sans infobulle : erreur de traduction en console
});

function paint(win) {
  const d = win.document, root = d.documentElement;
  const state = { 'kaon-vtabs': Services.prefs.getBoolPref('sidebar.verticalTabs', false), 'kaon-ontop': root.hasAttribute('kaon-ontop'), 'kaon-compact': root.hasAttribute('kaon-compact'), 'kaon-cb-top': root.hasAttribute('kaon-ontop') };
  for (const [id, on] of Object.entries(state)) d.getElementById(id)?.toggleAttribute('checked', on);
}

function setupWindow(win, css) {
  win = Cu.waiveXrays(win); // accès à gBrowser, BrowserAddonUI, delayedStartupPromise…
  if (win.document.documentElement.getAttribute('windowtype') !== 'navigator:browser' || win.__kaon) return;
  win.__kaon = true;
  // fenêtre privée ouverte hors session Tor : marquée « pas Tor » ; ouverte pendant une session Tor : laissée sans marque, donc Tor dès sa première requête
  if (!torWindows().length || !PrivateBrowsingUtils.isWindowPrivate(win)) win.__kaonTor = false;
  // fenêtre privée hors Tor après la fermeture de la dernière fenêtre Tor : fin du blocage gardé pour les envois de sortie
  if (tor.draining && !win.__kaonTor && PrivateBrowsingUtils.isWindowPrivate(win)) {
    tor.draining = false;
    torGlobals(false);
  }
  win.windowUtils.loadSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
  applyAccent(win);
  win.document.documentElement.toggleAttribute('kaon-extbtn', Services.prefs.getBoolPref('kaon.ui.extensionsButton', false));
  layoutAttrs(win);
  layoutArrows(win);
  warmAnimOverlay(win);
  // croix des messages de Firefox (autorisations, extensions…) : ferme toujours le message
  win.document.addEventListener('click', (e) => {
    const x = e.target.closest?.('.popup-notification-closebutton');
    if (x) x.closest('panel')?.hidePopup();
  }, true);
  // les raccourcis de Firefox ne sont tous en place qu'après le démarrage complet de la fenêtre
  // chaque étape isolée : une erreur dans l'une n'empêche pas les autres
  (win.delayedStartupPromise || Promise.resolve()).then(() => {
    // fenêtre privée ouverte depuis une fenêtre Tor (lien, fenêtre surgissante…) : en Tor aussi, sinon elle révélerait votre adresse
    // toutes les fenêtres privées sont déjà en Tor : on marque la nouvelle sans tout effacer ni recharger les autres
    if (PrivateBrowsingUtils.isWindowPrivate(win) && !win.__kaonTor && torWindows().length) {
      win.__kaonTor = true;
      try {
        torFP(win);
        paintTor(win);
      } catch (err) {
        Cu.reportError(err);
      }
    }
    for (const step of [downloadsInTab, addShortcuts, kaonStartPage, setupSpaces, setupTorBox, placePills, watchMedia, watchShield, privateTabMenu, tabNoteMenu, glanceLinks]) {
      try {
        step(win);
      } catch (err) {
        Cu.reportError(err);
      }
    }
  });
  // fenêtre Tor fermée : Tor s'arrête s'il ne sert plus à aucune fenêtre
  win.addEventListener('unload', () => {
    if (win.__kaonTor) {
      win.__kaonTor = false;
      if (!torWindows().length) {
        // aiguillage gardé : les envois de sortie des pages (beacon, keepalive de pagehide) partent après cet événement ;
        // Tor arrêté, ils sont bloqués au lieu de sortir en direct. Levé à la prochaine fenêtre privée hors Tor (plus haut).
        torStop();
        tor.draining = true;
      }
    }
  });
  paint(win);
}

// Nouvelle fenêtre privée en Tor (bouton, palette). Si Tor tourne déjà, la fenêtre le suit toute seule (setupWindow) :
// rappeler setTor effacerait les données et rechargerait les autres fenêtres Tor.
function openTorWindow(win) {
  const o = win.OpenBrowserWindow({ private: true });
  if (!o) return;
  const w = Cu.waiveXrays(o);
  if (!torWindows().length) w.addEventListener('load', () => w.delayedStartupPromise.then(() => setTor(w, true)).catch((e) => Cu.reportError(e)), { once: true });
}

function placeOnce() {
  // Profil neuf : disposition de l'ancien Kaon, posée une seule fois (l'utilisateur peut ensuite tout réorganiser par clic droit → Personnaliser),
  // puis aussitôt les ajustements ci-dessous : il arrive à la disposition finale sans changement au lancement suivant.
  if (Services.prefs.getIntPref('kaon.ui.layout', 0) < 1) {
    for (const id of ['fxa-toolbar-menu-button', 'firefox-view-button', 'sidebar-button', 'home-button', 'save-to-pocket-button', 'alltabs-button', 'panic-button']) {
      if (CustomizableUI.getPlacementOfWidget(id)) CustomizableUI.removeWidgetFromArea(id);
    }
    let pos = CustomizableUI.getPlacementOfWidget('urlbar-container')?.position ?? 3;
    pos = (CustomizableUI.getPlacementOfWidget('unified-extensions-button')?.position ?? pos) + 1; // après le bouton Extensions
    for (const id of [...WIDGETS, 'downloads-button', 'history-panelmenu', QS]) CustomizableUI.addWidgetToArea(id, CustomizableUI.AREA_NAVBAR, pos++);
    Services.prefs.setIntPref('kaon.ui.layout', 2);
  }
  const v = Services.prefs.getIntPref('kaon.ui.layout', 0);
  if (v >= 1 && v < 9) {
    // disposition 9 : onglets verticaux retirés de la barre (toujours dans les réglages rapides et la palette Ctrl+K)
    if (CustomizableUI.getPlacementOfWidget('kaon-vtabs')) CustomizableUI.removeWidgetFromArea('kaon-vtabs');
    // disposition 8 : bouclier juste après la barre d'adresse, comme l'ancien Kaon
    CustomizableUI.addWidgetToArea('kaon-shield', CustomizableUI.AREA_NAVBAR, (CustomizableUI.getPlacementOfWidget('urlbar-container')?.position ?? 3) + 1);
    // disposition 7 : la barre d'adresse occupe toute la place (pas d'espaces vides de part et d'autre)
    for (const id of CustomizableUI.getWidgetIdsInArea(CustomizableUI.AREA_NAVBAR)) if (/^customizableui-special-spring/.test(id) || id === 'kaon-tor') CustomizableUI.removeWidgetFromArea(id);
    // disposition 6 : boutons absents de l'ancien Kaon retirés (barre latérale, liste des onglets, « Oublier »)
    for (const id of ['kaon-tor', 'sidebar-button', 'alltabs-button', 'panic-button']) if (CustomizableUI.getPlacementOfWidget(id)) CustomizableUI.removeWidgetFromArea(id);

    // disposition 4 : uBlock va dans le panneau Extensions (épinglable depuis le panneau), comme dans l'ancien Kaon
    if (CustomizableUI.getPlacementOfWidget('ublock0_raymondhill_net-browser-action')?.area === CustomizableUI.AREA_NAVBAR) CustomizableUI.addWidgetToArea('ublock0_raymondhill_net-browser-action', CustomizableUI.AREA_ADDONS);
    // disposition 3 : « Détacher une zone » prend la place de l'outil de capture d'écran (toujours dans le menu)
    const p = CustomizableUI.getPlacementOfWidget('screenshot-button');
    if (p) {
      CustomizableUI.removeWidgetFromArea('screenshot-button');
      CustomizableUI.moveWidgetWithinArea('kaon-zone', p.position);
    }
    Services.prefs.setIntPref('kaon.ui.layout', 9);
  }
}

// Les paquets de langue apportent leur propre nom de marque (« Firefox ») : on place la source Kaon devant eux
function brandFirst(path) {
  // sources du paquet de langue : « browser-langpack-fr-browser », « toolkit-langpack-fr-browser » (voir Extension.sys.mjs)
  const reg = L10nRegistry.getInstance();
  if (reg.hasSource('kaon-brand')) return;
  const packs = reg.getSourceNames().map((n) => n.match(/^(\w+)-(langpack-(.+)-browser)$/)).filter(Boolean);
  if (!packs.length) return;
  reg.removeSources(packs.map((p) => p[0]));
  const lang = packs[0][3], id = packs[0][2];
  // même « métasource » que le paquet, sinon les deux ne sont pas combinés
  // dans une même métasource, la dernière source enregistrée l'emporte : Kaon passe après le paquet
  reg.registerSources([
    ...packs.map(([name, src, pid]) => new L10nFileSource(name, pid, [lang], `resource://${pid}/${src === 'toolkit' ? '' : src + '/'}localization/{locale}/`)),
    new L10nFileSource('kaon-brand', id, [lang], path),
  ]);
}
