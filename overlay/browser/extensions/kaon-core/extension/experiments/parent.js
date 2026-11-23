/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
Cu.importGlobalProperties(['fetch', 'URL']); // pour lire la page d'accueil d'un site (icônes)
// Partie privilégiée de Kaon : thème et boutons dans chaque fenêtre, réglages rapides.
const { CustomizableUI } = ChromeUtils.importESModule('moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs');
const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
// Firefox 153 : le service de recherche n'est plus dans Services.search
const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs');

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
const WIDGETS = ['kaon-split', 'kaon-vtabs', 'kaon-ontop', 'kaon-compact', 'kaon-zone'];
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
  'kaon-zone': (win) => selectZone(win),
};
const LABELS = {
  'kaon-split': 'Écran partagé', 'kaon-vtabs': 'Onglets verticaux', 'kaon-ontop': 'Toujours au premier plan', 'kaon-compact': 'Mode compact', 'kaon-zone': 'Détacher une zone',
};
const TIPS = {
  'kaon-split': 'Écran partagé : afficher deux onglets côte à côte (Ctrl+Maj+S)', 'kaon-vtabs': 'Onglets verticaux / horizontaux',
  'kaon-ontop': 'Garder cette fenêtre au premier plan (Ctrl+Maj+P)', 'kaon-compact': 'Mode compact : cacher les barres, survolez le haut pour les voir (Ctrl+Maj+K)',
  'kaon-zone': 'Détacher une zone de la page dans une mini-fenêtre qui reste au premier plan',
};

// Détacher une zone : on dessine un rectangle sur la page, puis une mini-fenêtre au premier plan
// recopie cette zone en direct (comme l'ancien Kaon). La zone est fixe à l'écran : si la page défile, le contenu suit.
function selectZone(win) {
  const d = win.document, browser = win.gBrowser.selectedBrowser, b = browser.getBoundingClientRect();
  if (d.getElementById('kaon-zone-sel')) return;
  const H = (tag) => d.createElementNS('http://www.w3.org/1999/xhtml', tag);
  const sel = H('div'), box = H('div'), hint = H('div');
  sel.id = 'kaon-zone-sel';
  sel.style.cssText = `position:fixed;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.35)`;
  box.style.cssText = 'position:absolute;border:2px solid #8b7bff;background:rgba(139,123,255,.12);display:none';
  hint.textContent = 'Sélectionnez la zone à détacher (Échap pour annuler)';
  hint.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:10px;background:#15151b;color:#ececf3;font:13px system-ui;pointer-events:none';
  sel.append(box, hint);
  d.documentElement.append(sel);
  let x0, y0, r = null;
  const end = () => { sel.remove(); win.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); end(); } };
  win.addEventListener('keydown', esc, true);
  sel.addEventListener('mousedown', (e) => { x0 = e.clientX - b.left; y0 = e.clientY - b.top; box.style.display = 'block'; });
  sel.addEventListener('mousemove', (e) => {
    if (x0 === undefined) return;
    const x = e.clientX - b.left, y = e.clientY - b.top;
    r = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
    Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  });
  sel.addEventListener('mouseup', () => { end(); if (r && r.w > 20 && r.h > 20) openZone(win, browser, r); });
}

