/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
Cu.importGlobalProperties(['fetch', 'URL', 'crypto', 'btoa']); // pour lire la page d'accueil d'un site (icônes)
// Partie privilégiée de Kaon : thème et boutons dans chaque fenêtre, réglages rapides.
const { CustomizableUI } = ChromeUtils.importESModule('moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs');
const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
const { ExtensionUtils } = ChromeUtils.importESModule('resource://gre/modules/ExtensionUtils.sys.mjs');
const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');
// Firefox 153 : le service de recherche n'est plus dans Services.search
const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs');

// Seules ces préférences peuvent être lues ou changées par le panneau de réglages rapides
const PREFS = new Set([
  'privacy.fingerprintingProtection', 'dom.security.https_only_mode', 'privacy.query_stripping.enabled',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'dom.disable_open_during_load',
  'network.trr.mode', 'network.trr.uri', 'network.cookie.cookieBehavior', 'browser.contentblocking.category',
  'sidebar.verticalTabs', 'sidebar.position_start', 'kaon.ui.toolbarBottom', 'browser.toolbars.bookmarks.visibility', 'browser.search.suggest.enabled',
  'signon.rememberSignons', 'privacy.globalprivacycontrol.enabled', 'cookiebanners.service.mode',
  'media.videocontrols.picture-in-picture.enabled', 'browser.tabs.unloadOnLowMemory', 'privacy.sanitize.sanitizeOnShutdown', 'browser.startup.page', 'kaon.accent', 'kaon.version', 'kaon.theme', 'kaon.theme.tb', 'kaon.theme.nt', 'kaon.theme.radius', 'browser.uidensity', 'layers.acceleration.disabled', 'gfx.webrender.dcomp-video-hw-overlay-win', 'kaon.sleep.enabled', 'kaon.sleep.minutes', 'kaon.tor.utc', 'kaon.tor.lang', 'kaon.tor.letterbox',
  'browser.download.useDownloadDir', 'media.videocontrols.picture-in-picture.video-toggle.enabled', 'kaon.tor.safest', 'kaon.tor.nowebrtc',
  'kaon.shortcuts', 'kaon.archive.hours', 'kaon.forceDark',
]);
const ADDONS = new Set(['uBlock0@raymondhill.net']);
const WIDGETS = ['kaon-split', 'kaon-vtabs', 'kaon-ontop', 'kaon-compact', 'kaon-zone', 'kaon-shield'];
const QS = 'kaon-core_kaon_local-browser-action'; // bouton du panneau de réglages rapides
// icônes que l'on peut afficher ou retirer depuis les réglages rapides
const TOOLBAR_CHOICES = [
  ['kaon-shield', 'Bouclier'], ['unified-extensions-button', 'Extensions'], ['kaon-split', 'Écran partagé'], ['kaon-vtabs', 'Onglets verticaux'],
  ['kaon-ontop', 'Toujours au premier plan'], ['kaon-compact', 'Mode compact'], ['kaon-zone', 'Détacher une zone'],
  ['downloads-button', 'Téléchargements'], ['history-panelmenu', 'Historique'], ['bookmarks-menu-button', 'Favoris'], ['print-button', 'Imprimer'],
];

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

// Coins de la fenêtre : Net = carrés, Doux = petit arrondi de Windows ; Rond et Bulle = vrais grands coins arrondis,
// découpés par Kaon (Windows seul ne dépasse pas 8 px). Fenêtre agrandie ou plein écran : coins normaux.
let winApi = null;
function windowApi() {
  if (winApi) return winApi;
  const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
  const user32 = ctypes.open('user32.dll'), gdi32 = ctypes.open('gdi32.dll'), dwm = ctypes.open('dwmapi.dll');
  const RECT = new ctypes.StructType('RECT', [{ left: ctypes.int32_t }, { top: ctypes.int32_t }, { right: ctypes.int32_t }, { bottom: ctypes.int32_t }]);
  const H = ctypes.uintptr_t;
  const dwmSet = dwm.declare('DwmSetWindowAttribute', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.uint32_t, ctypes.voidptr_t, ctypes.uint32_t);
  const getRect = user32.declare('GetWindowRect', ctypes.winapi_abi, ctypes.int32_t, H, RECT.ptr);
  const getClient = user32.declare('GetClientRect', ctypes.winapi_abi, ctypes.int32_t, H, RECT.ptr);
  const POINT = new ctypes.StructType('POINT', [{ x: ctypes.int32_t }, { y: ctypes.int32_t }]);
  const toScreen = user32.declare('ClientToScreen', ctypes.winapi_abi, ctypes.int32_t, H, POINT.ptr);
  const setProp = user32.declare('SetPropW', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.char16_t.ptr, ctypes.uintptr_t);
  const getProp = user32.declare('GetPropW', ctypes.winapi_abi, ctypes.uintptr_t, H, ctypes.char16_t.ptr);
  const setPos = user32.declare('SetWindowPos', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.intptr_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.uint32_t);
  const setRgn = user32.declare('SetWindowRgn', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.voidptr_t, ctypes.int32_t);
  const roundRgn = gdi32.declare('CreateRoundRectRgn', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t);
  const set = (hwnd, attr, value) => { const v = ctypes.uint32_t(value); dwmSet(ctypes.UInt64(hwnd), attr, v.address(), 4); };
  const releaseCapture = user32.declare('ReleaseCapture', ctypes.winapi_abi, ctypes.int32_t);
  const post = user32.declare('PostMessageW', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.uint32_t, ctypes.uintptr_t, ctypes.intptr_t);
  winApi = {
    resize: (hwnd, ht, x, y) => { releaseCapture(); post(ctypes.UInt64(hwnd), 0xA1, ht, (x & 0xFFFF) | ((y & 0xFFFF) << 16)); }, // WM_NCLBUTTONDOWN : Windows lance le redimensionnement
    corner: (hwnd, pref) => set(hwnd, 33, pref), // DWMWA_WINDOW_CORNER_PREFERENCE
    border: (hwnd, colorref) => set(hwnd, 34, colorref), // DWMWA_BORDER_COLOR ; 0xFFFFFFFE = aucun contour
    // dessin de Windows autour de la fenêtre (ombre, liseré) : coupé quand Kaon découpe la forme, sinon il suit l'ancien rectangle
    // recalcul du cadre de la fenêtre (même taille, même place) : le moteur (nsWindow.cpp, marque KaonFrameless) retire alors sa bordure invisible
    // marque propre à chaque fenêtre, lue par le moteur (nsWindow.cpp) : vrai = fenêtre sans bordure invisible
    frameless: (hwnd, on) => { const h = ctypes.UInt64(hwnd); if (!!Number(getProp(h, 'KaonFrameless')) === on) return false; setProp(h, 'KaonFrameless', on ? 1 : 0); return true; },
    reframe: (hwnd) => { const h = ctypes.UInt64(hwnd), r = new RECT(); getRect(h, r.address()); setPos(h, 0, 0, 0, r.right - r.left, r.bottom - r.top, 0x0036); }, // FRAMECHANGED|NOMOVE|NOZORDER|NOACTIVATE
    frame: (hwnd, off) => set(hwnd, 2, off ? 1 : 0), // DWMWA_NCRENDERING_POLICY : 1 = désactivé, 0 = selon la fenêtre
    shape: (hwnd, d) => { // forme arrondie (diamètre en pixels réels) ; 0 = forme normale
      const h = ctypes.UInt64(hwnd);
      if (!d) return setRgn(h, null, 1);
      // zone affichée par Kaon seulement : sans les bordures de redimensionnement (sinon elles apparaissent en blanc)
      const r = new RECT(), c = new RECT(), p = new POINT(); getRect(h, r.address()); getClient(h, c.address()); toScreen(h, p.address());
      const x = p.x - r.left, y = Math.max(0, p.y - r.top);
      setRgn(h, roundRgn(x, y, x + c.right + 1, y + c.bottom + 1, d, d), 1); // la région appartient ensuite à Windows
    },
  };
  return winApi;
}
// La découpe exclut les bordures invisibles de Windows, où se trouvent les zones de redimensionnement :
// on les remplace par de fines zones transparentes dans la fenêtre, qui rendent la main à Windows au clic.
// [nom, code HT de Windows, curseur, style de position]
const EDGES = [
  ['l', 10, 'ew-resize', 'left:0;top:20px;bottom:20px;width:5px'], ['r', 11, 'ew-resize', 'right:0;top:20px;bottom:20px;width:5px'],
  ['b', 15, 'ns-resize', 'bottom:0;left:20px;right:20px;height:5px'],
  // coins du bas : plus grands, car l'extrême coin est hors de la forme arrondie (le haut reste géré par Windows)
  ['bl', 16, 'nesw-resize', 'left:0;bottom:0;width:20px;height:20px'], ['br', 17, 'nwse-resize', 'right:0;bottom:0;width:20px;height:20px'],
];
function resizeEdges(win, api, hwnd, on) {
  const d = win.document;
  for (const [id, ht, cursor, pos] of EDGES) {
    const old = d.getElementById('kaon-edge-' + id);
    if (!on) { old?.remove(); continue; }
    if (old) continue;
    const e = d.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    e.id = 'kaon-edge-' + id;
    e.style.cssText = `position:fixed;${pos};z-index:2147483647;cursor:${cursor};-moz-window-dragging:no-drag`;
    e.addEventListener('mousedown', (ev) => { if (ev.button !== 0) return; ev.preventDefault(); api.resize(hwnd, ht, Math.round(ev.screenX * win.devicePixelRatio), Math.round(ev.screenY * win.devicePixelRatio)); });
    d.documentElement.append(e);
  }
}
function windowCorners(win, radius, line) {
  // reprises d'abord : au lancement la fenêtre n'est pas encore prête et le premier essai peut échouer
  if (!win.__kaonShape) {
    win.__kaonShape = true;
    let t = 0;
    const edge = (k) => (PrivateBrowsingUtils.isWindowPrivate(win) ? '#3a2a52' : k.line); // même teinte qu'applyAccent
    const again = (delay = 60) => { win.clearTimeout(t); t = win.setTimeout(() => { const k = themeTokens(); windowCorners(win, k.radius, edge(k)); }, delay); };
    for (const ev of ['sizemodechange', 'activate']) win.addEventListener(ev, () => again());
    // pendant un redimensionnement la découpe doit suivre tout de suite (sinon l'ancienne taille rogne la fenêtre)
    win.addEventListener('resize', () => { const k = themeTokens(); windowCorners(win, k.radius, edge(k)); again(120); });
    for (const ms of [300, 1000, 2500, 5000]) win.setTimeout(() => again(0), ms);
  }
  if (win.windowState === win.STATE_MINIMIZED) return;
  try {
    const api = windowApi(), hwnd = win.docShell.treeOwner.QueryInterface(Ci.nsIBaseWindow).nativeHandle;
    if (!hwnd || hwnd === '0') return;
    const big = radius >= 12 && win.windowState === win.STATE_NORMAL;
    api.corner(hwnd, radius <= 3 ? 1 : radius <= 8 ? 3 : 2);
    const [r, g, b] = /^#[0-9a-f]{6}$/i.test(line || '') ? [1, 3, 5].map((i) => parseInt(line.slice(i, i + 2), 16)) : [0, 0, 0];
    api.border(hwnd, big ? 0xFFFFFFFE : r | (g << 8) | (b << 16)); // découpe : pas de contour (il ne suivrait pas la forme)
    api.frame(hwnd, false); // essayé : couper ce dessin ne retire pas l'ombre de Windows
    // fenêtre découpée : sans bordure invisible (sinon une bande apparaît entre la forme et l'ombre de Windows)
    if (api.frameless(hwnd, big)) api.reframe(hwnd);
    api.shape(hwnd, big ? Math.round((radius >= 18 ? 28 : 18) * 2 * win.devicePixelRatio) : 0); // Rond : 18 px, Bulle : 28 px
    resizeEdges(win, api, hwnd, big);
  } catch (e) { Cu.reportError(e); } // Windows 10 ou autre : réglage sans effet
}

const ACTIONS = {
  'kaon-split': (win) => (win.gBrowser.selectedTab.splitview ? win.BrowserCommands.separateTabSplitView() : win.BrowserCommands.addTabSplitView()),
  'kaon-vtabs': () => Services.prefs.setBoolPref('sidebar.verticalTabs', !Services.prefs.getBoolPref('sidebar.verticalTabs', false)),
  'kaon-ontop': (win) => { const on = !win.document.documentElement.hasAttribute('kaon-ontop'); win.document.documentElement.toggleAttribute('kaon-ontop', on); topmost(win, on); paint(win); },
  'kaon-compact': (win) => toggleCompact(win),
  'kaon-zone': (win) => selectZone(win),
  'kaon-shield': (win) => openShield(win),
  'kaon-tor': (win) => setTor(win, !win.__kaonTor),
};
const LABELS = {
  'kaon-split': 'Écran partagé', 'kaon-vtabs': 'Onglets verticaux', 'kaon-ontop': 'Toujours au premier plan', 'kaon-compact': 'Mode compact', 'kaon-zone': 'Détacher une zone', 'kaon-shield': 'Bouclier', 'kaon-tor': 'Tor',
};
const TIPS = {
  'kaon-split': 'Écran partagé : afficher deux onglets côte à côte (Ctrl+Maj+S)', 'kaon-vtabs': 'Onglets verticaux / horizontaux',
  'kaon-ontop': 'Garder cette fenêtre au premier plan (Ctrl+Maj+P)', 'kaon-compact': 'Mode compact : seule une fine bande reste en haut (Ctrl+Maj+K)',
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
    d.getElementById('x')?.addEventListener('click', () => mini.close()); // le clic en ligne est bloqué par la règle de sécurité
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
      if (mini.document.hidden || mini.windowState === mini.STATE_MINIMIZED) { mini.setTimeout(frame, 500); return; } // invisible : pas de capture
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
  { id: 'split', label: 'Écran partagé', key: 'S', mods: 'accel,shift', run: (w) => ACTIONS['kaon-split'](w) },         // (Firefox : capture d'écran)
  { id: 'compact', label: 'Mode compact', key: 'K', mods: 'accel,shift', run: (w) => ACTIONS['kaon-compact'](w) },       // (Firefox : console web)
  { id: 'ontop', label: 'Toujours au premier plan', key: 'P', mods: 'accel,shift', soft: true, run: (w) => ACTIONS['kaon-ontop'](w) }, // (Firefox : fenêtre privée)
  { id: 'private', label: 'Nouvelle fenêtre privée', key: 'N', mods: 'accel,shift', run: (w) => w.OpenBrowserWindow({ private: true }) }, // (Firefox : rouvrir une fenêtre)
  { id: 'settings', label: 'Paramètres', key: ',', mods: 'accel', run: (w) => w.openPreferences() },
  { id: 'palette', label: 'Palette de commandes', key: 'K', mods: 'accel', soft: true, run: (w) => openPalette(w) },     // (Firefox : recherche web)
  { id: 'tabsearch', label: 'Rechercher un onglet', key: 'A', mods: 'accel,shift', run: (w) => openPalette(w, 'tabs') }, // (Firefox : extensions)
  { id: 'pip', label: 'Incrustation vidéo', key: 'P', mods: 'alt', run: (w) => w.document.getElementById('View:PictureInPicture')?.doCommand() },
  { id: 'reader', label: 'Mode lecture', keycode: 'VK_F9', mods: '', run: (w) => w.document.getElementById('View:ReaderView')?.doCommand() },
];
const normMods = (m) => (m || '').split(/[\s,]+/).filter(Boolean).map((x) => (x === 'control' ? 'accel' : x)).sort().join(',');
let kaonLogicLib = null;
const logic = () => { if (!kaonLogicLib) { kaonLogicLib = {}; Services.scriptloader.loadSubScript('resource://builtin-addons/kaon-core/logic.js', kaonLogicLib); } return kaonLogicLib.KaonLogic; };
// raccourcis choisis dans les réglages (kaon.shortcuts : { id: "accel,shift+S" }), sinon ceux de SHORTCUTS
function userShortcuts() { try { const o = JSON.parse(Services.prefs.getStringPref('kaon.shortcuts', '{}')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
function effectiveShortcuts() {
  const u = userShortcuts();
  return SHORTCUTS.map((s) => { const p = u[s.id] && logic().parseCombo(u[s.id]); return p ? { ...s, key: p.key, keycode: p.keycode, mods: p.mods } : s; });
}

// (re)construit les raccourcis de la fenêtre : appelé au démarrage et à chaque changement de kaon.shortcuts
function addShortcuts(win) {
  const d = win.document, w = Cu.waiveXrays(win);
  d.getElementById('kaon-keyset')?.remove();
  for (const old of d.querySelectorAll('key[kaon-off]')) { old.removeAttribute('disabled'); old.removeAttribute('kaon-off'); } // touches Firefox rendues
  const keyset = d.createXULElement('keyset');
  keyset.id = 'kaon-keyset';
  const oldKeys = [...d.querySelectorAll('key')]; // raccourcis de Firefox
  for (const s of effectiveShortcuts()) {
    for (const old of oldKeys) {
      const same = s.key ? (old.getAttribute('key') || '').toUpperCase() === s.key.toUpperCase() : old.getAttribute('keycode') === s.keycode;
      // désactivée, pas supprimée : Firefox relit certaines touches (mode lecture…) et planterait sans elles
      if (same && normMods(old.getAttribute('modifiers')) === normMods(s.mods) && old.getAttribute('disabled') !== 'true') { old.setAttribute('disabled', 'true'); old.setAttribute('kaon-off', 'true'); }
    }
    const el = d.createXULElement('key');
    if (s.key) el.setAttribute('key', s.key); else el.setAttribute('keycode', s.keycode);
    if (s.mods) el.setAttribute('modifiers', s.mods);
    // prioritaire sur la page, sauf les touches que les applications web utilisent (Ctrl+K : Slack, GitHub, Discord ; Ctrl+Maj+P : VS Code)
    if (!s.soft) el.setAttribute('reserved', 'true');
    el.addEventListener('command', () => { try { s.run(w); } catch (err) { Cu.reportError(err); } });
    keyset.append(el);
  }
  const main = d.getElementById('mainKeyset');
  if (main) main.after(keyset); else d.documentElement.append(keyset);
}
// pendant la saisie d'une combinaison dans les réglages : raccourcis de Kaon coupés, sinon la touche tapée lancerait l'action
// remis au bout de 15 s quoi qu'il arrive (panneau fermé pendant la saisie)
let pauseTimer = 0;
function pauseShortcuts(on) {
  clearTimeout(pauseTimer);
  if (on) pauseTimer = setTimeout(() => pauseShortcuts(false), 15000);
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    if (on) w.document.getElementById('kaon-keyset')?.remove(); else addShortcuts(w);
  }
}
// ---------- Tor pour les fenêtres privées ----------
// Paquet officiel « Tor Expert Bundle » téléchargé depuis dist.torproject.org à la première utilisation, empreinte SHA-256
// comparée à la liste publiée par le Tor Project avant toute utilisation. Lancé quand une fenêtre privée active Tor,
// arrêté quand plus aucune ne l'utilise. Ports aléatoires, accessibles uniquement en local.
// Le trafic des fenêtres privées en mode Tor passe par Tor (résolution DNS comprise) ; si Tor n'est pas prêt, il est bloqué.
const { setTimeout, clearTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
// chargés au premier usage seulement (Tor, téléchargeur, mises à jour) : rien au démarrage
ChromeUtils.defineESModuleGetters(globalThis, {
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
  FileUtils: 'resource://gre/modules/FileUtils.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
});
const TOR_DIST = 'https://dist.torproject.org/torbrowser/';
const torDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-tor');
const torExe = () => PathUtils.join(torDir(), 'tor', 'tor.exe');
const tor = { proc: null, killing: null, socks: 0, control: 0, ready: null, state: 'off', pct: 0, message: '' };

function torStatus(s) {
  Object.assign(tor, s);
  for (const w of Services.wm.getEnumerator('navigator:browser')) paintTor(Cu.waiveXrays(w));
}
function freePort() {
  const s = Cc['@mozilla.org/network/server-socket;1'].createInstance(Ci.nsIServerSocket);
  s.init(-1, true, -1); // port libre choisi par le système, boucle locale uniquement
  const p = s.port; s.close(); return p;
}
const getText = async (u) => { const r = await fetch(u, { credentials: 'omit' }); if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`); return r.text(); };
// tar de Windows (System32), fourni avec Windows 10 et 11 ; code de sortie seul (sa sortie brute n'est jamais affichée)
async function untar(args) {
  const tar = PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'tar.exe');
  const p = await Subprocess.call({ command: tar, arguments: args, stderr: 'stdout' });
  for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
  return (await p.wait()).exitCode;
}
// Dernier paquet Tor pour Windows publié : { file, version }
async function torLatest() {
  const versions = [...(await getText(TOR_DIST)).matchAll(/href="(\d+\.\d+(?:\.\d+)?)\/"/g)].map((m) => m[1])
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions.slice(0, 6)) {
    const m = /tor-expert-bundle-windows-x86_64-[\d.]+\.tar\.gz/.exec(await getText(TOR_DIST + v + '/'));
    if (m) return { file: m[0], version: v };
  }
  throw new Error('Paquet Tor pour Windows introuvable.');
}
// Télécharge, vérifie (empreinte officielle) et extrait Tor dans dest
async function torFetch(dest, { file, version }) {
  const buf = await fetchVerified(`${TOR_DIST}${version}/${file}`, `${TOR_DIST}${version}/sha256sums-signed-build.txt`, file);
  await IOUtils.makeDirectory(dest, { ignoreExisting: true });
  const archive = PathUtils.join(PathUtils.profileDir, `kaon-${file}`); // pas dans %TEMP% : un autre programme pourrait l'échanger entre vérification et extraction
  await IOUtils.write(archive, buf);
  const code = await untar(['-xzf', archive, '-C', dest]);
  await IOUtils.remove(archive, { ignoreAbsent: true });
  if (code !== 0 || !(await IOUtils.exists(PathUtils.join(dest, 'tor', 'tor.exe')))) throw new Error('Extraction de Tor impossible.');
}
async function torInstall() {
  if (await IOUtils.exists(torExe())) return;
  torStatus({ state: 'installing', pct: 0, message: 'Téléchargement de Tor…' });
  const latest = await torLatest();
  await torFetch(torDir(), latest);
  Services.prefs.setStringPref('kaon.tor.version', latest.version);
}
// Mise à jour de Tor : préparée à côté (kaon-tor-new), appliquée au prochain démarrage de Tor (jamais pendant son usage)
const torNewDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-tor-new');
async function torUpdateFetch() {
  if (!(await IOUtils.exists(torExe()))) return; // pas encore installé : rien à mettre à jour
  const latest = await torLatest();
  if (latest.version === Services.prefs.getStringPref('kaon.tor.version', '')) return;
  await IOUtils.remove(torNewDir(), { recursive: true, ignoreAbsent: true });
  await torFetch(torNewDir(), latest);
  Services.prefs.setStringPref('kaon.tor.staged', latest.version);
}
async function torApplyUpdate() {
  const v = Services.prefs.getStringPref('kaon.tor.staged', '');
  if (!v || !(await IOUtils.exists(PathUtils.join(torNewDir(), 'tor', 'tor.exe')))) return;
  // programmes et fichiers geoip remplacés ; état (state) et torrc gardés
  for (const f of await IOUtils.getChildren(torNewDir())) {
    const to = PathUtils.join(torDir(), PathUtils.filename(f));
    await IOUtils.remove(to, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(f, to);
  }
  await IOUtils.remove(torNewDir(), { recursive: true, ignoreAbsent: true });
  Services.prefs.setStringPref('kaon.tor.version', v); Services.prefs.clearUserPref('kaon.tor.staged');
}

function torStart() {
  if (tor.ready) return tor.ready;
  const mine = tor.ready = (async () => {
    await tor.killing; // ancien tor.exe arrêté d'abord : il verrouille encore son DataDirectory
    if (tor.ready !== mine) throw new Error('Tor arrêté.');
    await torApplyUpdate().catch((e) => Cu.reportError(e));
    await torInstall();
    if (tor.ready !== mine) throw new Error('Tor arrêté.'); // torStop pendant l'installation
    tor.socks = freePort(); tor.control = freePort();
    const data = PathUtils.join(torDir(), 'data');
    const geo = (f) => PathUtils.join(data, f);
    // configuration écrite dans un fichier : une option avec espace (« IsolateSOCKSAuth ») serait coupée en ligne de commande
    const torrc = PathUtils.join(torDir(), 'torrc');
    const q = (p) => JSON.stringify(p); // chemins entre guillemets (espaces possibles dans le nom d'utilisateur)
    const conf = [`SocksPort 127.0.0.1:${tor.socks} IsolateSOCKSAuth`, `ControlPort 127.0.0.1:${tor.control}`, 'CookieAuthentication 1',
      `DataDirectory ${q(PathUtils.join(torDir(), 'state'))}`, 'ClientOnly 1', 'AvoidDiskWrites 1', 'Log notice stdout',
      `__OwningControllerProcess ${Services.appinfo.processID}`, // Tor s'arrête seul si Kaon disparaît (plantage compris)
      ...((await IOUtils.exists(geo('geoip'))) ? [`GeoIPFile ${q(geo('geoip'))}`, `GeoIPv6File ${q(geo('geoip6'))}`] : [])];
    await IOUtils.writeUTF8(torrc, conf.join('\n') + '\n');
    const args = ['-f', torrc];
    torStatus({ state: 'starting', pct: 0, message: 'Connexion à Tor…' });
    const proc = await Subprocess.call({ command: torExe(), arguments: args, stderr: 'stdout' });
    if (tor.ready !== mine) { killTree(proc).catch(() => {}); throw new Error('Tor arrêté.'); } // torStop pendant le lancement
    tor.proc = proc;
    return new Promise((resolve, reject) => {
      let last = '', buf = '';
      const timer = setTimeout(() => { if (tor.proc === proc) tor.proc = null; killTree(proc).catch(() => {}); reject(new Error('Connexion à Tor trop longue (90 s).')); }, 90000);
      (async () => {
        for (;;) {
          const chunk = await proc.stdout.readString().catch(() => '');
          if (!chunk) break;
          buf += chunk;
          const lines = buf.split(/\r?\n/); buf = lines.pop();
          for (const line of lines) {
            const m = /Bootstrapped (\d+)%/.exec(line);
            if (m) { torStatus({ state: +m[1] >= 100 ? 'ready' : 'starting', pct: +m[1] }); if (+m[1] >= 100) { clearTimeout(timer); resolve(tor.socks); } }
            if (/\[(warn|err)\]/.test(line)) last = line.replace(/^.*\[(warn|err)\]\s*/, '');
          }
        }
        const { exitCode } = await proc.wait();
        clearTimeout(timer);
        if (tor.proc !== proc) return reject(new Error('Tor redémarré.')); // ancien processus : l'état appartient au nouveau
        tor.proc = null; tor.ready = null;
        torStatus({ state: 'off', pct: 0, message: exitCode ? `Tor s'est arrêté (${last || 'code ' + exitCode}).` : '' });
        reject(new Error(last || 'Tor s\'est arrêté.'));
      })();
    });
  })().catch((err) => { if (tor.ready === mine) { torStatus({ state: 'error', pct: 0, message: err.message }); tor.ready = null; } throw err; });
  return mine;
}
function torStop() { const p = tor.proc; if (p) tor.killing = killTree(p).catch(() => {}); tor.proc = null; tor.ready = null; torStatus({ state: 'off', pct: 0, message: '' }); }

