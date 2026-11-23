/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Partie privilégiée de Kaon : thème et boutons dans chaque fenêtre, réglages rapides.
const { CustomizableUI } = ChromeUtils.importESModule('moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs');
const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');

// Seules ces préférences peuvent être lues ou changées par le panneau de réglages rapides
const PREFS = new Set([
  'privacy.fingerprintingProtection', 'dom.security.https_only_mode', 'privacy.query_stripping.enabled',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'dom.disable_open_during_load',
  'network.trr.mode', 'network.trr.uri', 'network.cookie.cookieBehavior', 'browser.contentblocking.category',
  'sidebar.verticalTabs', 'browser.toolbars.bookmarks.visibility', 'browser.search.suggest.enabled',
  'signon.rememberSignons', 'privacy.globalprivacycontrol.enabled', 'cookiebanners.service.mode',
  'media.videocontrols.picture-in-picture.enabled', 'browser.tabs.unloadOnLowMemory', 'privacy.sanitize.sanitizeOnShutdown',
]);
const ADDONS = new Set(['uBlock0@raymondhill.net']);
const WIDGETS = ['kaon-split', 'kaon-vtabs', 'kaon-ontop', 'kaon-compact'];
const QS = 'kaon-core_kaon_local-browser-action'; // bouton du panneau de réglages rapides

// Toujours au premier plan : Windows uniquement (SetWindowPos), aucune API Firefox équivalente
let setTopmost = null;
function topmost(win, on) {
  if (!setTopmost) {
    const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
    const user32 = ctypes.open('user32.dll');
    const fn = user32.declare('SetWindowPos', ctypes.winapi_abi, ctypes.int32_t, ctypes.uintptr_t, ctypes.intptr_t,
      ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.uint32_t);
    setTopmost = (hwnd, top) => fn(ctypes.UInt64(hwnd), top ? -1 : -2, 0, 0, 0, 0, 0x0013); // NOSIZE|NOMOVE|NOACTIVATE
  }
  setTopmost(win.docShell.treeOwner.QueryInterface(Ci.nsIBaseWindow).nativeHandle, on);
}

const ACTIONS = {
  'kaon-split': (win) => (win.gBrowser.selectedTab.splitview ? win.BrowserCommands.separateTabSplitView() : win.BrowserCommands.addTabSplitView()),
  'kaon-vtabs': () => {
    const on = !Services.prefs.getBoolPref('sidebar.verticalTabs', false);
    // la barre latérale n'apparaît qu'avec les onglets verticaux, comme dans l'ancien Kaon
    Services.prefs.setStringPref('sidebar.visibility', on ? 'always-show' : 'hide-sidebar');
    Services.prefs.setBoolPref('sidebar.verticalTabs', on);
  },
  'kaon-ontop': (win) => { const on = !win.document.documentElement.hasAttribute('kaon-ontop'); win.document.documentElement.toggleAttribute('kaon-ontop', on); topmost(win, on); paint(win); },
  'kaon-compact': (win) => { win.document.documentElement.toggleAttribute('kaon-compact'); paint(win); },
};
const LABELS = {
  'kaon-split': 'Écran partagé', 'kaon-vtabs': 'Onglets verticaux', 'kaon-ontop': 'Toujours au premier plan', 'kaon-compact': 'Mode compact',
};
const TIPS = {
  'kaon-split': 'Écran partagé : afficher deux onglets côte à côte', 'kaon-vtabs': 'Onglets verticaux / horizontaux',
  'kaon-ontop': 'Garder cette fenêtre au premier plan', 'kaon-compact': 'Mode compact : cacher les barres (survolez le haut pour les voir)',
};

function paint(win) {
  const d = win.document, root = d.documentElement;
  const state = { 'kaon-vtabs': Services.prefs.getBoolPref('sidebar.verticalTabs', false), 'kaon-ontop': root.hasAttribute('kaon-ontop'), 'kaon-compact': root.hasAttribute('kaon-compact') };
  for (const [id, on] of Object.entries(state)) d.getElementById(id)?.toggleAttribute('checked', on);
}

function setupWindow(win, css) {
  if (win.document.documentElement.getAttribute('windowtype') !== 'navigator:browser' || win.__kaon) return;
  win.__kaon = true;
  win.windowUtils.loadSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
  paint(win);
}