function openZone(win, browser, r) {
  const mini = Cu.waiveXrays(win.openDialog('chrome://browser/content/kaon-zone.xhtml', '_blank', `chrome,dialog=no,resizable,width=${Math.round(r.w)},height=${Math.round(r.h)}`));
  const setup = () => {
    const d = mini.document, c = d.getElementById('c');
    // quand on agrandit, la fenêtre garde les proportions de la zone : l'image grandit au lieu d'avoir des bandes noires
    const ratio = r.w / r.h;
    // le côté que l'on tire commande l'autre : tirer en largeur agrandit aussi la hauteur, et inversement
    let last = { w: mini.innerWidth, h: mini.innerHeight }, timer = 0;
    mini.addEventListener('resize', () => {
      mini.clearTimeout(timer);
      timer = mini.setTimeout(() => {
        const w = mini.innerWidth, h = mini.innerHeight;
        const byWidth = Math.abs(w - last.w) / last.w >= Math.abs(h - last.h) / last.h;
        const nw = byWidth ? w : Math.round(h * ratio), nh = byWidth ? Math.round(w / ratio) : h;
        last = { w: nw, h: nh };
        if (Math.abs(nw - w) > 1 || Math.abs(nh - h) > 1) mini.resizeTo(mini.outerWidth - w + nw, mini.outerHeight - h + nh);
      }, 60);
    });
    const ctx = c.getContext('2d');
    try { topmost(mini, true); } catch (e) { Cu.reportError(e); }
    let alive = true;
    mini.addEventListener('unload', () => { alive = false; });
    const frame = async () => {
      if (!alive || mini.closed) return;
      const wg = browser.browsingContext?.currentWindowGlobal;
      if (!wg) { mini.close(); return; }
      const dpr = win.devicePixelRatio, zoom = browser.fullZoom || 1;
      try {
        // instantané de la partie visible de la page, puis on ne garde que la zone choisie
        const bmp = await wg.drawSnapshot(null, zoom * dpr, '#ffffff');
        const w = Math.round(r.w * dpr), h = Math.round(r.h * dpr);
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        ctx.drawImage(bmp, r.x * dpr, r.y * dpr, w, h, 0, 0, w, h);
        bmp.close();
      } catch {}
      mini.setTimeout(frame, 50); // environ 20 images par seconde
    };
    frame();
  };
  mini.addEventListener('load', setup, { once: true });
}
// Raccourcis de l'ancien Kaon. Ceux de Firefox déjà identiques (Ctrl+T, W, L, F, H, J, D, P, R, Tab, zoom, Ctrl+1…9,
// F11, Ctrl+M, Ctrl+Maj+B/O/T/Suppr) sont gardés ; les touches Firefox en conflit sont remplacées par celles de Kaon.
const SHORTCUTS = [
  { key: 'S', mods: 'accel,shift', run: (w) => ACTIONS['kaon-split'](w) },         // écran partagé (Firefox : capture d'écran)
  { key: 'K', mods: 'accel,shift', run: (w) => ACTIONS['kaon-compact'](w) },       // mode compact (Firefox : console web)
  { key: 'P', mods: 'accel,shift', run: (w) => ACTIONS['kaon-ontop'](w) },         // toujours au premier plan (Firefox : fenêtre privée)
  { key: 'N', mods: 'accel,shift', run: (w) => w.OpenBrowserWindow({ private: true }) }, // fenêtre privée (Firefox : rouvrir une fenêtre)
  { key: ',', mods: 'accel', run: (w) => w.openPreferences() },                    // paramètres
  { key: 'P', mods: 'alt', run: (w) => w.document.getElementById('View:PictureInPicture')?.doCommand() }, // incrustation vidéo
  { keycode: 'VK_F9', mods: '', run: (w) => w.document.getElementById('View:ReaderView')?.doCommand() },  // mode lecture
];
const normMods = (m) => (m || '').split(/[\s,]+/).filter(Boolean).map((x) => (x === 'control' ? 'accel' : x)).sort().join(',');

function addShortcuts(win) {
  const d = win.document, w = Cu.waiveXrays(win);
  const keyset = d.createXULElement('keyset');
  keyset.id = 'kaon-keyset';
  for (const s of SHORTCUTS) {
    for (const old of d.querySelectorAll('key')) {
      const same = s.key ? (old.getAttribute('key') || '').toUpperCase() === s.key.toUpperCase() : old.getAttribute('keycode') === s.keycode;
      if (same && normMods(old.getAttribute('modifiers')) === normMods(s.mods)) old.remove();
    }
    const el = d.createXULElement('key');
    if (s.key) el.setAttribute('key', s.key); else el.setAttribute('keycode', s.keycode);
    if (s.mods) el.setAttribute('modifiers', s.mods);
    el.setAttribute('reserved', 'true'); // prioritaire même quand une page a le focus
    el.addEventListener('command', () => { try { s.run(w); } catch (err) { Cu.reportError(err); } });
    keyset.append(el);
  }
  const main = d.getElementById('mainKeyset');
  if (main) main.after(keyset); else d.documentElement.append(keyset);
}
function paint(win) {
  const d = win.document, root = d.documentElement;
  const state = { 'kaon-vtabs': Services.prefs.getBoolPref('sidebar.verticalTabs', false), 'kaon-ontop': root.hasAttribute('kaon-ontop'), 'kaon-compact': root.hasAttribute('kaon-compact') };
  for (const [id, on] of Object.entries(state)) d.getElementById(id)?.toggleAttribute('checked', on);
}

function setupWindow(win, css) {
  win = Cu.waiveXrays(win); // accès à gBrowser, BrowserAddonUI, delayedStartupPromise…
  if (win.document.documentElement.getAttribute('windowtype') !== 'navigator:browser' || win.__kaon) return;
  win.__kaon = true;
  win.windowUtils.loadSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
  // les raccourcis de Firefox ne sont tous en place qu'après le démarrage complet de la fenêtre
  (win.delayedStartupPromise || Promise.resolve()).then(() => addShortcuts(win)).catch((err) => Cu.reportError(err));
  paint(win);
}