// « Nouvelle identité » : nouveaux circuits (SIGNAL NEWNYM, authentifié par le cookie de contrôle) et données privées effacées
async function torNewIdentity() {
  if (!tor.proc) throw new Error('Tor n\'est pas lancé.');
  const cookie = [...(await IOUtils.read(PathUtils.join(torDir(), 'state', 'control_auth_cookie')))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const t = Cc['@mozilla.org/network/socket-transport-service;1'].getService(Ci.nsISocketTransportService).createTransport([], '127.0.0.1', tor.control, null, null);
  const out = t.openOutputStream(Ci.nsITransport.OPEN_BLOCKING, 0, 0);
  const cmd = `AUTHENTICATE ${cookie}\r\nSIGNAL NEWNYM\r\nQUIT\r\n`;
  out.write(cmd, cmd.length); out.close();
  clearPrivateData();
}
// Efface cookies, cache et stockage de la navigation privée (toutes les fenêtres privées)
function clearPrivateData() { Services.obs.notifyObservers(null, 'last-pb-context-exited'); }

const torWindows = () => [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => w.__kaonTor && !w.closed);
async function setTor(win, on) {
  if (!win || !PrivateBrowsingUtils.isWindowPrivate(win)) return;
  // un seul espace de cookies pour toutes les fenêtres privées : Tor pour toutes ou pour aucune
  const privs = [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => !w.closed && PrivateBrowsingUtils.isWindowPrivate(w));
  for (const w of privs) w.__kaonTor = on;
  // WebRTC : tant qu'une fenêtre Tor est ouverte, uniquement par le proxy (sinon il contournerait Tor)
  torGlobals(torWindows().length > 0);
  clearPrivateData(); // pas de cookies partagés entre l'avant et l'après
  if (on) { if (!tor.ready) torStatus({ state: 'starting', pct: 0, message: '' }); torStart().catch((e) => Cu.reportError(e)); } // pas de « Tor indisponible » le temps du lancement
  else if (!torWindows().length) torStop();
  for (const w of privs) {
    try { torFP(w); paintTor(w); } catch (e) { Cu.reportError(e); }
    for (const b of w.gBrowser?.browsers || []) if (!b.currentURI.spec.startsWith('about:')) b.reload(); // fenêtre encore en ouverture : rien à recharger
  }
}

// Aiguillage réseau : requêtes des fenêtres privées en mode Tor → SOCKS de Tor, isolées par site (comme le Tor Browser)
const pps = Cc['@mozilla.org/network/protocol-proxy-service;1'].getService(Ci.nsIProtocolProxyService);
const torFilter = {
  QueryInterface: ChromeUtils.generateQI(['nsIProtocolProxyChannelFilter']),
  applyFilter(channel, proxy, cb) {
    let result = proxy;
    try {
      const li = channel.loadInfo;
      if (li?.originAttributes?.privateBrowsingId > 0 && torWindows().length) {
        const bc = li.browsingContext?.top;
        const win = bc?.embedderElement?.ownerDocument?.defaultView; // ownerGlobal n'est pas visible à travers le filtre
        // fenêtre identifiée : Tor si elle est en mode Tor ; requête sans fenêtre (service worker…) : Tor par prudence
        if (!win || Cu.waiveXrays(win).__kaonTor !== false) { // fenêtre pas encore marquée (ouverte depuis Tor) : Tor
          // navigation de premier niveau : le site visé, pas la page quittée (documentURI)
          const u = channel.URI;
          let site = 'kaon';
          try { site = u.asciiHost || site; } catch {}
          try { site = Services.eTLD.getBaseDomain((!li.isTopLevelLoad && bc?.currentWindowGlobal?.documentURI) || u); } catch {}
          const ok = tor.state === 'ready';
          result = pps.newProxyInfoWithAuth('socks', '127.0.0.1', ok ? tor.socks : 1, site, 'kaon', '', '',
            Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null); // port 1 : bloqué tant que Tor n'est pas prêt
        }
      }
    } catch (e) { Cu.reportError(e); }
    cb.onProxyFilterResult(result);
  },
};

// ---------- Options d'anonymat des fenêtres Tor (comme l'ancien Kaon) ----------
// Appliquées onglet par onglet, seulement dans les fenêtres en mode Tor :
// fuseau horaire UTC, langue anglaise (JavaScript et en-tête Accept-Language), taille d'affichage arrondie à 100 px.
const torOpt = (k) => Services.prefs.getBoolPref('kaon.tor.' + k, true);
function torFP(win) {
  const on = !!win.__kaonTor && !win.closed;
  const utc = on && torOpt('utc'), lang = on && torOpt('lang');
  for (const b of win.gBrowser.browsers) {
    const bc = b.browsingContext;
    if (!bc) continue;
    try { if (bc.timezoneOverride !== (utc ? 'UTC' : '')) bc.timezoneOverride = utc ? 'UTC' : ''; } catch (e) { Cu.reportError(e); }
    try { if (bc.languageOverride !== (lang ? 'en-US' : '')) bc.languageOverride = lang ? 'en-US' : ''; } catch (e) { Cu.reportError(e); }
    // niveau « le plus sûr » : JavaScript coupé dans cet onglet (le réglage global toucherait aussi les fenêtres normales)
    const js = !(on && Services.prefs.getBoolPref('kaon.tor.safest', false)) || /^(moz-extension|chrome|about)$/.test(b.currentURI?.scheme || '');
    try { if (bc.allowJavascript !== js) bc.allowJavascript = js; } catch (e) { Cu.reportError(e); }
  }
  letterbox(win, on && torOpt('letterbox'));
}
// ---------- Mises à jour de Kaon ----------
// Fichier de version publié à l'adresse kaon.update.url : { "version": "1.0.1", "url": "https://…/Kaon-setup.exe", "sha256": "<empreinte de l'exe>", "notes": "…" }
// La mise à jour = le nouvel installateur, lancé par-dessus : profil et données sont conservés.
const KAON_VERSION = () => Services.prefs.getStringPref('kaon.version', '1.0.0');
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let update = null;
async function checkUpdate() {
  const url = Services.prefs.getStringPref('kaon.update.url', '');
  if (Services.prefs.getBoolPref('kaon.portable', false)) return { state: 'portable', version: KAON_VERSION() }; // la version portable se met à jour en remplaçant son dossier
  if (!/^https:\/\//.test(url)) return { state: 'nourl', version: KAON_VERSION() };
  const r = await fetch(url, { credentials: 'omit', cache: 'no-store' });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  if (!r.url.startsWith('https://')) throw new Error('Redirection non sécurisée refusée.');
  const m = await r.json();
  Services.prefs.setIntPref('kaon.update.lastCheck', Math.floor(Date.now() / 1000));
  if (!/^https:\/\/\S+$/i.test(m.url || '') || !/^[0-9a-f]{64}$/i.test(m.sha256 || '') || !newer(m.version, KAON_VERSION())) return { state: 'uptodate', version: KAON_VERSION() };
  update = { version: String(m.version), url: m.url, sha256: m.sha256.toLowerCase(), notes: String(m.notes || '').slice(0, 500) };
  return { state: 'available', version: KAON_VERSION(), ...update };
}
async function installUpdate() {
  if (!update) throw new Error('Aucune mise à jour trouvée.');
  const r = await fetch(update.url, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  if (!r.url.startsWith('https://')) throw new Error('Redirection non sécurisée refusée.');
  const buf = new Uint8Array(await r.arrayBuffer());
  // empreinte annoncée dans le fichier de version : un installateur modifié n'est jamais lancé
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== update.sha256) throw new Error('Installateur corrompu ou modifié : refusé.');
  // dans le profil, pas dans %TEMP% : un programme local ne peut pas remplacer l'exe vérifié avant son lancement
  const dir = PathUtils.join(PathUtils.profileDir, 'kaon-tmp');
  await IOUtils.makeDirectory(dir, { ignoreExisting: true });
  const file = PathUtils.join(dir, `Kaon-${update.version.replace(/[^\d.]/g, '')}-setup.exe`);
  await IOUtils.write(file, buf);
  new FileUtils.File(file).launch(); // l'installateur s'ouvre ; Kaon se ferme pour le laisser remplacer ses fichiers
  Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
}
// Vérification automatique une fois par jour, signalée par une barre en haut de la fenêtre
// Alerte moteur d'après les versions ESR publiées par Mozilla (toutes les clés FIREFOX_ESR*, car deux branches coexistent
// quelques semaines) : correctif dans notre branche, préavis d'une nouvelle branche, ou branche abandonnée (critique).
function engineAlert(version, versions) {
  const clean = (v) => String(v || '').replace(/esr$/, ''), major = (v) => parseInt(v, 10) || 0;
  const mine = clean(version), all = Object.entries(versions || {}).filter(([k]) => /^FIREFOX_ESR/.test(k)).map(([, v]) => clean(v)).filter(Boolean);
  const same = all.filter((v) => major(v) === major(mine)).sort((x, y) => (newer(x, y) ? -1 : 1));
  const later = all.filter((v) => major(v) > major(mine)).sort((x, y) => (newer(x, y) ? -1 : 1));
  if (!mine || !all.length) return null;
  if (!same.length && later.length) return { id: 'kaon-engine-eol', critical: true, label: `Le moteur de Kaon (ESR ${major(mine)}) n'est plus maintenu par Mozilla : plus aucun correctif de sécurité. Kaon doit être recompilé sur l'ESR ${later[0]}.` };
  if (same.length && newer(same[0], mine)) return { id: 'kaon-engine', label: `Correctif de sécurité du moteur disponible (${same[0]}, vous avez la version ${mine}). Une nouvelle version de Kaon doit intégrer ce correctif.` };
  if (later.length) return { id: 'kaon-engine-next', label: `La prochaine branche du moteur (ESR ${later[0]}) est publiée : Kaon devra migrer.` };
  return null;
}
async function autoUpdateCheck() {
  if (!torWindows().length) weekly('kaon.tor.updateChecked', torUpdateFetch); // Tor : préparé ici, appliqué au prochain démarrage de Tor
  if (Date.now() / 1000 - Services.prefs.getIntPref('kaon.update.lastAuto', 0) < 86400) return;
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  if (!w) return;
  const win = Cu.waiveXrays(w); // gNotificationBox n'est pas visible à travers l'enveloppe de sécurité
  const bar = (id, label, buttons = [], priority = win.gNotificationBox.PRIORITY_INFO_MEDIUM) => win.gNotificationBox.appendNotification(id, { label, priority }, buttons);
  const u = await checkUpdate().catch(() => null);
  if (u?.state === 'available') bar('kaon-update', `Kaon ${u.version} est disponible (vous avez la version ${KAON_VERSION()}).`, [{ label: 'Installer maintenant', callback: () => { installUpdate().catch((e) => Cu.reportError(e)); } }]);
  // correctifs de sécurité du moteur : Kaon ne les reçoit pas tout seul, il faut une nouvelle version compilée.
  // Seul le numéro de la dernière version ESR publiée par Mozilla est lu (rien n'est envoyé, aucun cookie).
  try {
    const r = await fetch('https://product-details.mozilla.org/1.0/firefox_versions.json', { credentials: 'omit', cache: 'no-store' });
    const a = engineAlert(Services.appinfo.version, await r.json());
    Services.prefs.setIntPref('kaon.update.lastAuto', Math.floor(Date.now() / 1000));
    if (a) bar(a.id, a.label, [], a.critical ? win.gNotificationBox.PRIORITY_CRITICAL_HIGH : undefined);
  } catch (e) { Cu.reportError(e); }
}

// Réglages communs à tout le navigateur tant qu'une fenêtre Tor est ouverte (Firefox ne les permet pas fenêtre par fenêtre) :
// WebRTC uniquement par le proxy, pas de signal GPC (absent du Tor Browser, il distinguerait l'utilisateur),
// taille d'écran = taille de la page (arrondie par letterbox), comme le Tor Browser.
const TOR_FPP = ['+ScreenRect', '+ScreenAvailRect', '+WindowOuterSize', '+WindowScreenXY'];
let torHooks = false;
function torGlobals(open) {
  if (open !== torHooks) {
    torHooks = open;
    if (open) { pps.registerChannelFilter(torFilter, 0); Services.obs.addObserver(torLangObserver, 'http-on-modify-request'); }
    else { pps.unregisterChannelFilter(torFilter); Services.obs.removeObserver(torLangObserver, 'http-on-modify-request'); }
  } else if (!open && !Services.prefs.getBoolPref('kaon.tor.globalsSet', false)) return; // rien posé par Kaon : réglages de l'utilisateur intacts
  Services.prefs.setBoolPref('kaon.tor.globalsSet', open);
  // résolutions DNS anticipées : elles sortiraient hors de Tor ; coupées seulement pendant une session Tor
  if (open) Services.prefs.setBoolPref('network.dns.disablePrefetch', true); else Services.prefs.clearUserPref('network.dns.disablePrefetch');
  Services.prefs.setBoolPref('media.peerconnection.ice.proxy_only', open);
  // vérification des téléchargements chez Google : sa requête n'est pas « privée », elle sortirait hors de Tor
  if (open) Services.prefs.setBoolPref('browser.safebrowsing.downloads.remote.enabled', false);
  else Services.prefs.clearUserPref('browser.safebrowsing.downloads.remote.enabled');
  if (open) Services.prefs.setBoolPref('privacy.globalprivacycontrol.functionality.enabled', false);
  else Services.prefs.clearUserPref('privacy.globalprivacycontrol.functionality.enabled');
  const k = 'privacy.fingerprintingProtection.overrides';
  const mine = Services.prefs.getStringPref(k, '').split(',').filter((t) => t && !TOR_FPP.includes(t)); // réglages de l'utilisateur gardés
  const v = (open ? [...mine, ...TOR_FPP] : mine).join(',');
  if (v) Services.prefs.setStringPref(k, v); else Services.prefs.clearUserPref(k);
  // WebRTC entièrement coupé pendant une session Tor (option) ; rétabli seulement si c'est Kaon qui l'a coupé
  const rtc = 'media.peerconnection.enabled', mark = 'kaon.tor.webrtcSet';
  if (open && Services.prefs.getBoolPref('kaon.tor.nowebrtc', false)) {
    if (Services.prefs.getBoolPref(rtc, true)) { Services.prefs.setBoolPref(rtc, false); Services.prefs.setBoolPref(mark, true); }
  } else if (Services.prefs.getBoolPref(mark, false)) { Services.prefs.clearUserPref(rtc); Services.prefs.clearUserPref(mark); }
}
// Taille d'affichage arrondie : les sites voient une taille commune (multiple de 100 px), comme le Tor Browser
function letterbox(win, on) {
  for (const b of win.gBrowser.browsers) {
    const stack = b.parentNode;
    if (!on || !stack) { for (const p of ['width', 'height', 'margin']) b.style.removeProperty(p); continue; }
    const r = stack.getBoundingClientRect();
    const w = Math.max(100, Math.floor(r.width / 100) * 100), h = Math.max(100, Math.floor(r.height / 100) * 100);
    // taille explicite (dans la grille du conteneur, une simple taille maximale réduirait la page à zéro), centrée
    b.style.setProperty('width', w + 'px'); b.style.setProperty('height', h + 'px'); b.style.setProperty('margin', 'auto');
  }
}
function watchTorFP(win) {
  win.gBrowser.addTabsProgressListener({ onLocationChange(b, progress, req, loc, flags) {
    if (win.__kaonTor && progress.isTopLevel && !(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) torFP(win); // pas à chaque défilement de Shorts
  } });
  win.gBrowser.tabContainer.addEventListener('TabOpen', () => { if (win.__kaonTor) win.setTimeout(() => torFP(win), 0); });
  let t = 0;
  win.addEventListener('resize', () => { if (!win.__kaonTor) return; win.clearTimeout(t); t = win.setTimeout(() => letterbox(win, torOpt('letterbox')), 150); });
}
// En-tête de langue des requêtes d'une fenêtre Tor (le réglage JavaScript ne le change pas)
const torLangObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel), li = ch.loadInfo;
      if (!(li?.originAttributes?.privateBrowsingId > 0) || !torOpt('lang')) return;
      const win = li.browsingContext?.top?.embedderElement?.ownerDocument?.defaultView;
      if (win && Cu.waiveXrays(win).__kaonTor) ch.setRequestHeader('Accept-Language', 'en-US,en;q=0.5', false);
    } catch {}
  },
};

// ---------- Téléchargeur de vidéos (comme l'ancien Kaon) ----------
// 1) repère les flux vidéo/audio chargés par chaque onglet (fichiers, HLS .m3u8, DASH .mpd), avec les en-têtes du lecteur ;
// 2) télécharge la page entière ou un flux avec yt-dlp + ffmpeg (file d'attente de 3, cookies du site, Tor si la fenêtre l'utilise).
// yt-dlp et ffmpeg sont téléchargés à la première utilisation depuis leurs dépôts officiels, empreinte SHA-256 vérifiée.
const mediaDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-media');
const YTDLP = () => PathUtils.join(mediaDir(), 'yt-dlp.exe');
const FFMPEG_DIR = () => PathUtils.join(mediaDir(), 'ffmpeg');
// sécurité : un « yt-dlp.conf » ou un dossier de plugins déposé (Téléchargements, dossier courant) serait sinon lu par yt-dlp
// et pourrait lui faire exécuter n'importe quel programme (--exec) ; les outils tournent aussi dans leur propre dossier
const YTDLP_SAFE = ['--ignore-config', '--no-plugin-dirs'];
const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const media = { found: new WeakMap(), jobs: [], nextId: 1, installing: null, status: '' };
// travaux terminés gardés au plus 50 : la liste ne grossit pas sans fin pendant une longue session
const trimJobs = () => { let n = 0; media.jobs = media.jobs.filter((j) => ['queued', 'preparing', 'running'].includes(j.state) || n++ < 50); };

async function fetchVerified(url, sumsUrl, name) {
  const sums = await getText(sumsUrl);
  const expected = new RegExp(`^([0-9a-f]{64})\\s+\\*?${name.replace(/[.]/g, '\\.')}$`, 'm').exec(sums)?.[1];
  if (!expected) throw new Error(`Empreinte officielle de ${name} introuvable.`);
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if ((await sha256(buf)) !== expected) throw new Error(`Empreinte de ${name} incorrecte : fichier rejeté.`);
  return buf;
}
// Outils prêts : installés (hors Tor, donc jamais depuis une fenêtre Tor) et mis à jour chaque semaine
async function mediaReady(torOrWin) {
  const isTor = torOrWin === true || !!torOrWin?.__kaonTor;
  const have = (await IOUtils.exists(YTDLP())) && (await IOUtils.exists(PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe')));
  if (!have && isTor) throw new Error('Tor : installez d\'abord le téléchargeur depuis une fenêtre normale (son téléchargement ne passe pas par Tor).');
  if (!have) return mediaInstall();
  if (!isTor) { weekly('kaon.media.ytdlpChecked', ytdlpUpdate); weekly('kaon.media.ffmpegChecked', ffmpegUpdate); }
}
// Mise à jour hebdomadaire : réussite notée dans la préférence ; échec (hors ligne…) réessayé au plus une fois par heure
const weeklyTries = new Map();
function weekly(pref, fn) {
  const now = Math.floor(Date.now() / 1000), t = weeklyTries.get(pref);
  if (t?.running || now - Services.prefs.getIntPref(pref, 0) < 7 * 86400 || now - (t?.at || 0) < 3600) return;
  const me = { at: now, running: true }; weeklyTries.set(pref, me);
  fn().then(() => Services.prefs.setIntPref(pref, now), (e) => Cu.reportError(e)).finally(() => { me.running = false; });
}
async function ytdlpUpdate() {
  // yt-dlp se met à jour lui-même depuis sa page officielle (empreinte vérifiée par yt-dlp)
  const p = await Subprocess.call({ command: YTDLP(), arguments: [...YTDLP_SAFE, '-U'], stderr: 'stdout', workdir: mediaDir() });
  for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
  if ((await p.wait()).exitCode !== 0) throw new Error('Mise à jour de yt-dlp impossible.');
}
const FFMPEG_BASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/', FFMPEG_ZIP = 'ffmpeg-master-latest-win64-gpl-shared.zip';
// ffmpeg téléchargé, vérifié et extrait à côté (ffmpeg-new) ; renvoie son empreinte
async function ffmpegFetch() {
  const zip = PathUtils.join(mediaDir(), 'kaon-' + FFMPEG_ZIP); // pas dans %TEMP% (échange possible entre vérification et extraction)
  const buf = await fetchVerified(FFMPEG_BASE + FFMPEG_ZIP, FFMPEG_BASE + 'checksums.sha256', FFMPEG_ZIP);
  await IOUtils.write(zip, buf);
  const tmp = PathUtils.join(mediaDir(), 'ffmpeg-tmp'), ready = PathUtils.join(mediaDir(), 'ffmpeg-new');
  await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
  await IOUtils.remove(ready, { recursive: true, ignoreAbsent: true });
  await IOUtils.makeDirectory(tmp, { ignoreExisting: true });
  const code = await untar(['-xf', zip, '-C', tmp]);
  await IOUtils.remove(zip, { ignoreAbsent: true });
  const top = (await IOUtils.getChildren(tmp))[0];
  if (code !== 0 || !top) throw new Error('Extraction de ffmpeg impossible.');
  await IOUtils.move(PathUtils.join(top, 'bin'), ready); // on ne garde que les programmes
  await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
  await IOUtils.remove(PathUtils.join(ready, 'ffplay.exe'), { ignoreAbsent: true }); // lecteur inutile ici
  if (!(await IOUtils.exists(PathUtils.join(ready, 'ffmpeg.exe')))) throw new Error('Programme ffmpeg absent du paquet.');
  return { ready, sha: await sha256(buf) };
}
async function ffmpegUpdate() {
  const sums = await getText(FFMPEG_BASE + 'checksums.sha256');
  const expected = new RegExp(`^([0-9a-f]{64})\\s+\\*?${FFMPEG_ZIP.replace(/[.]/g, '\\.')}$`, 'm').exec(sums)?.[1];
  if (expected && expected === Services.prefs.getStringPref('kaon.media.ffmpegSha', '')) return; // déjà la dernière
  const { ready, sha } = await ffmpegFetch();
  if (media.installing) throw new Error('Installation en cours.');
  // remplacement : un ffmpeg en cours d'usage verrouille son dossier, le renommage échoue alors et l'essai reprendra plus tard
  await (media.installing ??= (async () => {
    const old = PathUtils.join(mediaDir(), 'ffmpeg-old');
    await IOUtils.remove(old, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(FFMPEG_DIR(), old);
    await IOUtils.move(ready, FFMPEG_DIR());
    IOUtils.remove(old, { recursive: true, ignoreAbsent: true }).catch(() => {});
  })().finally(() => { media.installing = null; }));
  Services.prefs.setStringPref('kaon.media.ffmpegSha', sha);
}
function mediaInstall() {
  return (media.installing ??= (async () => {
    await IOUtils.makeDirectory(mediaDir(), { ignoreExisting: true });
    if (!(await IOUtils.exists(YTDLP()))) {
      media.status = 'Installation de yt-dlp…';
      const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
      await IOUtils.write(YTDLP() + '.tmp', await fetchVerified(base + 'yt-dlp.exe', base + 'SHA2-256SUMS', 'yt-dlp.exe'));
      await IOUtils.move(YTDLP() + '.tmp', YTDLP()); // jamais de yt-dlp.exe à moitié écrit après un plantage
    }
    if (!(await IOUtils.exists(PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe')))) {
      media.status = 'Installation de ffmpeg (88 Mo, une seule fois)…';
      const { ready, sha } = await ffmpegFetch();
      await IOUtils.remove(FFMPEG_DIR(), { recursive: true, ignoreAbsent: true });
      await IOUtils.move(ready, FFMPEG_DIR());
      Services.prefs.setStringPref('kaon.media.ffmpegSha', sha);
    }
    media.status = '';
  })().finally(() => { media.installing = null; media.status = ''; }));
}

// --- Repérage des flux (filtres de l'ancien Kaon : petits fichiers et morceaux ignorés) ---
const STREAM_CT = /^(video\/|audio\/|application\/(vnd\.apple\.mpegurl|x-mpegurl|dash\+xml))/i;
const STREAM_URL = /\.(m3u8|mpd)(\?|$)|\/api\/playlist\/master\//i;
const mediaObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel);
      if (ch.responseStatus >= 400) return;
      const url = ch.URI.spec;
      let ct = ''; try { ct = ch.getResponseHeader('Content-Type').split(';')[0].trim(); } catch {}
      if (/^text\/html/i.test(ct)) return; // une page web n'est pas un flux, même si son adresse cite un .m3u8
      const isList = STREAM_URL.test(url) || /mpegurl|dash\+xml/i.test(ct);
      if (!isList && !STREAM_CT.test(ct)) return; // presque toutes les requêtes s'arrêtent ici, sans rien de coûteux
      const li = ch.loadInfo, browser = li?.browsingContext?.top?.embedderElement;
      if (!browser) return;
      if (/\.(ts|m4s|aac)(\?|$)|segment|\/seg-|chunk/i.test(url) && !isList) return; // morceaux d'un flux HLS/DASH
      let size = 0;
      try { size = +(/\/(\d+)$/.exec(ch.getResponseHeader('Content-Range'))?.[1] || 0); } catch {}
      size ||= ch.contentLength > 0 ? ch.contentLength : 0;
      if (!isList && size && size < 500 * 1024) return; // trop petit pour être une vidéo
      const headers = {};
      for (const h of ['Referer', 'Origin', 'Authorization']) { try { headers[h] = ch.getRequestHeader(h); } catch {} }
      let list = media.found.get(browser);
      if (!list) media.found.set(browser, (list = new Map()));
      const key = url.replace(/([?&])(range|bytestart|byteend|start|end|rn|rbuf|sq|cpn|ump|srfvp|pot)=[^&]*/gi, '$1');
      if (list.size >= 300) list.delete(list.keys().next().value); // la plus ancienne
      if (!list.has(key)) list.set(key, { url, type: isList ? (/mpd|dash/i.test(url + ct) ? 'DASH' : 'HLS') : (ct.split('/')[1] || 'vidéo').toUpperCase(), size, mime: ct, headers });
    } catch {}
  },
};
function watchMedia(win) {
  if (!win.gBrowser) return;
  // nouvelle page : la liste des flux repartit de zéro
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, req, loc, flags) {
      if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      // nouvelle page : on ne garde que la vidéo ouverte directement (son adresse est celle de la page)
      const list = media.found.get(browser);
      if (list) for (const [k, s] of list) if (s.url !== loc.spec) list.delete(k);
    },
  });
  // onglet fermé pendant une capture : capture abandonnée, fichiers temporaires effacés
  win.gBrowser.tabContainer.addEventListener('TabClose', (e) => {
    const b = e.target.linkedBrowser, st = capture.byBrowser.get(b);
    if (!st) return;
    st.on = false; capture.byBrowser.delete(b);
    capture.ids.delete(b.browserId); publishCapture();
    for (const t of st.tracks.values()) t.queue.then(() => IOUtils.remove(t.file, { ignoreAbsent: true }));
  });
}