function placeOnce() {
  // Disposition de l'ancien Kaon, posée une seule fois : l'utilisateur peut ensuite tout réorganiser (clic droit → Personnaliser)
  if (Services.prefs.getIntPref('kaon.ui.layout', 0) >= 1) return;
  for (const id of ['fxa-toolbar-menu-button', 'firefox-view-button', 'sidebar-button', 'home-button', 'save-to-pocket-button']) {
    if (CustomizableUI.getPlacementOfWidget(id)) CustomizableUI.removeWidgetFromArea(id);
  }
  let pos = CustomizableUI.getPlacementOfWidget('urlbar-container')?.position ?? 3;
  pos = (CustomizableUI.getPlacementOfWidget('unified-extensions-button')?.position ?? pos) + 1; // après le bouton Extensions
  for (const id of [...WIDGETS, 'screenshot-button', 'downloads-button', 'history-panelmenu', QS]) CustomizableUI.addWidgetToArea(id, CustomizableUI.AREA_NAVBAR, pos++);
  Services.prefs.setIntPref('kaon.ui.layout', 1);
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
let started = false;
this.kaon = class extends ExtensionAPI {
  onStartup() {
    if (started) return;
    started = true;
    const css = this.extension.rootURI.resolve('chrome.css');
    for (const id of WIDGETS) {
      try {
        CustomizableUI.createWidget({
          id, label: LABELS[id], tooltiptext: TIPS[id], defaultArea: CustomizableUI.AREA_NAVBAR,
          // la fenêtre est vue à travers un filtre (Xray) qui masque gBrowser : on le lève pour appeler le navigateur
          onCommand: (e) => {
            try { ACTIONS[id](Cu.waiveXrays(e.target.ownerGlobal || Services.wm.getMostRecentWindow('navigator:browser'))); }
            catch (err) { Cu.reportError(err); }
          },
          onCreated: (node) => paint(node.ownerGlobal),
        });
      } catch {} // déjà créé
    }
    placeOnce();
    brandFirst(this.extension.rootURI.resolve('l10n/{locale}/'));
    // feuille de style des pages internes (paramètres, extensions), active dans tout le navigateur
    const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
    const pages = Services.io.newURI(this.extension.rootURI.resolve('pages.css'));
    if (!sss.sheetRegistered(pages, sss.USER_SHEET)) sss.loadAndRegisterSheet(pages, sss.USER_SHEET); // feuille « utilisateur » : seule à accepter @-moz-document
    const onWin = (win) => setupWindow(win, css);
    for (const win of Services.wm.getEnumerator('navigator:browser')) onWin(win);
    Services.obs.addObserver((win) => onWin(win), 'browser-delayed-startup-finished');
    Services.prefs.addObserver('sidebar.verticalTabs', () => { for (const w of Services.wm.getEnumerator('navigator:browser')) paint(w); });
  }

  getAPI() {
    return {
      kaon: {
        async getPrefs(names) {
          const out = {};
          for (const n of names) {
            if (!PREFS.has(n)) continue;
            const t = Services.prefs.getPrefType(n);
            out[n] = t === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(n) : t === Services.prefs.PREF_INT ? Services.prefs.getIntPref(n) : t === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(n) : null;
          }
          return out;
        },
        async setPref(name, value) {
          if (!PREFS.has(name)) throw new Error('Réglage non autorisé : ' + name);
          if (typeof value === 'boolean') Services.prefs.setBoolPref(name, value);
          else if (Number.isInteger(value)) Services.prefs.setIntPref(name, value);
          else Services.prefs.setStringPref(name, String(value));
        },
        async getEngines() {
          const def = await Services.search.getDefault();
          return { current: def.name, list: (await Services.search.getVisibleEngines()).map((e) => e.name) };
        },
        async setEngine(name) {
          const e = Services.search.getEngineByName(name);
          if (e) await Services.search.setDefault(e, Ci.nsISearchService.CHANGE_REASON_USER);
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
        async run(command) {
          const win = Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser'));
          if (!win) return;
          switch (command) {
            case 'private': win.OpenBrowserWindow({ private: true }); break;
            case 'clear': win.Sanitizer.showUI(win); break;
            case 'settings': win.openPreferences(); break;
            case 'privacy': win.openPreferences('privacy'); break;
            case 'passwords': win.openTrustedLinkIn('about:logins', 'tab'); break;
            case 'addons': win.BrowserAddonUI.openAddonsMgr(); break;
            case 'reset': { const { ResetProfile } = ChromeUtils.importESModule('resource://gre/modules/ResetProfile.sys.mjs'); ResetProfile.openConfirmationDialog(win); break; }
          }
        },
      },
    };
  }
};