function placeOnce() {
  const v = Services.prefs.getIntPref('kaon.ui.layout', 0);
  if (v >= 1 && v < 4) {
    // disposition 4 : uBlock va dans le panneau Extensions (épinglable depuis le panneau), comme dans l'ancien Kaon
    if (CustomizableUI.getPlacementOfWidget('ublock0_raymondhill_net-browser-action')?.area === CustomizableUI.AREA_NAVBAR) CustomizableUI.addWidgetToArea('ublock0_raymondhill_net-browser-action', CustomizableUI.AREA_ADDONS);
    // disposition 3 : « Détacher une zone » prend la place de l'outil de capture d'écran (toujours dans le menu)
    const p = CustomizableUI.getPlacementOfWidget('screenshot-button');
    if (p) { CustomizableUI.removeWidgetFromArea('screenshot-button'); CustomizableUI.moveWidgetWithinArea('kaon-zone', p.position); }
    Services.prefs.setIntPref('kaon.ui.layout', 4);
  }
  // Disposition de l'ancien Kaon, posée une seule fois : l'utilisateur peut ensuite tout réorganiser (clic droit → Personnaliser)
  if (Services.prefs.getIntPref('kaon.ui.layout', 0) >= 4) return;
  for (const id of ['fxa-toolbar-menu-button', 'firefox-view-button', 'sidebar-button', 'home-button', 'save-to-pocket-button']) {
    if (CustomizableUI.getPlacementOfWidget(id)) CustomizableUI.removeWidgetFromArea(id);
  }
  let pos = CustomizableUI.getPlacementOfWidget('urlbar-container')?.position ?? 3;
  pos = (CustomizableUI.getPlacementOfWidget('unified-extensions-button')?.position ?? pos) + 1; // après le bouton Extensions
  for (const id of [...WIDGETS, 'downloads-button', 'history-panelmenu', QS]) CustomizableUI.addWidgetToArea(id, CustomizableUI.AREA_NAVBAR, pos++);
  Services.prefs.setIntPref('kaon.ui.layout', 2);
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
    // une fois la fenêtre prête : le bouton de capture d'écran de Firefox n'existe qu'à ce moment-là
    const placeLater = (w) => w.setTimeout(placeOnce, 1500);
    brandFirst(this.extension.rootURI.resolve('l10n/{locale}/'));
    // feuille de style des pages internes (paramètres, extensions), active dans tout le navigateur
    const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
    const pages = Services.io.newURI(this.extension.rootURI.resolve('pages.css'));
    if (!sss.sheetRegistered(pages, sss.USER_SHEET)) sss.loadAndRegisterSheet(pages, sss.USER_SHEET); // feuille « utilisateur » : seule à accepter @-moz-document
    const onWin = (win) => { setupWindow(win, css); placeLater(win); };
    for (const win of Services.wm.getEnumerator('navigator:browser')) onWin(win);
    Services.obs.addObserver((win) => onWin(win), 'browser-delayed-startup-finished');
    Services.prefs.addObserver('sidebar.verticalTabs', () => { for (const w of Services.wm.getEnumerator('navigator:browser')) paint(w); });
  }

  getAPI() {
    return {
      kaon: {
        // Icônes déclarées par la page d'accueil d'un site (<link rel="icon">), sans cookies ; la plus grande d'abord
        async siteIcons(host) {
          if (!/^[a-z0-9.-]+$/i.test(host)) return [];
          try {
            const html = await (await fetch(`https://${host}/`, { credentials: 'omit' })).text();
            const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((x) => x[0]).filter((l) => /rel=["']?[^"'>]*icon/i.test(l));
            const attr = (l, a) => (l.match(new RegExp(`${a}=["']?([^"'\\s>]+)`, 'i')) || [])[1] || '';
            const size = (l) => parseInt(attr(l, 'sizes')) || 0;
            links.sort((a, b) => (/apple-touch/i.test(b) - /apple-touch/i.test(a)) || size(b) - size(a));
            return [...links.map((l) => attr(l, 'href')).filter(Boolean).map((h) => new URL(h.replace(/&amp;/g, '&'), `https://${host}/`).href), `https://${host}/apple-touch-icon.png`];
          } catch (err) { Cu.reportError(err); return [`https://${host}/apple-touch-icon.png`]; }
        },        async getPrefs(names) {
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
          await SearchService.init();
          const def = await SearchService.getDefault();
          return { current: def.name, list: (await SearchService.getVisibleEngines()).map((e) => e.name) };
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