// --- Cookies du site pour yt-dlp (fichier temporaire, supprimé après usage) ---
// Sites vidéo connus : leurs lecteurs intégrés reçoivent vos cookies (vidéos réservées aux abonnés, âge…).
// Une adresse imposée par une page vers un autre site, elle, part sans cookies (sinon : requête avec votre session).
const KNOWN_VIDEO = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com|tiktok\.com|instagram\.com|x\.com|twitter\.com|facebook\.com|vimeo\.com|dailymotion\.com|twitch\.tv)(\/|$)/i;
function sameSite(a, b) {
  try { const base = (u) => { const x = Services.io.newURI(u); try { return Services.eTLD.getBaseDomain(x); } catch { return x.host; } }; return base(a) === base(b); } catch { return false; }
}
const cookiesAllowed = (url, from) => !from || KNOWN_VIDEO.test(url) || sameSite(url, from);
async function cookieFile(url, priv) {
  const host = Services.io.newURI(url).host;
  let base = host; try { base = Services.eTLD.getBaseDomain(Services.io.newURI(url)); } catch {}
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of Services.cookies.getCookiesFromHost(base, priv ? { privateBrowsingId: 1 } : {})) {
    const exp = c.isSession ? 0 : Math.floor(c.expiry > 1e12 ? c.expiry / 1000 : c.expiry);
    lines.push([c.host, c.host.startsWith('.') ? 'TRUE' : 'FALSE', c.path, c.isSecure ? 'TRUE' : 'FALSE', exp, c.name, c.value].join('\t'));
  }
  const tmp = PathUtils.join(PathUtils.profileDir, 'kaon-tmp'); // dans le profil : jamais dans %TEMP%, lisible par d'autres programmes
  await IOUtils.makeDirectory(tmp, { ignoreExisting: true });
  const f = PathUtils.join(tmp, `kaon-cookies-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  await IOUtils.writeUTF8(f, lines.join('\n') + '\n');
  return f;
}

const PRESET_FORMAT = {
  best: 'bv*+ba/b', 2160: 'bv*[height<=2160]+ba/b[height<=2160]', 1440: 'bv*[height<=1440]+ba/b[height<=1440]', 1080: 'bv*[height<=1080]+ba/b[height<=1080]', 360: 'bv*[height<=360]+ba/b[height<=360]',
  720: 'bv*[height<=720]+ba/b[height<=720]', 480: 'bv*[height<=480]+ba/b[height<=480]', audio: 'ba/b',
};
const safeName = (s) => (s || '').replace(/[\\/:*?"<>|\x00-\x1f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1') || 'video'; // noms réservés de Windows (CON, NUL…) : ce seraient des périphériques, pas des fichiers
// nom de fichier libre dans le dossier : « titre », puis « titre (2) »… (jamais d'écrasement ni de saut)
// Nom libre : aucun fichier du dossier ne commence par « nom. » (l'annulation efface les fichiers à ce nom : jamais ceux de l'utilisateur)
const reservedBases = new Set();
async function uniqueBase(dir, base) {
  const names = new Set((await IOUtils.getChildren(dir).catch(() => [])).map((f) => PathUtils.filename(f).toLowerCase()));
  const used = (b) => { const p = b.toLowerCase() + '.'; for (const n of names) if (n.startsWith(p)) return true; return false; };
  for (let n = 1; ; n++) {
    const b = n === 1 ? base : `${base} (${n})`;
    // aussi les noms pris par un autre téléchargement en cours (ses fichiers n'existent pas encore)
    if (!used(b) && !reservedBases.has(b.toLowerCase())) { reservedBases.add(b.toLowerCase()); return b; }
  }
}

async function mediaStart(win, browser, { url, preset = 'best', headers = {}, title }) {
  if (!/^https?:\/\//i.test(url || '')) throw new Error('Adresse de vidéo non prise en charge.'); // jamais file:, data:… (fichiers locaux)
  const job = { id: media.nextId++, title: title || url, url, preset, state: 'queued', pct: 0, speed: '', eta: '', file: '', error: '', proc: null };
  job.priv = PrivateBrowsingUtils.isWindowPrivate(win);
  job.tor = !!win.__kaonTor;
  job.headers = headers;
  media.jobs.unshift(job); trimJobs();
  mediaPump();
  return job.id;
}
function mediaPump() {
  while (media.jobs.filter((j) => j.state === 'running' || j.state === 'preparing').length < 3) {
    const j = media.jobs.filter((x) => x.state === 'queued').pop();
    if (!j) return;
    mediaRun(j);
  }
}
async function mediaRun(j) {
  j.state = 'preparing';
  if (j.base) { if (reservedBases.has(j.base.toLowerCase())) j.base = null; else reservedBases.add(j.base.toLowerCase()); } // nouvelle tentative
  let cookies = null;
  try {
    await mediaReady(j.tor);
    if (j.state === 'cancelled') return;
    if (j.tor && tor.state !== 'ready') throw new Error('Tor n\'est pas connecté : téléchargement bloqué pour ne pas révéler votre adresse.');
    const dir = await Downloads.getPreferredDownloadsDirectory();
    if (!j.audio && cookiesAllowed(j.url, j.headers?.Referer)) cookies = await cookieFile(j.url, j.priv);
    // ffmpeg ne sait pas passer par Tor : en fenêtre Tor, on refuse plutôt que de révéler votre adresse
    if (j.audio && j.tor) throw new Error('Image et son séparés : impossible par Tor sans révéler votre adresse. Choisissez « Audio MP3 » ou une autre qualité.');
    // ffmpeg lit aussi les fichiers locaux (file:, concat:…) : seulement des adresses web
    if (j.audio && ![j.video?.url, j.audio?.url].every((u) => /^https?:\/\//i.test(u || ''))) throw new Error('Adresse de flux non prise en charge.');
    if (j.audio) { // image et son en deux fichiers (TikTok, Instagram…) : ffmpeg les télécharge et les réunit
      const hdr = (s) => { const h = Object.entries(s.headers || {}).filter(([k, v]) => v && !/^(cookie|authorization)$/i.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join(''); return h ? ['-headers', h] : []; };
      // entrée réseau robuste (coupures, flux lents) ; branche jamais utilisée en Tor (refusée plus haut)
      const input = (s) => { const ck = cookiesAllowed(s.url, s.headers?.Referer) ? ffCookies(s.url, j.priv) : '';
        return ['-protocol_whitelist', 'http,https,tls,tcp,crypto', '-rw_timeout', '30000000', '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
          '-user_agent', BROWSER_UA(), ...hdr(s), ...(ck ? ['-cookies', ck] : []), '-i', s.url]; };
      const out = PathUtils.join(dir, (j.base ??= await uniqueBase(dir, safeName(j.title), ['.mp4'])) + '.mp4');
      j.parts = [out];
      if (j.state === 'cancelled') return;
      j.state = 'running'; j.speed = 'téléchargement et assemblage…';
      const proc = j.proc = await Subprocess.call({ command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'), workdir: mediaDir(), stderr: 'stdout',
        arguments: ['-hide_banner', '-nostats', ...input(j.video), ...input(j.audio), '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-y', out] });
      if (j.state === 'cancelled') { killTree(proc).catch(() => {}); return; } // annulé pendant le lancement
      lowPriority(proc);
      let log = ''; for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
      const { exitCode } = await proc.wait();
      if (j.state === 'cancelled') return;
      if (exitCode !== 0) { await IOUtils.remove(out, { ignoreAbsent: true }).catch(() => {}); throw new Error(friendlyError(log.trim().split(/\r?\n/).pop().slice(0, 200)) || 'Assemblage impossible.'); }
      j.file = out; j.state = 'done'; j.pct = 100; j.speed = '';
      addToDownloadsList(j);
      return;
    }

    // fichiers intermédiaires dans un dossier temporaire : seul le fichier final arrive dans Téléchargements
    j.tmp ??= PathUtils.join(PathUtils.tempDir, `kaon-dl-${j.id}-${Date.now()}`);
    await IOUtils.makeDirectory(j.tmp, { ignoreExisting: true });
    const args = [...YTDLP_SAFE, '--encoding', 'utf-8', '--newline', '--progress', '--no-playlist', '-P', `temp:${j.tmp}`, '-P', `home:${dir}`,
      // étapes : formats demandés (« 5500+audio-Français+audio-English ») puis progression par format
      '--print', 'before_dl:KAONFMT:%(format_id)s', '--progress-template', 'download:KAONPROG %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(info.format_id)s', '--no-warnings', '--no-mtime', '--ffmpeg-location', FFMPEG_DIR(),
      ...(cookies ? ['--cookies', cookies] : []), '-f', j.stream && j.preset !== 'audio'
        // flux (HLS/DASH) : toutes les pistes de son (VF, VO…) dans le même fichier, le lecteur laisse choisir la langue
        ? `bv*${/^\d+$/.test(j.preset) ? `[height<=${j.preset}]` : ''}+mergeall[vcodec=none]/bv*+mergeall[vcodec=none]/b`
        : PRESET_FORMAT[j.preset] || (/^\d+$/.test(j.preset) ? `bv*[height<=${j.preset}]+ba/b[height<=${j.preset}]` : PRESET_FORMAT.best),
      ...(j.stream && j.preset !== 'audio' ? ['--audio-multistreams'] : []),
      '--print', 'after_move:KAONFILE:%(filepath)s',
      '-S', 'res,vcodec:h264,acodec:m4a', // à résolution égale, formats lisibles partout (lecteur de Windows compris)
      '--continue', '--retries', '30', '--fragment-retries', '30', '--extractor-retries', '10', '--retry-sleep', '2', '--socket-timeout', '30',
      '--postprocessor-args', 'ffmpeg:-threads 2', // assemblage : 2 cœurs au plus, le reste du PC reste libre // reprise du fichier partiel et nouvelles tentatives, comme l'ancien Kaon
      // nom choisi par Kaon (unique dans le dossier) ; les « % » du titre sont doublés pour yt-dlp
      '-o', (j.base ??= await uniqueBase(dir, safeName(j.title), ['.mp4', '.mp3', '.mkv', '.webm'])).replace(/%/g, '%%') + '.%(ext)s'];
    j.dir = dir; // nom unique gardé pour une reprise ; sert aussi à retrouver les fichiers partiels
    // tous les sous-titres disponibles, intégrés à la vidéo (pas de fichier à côté ; jamais le fil de discussion en direct)
    if (j.preset !== 'audio') args.push('--sub-langs', 'all,-live_chat', '--embed-subs'); // sous-titres incrustés, aucun fichier .vtt laissé à côté
    if (j.preset === 'audio') args.push('-x', '--audio-format', 'mp3');
    else args.push('--merge-output-format', 'mp4');
    for (const [k, v] of Object.entries(j.headers || {})) if (v && !/^(cookie|authorization)$/i.test(k)) args.push('--add-header', `${k}:${v}`); // jamais d'autorisation recopiée (redirections)
    if (j.tor) args.push('--proxy', `socks5h://127.0.0.1:${tor.socks}`, '--downloader', 'native'); // native : tout passe par Tor (ffmpeg l'ignorerait)
    args.push('--', j.url); // « -- » : l'adresse (venue de la page) n'est jamais lue comme une option de yt-dlp
    if (j.priv || j.tor) args.unshift('--no-cache-dir'); // cache de yt-dlp commun à toutes les sessions : jamais pour le privé ni Tor
    if (j.state === 'cancelled') return;
    j.state = 'running';
    const proc = j.proc = await Subprocess.call({ command: YTDLP(), arguments: args, workdir: mediaDir(), stderr: 'stdout', environment: { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, environmentAppend: true });
    if (j.state === 'cancelled') { killTree(proc).catch(() => {}); return; } // annulé pendant le lancement
    lowPriority(proc);
    let buf = '', last = '';
    for (;;) {
      const chunk = await proc.stdout.readString().catch(() => '');
      if (!chunk) break;
      buf += chunk;
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) {
        if (l.startsWith('KAONFMT:')) { j.formats = l.slice(8).trim().split('+'); j.total = j.formats.length; }
        const kp = /^KAONPROG\s*([\d.]+)%\|([^|]*)\|([^|]*)\|(.*)$/.exec(l.trim());
        if (kp) {
          j.pct = +kp[1]; j.speed = kp[2].trim(); j.eta = kp[3].trim();
          const i = (j.formats || []).indexOf(kp[4].trim());
          if (i >= 0) j.step = i + 1;
          continue;
        }
        const p = /\[download\]\s+([\d.]+)%(?:.*?at\s+(\S+))?(?:.*?ETA\s+(\S+))?/.exec(l);
        if (p) { j.pct = +p[1]; j.speed = p[2] || ''; j.eta = p[3] || ''; }
        else if (/^\[(Merger|ExtractAudio|FixupM3u8|VideoConvertor|EmbedSubtitle|Metadata)/.test(l)) { j.state = 'running'; j.pct = 100; j.speed = 'assemblage…'; }
        // chemin rebâti depuis le nom choisi par Kaon : la sortie de yt-dlp abîme les caractères comme « ’ »
        if (l.startsWith('KAONFILE:')) { const f = l.slice(9).trim(); j.file = PathUtils.join(j.dir, j.base + (/\.[a-z0-9]+$/i.exec(f)?.[0] || '.mp4')); }
        const dest = /^\[download\] Destination: (.+)$/.exec(l) || /^\[Merger\] Merging formats into "(.+)"$/.exec(l);
        if (dest) { const f = dest[1].trim(), dir = PathUtils.parent(f); if ((dir === j.dir || dir === j.tmp) && PathUtils.filename(f).startsWith(j.base + '.')) (j.parts ??= []).push(f); } // jamais un autre fichier
        if (/ERROR/.test(l)) last = l.replace(/^.*ERROR:\s*/, '');
      }
    }
    const { exitCode } = await proc.wait();
    if (j.state === 'cancelled') return;
    if (exitCode !== 0) throw new Error(friendlyError(last) || `yt-dlp s'est arrêté (code ${exitCode}).`);
    j.state = 'done'; j.pct = 100; j.speed = ''; j.eta = '';
    addToDownloadsList(j);
    if (j.tmp) IOUtils.remove(j.tmp, { recursive: true, ignoreAbsent: true }).catch(() => {});
  } catch (e) {
    if (j.state !== 'cancelled') { j.state = 'error'; j.error = String(e.message || e).slice(0, 300); }
  } finally {
    j.proc = null;
    if ((j.state === 'cancelled' || j.state === 'error') && j.base) reservedBases.delete(j.base.toLowerCase()); // nom rendu (repris par « Réessayer » s'il est encore libre)
    if (j.state === 'cancelled') removeParts(j); // annulé : aucun fichier partiel laissé dans Téléchargements
    if (cookies) IOUtils.remove(cookies, { ignoreAbsent: true });
    mediaPump();
  }
}
// Erreurs de yt-dlp traduites en phrase claire ; le message d'origine reste si rien ne correspond
const DL_ERRORS = [
  [/Unsupported URL/i, 'Site ou page non pris en charge.'],
  [/Sign in|login required|confirm (you|your age)|age.restricted|private video|cookies/i, 'Cette vidéo demande d\'être connecté au site (ou est privée). Connectez-vous dans Kaon puis réessayez.'],
  [/HTTP Error 429|Too Many Requests|rate.limit/i, 'Le site limite les téléchargements pour le moment. Réessayez dans quelques minutes.'],
  [/HTTP Error 403|Forbidden/i, 'Le site a refusé l\'accès à la vidéo. Rechargez la page puis réessayez.'],
  [/HTTP Error 404|not found|has been removed|unavailable/i, "La vidéo n'existe plus ou n'est pas disponible."],
  [/not available in your country|geo.?restrict/i, "La vidéo n'est pas disponible dans votre pays."],
  [/DRM/i, 'Cette vidéo est protégée contre la copie (DRM) et ne peut pas être téléchargée.'],
  [/Requested format is not available/i, "La qualité demandée n'existe pas pour cette vidéo. Essayez « Meilleure qualité »."],
  [/timed out|Connection reset|Unable to download webpage|getaddrinfo|network/i, 'Connexion interrompue. Vérifiez votre connexion puis réessayez.'],
  [/No space left|Errno 28/i, "Il n'y a plus assez d'espace disque."],
];
function friendlyError(msg) { return msg && (DL_ERRORS.find(([re]) => re.test(msg))?.[1] || msg); }

// Priorité basse (Windows « inactive ») pour yt-dlp et ffmpeg : le PC sert d'abord vos autres programmes.
// Héritée par les programmes qu'ils lancent (l'assemblage par ffmpeg compris).
let setPrio = null;
function lowPriority(proc) {
  try {
    if (!setPrio) {
      const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
      const k32 = ctypes.open('kernel32.dll');
      const open = k32.declare('OpenProcess', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.uint32_t, ctypes.int32_t, ctypes.uint32_t);
      const prio = k32.declare('SetPriorityClass', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t);
      const close = k32.declare('CloseHandle', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t);
      setPrio = (pid) => { const h = open(0x0200 | 0x1000, 0, pid); if (!h.isNull()) { prio(h, 0x40 /* IDLE_PRIORITY_CLASS */); close(h); } };
    }
    setPrio(proc.pid);
  } catch (e) { Cu.reportError(e); }
}
// yt-dlp.exe lance un second processus qui continuerait seul : on arrête tout l'arbre (taskkill /T)
async function killTree(proc) {
  if (!proc) return;
  try {
    const tk = PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'taskkill.exe');
    const p = await Subprocess.call({ command: tk, arguments: ['/PID', String(proc.pid), '/T', '/F'], stderr: 'stdout' });
    for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
    await p.wait();
  } catch { try { proc.kill(); } catch {} }
}
// Fichiers partiels d'un téléchargement annulé (yt-dlp : .part, .ytdl, pistes .fNNN avant assemblage)
async function removeParts(j) {
  // le fichier reste verrouillé un court instant après l'arrêt du processus : quelques essais espacés
  // yt-dlp ne cite pas ses fichiers temporaires (mode --print) : tout ce qui porte le nom unique du téléchargement
  if (j.tmp) { await IOUtils.remove(j.tmp, { recursive: true, ignoreAbsent: true }).catch(() => {}); } // dossier temporaire du téléchargement
  if (j.dir && j.base) {
    for (const f of await IOUtils.getChildren(j.dir).catch(() => [])) {
      const name = PathUtils.filename(f);
      // seulement les fichiers que yt-dlp crée (pistes .fNNN, .part, .ytdl, sous-titres…) : jamais un autre fichier de l'utilisateur au même nom
      if (name.startsWith(j.base + '.') && /^(f[\w-]+\.)?(mp4|m4a|mp3|webm|mkv|ts|aac|opus|vtt|srt|ass|temp\.\w+)(\.(part|ytdl))*$|^\w+\.(part|ytdl)$/i.test(name.slice(j.base.length + 1))) (j.parts ??= []).push(f);
    }
  }
  for (const p of j.parts || []) {
    for (const f of [p, p + '.part', p + '.ytdl']) {
      for (let i = 0; i < 10 && (await IOUtils.exists(f)); i++) {
        await IOUtils.remove(f).catch(() => new Promise((r) => setTimeout(r, 500)));
      }
    }
  }
  j.parts = [];
}
// ---------- Capture en direct (comme l'ancien Kaon) ----------
// Pour les lecteurs non détectés : pendant la capture, les morceaux que la page donne à son lecteur (MediaSource) sont
// écrits piste par piste dans des fichiers temporaires, puis réunis par ffmpeg dans Téléchargements.
const capture = { byBrowser: new WeakMap(), ids: new Set() };
// onglets en capture, lus sur place par chaque page (sharedData) : aucun message échangé tant qu'aucune capture ne tourne
function publishCapture() { Services.ppmm.sharedData.set('kaon:capture', [...capture.ids]); Services.ppmm.sharedData.flush(); }
function registerCapture(rootURI) {
  try {
    ChromeUtils.registerWindowActor('KaonCapture', {
      parent: { esModuleURI: rootURI + 'capture-parent.mjs' },
      child: { esModuleURI: rootURI + 'capture-child.mjs', events: { DOMWindowCreated: {} } },
      allFrames: true, // la vidéo est souvent dans un cadre intégré
    });
  } catch {} // déjà enregistré
  ChromeUtils.importESModule(rootURI + 'capture-parent.mjs').KaonCapture.handler = (browser, name, data, frame) => {
    const st = capture.byBrowser.get(browser);
    if (name === 'active') return !!st?.on;
    if (name !== 'chunk' || !st?.on || !data?.bytes?.byteLength) return;
    if (st.bytes > 8 * 1024 ** 3) return; // 8 Go au plus : le disque ne se remplit jamais sans fin
    if (!Number.isInteger(data.id) || data.id < 1 || data.id > 64 || st.tracks.size >= 64) return; // valeur venue de la page : jamais dans un nom de fichier
    const tk = `${frame}:${data.win}:${data.id}`; // chaque page de chaque cadre numérote ses pistes à partir de 1
    let t = st.tracks.get(tk);
    if (!t) { st.lastWin.set(frame, data.win); st.tracks.set(tk, (t = { frame, win: data.win, file: PathUtils.join(PathUtils.tempDir, `kaon-capture-${st.stamp}-${st.tracks.size + 1}.bin`), mime: data.mime, size: 0, queue: Promise.resolve() })); }
    if (data.mime && !t.mime) t.mime = data.mime;
    t.size += data.bytes.byteLength; st.bytes += data.bytes.byteLength;
    t.queue = t.queue.then(() => IOUtils.write(t.file, data.bytes, { mode: 'appendOrCreate' })).catch((e) => Cu.reportError(e));
  };
}
function captureFrames(browser, name) {
  for (const bc of browser.browsingContext?.getAllBrowsingContextsInSubtree() || []) {
    try { bc.currentWindowGlobal?.getActor('KaonCapture').sendAsyncMessage(name); } catch {}
  }
}
function captureStart(win, browser, title) {
  if (capture.byBrowser.get(browser)?.on) return;
  capture.byBrowser.set(browser, { on: true, tracks: new Map(), lastWin: new Map(), bytes: 0, title, stamp: Date.now(), priv: PrivateBrowsingUtils.isWindowPrivate(win), tor: !!win.__kaonTor });
  capture.ids.add(browser.browserId); publishCapture();
  captureFrames(browser, 'start');
}
async function captureStop(browser) {
  const st = capture.byBrowser.get(browser);
  if (!st?.on) return null;
  st.on = false;
  captureFrames(browser, 'stop');
  capture.byBrowser.delete(browser);
  capture.ids.delete(browser.browserId); publishCapture();
  const job = { id: media.nextId++, kind: 'Capture', title: st.title || 'Capture', state: 'running', pct: 0, speed: 'assemblage…', eta: '', file: '', error: '', priv: st.priv, tor: st.tor };
  media.jobs.unshift(job); trimJobs();
  const tracks = [...st.tracks.values()].filter((t) => t.size > 0 && t.win === st.lastWin.get(t.frame)); // page rechargée : seule la dernière compte
  try {
    await Promise.all(tracks.map((t) => t.queue));
    if (!tracks.length) throw new Error('Rien n\'a été capturé : lancez la lecture de la vidéo pendant la capture.');
    await mediaReady(!!st.tor);
    const dir = await Downloads.getPreferredDownloadsDirectory();
    const ext = tracks.every((t) => /webm/i.test(t.mime)) ? '.webm' : tracks.every((t) => /mp4/i.test(t.mime) || !t.mime) ? '.mp4' : '.mkv';
    const out = PathUtils.join(dir, (await uniqueBase(dir, safeName(job.title), [ext])) + ext);
    const args = ['-hide_banner', '-nostats', ...tracks.flatMap((t) => ['-protocol_whitelist', 'file', '-f', /webm/i.test(t.mime) ? 'webm' : 'mp4', '-i', t.file]), ...tracks.flatMap((_, i) => ['-map', String(i)]), '-c', 'copy', '-y', out];
    const proc = await Subprocess.call({ command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'), arguments: args, workdir: mediaDir(), stderr: 'stdout' });
    lowPriority(proc);
    let log = ''; for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
    if ((await proc.wait()).exitCode !== 0) throw new Error(log.trim().split(/\r?\n/).pop().slice(0, 200) || 'Assemblage impossible.');
    if (job.state === 'cancelled') { await IOUtils.remove(out, { ignoreAbsent: true }); return; }
    Object.assign(job, { state: 'done', pct: 100, speed: '', file: out });
    addToDownloadsList(job);
  } catch (e) {
    Object.assign(job, { state: 'error', speed: '', error: String(e.message || e).slice(0, 300) });
  } finally {
    for (const t of st.tracks.values()) t.queue.then(() => IOUtils.remove(t.file, { ignoreAbsent: true }));
  }
  return job.id;
}
// ---------- Nom et image de la vidéo d'après la page ----------
// « Voir Spider-Man : Brand New Day (2026) en streaming VF — Cinova » → « Spider-Man : Brand New Day (2026) »
// Plusieurs titres possibles (partage, grand titre, onglet, lecteurs intégrés) : on garde le plus « titre de film »,
// sans le nom du site ni ses slogans (« films & séries », « streaming », « accueil »…)
const GENERIC = /\b(films?|s[ée]ries?|streaming|accueil|home|regarder|gratuit|vf|vostfr|en ligne|cat[ée]gories?|derniers?|nouveaut[ée]s?)\b/gi;
function titleScore(t, site) {
  if (!t || t.length < 2) return -1;
  let s = Math.min(t.length, 60);
  s -= (t.match(GENERIC) || []).length * 25;
  if (site && t.toLowerCase().includes(site)) s -= 40;
  if (/\(\d{4}\)|\b(19|20)\d{2}\b/.test(t)) s += 10; // une année : souvent un titre de film
  if (/^[\d\s/&|.-]+$/.test(t)) s -= 50;
  return s;
}
function cleanTitle(pi, host) {
  const site = (pi.site || host.replace(/^www\./, '').split('.')[0] || '').toLowerCase();
  const cands = [];
  for (const raw of [pi.og, pi.h1, pi.title, ...(pi.frameTitles || [])]) {
    if (!raw) continue;
    let parts = raw.split(/\s+[|–—·•/]\s+|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) parts = parts.filter((p) => !site || !p.toLowerCase().includes(site));
    let t = parts.sort((a, b) => b.length - a.length)[0] || '';
    t = t.replace(/^(voir|regarder|watch|streaming)\s+(le\s+film\s+|la\s+série\s+|film\s+)?/i, '')
      .replace(/\s+(en\s+)?(streaming|stream)\b.*$/i, '')
      .replace(/(\s+|^)(vf|vostfr|vo|hd|full\s*hd|1080p|720p|gratuit|complet|en\s+ligne)\b/gi, ' ')
      .replace(/\s{2,}/g, ' ').trim();
    if (t.length >= 2) cands.push(t);
  }
  // titre dans l'adresse : /film/spider-man-brand-new-day/vf → « Spider Man Brand New Day »
  try {
    const seg = new URL(pi.url).pathname.split('/').filter((x) => /^[a-z0-9]+(-[a-z0-9]+){1,}$/i.test(x) && !/^\d+$/.test(x.replace(/-/g, ''))).sort((a, b) => b.length - a.length)[0];
    if (seg) cands.push(seg.replace(/-(\d{4})$/, ' ($1)').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
  } catch {}
  const best = cands.sort((a, b) => titleScore(b, site) - titleScore(a, site))[0] || '';
  return titleScore(best, site) > 0 ? best : ''; // un slogan du site ne fait pas un nom
}
const pageInfos = new WeakMap(); // navigateur → { url, info }
async function pageInfo(browser) {
  const url = browser.currentURI.spec, cached = pageInfos.get(browser);
  if (cached?.url === url && cached.info) return cached.info;
  let pi = null;
  try {
    pi = await Promise.race([browser.browsingContext.currentWindowGlobal.getActor('KaonCapture').sendQuery('info'), new Promise((r) => setTimeout(() => r(null), 1500))]);
    // titres des lecteurs intégrés (souvent le vrai titre de la vidéo)
    if (pi) pi.frameTitles = [];
    for (const bc of browser.browsingContext.getAllBrowsingContextsInSubtree().slice(1, 6)) {
      const f = await Promise.race([bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'), new Promise((r) => setTimeout(() => r(null), 800))]).catch(() => null);
      if (f?.videos?.length && pi) pi.frameTitles.push(f.og, f.title);
    }
  } catch {}
  if (pi) pi.url = url;
  const info = { name: pi ? cleanTitle(pi, browser.currentURI.host || '') : '', image: pi?.img || '' };
  if (pi) pageInfos.set(browser, { url, info });
  return info;
}
// identité du navigateur, rejouée vers les sites de vidéos (certains refusent les requêtes qui ne viennent pas d'un navigateur)
const BROWSER_UA = () => Cc['@mozilla.org/network/protocol;1?name=http'].getService(Ci.nsIHttpProtocolHandler).userAgent;
// Vidéos réellement présentes dans la page et ses cadres intégrés (le lecteur des sites de streaming est souvent dans un cadre)
async function pageVideos(browser) {
  const out = [];
  await Promise.all((browser.browsingContext?.getAllBrowsingContextsInSubtree() || []).map(async (bc) => {
    try {
      const pi = await Promise.race([bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'), new Promise((r) => setTimeout(() => r(null), 1000))]);
      for (const v of pi?.videos || []) out.push({ ...v, frame: pi.frame, top: bc === browser.browsingContext });
      if (bc === browser.browsingContext && pi?.playing) out.playing = pi.playing;
    } catch {}
  }));
  // la vidéo principale d'abord : celle qui joue, puis la plus grande
  return out.sort((a, b) => (b.playing - a.playing) || b.area - a.area);
}
// Qualités réelles d'une liste HLS principale (lignes EXT-X-STREAM-INF), lues une fois avec les en-têtes du lecteur
// … et les langues audio et sous-titres annoncés (HLS : EXT-X-MEDIA ; DASH : AdaptationSet)
const LANG = (code, name) => { try { return name || new Intl.DisplayNames(['fr'], { type: 'language' }).of(code); } catch { return name || code; } };
async function hlsHeights(s, win) {
  if ((s.type !== 'HLS' && s.type !== 'DASH') || s.heights || win.__kaonTor) return; // fenêtre Tor : aucune requête hors de Tor
  s.heights = []; s.audios = []; s.subs = [];
  try {
    const headers = { 'User-Agent': BROWSER_UA(), ...Object.fromEntries(Object.entries(s.headers || {}).filter(([, v]) => v)) };
    const text = await (await fetch(s.url, { credentials: 'omit', headers, cache: 'no-store' })).text();
    if (s.type === 'HLS') {
      s.heights = [...new Set([...text.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map((m) => +m[1]))].sort((a, b) => b - a);
      for (const m of text.matchAll(/#EXT-X-MEDIA:([^\n]+)/g)) {
        const at = (k) => (new RegExp(`${k}="([^"]*)"`).exec(m[1]) || /x/.exec(''))?.[1] || '';
        const t = /TYPE=(AUDIO|SUBTITLES)/.exec(m[1])?.[1], lang = at('LANGUAGE'), name = at('NAME');
        const entry = { lang, name: LANG(lang, name) };
        if (t === 'AUDIO' && !s.audios.some((a) => a.lang === lang && a.name === entry.name)) s.audios.push(entry);
        if (t === 'SUBTITLES' && !s.subs.some((a) => a.lang === lang && a.name === entry.name)) s.subs.push(entry);
      }
    } else {
      s.heights = [...new Set([...text.matchAll(/<Representation[^>]*\bheight="(\d+)"/gi)].map((m) => +m[1]))].sort((a, b) => b - a);
      for (const m of text.matchAll(/<AdaptationSet([^>]*)>/gi)) {
        const lang = /\blang="([^"]+)"/.exec(m[1])?.[1] || '', kind = /contentType="(\w+)"|mimeType="(\w+)\//.exec(m[1]);
        const t = (kind?.[1] || kind?.[2] || '').toLowerCase();
        if (lang && t === 'audio' && !s.audios.some((a) => a.lang === lang)) s.audios.push({ lang, name: LANG(lang) });
        if (lang && (t === 'text' || t === 'application') && !s.subs.some((a) => a.lang === lang)) s.subs.push({ lang, name: LANG(lang) });
      }
    }
  } catch {}
}
const thumbs = new Map();
// caches bornés (les plus anciens sortent) ; ceux de la navigation privée effacés avec elle (onStartup)
const CACHE_MAX = 60;
const remember = (map, k, p) => { map.set(k, p); if (map.size > CACHE_MAX) map.delete(map.keys().next().value); };
// Analyse de la vidéo de la page par yt-dlp (comme l'ancien Kaon) : titre, auteur, site, durée, miniature officielle,
// qualités réellement disponibles, sous-titres. Gardée en mémoire par adresse.
const analyses = new Map();
// Analyse de la vidéo de la page : la page elle-même, puis (si elle n'est pas reconnue) le lecteur intégré qui contient la vidéo
// Adresse de la vidéo en cours de lecture (fil TikTok, Shorts…), sinon celle de la page
async function playingTarget(browser) {
  try {
    const pi = await Promise.race([browser.browsingContext?.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'), new Promise((r) => setTimeout(() => r(null), 1000))]);
    if (/^https:\/\//.test(pi?.playing || '')) return pi.playing;
  } catch {}
  return browser.currentURI.spec;
}
function analyzePage(win, url, browser) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  const key = (PrivateBrowsingUtils.isWindowPrivate(win) ? 'p|' : 'n|') + 'page|' + url;
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    const first = await analyzeUrl(win, url);
    if (!first.error && first.heights?.length && !first.generic) return { ...first, target: url };
    // lecteurs intégrés contenant une vidéo (hors page elle-même), le principal d'abord
    const frames = [...new Set((browser ? await pageVideos(browser) : []).filter((v) => !v.top && /^https?:/.test(v.frame)).map((v) => v.frame))];
    for (const f of frames.slice(0, 3)) {
      const a = await analyzeUrl(win, f, url);
      if (!a.error && a.heights?.length) return { ...a, target: f, via: new URL(f).hostname.replace(/^www\./, '') };
    }
    return first.error ? first : { ...first, target: url };
  })();
  remember(analyses, key, p);
  p.then((r) => { if (r.error) analyses.delete(key); });
  return p;
}
function analyzeUrl(win, url, referer) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  const key = (PrivateBrowsingUtils.isWindowPrivate(win) ? 'p|' : 'n|') + url; // analyses privées séparées
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    await mediaReady(win);
    if (win.__kaonTor && tor.state !== 'ready') throw new Error('Tor n\'est pas connecté.'); // jamais d'analyse hors de Tor (erreur : pas gardée en cache)
    const cookies = cookiesAllowed(url, referer) ? await cookieFile(url, PrivateBrowsingUtils.isWindowPrivate(win)) : null;
    try {
      const args = [...YTDLP_SAFE, ...(PrivateBrowsingUtils.isWindowPrivate(win) ? ['--no-cache-dir'] : []), '-J', '--no-playlist', '--no-warnings', '--socket-timeout', '20', ...(cookies ? ['--cookies', cookies] : []), ...(referer ? ['--referer', referer] : []), '--', url]; // lecteur intégré : il vérifie la page d'origine
      if (win.__kaonTor) args.unshift('--proxy', `socks5h://127.0.0.1:${tor.socks}`);
      const proc = await Subprocess.call({ command: YTDLP(), arguments: args, workdir: mediaDir(), stderr: 'stdout', environment: { PYTHONUTF8: '1' }, environmentAppend: true });
      let out = ''; for (let c; (c = await proc.stdout.readString().catch(() => ''));) out += c;
      await proc.wait();
      const line = out.split(/\r?\n/).find((l) => l.startsWith('{')); // la ligne JSON (les avertissements éventuels sont à part)
      if (!line) throw new Error(out.trim().split(/\r?\n/).pop() || 'Aucune réponse.');
      const j = JSON.parse(line);
      const heights = [...new Set((j.formats || []).filter((f) => f.vcodec !== 'none' && f.height).map((f) => f.height))].sort((a, b) => b - a);
      return { title: j.title || '', uploader: j.uploader || j.channel || '', site: j.extractor_key || '', generic: j.extractor_key === 'Generic',
        duration: j.duration || 0, thumb: win.__kaonTor ? '' : j.thumbnail || '', heights, subs: !!Object.keys(j.subtitles || {}).length };
    } finally { if (cookies) IOUtils.remove(cookies, { ignoreAbsent: true }); }
  })().catch((e) => { Cu.reportError('Kaon analyse : ' + e); analyses.delete(key); return { error: /Tor/.test(e.message) ? e.message : 'Site non reconnu.' }; });
  remember(analyses, key, p);
  return p;
}
// Durée, hauteur et pistes d'un flux repéré, lues par ffmpeg (l'image affichée est la miniature officielle de la page) (une seule fois par flux)
// cookies du site (TikTok refuse ses vidéos sans eux) pour l'option -cookies de ffmpeg : envoyés seulement au domaine
// auquel ils appartiennent. Jamais dans -headers, que ffmpeg recopie vers tout serveur après une redirection.
function ffCookies(url, priv) {
  try {
    const u = Services.io.newURI(url); let base = u.host; try { base = Services.eTLD.getBaseDomain(u); } catch {}
    return Services.cookies.getCookiesFromHost(base, priv ? { privateBrowsingId: 1 } : {})
      .filter((c) => !/[\r\n;]/.test(c.name + c.value))
      .map((c) => `${c.name}=${c.value}; path=${c.path || '/'}; domain=${c.host}`).join('\n');
  } catch { return ''; }
}
let thumbSlots = 2; const thumbWait = [];
async function streamThumb(s, priv) {
  const tkey = (priv ? 'p|' : 'n|') + s.url;
  if (thumbs.has(tkey)) return thumbs.get(tkey);
  const p = (async () => {
    await mediaReady(false);
    if (thumbSlots > 0) thumbSlots--; else await new Promise((r) => thumbWait.push(r)); // jamais plus de 2 ffmpeg en même temps
    try {
    const ck = ffCookies(s.url, priv);
    const hdr = Object.entries(s.headers || {}).filter(([k, v]) => v && !/^(cookie|authorization)$/i.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    // une image du flux (aperçu) + ses informations (durée, résolution, image/son)
    const jpg = PathUtils.join(PathUtils.tempDir, `kaon-capture-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
    const live = s.type === 'HLS' || s.type === 'DASH';
    const args = ['-hide_banner', '-y', '-ss', live ? '3' : '1', '-user_agent', BROWSER_UA(), '-protocol_whitelist', 'http,https,tls,tcp,crypto', ...(hdr ? ['-headers', hdr] : []), ...(ck ? ['-cookies', ck] : []), '-i', s.url,
      '-frames:v', '1', '-vf', 'scale=192:-2', '-f', 'image2', '-c:v', 'mjpeg', jpg];
    const proc = await Subprocess.call({ command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'), arguments: args, workdir: mediaDir(), stderr: 'stdout' });
    const kill = setTimeout(() => killTree(proc).catch(() => {}), 20000); // flux muet ou bloqué : jamais d'attente sans fin
    let log = ''; for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
    await proc.wait(); clearTimeout(kill);
    let img = '';
    try { const b = await IOUtils.read(jpg); if (b.length > 500) { let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); img = 'data:image/jpeg;base64,' + btoa(t); } } catch {}
    IOUtils.remove(jpg, { ignoreAbsent: true }).catch(() => {});
    const d = /Duration: (\d+):(\d+):(\d+)/.exec(log), hv = /Stream .*Video:.*?, (\d{2,5})x(\d{2,5})/.exec(log);
    return { img, duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, height: hv ? +hv[2] : 0, hasVideo: /Stream .*Video:/.test(log), hasAudio: /Stream .*Audio:/.test(log) };
    } finally { const next = thumbWait.shift(); if (next) next(); else thumbSlots++; }
  })().catch(() => ({ img: '', duration: 0 }));
  remember(thumbs, tkey, p);
  return p;
}// Téléchargement de vidéo terminé : ajouté à la liste des téléchargements du navigateur (bouton Téléchargements, Bibliothèque)
async function addToDownloadsList(j) {
  try {
    if (!j.file || !(await IOUtils.exists(j.file))) return;
    const { size } = await IOUtils.stat(j.file);
    const dl = await Downloads.createDownload({
      source: { url: /^https?:/.test(j.url || '') ? j.url : 'about:blank', isPrivate: !!j.priv },
      target: { path: j.file }, succeeded: true, hasProgress: true, totalBytes: size, currentBytes: size, startTime: new Date(),
      contentType: j.kind === 'MP3' ? 'audio/mpeg' : 'video/mp4',
    });
    await (await Downloads.getList(j.priv ? Downloads.PRIVATE : Downloads.PUBLIC)).add(dl);
  } catch (e) { Cu.reportError(e); }
}
const mediaPublic = (j) => ({ id: j.id, kind: j.kind || 'MP4', thumb: j.thumb || '', step: j.step || 0, total: j.total || 0, title: j.title, preset: j.preset, state: j.state, pct: j.pct, speed: j.speed, eta: j.eta, file: j.file, error: j.error, tor: j.tor });

// ---------- Bouclier (comme l'ancien Kaon) : compteur de blocages par page et panneau ----------
// Compte les requêtes bloquées par uBlock (annulées par une extension) et par la protection contre le pistage,
// par onglet, avec le détail par domaine. Total conservé dans kaon.shield.total.
const { ContentBlockingAllowList } = ChromeUtils.importESModule('resource://gre/modules/ContentBlockingAllowList.sys.mjs');
const shield = { counts: new WeakMap(), total: Services.prefs.getIntPref('kaon.shield.total', 0), saveTimer: 0 };
const BLOCKED_STATUS = new Set([Components.results.NS_ERROR_TRACKING_URI, Components.results.NS_ERROR_FINGERPRINTING_URI, Components.results.NS_ERROR_CRYPTOMINING_URI, Components.results.NS_ERROR_SOCIALTRACKING_URI].filter(Boolean));
const shieldObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel);
      if (ch.status === 0) return; // requête aboutie : jamais bloquée (un blocage donne toujours un code d'erreur)
      const li = ch.loadInfo;
      const byExt = li?.requestBlockingReason === Ci.nsILoadInfo.BLOCKING_REASON_EXTENSION_WEBREQUEST;
      if (!byExt && !BLOCKED_STATUS.has(ch.status)) return;
      const browser = li?.browsingContext?.top?.embedderElement;
      if (!browser) return;
      let c = shield.counts.get(browser);
      if (!c) shield.counts.set(browser, (c = { n: 0, hosts: {}, urls: new Set() }));
      // une ressource bloquée compte une fois (Firefox notifie parfois deux fois, le préchargement double les requêtes)
      if (c.urls.has(ch.URI.spec)) return;
      if (c.urls.size >= 3000) c.urls.clear(); // pages qui ne se rechargent jamais : mémoire bornée
      c.urls.add(ch.URI.spec);
      c.n++;
      const h = ch.URI.host.replace(/^www\./, '');
      c.hosts[h] = (c.hosts[h] || 0) + 1;
      shield.total++;
      shield.saveTimer ||= setTimeout(() => { shield.saveTimer = 0; Services.prefs.setIntPref('kaon.shield.total', shield.total); }, 300000);
      // repeint l'onglet visible de la fenêtre (comparer les deux vues d'un même onglet n'est pas fiable)
      const win = Cu.waiveXrays(browser.ownerDocument.defaultView); // ownerGlobal n'est pas visible à travers le filtre
      if (win.gBrowser?.selectedBrowser === browser && !win.__kaonShieldPaint) win.__kaonShieldPaint = win.setTimeout(() => { win.__kaonShieldPaint = 0; paintShield(win); }, 200);
    } catch {}
  },
};
const shieldCount = (browser) => shield.counts.get(browser) || { n: 0, hosts: {} };
const isWeb = (b) => /^https?:/.test(b.currentURI.spec);
const siteAllowed = (win, b) => { try { return ContentBlockingAllowList.includes(b); } catch { return false; } };

function paintShield(win) {
  const btn = win.document.getElementById('kaon-shield');
  if (!btn) return;
  const b = win.gBrowser.selectedBrowser, web = isWeb(b), off = !web || siteAllowed(win, b);
  const n = off ? 0 : shieldCount(b).n;
  btn.setAttribute('kaon-count', n > 999 ? '999+' : n ? String(n) : '');
  btn.toggleAttribute('kaon-off', off);
  btn.setAttribute('tooltiptext', !web ? 'Bouclier' : off ? 'Bouclier désactivé sur ce site' : `Bouclier : ${n} élément${n > 1 ? 's' : ''} bloqué${n > 1 ? 's' : ''} sur cette page`);
}

const SHIELD_OPTS = [
  ['ublock', 'Pubs et traqueurs', 'Bloque les publicités et le pistage sur tous les sites (uBlock Origin).'],
  ['dom.disable_open_during_load', 'Fenêtres surgissantes et redirections', 'Fenêtres et changements de page non demandés.'],
  ['cookiebanners.service.mode', 'Refuser les bandeaux cookies', 'Répond « Tout refuser » à votre place.', 1, 0],
  ['privacy.fingerprintingProtection', 'Anti-empreinte', 'Brouille les informations qui permettent de vous reconnaître.'],
  ['dom.security.https_only_mode', 'HTTPS uniquement', 'Connexion sécurisée automatique.'],
];
async function openShield(win) {
  const d = win.document, H = (tag, cls, txt) => { const x = d.createElementNS(XHTML, tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  let panel = d.getElementById('kaon-shield-panel');
  if (!panel) {
    panel = d.createXULElement('panel');
    panel.id = 'kaon-shield-panel'; panel.setAttribute('type', 'arrow'); panel.setAttribute('role', 'dialog');
    d.getElementById('mainPopupSet').append(panel);
  }
  const b = win.gBrowser.selectedBrowser, web = isWeb(b), allowed = web && siteAllowed(win, b);
  const ub = await AddonManager.getAddonByID('uBlock0@raymondhill.net');
  const active = web && !allowed && (ub?.isActive ?? false);
  const c = shieldCount(b), hosts = Object.entries(c.hosts).sort((x, y) => y[1] - x[1]);
  const box = H('div', 'ksh');
  // en-tête : site et protection sur ce site
  const head = H('div', 'ksh-head' + (active ? ' on' : ''));
  const info = H('div'); info.append(H('b', '', web ? b.currentURI.host.replace(/^www\./, '') : 'Nouvel onglet'),
    H('small', '', !web ? 'Page du navigateur' : !ub?.isActive ? 'Blocage désactivé partout' : allowed ? 'Protection contre le pistage désactivée sur ce site (uBlock reste actif)' : 'Protection activée'));
  const site = H('input', 'ksw'); site.type = 'checkbox'; site.checked = web && !allowed; site.disabled = !web; site.title = 'Protection contre le pistage sur ce site';
  site.onchange = () => {
    // exception du site (protection contre le pistage de Kaon) ; la page est rechargée
    if (site.checked) ContentBlockingAllowList.remove(b); else ContentBlockingAllowList.add(b);
    shield.counts.delete(b); panel.hidePopup(); win.setTimeout(() => b.reload(), 120);
  };
  head.append(H('span', 'ksh-ico'), info, site);
  box.append(head);
  if (web) {
    const count = H('div', 'ksh-count');
    count.append(H('b', '', String(active ? c.n : 0)), H('span', '', `élément${c.n > 1 ? 's' : ''} bloqué${c.n > 1 ? 's' : ''} sur cette page`));
    const list = H('div', 'ksh-list'); list.hidden = true;
    for (const [h, n] of hosts.slice(0, 30)) { const r = H('div', 'ksh-host'); r.append(H('span', '', h), H('b', '', String(n))); list.append(r); }
    if (hosts.length > 30) list.append(H('small', '', `et ${hosts.length - 30} autre(s) domaine(s)`));
    if (active && hosts.length) { const more = H('button', 'ksh-link', 'Détails'); more.onclick = () => { list.hidden = !list.hidden; more.textContent = list.hidden ? 'Détails' : 'Masquer'; }; count.append(more); }
    box.append(count, list);
  }
  // options générales
  const reload = H('div', 'ksh-reload'); reload.hidden = true;
  const rb = H('button', 'ksh-btn', 'Recharger'); rb.onclick = () => { panel.hidePopup(); b.reload(); };
  reload.append(H('span', '', 'Rechargez la page pour appliquer.'), rb);
  for (const [k, title, sub, on, offv] of SHIELD_OPTS) {
    const row = H('label', 'ksh-opt'); row.title = sub;
    const sw = H('input', 'ksw'); sw.type = 'checkbox';
    if (k === 'ublock') sw.checked = !!ub?.isActive;
    else sw.checked = on !== undefined ? Services.prefs.getIntPref(k, 0) === on : Services.prefs.getBoolPref(k, false);
    sw.onchange = async () => {
      try {
        if (k === 'ublock') await (sw.checked ? ub?.enable() : ub?.disable());
        else if (on !== undefined) { Services.prefs.setIntPref(k, sw.checked ? on : offv); if (k === 'cookiebanners.service.mode') Services.prefs.setIntPref(k + '.privateBrowsing', sw.checked ? on : offv); }
        else { Services.prefs.setBoolPref(k, sw.checked); if (k === 'privacy.fingerprintingProtection') Services.prefs.setBoolPref(k + '.pbmode', sw.checked); }
      } catch (e) { Cu.reportError(e); sw.checked = !sw.checked; return; } // refusé : l'interrupteur reprend sa position
      reload.hidden = false;
    };
    row.append(H('b', '', title), sw);
    box.append(row);
  }
  box.append(reload);
  const foot = H('div', 'ksh-foot');
  const settings = H('button', 'ksh-link', 'Paramètres'); settings.onclick = () => { panel.hidePopup(); win.openPreferences('privacy'); };
  const boost = H('button', 'ksh-link', 'Personnaliser ce site'); boost.hidden = !web; boost.onclick = () => { panel.hidePopup(); openBoost(win); };
  foot.append(H('small', '', `${shield.total.toLocaleString('fr-FR')} bloqué${shield.total > 1 ? 's' : ''} au total`), boost, settings);
  box.append(foot);
  panel.replaceChildren(box);
  panel.openPopup(d.getElementById('kaon-shield') || d.getElementById('urlbar-container') || d.getElementById('nav-bar'), 'bottomright topright', 0, 0, false);
}
function watchShield(win) {
  if (!win.gBrowser) return;
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, req, loc, flags) {
      if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      shield.counts.delete(browser); // nouvelle page : compteur à zéro
      if (win.gBrowser.selectedBrowser === browser) paintShield(win);
    },
  });
  win.gBrowser.tabContainer.addEventListener('TabSelect', () => paintShield(win));
  paintShield(win);
}

// ---------- Palette Ctrl+K (comme l'ancien Kaon) ----------
// Onglets ouverts (tous les espaces), actions et réglages, favoris, historique et recherche web, au clavier.
const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function paletteActions(win) {
  const cmd = (id) => () => win.document.getElementById(id)?.doCommand();
  return [
    ['Nouvel onglet', 'Ctrl+T', () => win.BrowserCommands.openTab()],
    ['Nouvelle fenêtre', 'Ctrl+N', () => win.OpenBrowserWindow()],
    ['Nouvelle fenêtre privée', 'Ctrl+Maj+N', () => win.OpenBrowserWindow({ private: true })],
    ['Nouvelle fenêtre privée avec Tor', '', () => { const w = Cu.waiveXrays(win.OpenBrowserWindow({ private: true })); w.addEventListener('load', () => w.delayedStartupPromise.then(() => setTor(w, true)), { once: true }); }],
    ['Nouvel espace', '', () => addSpace(win)],
    ['Rechercher un onglet ouvert ou fermé récemment', 'Ctrl+Maj+A', () => win.setTimeout(() => openPalette(win, 'tabs'), 0)],
    ['Écran partagé', 'Ctrl+Maj+S', () => ACTIONS['kaon-split'](win)],
    ['Onglets verticaux', '', () => ACTIONS['kaon-vtabs'](win)],
    ['Toujours au premier plan', 'Ctrl+Maj+P', () => ACTIONS['kaon-ontop'](win)],
    ['Mode compact', 'Ctrl+Maj+K', () => ACTIONS['kaon-compact'](win)],
    ['Détacher une zone en mini-fenêtre', '', () => selectZone(win)],
    ['Bouclier', '', () => openShield(win)],
    ['Personnaliser ce site (CSS)', '', () => openBoost(win)],
    [Services.prefs.getBoolPref('kaon.forceDark', false) ? 'Ne plus forcer le thème sombre sur les sites' : 'Forcer le thème sombre sur les sites', '', () => Services.prefs.setBoolPref('kaon.forceDark', !Services.prefs.getBoolPref('kaon.forceDark', false))],
    ['Incrustation vidéo', 'Alt+P', cmd('View:PictureInPicture')],
    ['Mode lecture', 'F9', cmd('View:ReaderView')],
    ['Rechercher dans la page', 'Ctrl+F', () => win.gLazyFindCommand('onFindCommand')],
    ['Imprimer', 'Ctrl+P', cmd('cmd_print')],
    ['Plein écran', 'F11', () => win.BrowserCommands.fullScreen()],
    ['Historique', 'Ctrl+H', () => win.SidebarController.toggle('viewHistorySidebar')],
    ['Téléchargements', 'Ctrl+J', () => win.BrowserCommands.downloadsUI()],
    ['Favoris', 'Ctrl+Maj+O', () => win.PlacesCommandHook.showPlacesOrganizer('AllBookmarks')],
    ['Mots de passe', '', () => win.openTrustedLinkIn('about:logins', 'tab')],
    ['Extensions', '', () => win.BrowserAddonUI.openAddonsMgr('addons://list/extension')],
    ['Effacer les données de navigation', 'Ctrl+Maj+Suppr', () => win.Sanitizer.showUI(win)],
    ['Paramètres', 'Ctrl+,', () => win.openPreferences()],
    ['Paramètres : vie privée et sécurité', '', () => win.openPreferences('privacy')],
    ['Paramètres : recherche', '', () => win.openPreferences('search')],
    ['Paramètres : mots de passe', '', () => win.openPreferences('privacy-logins')],
  ];
}
async function placesMatches(words) {
  const out = { bm: [], hist: [] };
  if (!words.length) return out;
  const db = await PlacesUtils.promiseDBConnection();
  // filtre fait ici, sans accents (« cafe » trouve « café ») ; seules les adresses web s'ouvrent depuis la palette
  const ok = (url, title) => /^https?:/i.test(url) && words.every((w) => norm(title + ' ' + url).includes(w));
  for (const r of await db.executeCached('SELECT p.url, COALESCE(b.title, p.title) AS title FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk ORDER BY p.frecency DESC LIMIT 2000')) {
    const url = r.getResultByName('url'), title = r.getResultByName('title') || '';
    if (out.bm.length < 8 && ok(url, title)) out.bm.push({ url, title });
  }
  for (const r of await db.executeCached('SELECT p.url, p.title FROM moz_places p WHERE p.visit_count > 0 AND p.hidden = 0 ORDER BY p.frecency DESC LIMIT 3000')) {
    const url = r.getResultByName('url'), title = r.getResultByName('title') || '';
    if (out.hist.length < 8 && ok(url, title)) out.hist.push({ url, title });
  }
  return out;
}
// mode « tabs » (Ctrl+Maj+A) : seulement les onglets ouverts (tous les espaces) et les onglets fermés récemment
function openPalette(win, mode) {
  const d = win.document, tabsOnly = mode === 'tabs';
  if (d.getElementById('kaon-cmdk')) return d.getElementById('kaon-cmdk-in').focus();
  const H = (tag, cls, txt) => { const x = d.createElementNS(XHTML, tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  const back = H('div'); back.id = 'kaon-cmdk';
  const box = H('div', 'kcmd-box');
  const input = H('input', 'kcmd-in'); input.id = 'kaon-cmdk-in'; input.placeholder = tabsOnly ? 'Rechercher un onglet ouvert ou fermé récemment…' : 'Rechercher un onglet, une action, un favori ou sur le web…';
  const list = H('div', 'kcmd-list');
  box.append(input, list); back.append(box);
  d.documentElement.append(back);
  let items = [], sel = 0, gen = 0;
  const close = () => { back.remove(); win.gBrowser.selectedBrowser.focus(); };
  const host = (u) => { try { const x = new URL(u); return x.protocol === 'moz-extension:' ? 'Kaon' : x.hostname.replace(/^www\./, ''); } catch { return u; } }; // pas d'identifiant interne de l'extension
  const go = (url, newTab) => (newTab ? win.gBrowser.addTrustedTab(url, { inBackground: false }) : win.gBrowser.selectedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
  const paint = () => {
    list.replaceChildren(...items.map((it, i) => {
      const r = H('div', 'kcmd-row' + (i === sel ? ' on' : ''));
      const ico = it.icon ? Object.assign(H('img', 'kcmd-ico'), { src: it.icon }) : H('span', 'kcmd-ico kcmd-' + it.kindId);
      const txt = H('div'); txt.append(H('b', '', it.title), H('small', '', it.sub || ''));
      r.append(ico, txt, H('span', 'kcmd-kind', it.kind));
      r.onmousemove = () => { if (sel !== i) { sel = i; paint(); } };
      r.onclick = (e) => run(i, e.ctrlKey);
      return r;
    }));
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
  };
  const run = (i, newTab) => { const it = items[i]; if (!it) return; close(); it.run(newTab); };
  const render = async () => {
    const raw = input.value.trim(), q = norm(raw), words = q.split(/\s+/).filter(Boolean), my = ++gen;
    const hit = (...t) => { const s = norm(t.join(' ')); return words.every((w) => s.includes(w)); };
    const next = [];
    for (const t of win.gBrowser.tabs) {
      const u = t.linkedBrowser.currentURI.spec;
      if (t.closing || /^about:(newtab|home|blank)/.test(u) || !hit(t.label, u)) continue;
      next.push({ kind: 'Onglet', kindId: 'tab', title: t.label, sub: host(u), icon: t.image || '', run: () => { if (t.__kaonSpace && t.__kaonSpace !== curSpace(win)) switchSpace(win, t.__kaonSpace); win.gBrowser.selectedTab = t; } });
    }
    if (tabsOnly) {
      let closed = [];
      try { closed = win.SessionStore.getClosedTabDataForWindow(win); } catch (e) { Cu.reportError(e); }
      for (const c of closed) {
        const e = c.state?.entries?.[(c.state.index || 1) - 1], u = e?.url || '';
        if (!u || !hit(c.title, u)) continue;
        next.push({ kind: 'Fermé', kindId: 'hist', title: c.title || u, sub: host(u), run: () => win.SessionStore.undoCloseById(c.closedId, true, win) });
      }
      items = next.slice(0, 60); sel = 0; return paint();
    }
    for (const [label, kbd, fn] of paletteActions(win)) if (!q || hit(label)) next.push({ kind: 'Action', kindId: 'act', title: label, sub: kbd, run: fn });
    if (q) {
      const p = PrivateBrowsingUtils.isWindowPrivate(win) ? { bm: [], hist: [] } : await placesMatches(words).catch(() => ({ bm: [], hist: [] }));
      if (my !== gen) return;
      for (const b of p.bm) next.push({ kind: 'Favori', kindId: 'bm', title: b.title || b.url, sub: host(b.url), run: (nt) => go(b.url, nt) });
      for (const h of p.hist) if (!p.bm.some((b) => b.url === h.url)) next.push({ kind: 'Historique', kindId: 'hist', title: h.title || h.url, sub: host(h.url), run: (nt) => go(h.url, nt) });
      const looksUrl = /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(raw) || /^https?:\/\//i.test(raw);
      next.push({ kind: 'Web', kindId: 'web', title: looksUrl ? `Aller sur ${raw}` : `Rechercher « ${raw} »`, sub: 'Entrée',
        run: async (nt) => go(looksUrl ? (/^https?:/i.test(raw) ? raw : 'https://' + raw) : (await SearchService.getDefault()).getSubmission(raw).uri.spec, nt) }); // moteur choisi dans Kaon
    }
    items = next.slice(0, 40); sel = 0; paint();
  };
  let typing = 0; input.oninput = () => { win.clearTimeout(typing); typing = win.setTimeout(render, 120); }; // une recherche dans l'historique par pause de frappe, pas par touche
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel, e.ctrlKey); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  back.onmousedown = (e) => { if (e.target === back) close(); };
  render();
  input.focus();
}

function paintTor(win) {
  const box = win.document.getElementById('kaon-torbox');
  if (!box) return;
  const on = !!win.__kaonTor, st = on ? tor.state : 'off';
  win.document.documentElement.toggleAttribute('kaon-tor', on); // thème Tor de la fenêtre
  const [btn, state, renew] = box.children;
  btn.classList.toggle('active', on);
  btn.title = on ? 'Désactiver Tor dans cette fenêtre' : 'Faire passer cette fenêtre privée par le réseau Tor';
  state.hidden = !on;
  state.dataset.state = st;
  state.textContent = st === 'ready' ? 'Connecté à Tor' : st === 'starting' ? `Connexion… ${tor.pct} %` : st === 'installing' ? 'Téléchargement de Tor…' : 'Tor indisponible';
  state.title = st === 'ready' ? 'Les sites ne voient pas votre adresse IP.' : st === 'error' ? `${tor.message}. Le trafic de cette fenêtre est bloqué.` : 'Le trafic de cette fenêtre est bloqué jusqu\'à la connexion.';
  renew.hidden = !(on && st === 'ready');
}
function setupTorBox(win, tries = 0) {
  if (!PrivateBrowsingUtils.isWindowPrivate(win) || win.document.getElementById('kaon-torbox')) return;
  if (!win.document.getElementById('TabsToolbar')?.querySelector('.toolbar-items')) { if (tries < 20) win.setTimeout(() => setupTorBox(win, tries + 1), 250); return; }
  const d = win.document, H = (tag, cls, txt) => { const x = d.createElementNS(XHTML, tag); x.className = cls; if (txt) x.textContent = txt; return x; };
  const box = H('div', ''); box.id = 'kaon-torbox';
  const btn = pillButton(d, 'kaon-pill kaon-torbtn', 'Tor');
  const state = H('span', 'kaon-pill kaon-torstate');
  const renew = pillButton(d, 'kaon-torrenew', '↻'); renew.title = 'Nouvelle identité : nouveaux circuits Tor, données privées effacées';
  btn.onclick = async () => { if (btn.hasAttribute('busy')) return; btn.setAttribute('busy', 'true'); try { await setTor(win, !win.__kaonTor); } finally { btn.removeAttribute('busy'); } };
  renew.onclick = async () => { try { await torNewIdentity(); for (const b of win.gBrowser.browsers) b.reload(); } catch (e) { Cu.reportError(e); } };
  box.append(btn, state, renew);
  // zone « non déplaçable » : sinon Windows prend le clic pour déplacer la fenêtre. Posée en style direct, car Firefox
  // ignore cette propriété dans une feuille d'extension.
  box.style.setProperty('-moz-window-dragging', 'no-drag');

  d.getElementById('TabsToolbar').querySelector('.toolbar-items').after(box);
  placePills(win);
  watchTorFP(win);
  paintTor(win);
}

// Pages d'accueil de Firefox (about:home, about:privatebrowsing) remplacées par la page Kaon dès qu'elles s'affichent
// Réinitialisation complète : Kaon se ferme, un petit script Windows attend sa fermeture, déplace TOUT le contenu du profil
// dans un dossier « <profil>.ancien-<date> » à côté (rien n'est détruit), puis relance Kaon sur le profil vide.
async function resetAll() {
  const prof = PathUtils.profileDir;
  // garde-fous : un vrai profil Kaon (prefs.js présent), jamais un dossier racine ou un dossier personnel entier
  if (!(await IOUtils.exists(PathUtils.join(prof, 'prefs.js'))) || prof.split(/[\\/]/).filter(Boolean).length < 3) throw new Error('Profil introuvable.');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const backup = `${prof}.ancien-${stamp}`;
  const exe = Services.dirsvc.get('XREExeF', Ci.nsIFile).path;
  const script = PathUtils.join(PathUtils.tempDir, `kaon-reset-${stamp}.ps1`);
  // chemins passés en arguments (jamais insérés dans le texte du script) : aucun problème d'apostrophes ou d'espaces
  await IOUtils.writeUTF8(script, [
    'param([int]$KaonPid, [string]$Prof, [string]$Backup, [string]$Exe)',
    'try { Wait-Process -Id $KaonPid -Timeout 60 -ErrorAction SilentlyContinue } catch {}',
    'if (Get-Process -Id $KaonPid -ErrorAction SilentlyContinue) { exit 1 }', // Kaon toujours ouvert : on ne touche à rien
    'Start-Sleep -Seconds 3',
    'New-Item -ItemType Directory -Force -Path $Backup | Out-Null',
    'foreach ($f in Get-ChildItem -LiteralPath $Prof -Force) { for ($i = 0; $i -lt 10; $i++) { try { Move-Item -LiteralPath $f.FullName -Destination $Backup -Force -ErrorAction Stop; break } catch { Start-Sleep -Seconds 1 } } }',
    'Start-Process -FilePath $Exe -ArgumentList @("-new-instance", "-profile", "`"$Prof`"")',
    'Remove-Item -LiteralPath $PSCommandPath -Force',
  ].join('\r\n'));
  const ps = new FileUtils.File(PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess); // processus indépendant : il survit à la fermeture de Kaon
  proc.init(ps);
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, String(Services.appinfo.processID), prof, backup, exe];
  proc.runw(false, args, args.length);
  Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
}
// Bibliothèque (historique, téléchargements, étiquettes, marque-pages) dans un onglet plutôt qu'une fenêtre à part :
// « Afficher tous les téléchargements », Ctrl+J, « Gérer les marque-pages », Ctrl+Maj+H… Les vidéos de Kaon y figurent aussi.
const LIBRARY = 'chrome://browser/content/places/places.xhtml';
let kaonCss = '';
function libraryInTab(win, item) {
  // fenêtre privée : la page des téléchargements privés (la Bibliothèque montre l'historique normal)
  if (PrivateBrowsingUtils.isWindowPrivate(win) && item === 'Downloads') return win.switchToTabHavingURI('about:downloads', true, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  let tab = win.gBrowser.tabs.find((t) => t.__kaonLibrary || t.linkedBrowser.currentURI.spec === LIBRARY);
  if (!tab) (tab = win.gBrowser.addTab(LIBRARY, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })).__kaonLibrary = true;
  win.gBrowser.selectedTab = tab;
  // la page se charge dans le processus de Kaon : thème Kaon et rubrique demandée dès qu'elle est prête
  let tries = 0;
  const ready = () => {
    const w = tab.linkedBrowser.contentWindow;
    if (!w?.PlacesOrganizer?._places) { if (tries++ < 50) win.setTimeout(ready, 100); return; }
    if (!w.__kaonTheme && kaonCss) { w.__kaonTheme = true; w.windowUtils.loadSheetUsingURIString(kaonCss, w.windowUtils.AUTHOR_SHEET); try { applyAccent(Cu.waiveXrays(w)); } catch {} }
    if (item) try { w.PlacesOrganizer.selectLeftPaneContainerByHierarchy(item); } catch (e) { Cu.reportError(e); }
  };
  ready();
}
function downloadsInTab(win) {
  if (!win.BrowserCommands || !win.PlacesCommandHook) return;
  win.BrowserCommands.downloadsUI = () => libraryInTab(win, 'Downloads');
  win.PlacesCommandHook.showPlacesOrganizer = (item) => libraryInTab(win, item ?? 'AllBookmarks');
  if (Array.isArray(win.gInitialPages) && !win.gInitialPages.includes(LIBRARY)) win.gInitialPages.push(LIBRARY); // barre d'adresse vide sur cet onglet
}
function kaonStartPage(win) {
  if (!win.gBrowser) return;
  // adresse de la page Kaon elle-même : au démarrage, Firefox ne sait pas encore que Kaon remplace sa page Nouvel onglet
  const kaonPage = WebExtensionPolicy.getByID('kaon-core@kaon.local')?.getURL('newtab.html') || win.AboutNewTab.newTabURL;
  if (!/^moz-extension:/.test(kaonPage)) return; // page Kaon introuvable : on ne remplace rien (sinon boucle sans fin)
  const swap = (browser) => { try { browser.loadURI(Services.io.newURI(kaonPage), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(), loadFlags: Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY }); } catch (e) { Cu.reportError(e); } };
  const FIREFOX_PAGES = /^about:(privatebrowsing|home|welcome|newtab)(#|\?|$)/; // about:newtab : page Firefox affichée avant que Kaon soit prêt
  const scan = () => { for (const b of win.gBrowser.browsers) if (FIREFOX_PAGES.test(b.currentURI.spec)) swap(b); };
  scan();
  for (const ms of [500, 1500, 4000]) win.setTimeout(scan, ms); // la première page peut se charger juste après le démarrage de Kaon
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, request, location) {
      if (progress.isTopLevel && FIREFOX_PAGES.test(location.spec)) win.setTimeout(() => swap(browser), 0);
    },
  });
}
// ---------- Espaces de travail (comme l'ancien Kaon) ----------
// Pastilles à gauche des onglets : chaque onglet appartient à un espace, seuls ceux de l'espace actif sont affichés.
// Liste des espaces dans la préférence kaon.spaces ; espace de chaque onglet gardé par la restauration de session.
const { SessionStore } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStore.sys.mjs');
const SPACE_COLORS = ['#8b7bff', '#4ade80', '#f472b6', '#38bdf8', '#fbbf24', '#fb7185'];
const XHTML = 'http://www.w3.org/1999/xhtml';
// Boutons natifs (toolbarbutton) : Windows les exclut du déplacement de fenêtre, un seul clic suffit (comme le « + » des onglets)
function pillButton(d, cls, label) {
  const b = d.createXULElement('toolbarbutton'); b.className = cls; b.setAttribute('label', label);
  Object.defineProperty(b, 'title', { set: (v) => b.setAttribute('tooltiptext', v), get: () => b.getAttribute('tooltiptext') }); // info-bulle XUL
  return b;
}
function spacesList() {
  try { const l = JSON.parse(Services.prefs.getStringPref('kaon.spaces', '')); if (Array.isArray(l) && l.length) return l; } catch {}
  return [{ id: 1, name: 'Perso' }];
}
const saveSpaces = (l) => Services.prefs.setStringPref('kaon.spaces', JSON.stringify(l));
const tabSpace = (tab, def) => +SessionStore.getCustomTabValue(tab, 'kaonSpace') || def;
const setTabSpace = (tab, id) => SessionStore.setCustomTabValue(tab, 'kaonSpace', String(id));
const allBrowserWindows = () => [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => w.__kaon && !w.closed);

function curSpace(win) {
  const l = spacesList();
  if (!l.some((s) => s.id === win.__kaonSpace)) win.__kaonSpace = l.some((s) => s.id === Services.prefs.getIntPref('kaon.spaces.current', 0)) ? Services.prefs.getIntPref('kaon.spaces.current', 0) : l[0].id;
  return win.__kaonSpace;
}

// Affiche les onglets de l'espace actif, cache les autres
function applySpace(win) {
  if (PrivateBrowsingUtils.isWindowPrivate(win)) return;
  const g = win.gBrowser, cur = curSpace(win), first = spacesList()[0].id, ids = new Set(spacesList().map((s) => s.id));
  for (const t of g.tabs) { let s = tabSpace(t, 0); if (!ids.has(s)) { s = first; setTabSpace(t, s); } t.__kaonSpace = s; }
  const mine = g.tabs.filter((t) => t.__kaonSpace === cur && !t.closing);
  if (!mine.length) { const t = g.addTrustedTab(win.BROWSER_NEW_TAB_URL); setTabSpace(t, cur); t.__kaonSpace = cur; mine.push(t); }
  if (g.selectedTab.__kaonSpace !== cur && !g.selectedTab.pinned) g.selectedTab = mine.slice().sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  for (const t of g.tabs) (t.__kaonSpace === cur ? g.showTab(t) : g.hideTab(t));
  paintSpaces(win);
}
function switchSpace(win, id) { win.__kaonSpace = id; Services.prefs.setIntPref('kaon.spaces.current', id); applySpace(win); }
function addSpace(win) {
  const l = spacesList(), id = Math.max(0, ...l.map((s) => s.id)) + 1;
  l.push({ id, name: 'Espace ' + id }); saveSpaces(l); switchSpace(win, id);
  for (const w of allBrowserWindows()) if (w !== win) paintSpaces(w);
}
function renameSpace(win, id) {
  const l = spacesList(), s = l.find((x) => x.id === id), v = { value: s.name };
  if (Services.prompt.prompt(win, 'Renommer l\'espace', 'Nom de l\'espace :', v, null, {}) && v.value.trim()) { s.name = v.value.trim().slice(0, 30); saveSpaces(l); }
  for (const w of allBrowserWindows()) paintSpaces(w);
}
function deleteSpace(win, id) {
  const l = spacesList();
  if (l.length < 2) return;
  const tabs = win.gBrowser.tabs.filter((t) => tabSpace(t, 0) === id && !t.pinned);
  if (tabs.length && !Services.prompt.confirm(win, 'Supprimer l\'espace', `Supprimer « ${l.find((s) => s.id === id).name} » et fermer ses ${tabs.length} onglet(s) ?`)) return;
  saveSpaces(l.filter((s) => s.id !== id));
  applySpace(win);
  win.gBrowser.removeTabs(tabs);
  for (const w of allBrowserWindows()) if (w !== win) applySpace(w);
}
function moveTabToSpace(win, tab, id) { setTabSpace(tab, id); tab.__kaonSpace = id; applySpace(win); }

function paintSpaces(win) {
  const box = win.document.getElementById('kaon-spaces');
  if (!box) return;
  const d = win.document, cur = curSpace(win);
  box.replaceChildren();
  if (PrivateBrowsingUtils.isWindowPrivate(win)) {
    const p = d.createElementNS(XHTML, 'span');
    p.className = 'kaon-pill kaon-private';
    p.textContent = 'Navigation privée';
    p.title = 'Navigation privée : ni historique, ni cookies, ni mots de passe conservés';
    return box.append(p);
  }
  spacesList().forEach((s, i) => {
    const b = pillButton(d, 'kaon-pill kaon-space' + (s.id === cur ? ' active' : ''), s.name);
    b.style.setProperty('--dot', SPACE_COLORS[i % SPACE_COLORS.length]);
    // contenu propre : point de couleur, nom, croix de fermeture (visible au survol)
    const name = d.createXULElement('label'); name.className = 'kaon-space-name'; name.setAttribute('value', s.name);
    const x = d.createXULElement('image'); x.className = 'kaon-space-x'; x.setAttribute('tooltiptext', 'Supprimer l\'espace et ses onglets');
    x.hidden = spacesList().length < 2;
    b.append(name, x);
    x.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); deleteSpace(win, s.id); });
    b.title = 'Double-clic : renommer · Clic droit : menu · Déposez un onglet ici pour l\'y déplacer';
    b.onclick = (e) => { if (!e.target.classList?.contains('kaon-space-x')) switchSpace(win, s.id); };
    b.ondblclick = () => renameSpace(win, s.id);
    // clic droit : menu de l'espace (et pas celui de la barre d'outils)
    b.setAttribute('context', '');
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); spaceMenu(win, s.id).openPopupAtScreen(e.screenX, e.screenY, true); }, true);
    b.ondragover = (e) => { if (e.dataTransfer.types.includes('application/x-moz-tabbrowser-tab')) { e.preventDefault(); b.classList.add('drop'); } };
    b.ondragleave = () => b.classList.remove('drop');
    b.ondrop = (e) => {
      e.preventDefault(); b.classList.remove('drop');
      const tab = e.dataTransfer.mozGetDataAt('application/x-moz-tabbrowser-tab', 0);
      if (tab && Cu.waiveXrays(tab.ownerDocument.defaultView) === win) moveTabToSpace(win, tab, s.id);
    };
    box.append(b);
  });
  const add = pillButton(d, 'kaon-pill add', '+'); add.title = 'Nouvel espace';
  add.onclick = () => addSpace(win);
  box.append(add);
}
function spaceMenu(win, id) {
  const d = win.document;
  d.getElementById('kaon-space-menu')?.remove();
  const pop = d.createXULElement('menupopup'); pop.id = 'kaon-space-menu';
  const item = (label, fn, disabled) => { const m = d.createXULElement('menuitem'); m.setAttribute('label', label); if (disabled) m.setAttribute('disabled', 'true'); m.addEventListener('command', fn); pop.append(m); };
  item('Renommer', () => renameSpace(win, id));
  item('Supprimer l\'espace et ses onglets', () => deleteSpace(win, id), spacesList().length < 2);
  d.getElementById('mainPopupSet').append(pop);
  return pop;
}

function setupSpaces(win, tries = 0) {
  const d = win.document, bar = d.getElementById('TabsToolbar');
  // la barre d'onglets peut ne pas être encore construite : on réessaie un peu plus tard
  if (!bar?.querySelector('.toolbar-items')) { if (tries < 20) win.setTimeout(() => setupSpaces(win, tries + 1), 250); else Cu.reportError('Kaon : barre d\'onglets introuvable, tentatives : ' + tries + ', ' + win.location.href); return; }
  if (d.getElementById('kaon-spaces')) return;
  const box = d.createElementNS(XHTML, 'div'); box.id = 'kaon-spaces';
  bar.querySelector('.toolbar-items').before(box);
  placePills(win);
  // zone « non déplaçable » : sinon Windows prend le clic pour déplacer la fenêtre. Posée en style direct, car Firefox
  // ignore cette propriété dans une feuille d'extension.
  box.style.setProperty('-moz-window-dragging', 'no-drag');

  // menu clic droit d'un onglet : « Déplacer vers l'espace »
  const ctx = d.getElementById('tabContextMenu');
  if (ctx && !PrivateBrowsingUtils.isWindowPrivate(win)) {
    const menu = d.createXULElement('menu'); menu.id = 'kaon-move-space'; menu.setAttribute('label', 'Déplacer vers l\'espace');
    const pop = d.createXULElement('menupopup'); menu.append(pop);
    const at = ctx.querySelector('#context_moveTabOptions'); if (at) at.before(menu); else ctx.prepend(menu); // before() renvoie undefined : pas de ??
    ctx.addEventListener('popupshowing', (e) => {
      if (e.target !== ctx) return;
      const tab = win.TabContextMenu.contextTab, others = spacesList().filter((s) => s.id !== tabSpace(tab, 0));
      menu.hidden = !others.length;
      pop.replaceChildren(...others.map((s) => { const m = d.createXULElement('menuitem'); m.setAttribute('label', s.name); m.addEventListener('command', () => moveTabToSpace(win, tab, s.id)); return m; }));
    });
  }
  // nouvel onglet : dans l'espace actif ; onglets restaurés : on réapplique l'espace
  win.gBrowser.tabContainer.addEventListener('TabOpen', (e) => { if (!tabSpace(e.target, 0)) { setTabSpace(e.target, curSpace(win)); e.target.__kaonSpace = curSpace(win); } });
  win.addEventListener('SSWindowRestored', () => applySpace(win));
  let apT = 0; // restauration de nombreux onglets : un seul passage regroupé
  win.gBrowser.tabContainer.addEventListener('SSTabRestored', () => { win.clearTimeout(apT); apT = win.setTimeout(() => applySpace(win), 150); });
  // onglets d'une fenêtre neuve (popup, onglet détaché) : dans l'espace actif, sinon ils seraient cachés derrière un onglet vide
  for (const t of win.gBrowser.tabs) if (!tabSpace(t, 0)) { setTabSpace(t, curSpace(win)); t.__kaonSpace = curSpace(win); }
  applySpace(win);
  paintSpaces(win);
}

// Pastilles (espaces, Tor) : barre d'onglets en mode horizontal, barre de navigation en mode vertical (la barre d'onglets y est masquée)
// menu clic droit d'un onglet : « Ouvrir dans une fenêtre privée » (comme l'ancien Kaon), absent des fenêtres privées
function privateTabMenu(win) {
  const d = win.document, ctx = d.getElementById('tabContextMenu');
  if (!ctx || d.getElementById('kaon-tab-private') || PrivateBrowsingUtils.isWindowPrivate(win)) return;
  const m = d.createXULElement('menuitem'); m.id = 'kaon-tab-private'; m.setAttribute('label', 'Ouvrir dans une fenêtre privée');
  const at = d.getElementById('context_openTabInWindow'); if (at) at.after(m); else ctx.prepend(m);
  ctx.addEventListener('popupshowing', (e) => {
    if (e.target !== ctx) return;
    m.hidden = !/^https?:/i.test(win.TabContextMenu.contextTab?.linkedBrowser.currentURI.spec || '');
  });
  m.addEventListener('command', () => win.openTrustedLinkIn(win.TabContextMenu.contextTab.linkedBrowser.currentURI.spec, 'window', { private: true }));
}
function placePills(win) {
  const d = win.document, vt = Services.prefs.getBoolPref('sidebar.verticalTabs', false);
  const spaces = d.getElementById('kaon-spaces'), torbox = d.getElementById('kaon-torbox');
  if (vt) {
    const nav = d.getElementById('nav-bar');
    if (spaces) nav.prepend(spaces);
    if (torbox) (spaces || nav.firstChild).after(torbox);
  } else {
    const items = d.getElementById('TabsToolbar')?.querySelector('.toolbar-items');
    if (!items) return;
    if (spaces) items.before(spaces);
    if (torbox) items.after(torbox);
  }
  d.documentElement.toggleAttribute('kaon-vtabs', vt);
}

// ---------- Couleur d'accent (comme l'ancien Kaon) : préférence kaon.accent, appliquée à toutes les fenêtres ----------
// Thème de Kaon (kaon.theme + accent, barre, arrondis), appliqué à chaque fenêtre : voir themes.js
const THEME_PREFS = ['kaon.theme', 'kaon.accent', 'kaon.theme.tb', 'kaon.theme.nt', 'kaon.theme.radius'];
let kaonThemeLib = null;
function themeTokens() {
  if (!kaonThemeLib) { kaonThemeLib = {}; Services.scriptloader.loadSubScript('resource://builtin-addons/kaon-core/themes.js', kaonThemeLib); }
  const p = {};
  for (const n of THEME_PREFS) {
    const t = Services.prefs.getPrefType(n);
    // accent : seulement s'il a été choisi (sinon celui du thème)
    if (n === 'kaon.accent' && !Services.prefs.prefHasUserValue(n)) continue;
    p[n] = t === Services.prefs.PREF_INT ? Services.prefs.getIntPref(n) : t === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(n) : undefined;
  }
  return kaonThemeLib.KaonTheme.tokens(p);
}
function applyAccent(win) {
  const k = themeTokens(), root = win.document.documentElement, set = (n, v) => root.style.setProperty(n, v);
  set('--k-accent', k.accent); set('--k-accent2', k.accent2); set('--k-accent-ink', k.ink); set('--k-accent-bg', k.accent);
  set('--k-r-sm', k.radius + 'px'); set('--k-r-md', Math.round(k.radius * 1.5) + 'px'); set('--k-r-lg', k.radius * 2 + 'px');
  // fenêtres privées : elles gardent leur propre teinte (reconnaissables d'un coup d'œil)
  root.toggleAttribute('kaon-round', k.radius >= 12); root.toggleAttribute('kaon-bubble', k.radius >= 18);
  if (PrivateBrowsingUtils.isWindowPrivate(win)) { root.style.colorScheme = 'dark'; if (win.document.documentElement.getAttribute('windowtype') === 'navigator:browser') windowCorners(win, k.radius, '#3a2a52'); return; }
  for (const [n, v] of [['bg', k.bg], ['s1', k.s1], ['s2', k.s2], ['s3', k.s3], ['s4', k.s4], ['line', k.line], ['line-soft', kaonThemeLib.KaonTheme.mix(k.line, k.bg, 0.4)], ['text', k.text], ['muted', k.muted]]) set('--k-' + n, v);
  set('--k-toolbox-bg', k.tbFlat); set('--k-toolbar-bg', k.tbImage === 'none' ? k.tbFlat : 'transparent'); set('--k-tb-image', k.tbImage);
  root.style.colorScheme = k.dark ? 'dark' : 'light'; // menus, barres de défilement et champs natifs suivent le thème
  // les sites (prefers-color-scheme : YouTube, etc.) suivent le thème Kaon : 0 = sombre, 1 = clair
  // kaon.forceDark : sites toujours en sombre, même avec un thème Kaon clair
  Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override', k.dark || Services.prefs.getBoolPref('kaon.forceDark', false) ? 0 : 1);
  if (win.document.documentElement.getAttribute('windowtype') === 'navigator:browser') windowCorners(win, k.radius, k.line);
  root.toggleAttribute('kaon-round', k.radius >= 12); root.toggleAttribute('kaon-bubble', k.radius >= 18);
  root.toggleAttribute('kaon-light', !k.dark);
}

// ---------- Mise en veille des onglets inactifs (comme l'ancien Kaon) ----------
// Toutes les minutes : un onglet non affiché depuis kaon.sleep.minutes est déchargé (sa page est rechargée au retour).
// Jamais l'onglet affiché, un onglet épinglé, qui joue du son, en incrustation vidéo ou en écran partagé.
function sleepTabs() {
  const span = Math.max(1, Services.prefs.getIntPref('kaon.sleep.minutes', 30)) * 60000, limit = Date.now() - span;
  let next = Date.now() + span; // aucun onglet candidat : nouvelle vérification dans une durée de veille
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const g = Cu.waiveXrays(w).gBrowser;
    if (!g) continue;
    for (const t of g.tabs) {
      if (t.selected || t.pinned || !t.linkedPanel || t.linkedBrowser.currentURI.spec === LIBRARY || t.soundPlaying || t.pictureinpicture || t.splitview || t.hasAttribute('busy')) continue;
      if ((t.lastAccessed || Date.now()) > limit) { next = Math.min(next, (t.lastAccessed || Date.now()) + span); continue; }
      try { g.discardBrowser(t); } catch (e) { Cu.reportError(e); }
    }
  }
  return next;
}
let sleepTimer = 0;
function scheduleSleep() {
  clearTimeout(sleepTimer); sleepTimer = 0;
  if (!Services.prefs.getBoolPref('kaon.sleep.enabled', true)) return; // réglage coupé : aucun minuteur
  sleepTimer = setTimeout(scheduleSleep, Math.max(60000, sleepTabs() - Date.now()));
}

// ---------- Archivage des onglets inutilisés ----------
// kaon.archive.hours (0 = jamais) : toutes les 30 min, les onglets non affichés depuis ce délai sont fermés.
// Fermés normalement : récupérables par Ctrl+Maj+T et la recherche d'onglets (Ctrl+Maj+A).
function archiveTabs() {
  const ms = Services.prefs.getIntPref('kaon.archive.hours', 0) * 3600e3;
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const g = Cu.waiveXrays(w).gBrowser;
    if (!g) continue;
    const cands = g.tabs.filter((t) => !t.closing).map((t) => ({
      tab: t, pinned: t.pinned, selected: t.selected, soundPlaying: t.soundPlaying, lastAccessed: t.lastAccessed, busy: t.hasAttribute('busy'),
      // incrustation, écran partagé, Bibliothèque, ou page qui retiendrait sa fermeture (beforeunload : brouillon, formulaire)
      keep: t.pictureinpicture || t.splitview || t.linkedBrowser.currentURI.spec === LIBRARY || t.linkedBrowser.hasBeforeUnload,
    }));
    for (const c of logic().tabsToArchive(cands, Date.now(), ms)) {
      // formulaire modifié : la restauration de session garde son contenu (formdata) ; on n'y touche pas
      try { if (JSON.parse(SessionStore.getTabState(c.tab)).formdata) continue; } catch {}
      try { g.removeTab(c.tab, { animate: false }); } catch (e) { Cu.reportError(e); }
    }
  }
}
let archiveTimer = 0;
function scheduleArchive() {
  clearTimeout(archiveTimer); archiveTimer = 0;
  if (Services.prefs.getIntPref('kaon.archive.hours', 0) <= 0) return; // « jamais » : aucun minuteur
  archiveTimer = setTimeout(() => { try { archiveTabs(); } catch (e) { Cu.reportError(e); } scheduleArchive(); }, 30 * 60000);
}

// ---------- Notes d'onglet : fonction native de Firefox (browser.tabs.notes.enabled, prefs/kaon.js) ----------
// Firefox fournit « Ajouter une note » / « Modifier la note », l'éditeur, l'icône sur l'onglet et l'aperçu au survol ;
// notes rangées par adresse dans tabnotes.sqlite. Kaon ajoute seulement « Supprimer la note » au menu de l'onglet.
function tabNoteMenu(win) {
  const d = win.document, ctx = d.getElementById('tabContextMenu');
  if (!ctx || d.getElementById('kaon-del-note') || !Services.prefs.getBoolPref('browser.tabs.notes.enabled', false)) return;
  const { TabNotes } = ChromeUtils.importESModule('moz-src:///browser/components/tabnotes/TabNotes.sys.mjs');
  const m = d.createXULElement('menuitem'); m.id = 'kaon-del-note'; m.setAttribute('label', 'Supprimer la note'); m.hidden = true;
  const at = d.getElementById('context_editNote'); if (at) at.after(m); else ctx.append(m);
  ctx.addEventListener('popupshowing', (e) => {
    if (e.target !== ctx) return;
    const tab = win.TabContextMenu.contextTab;
    m.hidden = true;
    if (TabNotes.isEligible(tab)) TabNotes.has(tab).then((has) => { m.hidden = !has; }).catch(() => {});
  });
  m.addEventListener('command', () => TabNotes.delete(win.TabContextMenu.contextTab).catch((e) => Cu.reportError(e)));
}

// ---------- Aperçu de lien (comme Glance de Zen) : Maj+clic ouvre le lien dans un panneau au-dessus de la page ----------
// <browser> distant dans le chrome, comme le panneau latéral des extensions (webext-panels.js) : il hérite du mode privé
// de la fenêtre (nsFrameLoader::CreateBrowsingContext). Le lien est chargé avec le principal de la page cliquée.
function glanceLinks(win) {
  const orig = win.openLinkIn;
  if (typeof orig !== 'function' || win.__kaonGlance) return;
  win.__kaonGlance = true;
  // ClickHandlerParent : Maj+clic sur un lien d'une page donne where = "window" avec openerBrowser (le menu contextuel n'en donne pas)
  win.openLinkIn = function (url, where, params) {
    if (where === 'window' && params?.openerBrowser && /^https?:/i.test(url) && Services.prefs.getBoolPref('kaon.glance.enabled', true)) {
      try { return openGlance(win, url, params); } catch (e) { Cu.reportError(e); }
    }
    return orig.apply(this, arguments);
  };
}
function openGlance(win, url, params) {
  const d = win.document;
  d.getElementById('kaon-glance')?.__close();
  const H = (tag, cls, txt) => { const x = d.createElementNS(XHTML, tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  const back = H('div'); back.id = 'kaon-glance';
  const box = H('div', 'kgl-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Aperçu du lien');
  const bar = H('div', 'kgl-bar'), title = H('span', 'kgl-title', url);
  const openTab = H('button', 'kgl-btn', 'Ouvrir dans un onglet'), close = H('button', 'kgl-btn', 'Fermer');
  close.title = 'Fermer (Échap)';
  bar.append(title, openTab, close);
  const b = d.createXULElement('browser');
  b.className = 'kgl-browser';
  for (const [k, v] of [['type', 'content'], ['remote', 'true'], ['maychangeremoteness', 'true'], ['flex', '1'], ['context', 'contentAreaContextMenu'], ['tooltip', 'aHTMLTooltip'], ['autocompletepopup', 'PopupAutoComplete'],
    ['remoteType', ChromeUtils.predictRemoteTypeForURI(url, { window: win })]]) b.setAttribute(k, v);
  if (params.userContextId) b.setAttribute('usercontextid', String(params.userContextId)); // conteneur de l'onglet d'origine : ses cookies, pas ceux du conteneur par défaut
  box.append(bar, b); back.append(box);
  d.documentElement.append(back);
  const done = () => { win.removeEventListener('keydown', onKey, true); back.remove(); win.gBrowser.selectedBrowser.focus(); };
  back.__close = done;
  // Échap : vu par la fenêtre avant la page (événements clavier du chrome d'abord)
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } };
  win.addEventListener('keydown', onKey, true);
  close.onclick = done;
  back.onmousedown = (e) => { if (e.target === back) done(); };
  openTab.onclick = () => {
    const u = b.currentURI?.spec;
    // l'onglet recharge la page (l'état du panneau, comme un formulaire en cours, n'est pas transféré)
    if (/^https?:/i.test(u || '')) win.gBrowser.selectedTab = win.gBrowser.addTab(u, { triggeringPrincipal: b.contentPrincipal || params.triggeringPrincipal, relatedToCurrent: true, userContextId: params.userContextId || 0 });
    done();
  };
  b.addEventListener('pagetitlechanged', () => { title.textContent = b.contentTitle || b.currentURI?.spec || url; });
  b.loadURI(Services.io.newURI(url), { triggeringPrincipal: params.triggeringPrincipal || Services.scriptSecurityManager.createNullPrincipal({}), referrerInfo: params.referrerInfo, policyContainer: params.policyContainer, hasValidUserGestureActivation: true });
  win.gBrowser.tabContainer.addEventListener('TabSelect', done, { once: true }); // autre onglet : l'aperçu se ferme
  b.focus();
}

// ---------- Personnalisation par site (comme les Boosts d'Arc) ----------
// kaon.boosts : { "domaine": { css, on } }. Une seule feuille utilisateur (@-moz-document domain(...)), refaite à chaque changement.
let boostURI = null;
function boostsList() { try { const o = JSON.parse(Services.prefs.getStringPref('kaon.boosts', '{}')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
function applyBoosts() {
  const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
  if (boostURI && sss.sheetRegistered(boostURI, sss.USER_SHEET)) sss.unregisterSheet(boostURI, sss.USER_SHEET);
  boostURI = null;
  const css = logic().boostSheet(boostsList());
  if (!css) return;
  boostURI = Services.io.newURI('data:text/css;charset=utf-8,' + encodeURIComponent(css));
  sss.loadAndRegisterSheet(boostURI, sss.USER_SHEET);
}
const siteDomain = (b) => { try { return /^https?$/.test(b.currentURI.scheme) ? b.currentURI.host.replace(/^www\./, '') : ''; } catch { return ''; } };
function openBoost(win) {
  const d = win.document, dom = siteDomain(win.gBrowser.selectedBrowser);
  if (!dom || d.getElementById('kaon-boost')) return;
  const H = (tag, cls, txt) => { const x = d.createElementNS(XHTML, tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
  const cur = boostsList()[dom] || { css: '', on: true };
  const back = H('div'); back.id = 'kaon-boost';
  const box = H('div', 'kbo-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'kaon-boost-t');
  const h = H('b', 'kbo-title', 'Personnaliser ' + dom); h.id = 'kaon-boost-t';
  const help = H('small', 'kbo-msg', 'CSS appliqué à toutes les pages de ce site. Exemple : body { font-size: 18px }');
  const ta = H('textarea', 'kbo-css'); ta.value = cur.css; ta.spellcheck = false; ta.setAttribute('aria-label', 'CSS pour ' + dom);
  const row = H('div', 'kbo-row');
  const save = H('button', 'kgl-btn kbo-main', 'Enregistrer'), toggle = H('button', 'kgl-btn', cur.on === false ? 'Activer' : 'Désactiver'), del = H('button', 'kgl-btn', 'Supprimer'), close = H('button', 'kgl-btn', 'Fermer');
  toggle.hidden = del.hidden = !boostsList()[dom];
  row.append(save, toggle, del, close);
  box.append(h, help, ta, row); back.append(box);
  d.documentElement.append(back);
  const done = () => { back.remove(); win.gBrowser.selectedBrowser.focus(); };
  const write = (fn) => { const l = boostsList(); fn(l); Services.prefs.setStringPref('kaon.boosts', JSON.stringify(l)); };
  save.onclick = () => {
    const css = ta.value.trim();
    if (css && !logic().okCss(css)) { help.textContent = 'CSS refusé : accolades non équilibrées, commentaire non fermé, barre oblique inverse ou règle @import / @namespace.'; return; }
    write((l) => { if (css) l[dom] = { css, on: true }; else delete l[dom]; });
    done();
  };
  toggle.onclick = () => { write((l) => { if (l[dom]) l[dom].on = l[dom].on === false; }); done(); };
  del.onclick = () => { write((l) => { delete l[dom]; }); done(); };
  close.onclick = done;
  back.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } };
  back.onmousedown = (e) => { if (e.target === back) done(); };
  ta.focus();
}

// ---------- Flèches à gauche des boutons de la fenêtre : barre d'outils en haut/en bas, barre latérale à gauche/à droite ----------
// Changement animé (transition de vue) ; les attributs de la racine orientent les flèches.
function layoutAttrs(win) {
  const r = win.document.documentElement;
  r.toggleAttribute('kaon-tb-bottom', Services.prefs.getBoolPref('kaon.ui.toolbarBottom', false));
  r.toggleAttribute('kaon-vt', Services.prefs.getBoolPref('sidebar.verticalTabs', false));
  r.toggleAttribute('kaon-side-right', !Services.prefs.getBoolPref('sidebar.position_start', true));
}
// Déplacement animé (physique) : la barre d'outils tombe en bas (ou remonte), la barre latérale traverse la fenêtre.
// Les éléments restent collés un instant (fils de colle), se décrochent, s'étirent, puis tremblent en gelée à l'arrivée.
// Mesure avant / bascule du réglage (Firefox replace tout aussitôt) / mesure après, puis on anime l'écart. Couleurs : thème Kaon.
function animOverlay(win) {
  const d = win.document, W = win.innerWidth, H = win.innerHeight;
  let ov = win.__kaonOverlay;
  if (!ov) {
    const svg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('style', 'position:fixed;width:0;height:0');
    svg.innerHTML = '<filter id="kaon-goo" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/><feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"/></filter>';
    const cv = d.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    cv.setAttribute('style', 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;filter:url(#kaon-goo);opacity:.5');
    d.documentElement.append(svg, cv);
    ov = win.__kaonOverlay = { cv, tx: cv.getContext('2d'), W: 0, H: 0 };
  }
  if (ov.W !== W || ov.H !== H) { // taille de la fenêtre changée : nouvelle surface (rare)
    const res = 0.5 * (win.devicePixelRatio || 1);
    ov.cv.width = Math.ceil(W * res); ov.cv.height = Math.ceil(H * res);
    ov.cv.style.width = W + 'px'; ov.cv.style.height = H + 'px';
    ov.tx.setTransform(res, 0, 0, res, 0, 0); ov.tx.lineCap = 'round'; ov.W = W; ov.H = H;
  }
  return ov;
}
// préparé à l'avance, quand la fenêtre est au repos : le premier clic n'a rien à construire
function warmAnimOverlay(win) {
  // un point à peine dessiné (effacé par l'effet, donc invisible) oblige la carte graphique à préparer l'effet liquide maintenant
  const go = () => {
    try {
      const ov = animOverlay(win); ov.tx.fillStyle = 'rgba(0,0,0,.3)'; ov.tx.beginPath(); ov.tx.arc(ov.W - 4, ov.H - 4, 3, 0, 6.283); ov.tx.fill(); ov.cv.style.display = '';
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => { if (!win.__kaonAnim) { ov.tx.clearRect(0, 0, ov.W, ov.H); ov.cv.style.display = 'none'; } }));
    } catch (e) { Cu.reportError(e); }
  };
  if (win.requestIdleCallback) win.requestIdleCallback(go, { timeout: 4000 }); else win.setTimeout(go, 1500);
}

// une exception pendant la préparation remet tout en place : __kaonAnim ne reste jamais bloqué
function moveBarAnimated(win, pref, def) {
  try { moveBar(win, pref, def); } catch (e) { Cu.reportError(e); if (win.__kaonAnim) win.__kaonAnimStop?.(); }
}
function moveBar(win, pref, def) {
  const d = win.document, root = d.documentElement;
  const flip = () => Services.prefs.setBoolPref(pref, !Services.prefs.getBoolPref(pref, def));
  if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) return flip();
  if (win.__kaonAnim) win.__kaonAnimStop?.();
  const side = pref === 'sidebar.position_start';
  const hostEl = d.getElementById(side ? 'sidebar-container' : 'navigator-toolbox'), page = d.getElementById('tabbrowser-tabbox');
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  if (!hostEl || !vis(hostEl)) return flip();
  const pageBefore = page?.getBoundingClientRect(), before = hostEl.getBoundingClientRect();
  flip();
  const hb = hostEl.getBoundingClientRect(), d0 = side ? before.left - hb.left : before.top - hb.top;
  if (Math.abs(d0) < 4) return;
  const els = (side ? [...d.querySelectorAll('#vertical-tabs .tabbrowser-tab:not([hidden]), #vertical-tabs #tabs-newtab-button')]
    : [...hostEl.querySelectorAll('.customization-target > *, .titlebar-buttonbox-container')]).filter(vis);
  win.__kaonAnim = true;
  win.__kaonAnimStop = () => { // remplacé par finish() une fois l'animation prête
    win.__kaonAnim = false; win.__kaonAnimStop = null;
    for (const e of [hostEl, ...els]) { e.style.transform = ''; e.style.transformOrigin = ''; }
    hostEl.style.position = ''; hostEl.style.zIndex = '';
    if (page) { page.style.transition = ''; page.style.transform = ''; }
    const o = win.__kaonOverlay; if (o) { o.tx.clearRect(0, 0, o.W, o.H); o.cv.style.display = 'none'; }
  };
  const cs = win.getComputedStyle(root), ACC = cs.getPropertyValue('--k-accent').trim() || '#8b7bff', BAR = cs.getPropertyValue('--k-s3').trim() || '#272732';
  const dist = Math.abs(d0), sc = Math.sqrt(Math.max(1, dist / 344)), A = Math.max(2600, 3.6 * dist), dir = -Math.sign(d0);
  const mode = side ? 'throw' : dir > 0 ? 'fall' : 'push', ax = side ? 'X' : 'Y';
  // calque de dessin (traînée liquide et fils) au-dessus de la fenêtre, préparé à l'avance et réutilisé
  const ov = animOverlay(win), cv = ov.cv, tx = ov.tx, W = ov.W, H = ov.H;
  tx.clearRect(0, 0, W, H); cv.style.display = '';
  // l'hôte passe au-dessus de la page pendant le trajet ; la page glisse avec un léger ressort
  hostEl.style.position = 'relative'; hostEl.style.zIndex = '10';
  if (page && pageBefore) {
    const pa = page.getBoundingClientRect();
    page.style.transition = 'none'; page.style.transform = `translate(${pageBefore.left - pa.left}px,${pageBefore.top - pa.top}px)`;
    page.getBoundingClientRect();
    page.style.transition = 'transform .6s cubic-bezier(.3,1.15,.5,1) .18s'; page.style.transform = '';
  }
  const cx = hb.left + hb.width / 2, tFall = Math.sqrt(2 * dist / A);
  const host = { d: d0, v: 0, th: 0, w: mode === 'fall' ? (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.008) / tFall : 0, hw: hb.width / 2, I: hb.width * hb.width / 12, j: 0, jt: 9, done: false };
  const items = els.map((el) => {
    const r = el.getBoundingClientRect(), along = side ? (r.top - hb.top) / Math.max(1, hb.height) : (r.left - hb.left) / Math.max(1, hb.width);
    const vt = (0.72 + Math.random() * 0.3) * Math.sqrt(2 * A * dist);
    return { el, r, xi: r.left + r.width / 2 - cx, d: d0, v: 0, th: 0, c: A / (vt * vt), stuck: mode !== 'push', set: false, snap: 0, j: 0, jt: 9,
      L: (22 + along * 70 + Math.random() * 40) * sc * 0.6, ph: Math.random() * 6.3, fl: 4 + Math.random() * 4, rr: 0, u: 0, k: 260 + Math.random() * 220 };
  });
  const jel = (o, dt) => { o.jt += dt; return o.j * Math.exp(-o.jt * 7) * Math.cos(o.jt * 26); };
  const step = (dt) => {
    const v0 = host.v;
    if (!host.done) {
      host.v += A * dir * dt; host.d += host.v * dt;
      if (mode === 'fall') {
        host.th += host.w * dt;
        for (const xi of [-host.hw, host.hw]) { // un coin touche le sol, puis l'autre
          const yi = host.d + xi * Math.sin(host.th);
          if (yi > 0) {
            const vi = host.v + host.w * xi * Math.cos(host.th);
            if (vi > 0) { const e = vi > 500 * sc ? 0.12 : 0, jj = (1 + e) * vi / (1 + xi * xi / host.I); host.v -= jj; host.w -= jj * xi / host.I; host.j = Math.min(0.05, vi / (26000 * sc)); host.jt = 0; }
            host.d -= yi;
          }
        }
        const yl = host.d - host.hw * Math.sin(host.th), yr = host.d + host.hw * Math.sin(host.th);
        if (yl > -2 && yr > -2 && Math.abs(host.v) < 90 * sc && Math.abs(host.w * host.hw) < 90 * sc) Object.assign(host, { done: true, d: 0, v: 0, th: 0, w: 0 });
      } else if (host.d * dir >= 0) { host.j = Math.min(side ? 0.12 : 0.05, Math.abs(host.v) / (16000 * sc)); host.jt = 0; Object.assign(host, { done: true, d: 0, v: 0 }); }
    }
    const ah = (host.v - v0) / dt;
    for (const it of items) {
      if (mode === 'push') { // remontée : éléments retenus par des ressorts
        it.u += (-ah - it.k * it.rr - 2 * 0.4 * Math.sqrt(it.k) * it.u) * dt; it.rr += it.u * dt;
        const lim = 30 * sc; if (Math.abs(it.rr) > lim) { it.rr = Math.sign(it.rr) * lim; it.u *= -0.2; }
        continue;
      }
      const s = host.d + (mode === 'fall' ? it.xi * Math.sin(host.th) : 0), vs = host.v + (mode === 'fall' ? host.w * it.xi * Math.cos(host.th) : 0);
      it.snap = Math.max(0, it.snap - dt * 7);
      if (it.stuck) { const gap = (s - it.d) * dir; if (gap > it.L) { it.stuck = false; it.snap = 1; it.v = dir * Math.min(1100 * sc, gap * 9); } else continue; }
      if (it.set) { it.d = s; it.v = vs; it.th += ((mode === 'fall' ? host.th : 0) - it.th) * Math.min(1, dt * 18); continue; }
      it.v += (A * dir - it.c * it.v * Math.abs(it.v)) * dt; it.d += it.v * dt; it.ph += dt * it.fl;
      it.th = Math.sin(it.ph) * 0.08 * Math.min(1, Math.abs(it.v) / (900 * sc));
      if ((it.d - s) * dir > 0) { const rv = (it.v - vs) * dir; if (rv > 0) { it.j = Math.min(0.28, rv / (3800 * sc)); it.jt = 0; it.set = true; } it.d = s; }
    }
  };
  const done = () => host.done && items.every((i) => mode === 'push' ? Math.abs(i.rr) < 0.4 && Math.abs(i.u) < 6 : i.set && Math.abs(i.th) < 0.002);
  const finish = () => {
    win.__kaonAnim = false; win.__kaonAnimStop = null; stopped = true; tx.clearRect(0, 0, W, H); cv.style.display = 'none';
    for (const e of [hostEl, ...els]) { e.style.transform = ''; e.style.transformOrigin = ''; }
    hostEl.style.position = ''; hostEl.style.zIndex = '';
    if (page) { page.style.transition = ''; page.style.transform = ''; }
  };
  const lead = dir > 0 ? (side ? '100% 50%' : '50% 100%') : (side ? '0% 50%' : '50% 0%'), trail = dir > 0 ? (side ? '0% 50%' : '50% 0%') : (side ? '100% 50%' : '50% 100%');
  let last = win.performance.now(), T = 0, stopped = false;
  win.__kaonAnimStop = () => finish();
  const frame = (now) => {
    if (stopped) return;
    try {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now; T += dt;
      const n = Math.ceil(dt / 0.005); for (let i = 0; i < n; i++) step(dt / n);
      tx.globalCompositeOperation = 'destination-out'; tx.fillStyle = `rgba(0,0,0,${Math.min(1, 12 * dt).toFixed(3)})`; tx.fillRect(0, 0, W, H); tx.globalCompositeOperation = 'source-over';
      const hj = jel(host, dt); let wob = Math.abs(hj) > 0.002;
      const st = mode === 'throw' && !host.done ? Math.min(0.5, Math.abs(host.v) / (3200 * sc)) : 0, hs = (1 + st) * (1 - hj), hv = (1 / Math.sqrt(1 + st)) * (1 + hj * 0.35);
      hostEl.style.transformOrigin = host.done ? lead : trail;
      hostEl.style.transform = side ? `translateX(${host.d}px) scale(${hs},${hv})` : `translateY(${host.d}px) rotate(${host.th}rad) scale(${1 + hj * 0.5},${1 - hj})`;
      if (Math.abs(host.v) > 200 * sc) { // traînée de la barre (couleur des surfaces du thème)
        tx.fillStyle = BAR;
        if (side) { const tw = 14 + st * 30; tx.fillRect(dir > 0 ? hb.left + host.d - tw * 0.4 : hb.right + host.d - tw * 0.6, hb.top + 6, tw, hb.height - 12); }
        else tx.fillRect(hb.left, dir > 0 ? hb.top + host.d - 4 : hb.bottom + host.d - 10, hb.width, 14);
      }
      tx.strokeStyle = ACC; tx.fillStyle = ACC;
      for (const it of items) {
        const r = it.r, ccx = r.left + r.width / 2, ccy = r.top + r.height / 2, rad = Math.min(r.width, r.height);
        if (mode === 'push') {
          const g = Math.min(0.4, Math.abs(it.u) / (1400 * sc)), a = 1 + g, b = 1 / Math.sqrt(a);
          it.el.style.transform = `translateY(${it.rr}px) scale(${b},${a})`;
          if (Math.abs(it.rr) > 3) { tx.lineWidth = Math.max(1.5, rad * 0.4 * (1 - Math.min(0.7, Math.abs(it.rr) / 60))); tx.beginPath(); tx.moveTo(ccx, ccy + host.d); tx.lineTo(ccx, ccy + host.d + it.rr); tx.stroke(); }
          if (Math.abs(it.rr) > 0.4 || Math.abs(it.u) > 6) wob = true;
          continue;
        }
        const s = host.d + (mode === 'fall' ? it.xi * Math.sin(host.th) : 0), loc = it.d - s;
        let sx = 1, sy = 1, org = '50% 50%';
        const at = (p) => side ? [ccx + p, ccy] : [ccx, ccy + p];
        if (it.stuck) { // collé : étiré vers la barre, relié par un fil
          const g = Math.min(0.55, (-loc * dir) / (200 * sc)); if (side) { sx = 1 + g; sy = 1 / Math.sqrt(sx); } else { sy = 1 + g; sx = 1 / Math.sqrt(sy); } org = trail;
          tx.lineWidth = Math.max(1.5, rad * 0.42 * (1 - Math.min(0.75, (-loc * dir) / (150 * sc)))); tx.beginPath(); tx.moveTo(...at(it.d)); tx.lineTo(...at(s)); tx.stroke();
        } else if (!it.set) { // en vol : allongé, petite goutte derrière
          const g = Math.min(0.45, Math.abs(it.v) / (2800 * sc)); if (side) { sx = 1 + g; sy = 1 / Math.sqrt(sx); } else { sy = 1 + g; sx = 1 / Math.sqrt(sy); }
          if (Math.abs(it.v) > 200 * sc) { const [bx, by] = at(it.d - dir * rad * 0.25); tx.beginPath(); tx.arc(bx, by, rad * 0.3, 0, 6.283); tx.fill(); }
        }
        if (it.snap > 0) { tx.lineWidth = Math.max(1.5, rad * 0.3 * it.snap); tx.beginPath(); tx.moveTo(...at(it.d)); tx.lineTo(...at(it.d - dir * it.snap * 40 * sc)); tx.stroke(); }
        if (it.set) { const ij = jel(it, dt); if (Math.abs(ij) > 0.002) wob = true; if (side) { sx = 1 - ij; sy = 1 + ij * 0.7; } else { sx = 1 + ij * 0.7; sy = 1 - ij; } org = lead; }
        it.el.style.transformOrigin = org;
        const rot = it.th - (mode === 'fall' ? host.th : 0);
        it.el.style.transform = side ? `translateX(${loc / hs}px) rotate(${rot}rad) scale(${sx / hs},${sy / hv})` : `translateY(${loc}px) rotate(${rot}rad) scale(${sx},${sy})`;
      }
      if ((done() && !wob) || T > 5) return finish();
      win.requestAnimationFrame(frame);
    } catch (e) { Cu.reportError(e); finish(); }
  };
  frame(last); // première image tout de suite : aucun saut visible avant l'animation
}

function layoutArrows(win) {
  const d = win.document;
  for (const box of d.querySelectorAll('.titlebar-buttonbox-container')) {
    if (box.querySelector('.kaon-arrows')) continue;
    const wrap = d.createXULElement('hbox'); wrap.className = 'kaon-arrows';
    for (const [id, tip, pref, def] of [['kaon-arr-tb', "Barre d'outils en haut / en bas", 'kaon.ui.toolbarBottom', false], ['kaon-arr-side', 'Barre latérale à gauche / à droite', 'sidebar.position_start', true]]) {
      const b = d.createXULElement('toolbarbutton');
      b.className = 'kaon-cb ' + id; b.setAttribute('tooltiptext', tip);
      b.addEventListener('command', () => moveBarAnimated(win, pref, def));
      wrap.append(b);
    }
    box.prepend(wrap); // juste à gauche du bouton « réduire »
  }
}

// ---------- Mode compact (comme l'ancien Kaon) ----------
// Toutes les barres disparaissent ; une fine bande en haut (qui sert à déplacer la fenêtre) garde 4 boutons :
// quitter le mode compact, toujours au premier plan, détacher une zone, fermer la fenêtre.
function toggleCompact(win) {
  const d = win.document, root = d.documentElement, on = !root.hasAttribute('kaon-compact');
  if (on && !d.getElementById('kaon-compactbar')) {
    const bar = d.createXULElement('hbox');
    bar.id = 'kaon-compactbar';
    bar.style.setProperty('-moz-window-dragging', 'drag'); // la bande déplace la fenêtre (posé en style direct)
    const sp = d.createXULElement('spacer'); sp.setAttribute('flex', '1');
    bar.append(sp);
    for (const [id, tip, fn] of [
      ['kaon-cb-exit', 'Quitter le mode compact (Ctrl+Maj+K)', () => toggleCompact(win)],
      ['kaon-cb-top', 'Toujours au premier plan (Ctrl+Maj+P)', () => ACTIONS['kaon-ontop'](win)],
      ['kaon-cb-zone', 'Détacher une zone', () => selectZone(win)],
      ['kaon-cb-close', 'Fermer la fenêtre', () => win.BrowserCommands?.tryToCloseWindow ? win.BrowserCommands.tryToCloseWindow() : win.close()],
    ]) {
      const b = d.createXULElement('toolbarbutton');
      b.id = id; b.className = 'kaon-cb'; b.setAttribute('tooltiptext', tip);
      b.addEventListener('command', fn);
      bar.append(b);
    }
    d.getElementById('navigator-toolbox').before(bar);
  }
  root.toggleAttribute('kaon-compact', on);
  paint(win);
}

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
  win.windowUtils.loadSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
  applyAccent(win);
  win.document.documentElement.toggleAttribute('kaon-extbtn', Services.prefs.getBoolPref('kaon.ui.extensionsButton', false));
  layoutAttrs(win); layoutArrows(win); warmAnimOverlay(win);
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
    if (PrivateBrowsingUtils.isWindowPrivate(win) && !win.__kaonTor && torWindows().length) { win.__kaonTor = true; try { torFP(win); paintTor(win); } catch (err) { Cu.reportError(err); } }
    for (const step of [downloadsInTab, addShortcuts, kaonStartPage, setupSpaces, setupTorBox, placePills, watchMedia, watchShield, privateTabMenu, tabNoteMenu, glanceLinks]) {
      try { step(win); } catch (err) { Cu.reportError(err); }
    }
  });
  // fenêtre Tor fermée : Tor s'arrête s'il ne sert plus à aucune fenêtre
  win.addEventListener('unload', () => { if (win.__kaonTor) { win.__kaonTor = false; if (!torWindows().length) { torStop(); torGlobals(false); } } });
  paint(win);
}

function placeOnce() {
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
    if (p) { CustomizableUI.removeWidgetFromArea('screenshot-button'); CustomizableUI.moveWidgetWithinArea('kaon-zone', p.position); }
    Services.prefs.setIntPref('kaon.ui.layout', 9);
  }
  // Disposition de l'ancien Kaon, posée une seule fois : l'utilisateur peut ensuite tout réorganiser (clic droit → Personnaliser)
  if (Services.prefs.getIntPref('kaon.ui.layout', 0) >= 9) return;
  for (const id of ['fxa-toolbar-menu-button', 'firefox-view-button', 'sidebar-button', 'home-button', 'save-to-pocket-button', 'alltabs-button', 'panic-button']) {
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
// ---------- uBlock Origin manquant ----------
// Installé par la règle ExtensionSettings (ou fourni dans distribution\extensions) ; sans réseau au premier lancement, il peut manquer.
const UBLOCK = 'uBlock0@raymondhill.net';
const UBLOCK_URL = 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi'; // même adresse que policies.json
async function checkUblock() {
  if (await AddonManager.getAddonByID(UBLOCK)) return; // installé ; désactivé = choix de l'utilisateur
  const w = Services.wm.getMostRecentWindow('navigator:browser'), win = w && Cu.waiveXrays(w);
  if (!win || win.__kaonTor) return; // pas de téléchargement hors de Tor depuis une fenêtre Tor
  const box = win.gNotificationBox;
  if (box.getNotificationWithValue('kaon-ublock')) return;
  await box.appendNotification('kaon-ublock', { label: 'Le bloqueur de pubs (uBlock Origin) n\'est pas installé : vous n\'êtes pas protégé contre les publicités et les traqueurs.', priority: box.PRIORITY_WARNING_MEDIUM }, [{
    label: 'Réessayer l\'installation',
    callback: () => {
      (async () => {
        const inst = await AddonManager.getInstallForURL(UBLOCK_URL, { telemetryInfo: { source: 'enterprise-policy' } });
        await inst.install();
      })().catch((e) => { Cu.reportError(e); setTimeout(() => checkUblock().catch(() => {}), 1000); }); // échec : le message revient
    },
  }]);
}

// ---------- Export / import des réglages ----------
// Fichier JSON : préférences autorisées (PREFS + espaces) et données de la page d'accueil. À l'import, seules ces clés,
// avec le bon type, sont acceptées ; le reste du fichier est ignoré.
const EXPORT_EXTRA = ['kaon.spaces'];
const STORE_KEYS = ['ntpPins', 'apps', 'appsSuite'];
const exportable = (n) => (PREFS.has(n) || EXPORT_EXTRA.includes(n)) && n !== 'kaon.version';
async function pickFile(save) {
  const win = Services.wm.getMostRecentWindow('navigator:browser');
  const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
  fp.init(win.browsingContext, save ? 'Exporter mes réglages' : 'Importer des réglages', save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen);
  fp.appendFilter('Réglages Kaon (*.json)', '*.json');
  if (save) { fp.defaultString = 'reglages-kaon.json'; fp.defaultExtension = 'json'; }
  const r = await new Promise((res) => fp.open(res));
  return r === Ci.nsIFilePicker.returnCancel ? null : fp.file.path;
}
const webList = (v) => Array.isArray(v) ? v.filter((p) => p && typeof p.url === 'string' && /^https?:\/\//i.test(p.url)).slice(0, 500).map((p) => ({ name: String(p.name || '').slice(0, 100), url: p.url })) : null;
// Import de réglages : un fichier piégé ne doit ni détourner le DNS ni couper les protections.
// DNS chiffré : seulement les fournisseurs proposés ; protections et Tor : jamais repris d'un fichier.
const DOH_OK = ['https://mozilla.cloudflare-dns.com/dns-query', 'https://dns.quad9.net/dns-query', 'https://dns.mullvad.net/dns-query'];
const NO_IMPORT = new Set(['network.trr.mode', 'dom.disable_open_during_load', 'privacy.query_stripping.enabled', 'dom.security.https_only_mode', 'network.cookie.cookieBehavior', 'browser.contentblocking.category', 'privacy.fingerprintingProtection',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'kaon.tor.safest', 'kaon.tor.nowebrtc', 'kaon.tor.utc', 'kaon.tor.lang', 'kaon.tor.letterbox']);
function readSettings(data) {
  const P = Services.prefs, prefs = [], storage = {};
  for (const [n, v] of Object.entries(data?.prefs && typeof data.prefs === 'object' ? data.prefs : {})) {
    if (!exportable(n) || NO_IMPORT.has(n)) continue;
    if (n === 'network.trr.uri' && !DOH_OK.includes(v)) continue;
    const t = P.getPrefType(n);
    const ok = t === P.PREF_BOOL ? typeof v === 'boolean' : t === P.PREF_INT ? Number.isInteger(v) : t === P.PREF_STRING ? typeof v === 'string' : ['boolean', 'string'].includes(typeof v) || Number.isInteger(v);
    if (!ok) continue;
    if (n === 'kaon.spaces') { try { const l = JSON.parse(v); if (!Array.isArray(l) || !l.every((x) => Number.isInteger(x?.id) && typeof x.name === 'string')) continue; } catch { continue; } }
    prefs.push([n, v]);
  }
  const st = data?.storage && typeof data.storage === 'object' ? data.storage : {};
  for (const k of ['ntpPins', 'apps']) { const l = webList(st[k]); if (l) storage[k] = l; }
  if (typeof st.appsSuite === 'string' && st.appsSuite.length < 50) storage.appsSuite = st.appsSuite;
  return { prefs, storage };
}

let started = false;
this.kaon = class extends ExtensionAPI {
  onStartup() {
    if (started) return;
    started = true;
    const css = this.extension.rootURI.resolve('chrome.css');
    kaonCss = css;
    for (const id of WIDGETS) {
      try {
        CustomizableUI.createWidget({
          id, label: LABELS[id], tooltiptext: TIPS[id], defaultArea: CustomizableUI.AREA_NAVBAR,
          // la fenêtre est vue à travers un filtre (Xray) qui masque gBrowser : on le lève pour appeler le navigateur
          onCommand: (e) => {
            try { ACTIONS[id](Cu.waiveXrays(e.target.ownerGlobal || Services.wm.getMostRecentWindow('navigator:browser'))); }
            catch (err) { Cu.reportError(err); }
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
    if (!sss.sheetRegistered(pages, sss.USER_SHEET)) sss.loadAndRegisterSheet(pages, sss.USER_SHEET); // feuille « utilisateur » : seule à accepter @-moz-document
    // Kaon autorisé en navigation privée (sa page Nouvel onglet remplace celle de Firefox) : aussi pour les profils existants
    const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
    ExtensionPermissions.add(this.extension.id, { permissions: ['internal:privateBrowsingAllowed'], origins: [] }, this.extension).catch((e) => Cu.reportError(e));
    Services.obs.addObserver(shieldObserver, 'http-on-stop-request');
    // « Une extension, Kaon, a modifié la page… » : messages de Firefox sur Kaon lui-même, marqués comme déjà acceptés
    (async () => {
      const { ExtensionSettingsStore } = ChromeUtils.importESModule('resource://gre/modules/ExtensionSettingsStore.sys.mjs');
      await ExtensionSettingsStore.initialize();
      for (const type of ['newTabNotification', 'homepageNotification', 'tabHideNotification']) {
        if (!ExtensionSettingsStore.getSetting(type, this.extension.id)?.value) await ExtensionSettingsStore.addSetting(this.extension.id, type, this.extension.id, true, () => false);
      }
    })().catch((e) => Cu.reportError(e));
    // modules de la capture : adresse resource:// (seule acceptée pour du code privilégié) ; une erreur ici ne bloque pas Kaon
    try { registerCapture('resource://builtin-addons/kaon-core/'); } catch (e) { Cu.reportError(e); }
    const extBtn = () => { for (const w of Services.wm.getEnumerator('navigator:browser')) w.document.documentElement.toggleAttribute('kaon-extbtn', Services.prefs.getBoolPref('kaon.ui.extensionsButton', false)); };
    Services.prefs.addObserver('kaon.ui.extensionsButton', extBtn);
    for (const n of ['kaon.ui.toolbarBottom', 'sidebar.position_start', 'sidebar.verticalTabs']) Services.prefs.addObserver(n, () => { for (const w of Services.wm.getEnumerator('navigator:browser')) layoutAttrs(w); });
    const repaint = () => { for (const w of Services.wm.getEnumerator('navigator:browser')) applyAccent(Cu.waiveXrays(w)); };
    for (const n of THEME_PREFS) Services.prefs.addObserver(n, repaint);
    scheduleSleep();
    Services.prefs.addObserver('kaon.sleep.', scheduleSleep);
    scheduleArchive();
    Services.prefs.addObserver('kaon.archive.hours', scheduleArchive);
    Services.prefs.addObserver('kaon.forceDark', repaint);
    Services.prefs.addObserver('kaon.shortcuts', () => { for (const w of Services.wm.getEnumerator('navigator:browser')) addShortcuts(w); });
    try { applyBoosts(); } catch (e) { Cu.reportError(e); }
    Services.prefs.addObserver('kaon.boosts', () => { try { applyBoosts(); } catch (e) { Cu.reportError(e); } });
    // aperçus et analyses de la navigation privée : effacés avec elle ; tout vidé si la mémoire manque
    Services.obs.addObserver(() => { for (const m of [analyses, thumbs]) for (const k of [...m.keys()]) if (k.startsWith('p|')) m.delete(k); media.jobs = media.jobs.filter((j) => !j.priv || ['queued', 'preparing', 'running'].includes(j.state)); }, 'last-pb-context-exited');
    Services.obs.addObserver(() => { analyses.clear(); thumbs.clear(); }, 'memory-pressure');
    setTimeout(() => checkUblock().catch((e) => Cu.reportError(e)), 60000);
    setTimeout(() => autoUpdateCheck().catch((e) => Cu.reportError(e)), 30000);
    // fichiers de cookies laissés par un arrêt brutal (ils contiennent des cookies, parfois de navigation privée)
    IOUtils.remove(PathUtils.join(PathUtils.profileDir, 'kaon-tmp'), { recursive: true, ignoreAbsent: true }).catch(() => {}); // fichiers de cookies laissés par un plantage
    IOUtils.getChildren(PathUtils.tempDir).then((l) => { for (const f of l) if (/^(kaon-cookies-.*\.txt|kaon-capture-.*\.bin|kaon-dl-\d+-\d+)$/.test(PathUtils.filename(f))) IOUtils.remove(f, { recursive: true }).catch(() => {}); }).catch(() => {});
    try { torGlobals(false); } catch (e) { Cu.reportError(e); } // restes d'un arrêt brutal pendant une session Tor
    // position du bouton d'incrustation vidéo, déplacé par l'utilisateur dans une page (mémorisée pour toutes les vidéos)
    Services.ppmm.addMessageListener('Kaon:PipToggleOffset', ({ data }) => {
      if (Number.isFinite(data?.x) && Number.isFinite(data?.y)) Services.prefs.setStringPref('kaon.pip.toggleOffset', `${Math.round(data.x)},${Math.round(data.y)}`);
    });
    Services.obs.addObserver(mediaObserver, 'http-on-examine-response');
    Services.obs.addObserver(mediaObserver, 'http-on-examine-cached-response');
    Services.prefs.addObserver('kaon.tor.', (s, t, name) => {
      if (name === 'kaon.tor.webrtcSet' || name === 'kaon.tor.globalsSet') return;
      for (const w of torWindows()) torFP(w);
      if (name === 'kaon.tor.nowebrtc') torGlobals(torWindows().length > 0);
    });
    Services.obs.addObserver(() => { torStop(); torGlobals(false); for (const j of media.jobs) try { j.proc?.kill(0); } catch {} Services.prefs.setIntPref('kaon.shield.total', shield.total); }, 'quit-application');
    const onWin = (win) => { setupWindow(win, css); placeLater(win); };
    // fenêtres déjà prêtes seulement : une fenêtre encore en chargement sera préparée par le signal ci-dessous
    // (préparée trop tôt, il lui manquait des éléments, comme les flèches, et elle n'était jamais complétée)
    for (const win of Services.wm.getEnumerator('navigator:browser')) if (Cu.waiveXrays(win).gBrowserInit?.delayedStartupFinished) onWin(win);
    Services.obs.addObserver((win) => onWin(win), 'browser-delayed-startup-finished');
    // autres fenêtres du navigateur (Bibliothèque : historique, téléchargements, favoris…) : mêmes couleurs que Kaon
    const themeOther = (w) => {
      const t = w.document?.documentElement?.getAttribute('windowtype') || '';
      if (!w.__kaonTheme && /^(Places:Organizer|Browser:page-info|Toolkit:PictureInPicture)$/.test(t)) { w.__kaonTheme = true; w.windowUtils.loadSheetUsingURIString(css, w.windowUtils.AUTHOR_SHEET); applyAccent(w); }
    };
    for (const w of Services.wm.getEnumerator(null)) themeOther(Cu.waiveXrays(w));
    Services.ww.registerNotification((subject, topic) => { if (topic === 'domwindowopened') { const w = Cu.waiveXrays(subject); w.addEventListener('load', () => themeOther(w), { once: true }); } });
    // onglets verticaux (bouton ou réglages rapides) : barre latérale seulement dans ce mode, pastilles replacées
    const sideMode = () => Services.prefs.setStringPref('sidebar.visibility', Services.prefs.getBoolPref('sidebar.verticalTabs', false) ? 'expand-on-hover' : 'hide-sidebar');
    sideMode();
    Services.prefs.addObserver('sidebar.verticalTabs', () => {
      sideMode();
      for (const w of Services.wm.getEnumerator('navigator:browser')) { const x = Cu.waiveXrays(w); paint(x); placePills(x); }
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
            const html = await (await fetch(`https://${host}/`, { credentials: 'omit' })).text();
            const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((x) => x[0]).filter((l) => /rel=["']?[^"'>]*icon/i.test(l));
            const attr = (l, a) => (l.match(new RegExp(`${a}=["']?([^"'\\s>]+)`, 'i')) || [])[1] || '';
            const size = (l) => parseInt(attr(l, 'sizes')) || 0;
            links.sort((a, b) => (/apple-touch/i.test(b) - /apple-touch/i.test(a)) || size(b) - size(a));
            return [...links.map((l) => attr(l, 'href')).filter(Boolean).map((h) => new URL(h.replace(/&amp;/g, '&'), `https://${host}/`).href), `https://${host}/apple-touch-icon.png`];
          } catch (err) { Cu.reportError(err); return [`https://${host}/apple-touch-icon.png`]; }
        },        // ---- téléchargeur ----
        async mediaInfo(tabId) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser;
          const title = tab.label || b.contentTitle || '';
          const win = Cu.waiveXrays(b.ownerDocument.defaultView), pi = await pageInfo(b);
          // une même vidéo HLS/DASH arrive en plusieurs listes (une par qualité, dans le même dossier) : une seule ligne
          // ce qui ne sert pas (doublons, sous-listes, morceaux) n'est pas supprimé : rangé dans « Autres éléments détectés »
          const hidden = [];
          const dirs = new Set(), list = [...(media.found.get(b)?.values() || [])].filter((s) => {
            if (s.type !== 'HLS' && s.type !== 'DASH') return true;
            const dir = s.url.split('?')[0].replace(/[^/]*$/, '');
            if (dirs.has(dir)) { hidden.push(s); return false; }
            dirs.add(dir); return true;
          });
          // vidéo directe d'un lecteur (adresse http) pas encore vue passer sur le réseau : ajoutée
          const vids = await pageVideos(b);
          for (const v of vids) {
            if (!v.src || list.some((s) => s.url === v.src)) continue;
            const s = { url: v.src, type: (v.src.match(/\.(mp4|webm|m3u8|mpd|mov|mkv)(\?|$)/i)?.[1] || 'vidéo').toUpperCase().replace('M3U8', 'HLS').replace('MPD', 'DASH'), size: 0, headers: { Referer: v.frame } };
            let fl = media.found.get(b); if (!fl) media.found.set(b, (fl = new Map()));
            fl.set(v.src, s); list.push(s);
          }
          list.forEach((s) => hlsHeights(s, win));
          // une liste principale (avec ses qualités) couvre tout ce qui est rangé sous son dossier : sous-listes, pistes, morceaux
          const masters = list.filter((s) => s.heights?.length).map((s) => s.url.split('?')[0].replace(/[^/]*$/, ''));
          for (let i = list.length - 1; i >= 0; i--) {
            const s = list[i], u = s.url.split('?')[0];
            if (!s.heights?.length && masters.some((d) => u.startsWith(d))) hidden.push(...list.splice(i, 1));
          }
          const view = (s) => ({ url: s.url, type: s.type, size: s.size, heights: s.heights || [], audios: s.audios || [], subs: s.subs || [], name: pi.name || title });
          const items = list.map(view), others = hidden.map(view);
          // les téléchargements d'une fenêtre privée ne sont visibles que depuis une fenêtre privée (et inversement)
          const priv = PrivateBrowsingUtils.isWindowPrivate(b.ownerDocument.defaultView);
          // vidéo en cours de lecture (change sans recharger la page sur TikTok), déjà lue par pageVideos
          const target = /^https:\/\//.test(vids.playing || '') ? vids.playing : b.currentURI.spec;
          return { url: b.currentURI.spec, target, title, name: pi.name, image: pi.image, items, others, jobs: media.jobs.filter((j) => !!j.priv === priv).map(mediaPublic), status: media.status };
        },
        async mediaDownload(tabId, { url, stream, preset, subs, title: name, audioUrl, lang }) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          const s = stream ? media.found.get(b)?.get([...media.found.get(b).keys()].find((k) => media.found.get(b).get(k).url === url)) : null;
          if (stream && !s) throw new Error('Flux introuvable.');
          const page = stream ? '' : await playingTarget(b);
          const target = stream ? s.url : (await analyzePage(win, page, b)).target || page; // vidéo en cours de lecture, page ou lecteur intégré reconnu
          const id = await mediaStart(win, b, { url: target, preset, headers: stream ? s.headers : target !== b.currentURI.spec ? { Referer: b.currentURI.spec } : {}, title: (await pageInfo(b)).name || tab.label });
          const job = media.jobs.find((j) => j.id === id);
          job.subs = !!subs;
          job.lang = /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(lang || '') ? lang : ''; // langue audio choisie
          job.stream = !!stream;
          if (stream && audioUrl) { const a = [...media.found.get(b).values()].find((x) => x.url === audioUrl); if (a) job.audio = a; job.video = s; } // image + son séparés
          if (name) job.title = name;
          job.kind = preset === 'audio' ? 'MP3' : 'MP4';
          // image de la vidéo, affichée dans la liste des téléchargements
          job.thumb = win.__kaonTor ? '' : (!stream && (await analyzePage(win, page, b).catch(() => ({})))?.thumb) || (await pageInfo(b)).image || '';
          return id;
        },
        async mediaThumb(tabId, url) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
          if (!url) return analyzePage(win, await playingTarget(b), b);
          if (win.__kaonTor) return { img: '', duration: 0 }; // fenêtre Tor : aucune requête hors de Tor pour un aperçu
          const s = [...(media.found.get(b)?.values() || [])].find((x) => x.url === url);
          return s ? streamThumb(s, PrivateBrowsingUtils.isWindowPrivate(win)) : { img: '', duration: 0 };
        },        async mediaAction(id, action) {
          if (action === 'folder') return (await Downloads.getPreferredDownloadsDirectory()) && new FileUtils.File(await Downloads.getPreferredDownloadsDirectory()).launch();
          if (action === 'clear') { for (const x of media.jobs) if (x.state === 'error') removeParts(x); media.jobs = media.jobs.filter((j) => ['queued', 'preparing', 'running'].includes(j.state)); return; }
          const j = media.jobs.find((x) => x.id === id);
          if (!j) return;
          if (action === 'cancel' && !['queued', 'preparing', 'running'].includes(j.state)) return; // jamais sur un téléchargement terminé
          if (action === 'cancel') { j.state = 'cancelled'; if (j.proc) await killTree(j.proc); else removeParts(j); mediaPump(); }
          if (action === 'retry' && j.state === 'error' && j.url) { j.state = 'queued'; j.error = ''; mediaPump(); } // reprend le fichier partiel
          if ((action === 'open' || action === 'reveal') && j.file && !(await IOUtils.exists(j.file))) throw new ExtensionUtils.ExtensionError('Fichier introuvable.');
          // seulement un fichier vidéo ou audio (jamais un programme), sinon on montre le dossier
          if (action === 'open' && j.file) { const f = new FileUtils.File(j.file); if (/\.(mp4|mkv|webm|mp3|m4a|mov|opus|aac|flac|ogg|wav)$/i.test(j.file)) f.launch(); else f.reveal(); }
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
          host = String(host || '').trim(); port = parseInt(port, 10);
          if (!/^[a-z0-9.\-:\[\]]+$/i.test(host) || !(port > 0 && port < 65536)) throw new ExtensionUtils.ExtensionError('Adresse ou port du proxy invalide.'); // message transmis au panneau
          for (const k of ['socks', 'http', 'ssl']) { P.setStringPref(`network.proxy.${k}`, ''); P.setIntPref(`network.proxy.${k}_port`, 0); }
          if (kind === 'socks') {
            P.setStringPref('network.proxy.socks', host); P.setIntPref('network.proxy.socks_port', port);
            P.setIntPref('network.proxy.socks_version', 5); P.setBoolPref('network.proxy.socks_remote_dns', true); // DNS par le proxy aussi
          } else {
            for (const k of ['http', 'ssl']) { P.setStringPref(`network.proxy.${k}`, host); P.setIntPref(`network.proxy.${k}_port`, port); }
          }
          // sites joints sans proxy (séparés par des virgules), ex. « localhost, 192.168.0.0/16, .intranet »
          if (typeof bypass === 'string') {
            if (!/^[a-z0-9.*\-:\[\]\/,\s<>]*$/i.test(bypass) || bypass.length > 2000) throw new ExtensionUtils.ExtensionError('Liste d\'exceptions invalide.');
            if (bypass.trim()) P.setStringPref('network.proxy.no_proxies_on', bypass.trim()); else P.clearUserPref('network.proxy.no_proxies_on');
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
          for (const s of media.found.get(b)?.values() || []) { delete s.heights; thumbs.delete('p|' + s.url); thumbs.delete('n|' + s.url); }
          return true;
        },
        // ---- capture en direct ----
        async mediaCapture(tabId, action) {
          const tab = tabBrowser(tabId), b = tab.linkedBrowser, win = Cu.waiveXrays(b.ownerDocument.defaultView);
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
            if (!PREFS.has(n)) continue;
            const t = Services.prefs.getPrefType(n);
            out[n] = t === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(n) : t === Services.prefs.PREF_INT ? Services.prefs.getIntPref(n) : t === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(n) : null;
          }
          return out;
        },
        async setPref(name, value) {
          if (!PREFS.has(name)) throw new Error('Réglage non autorisé : ' + name + '.');
          if (name === 'network.trr.uri' && value !== null && !DOH_OK.includes(value)) throw new Error('Fournisseur DNS non proposé : ' + value + '.');
          if (value === null) return Services.prefs.clearUserPref(name); // retour à la valeur par défaut
          if (typeof value === 'boolean') Services.prefs.setBoolPref(name, value);
          else if (Number.isInteger(value)) Services.prefs.setIntPref(name, value);
          else Services.prefs.setStringPref(name, String(value));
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
            if (/\.(ldb|log)$/.test(f)) try { files.push({ name: PathUtils.filename(f), bytes: await IOUtils.read(f) }); } catch {}
          }
          const ls = readLocalStorage(files);
          const arr = (k) => { try { const v = JSON.parse(ls[k] || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
          const web = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
          const r = { found: true, bookmarks: 0, history: 0, settings: 0 };
          // favoris : dans la barre de favoris, sans doublon
          for (const b of arr('bookmarks')) {
            try {
              if (!web(b.url) || (await PlacesUtils.bookmarks.fetch({ url: b.url }))) continue;
              await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: b.url, title: String(b.title || b.url).slice(0, 500) });
              r.bookmarks++;
            } catch (e) { Cu.reportError(e); } // une entrée refusée n'arrête pas l'import
          }
          const hist = arr('history').filter((h) => web(h.url)).map((h) => ({ url: h.url, title: String(h.title || '').slice(0, 500), visits: [{ date: new Date(Number.isFinite(h.time) && h.time > 0 ? Math.min(h.time, Date.now()) : Date.now()) }] }));
          // historique importé une seule fois (sinon chaque import doublerait les visites)
          if (hist.length && !Services.prefs.getBoolPref('kaon.import.historyDone', false)) {
            let n = 0;
            await PlacesUtils.history.insertMany(hist, () => n++, (e) => Cu.reportError(e)).catch((e) => Cu.reportError(e));
            r.history = n;
            if (n) Services.prefs.setBoolPref('kaon.import.historyDone', true);
          }
          // réglages qui existent dans les deux Kaon
          let st = {};
          try { st = JSON.parse(await IOUtils.readUTF8(PathUtils.join(base, 'settings.json'))); } catch {}
          const set = (ok, fn) => { if (ok) { try { fn(); r.settings++; } catch (e) { Cu.reportError(e); } } };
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
            if (e) { await SearchService.setDefault(e, SearchService.CHANGE_REASON.USER); r.settings++; }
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
          try { data = JSON.parse(await IOUtils.readUTF8(file)); } catch { throw new ExtensionUtils.ExtensionError('Fichier illisible : ce n\'est pas un fichier de réglages Kaon.'); }
          if (data?.kaon !== 'reglages') throw new ExtensionUtils.ExtensionError('Ce fichier n\'est pas un fichier de réglages Kaon.');
          const { prefs, storage } = readSettings(data), P = Services.prefs;
          for (const [n, v] of prefs) {
            try { if (typeof v === 'boolean') P.setBoolPref(n, v); else if (Number.isInteger(v)) P.setIntPref(n, v); else P.setStringPref(n, v); } catch (e) { Cu.reportError(e); }
          }
          if (Object.keys(storage).length) P.setStringPref('kaon.import.pending', JSON.stringify(storage));
          for (const w of Services.wm.getEnumerator('navigator:browser')) { try { applySpace(Cu.waiveXrays(w)); } catch {} }
          return { prefs: prefs.length, storage: Object.keys(storage).length };
        },
        async takeImported() {
          const v = Services.prefs.getStringPref('kaon.import.pending', '');
          if (!v) return null;
          Services.prefs.clearUserPref('kaon.import.pending');
          try { return readSettings({ storage: JSON.parse(v) }).storage; } catch { return null; }
        },
        async isDefaultBrowser() {
          try { return Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser')).ShellService.isDefaultBrowser(false, false); } catch { return null; }
        },
        async checkUpdate() { return checkUpdate(); },
        async installUpdate() { return installUpdate(); },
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
        async run(command) {
          const win = Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser'));
          if (!win) return;
          switch (command) {
            case 'private': win.OpenBrowserWindow({ private: true }); break;
            case 'tor': { const o = win.OpenBrowserWindow({ private: true }); if (!o) break; const w = Cu.waiveXrays(o); if (!torWindows().length) w.addEventListener('load', () => w.delayedStartupPromise.then(() => setTor(w, true)), { once: true }); break; }
            case 'torToggle': await setTor(win, !win.__kaonTor); break;
            case 'torNew': await torNewIdentity(); for (const b of win.gBrowser.browsers) b.reload(); break;
            case 'clear': win.Sanitizer.showUI(win); break;
            case 'settings': win.openPreferences(); break;
            case 'privacy': win.openPreferences('privacy'); break;
            case 'passwords': win.openTrustedLinkIn('about:logins', 'tab'); break;
            case 'addons': win.BrowserAddonUI.openAddonsMgr(); break;
            case 'migrate': win.MigrationUtils.showMigrationWizard(win, { entrypoint: win.MigrationUtils.MIGRATION_ENTRYPOINTS.FILE_MENU }); break;
            case 'default': await win.ShellService.setDefaultBrowser(false); break; // Windows : ouvre au besoin les Paramètres du système
            case 'clearPrivate': if (PrivateBrowsingUtils.isWindowPrivate(win)) { clearPrivateData(); for (const b of win.gBrowser.browsers) if (!b.currentURI.spec.startsWith('about:')) b.reload(); } break;
            case 'reset': { const { ResetProfile } = ChromeUtils.importESModule('resource://gre/modules/ResetProfile.sys.mjs'); ResetProfile.openConfirmationDialog(win); break; }
            case 'resetAll': await resetAll(); break;
            case 'keysPause': pauseShortcuts(true); break;
            case 'keysResume': pauseShortcuts(false); break;
          }
        },
      },
    };
  }
};
