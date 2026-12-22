/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, fenêtre toujours au premier plan, coins arrondis et zones de redimensionnement (API Windows).
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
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
  const RECT = new ctypes.StructType(
    'RECT',
    [{ left: ctypes.int32_t }, { top: ctypes.int32_t }, { right: ctypes.int32_t }, { bottom: ctypes.int32_t }]
  );
  const H = ctypes.uintptr_t;
  const dwmSet = dwm.declare(
    'DwmSetWindowAttribute',
    ctypes.winapi_abi,
    ctypes.int32_t,
    H,
    ctypes.uint32_t,
    ctypes.voidptr_t,
    ctypes.uint32_t
  );
  const getRect = user32.declare('GetWindowRect', ctypes.winapi_abi, ctypes.int32_t, H, RECT.ptr);
  const getClient = user32.declare('GetClientRect', ctypes.winapi_abi, ctypes.int32_t, H, RECT.ptr);
  const POINT = new ctypes.StructType('POINT', [{ x: ctypes.int32_t }, { y: ctypes.int32_t }]);
  const toScreen = user32.declare('ClientToScreen', ctypes.winapi_abi, ctypes.int32_t, H, POINT.ptr);
  const setProp = user32.declare('SetPropW', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.char16_t.ptr, ctypes.uintptr_t);
  const getProp = user32.declare('GetPropW', ctypes.winapi_abi, ctypes.uintptr_t, H, ctypes.char16_t.ptr);
  const setPos = user32.declare(
    'SetWindowPos',
    ctypes.winapi_abi,
    ctypes.int32_t,
    H,
    ctypes.intptr_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.uint32_t
  );
  const setRgn = user32.declare('SetWindowRgn', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.voidptr_t, ctypes.int32_t);
  const roundRgn = gdi32.declare(
    'CreateRoundRectRgn',
    ctypes.winapi_abi,
    ctypes.voidptr_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t,
    ctypes.int32_t
  );
  const set = (hwnd, attr, value) => {
    const v = ctypes.uint32_t(value);
    dwmSet(ctypes.UInt64(hwnd), attr, v.address(), 4);
  };
  const releaseCapture = user32.declare('ReleaseCapture', ctypes.winapi_abi, ctypes.int32_t);
  const post = user32.declare('PostMessageW', ctypes.winapi_abi, ctypes.int32_t, H, ctypes.uint32_t, ctypes.uintptr_t, ctypes.intptr_t);
  winApi = {
    resize: (hwnd, ht, x, y) => {
      releaseCapture();
      post(ctypes.UInt64(hwnd), 0xA1, ht, (x & 0xFFFF) | ((y & 0xFFFF) << 16));
    }, // WM_NCLBUTTONDOWN : Windows lance le redimensionnement
    corner: (hwnd, pref) => set(hwnd, 33, pref), // DWMWA_WINDOW_CORNER_PREFERENCE
    border: (hwnd, colorref) => set(hwnd, 34, colorref), // DWMWA_BORDER_COLOR ; 0xFFFFFFFE = aucun contour
    // dessin de Windows autour de la fenêtre (ombre, liseré) : coupé quand Kaon découpe la forme, sinon il suit l'ancien rectangle
    // recalcul du cadre de la fenêtre (même taille, même place) : le moteur (nsWindow.cpp, marque KaonFrameless) retire alors sa bordure invisible
    // marque propre à chaque fenêtre, lue par le moteur (nsWindow.cpp) : vrai = fenêtre sans bordure invisible
    frameless: (hwnd, on) => {
      const h = ctypes.UInt64(hwnd);
      if (!!Number(getProp(h, 'KaonFrameless')) === on) return false;
      setProp(h, 'KaonFrameless', on ? 1 : 0);
      return true;
    },
    reframe: (hwnd) => {
      const h = ctypes.UInt64(hwnd), r = new RECT();
      getRect(h, r.address());
      setPos(h, 0, 0, 0, r.right - r.left, r.bottom - r.top, 0x0036);
    }, // FRAMECHANGED|NOMOVE|NOZORDER|NOACTIVATE
    frame: (hwnd, off) => set(hwnd, 2, off ? 1 : 0), // DWMWA_NCRENDERING_POLICY : 1 = désactivé, 0 = selon la fenêtre
    shape: (hwnd, d) => { // forme arrondie (diamètre en pixels réels) ; 0 = forme normale
      const h = ctypes.UInt64(hwnd);
      if (!d) return setRgn(h, null, 1);
      // zone affichée par Kaon seulement : sans les bordures de redimensionnement (sinon elles apparaissent en blanc)
      const r = new RECT(), c = new RECT(), p = new POINT();
      getRect(h, r.address());
      getClient(h, c.address());
      toScreen(h, p.address());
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
    if (!on) {
      old?.remove();
      continue;
    }
    if (old) continue;
    const e = d.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    e.id = 'kaon-edge-' + id;
    e.style.cssText = `position:fixed;${pos};z-index:2147483647;cursor:${cursor};-moz-window-dragging:no-drag`;
    e.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      api.resize(hwnd, ht, Math.round(ev.screenX * win.devicePixelRatio), Math.round(ev.screenY * win.devicePixelRatio));
    });
    d.documentElement.append(e);
  }
}
function windowCorners(win, radius, line) {
  // reprises d'abord : au lancement la fenêtre n'est pas encore prête et le premier essai peut échouer
  if (!win.__kaonShape) {
    win.__kaonShape = true;
    let t = 0;
    const edge = (k) => (PrivateBrowsingUtils.isWindowPrivate(win) ? '#3a2a52' : k.line); // même teinte qu'applyAccent
    const again = (delay = 60) => {
      win.clearTimeout(t);
      t = win.setTimeout(() => {
        const k = themeTokens();
        windowCorners(win, k.radius, edge(k));
      }, delay);
    };
    for (const ev of ['sizemodechange', 'activate']) win.addEventListener(ev, () => again());
    // pendant un redimensionnement la découpe doit suivre tout de suite (sinon l'ancienne taille rogne la fenêtre)
    win.addEventListener('resize', () => {
      const k = themeTokens();
      windowCorners(win, k.radius, edge(k));
      again(120);
    });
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
  } catch (e) {
    Cu.reportError(e);
  } // Windows 10 ou autre : réglage sans effet
}

// ---------- Pages chargées dans le processus de Kaon : couleurs du thème actif (pages.css et zone.xhtml lisent ces jetons) ----------
const THEMED_DOC = /^(about:(preferences|settings|addons|downloads)([?#]|$)|chrome:\/\/browser\/content\/sidebar\/|chrome:\/\/[^?#]*\/kaon-zone\.xhtml)/;
function themeDoc(doc) {
  if (!doc?.documentElement || !THEMED_DOC.test(doc.documentURI)) return;
  const w = Cu.waiveXrays(doc.defaultView);
  if (!w) return;
  applyAccent(w);
  const root = doc.documentElement;
  // fenêtre privée : applyAccent n'y pose que l'accent ; mêmes fonds violets que chrome.css
  if (PrivateBrowsingUtils.isWindowPrivate(w))
    for (const [n, v] of Object.entries({ bg: '#120c1c', s1: '#1a1226', s2: '#231833', s3: '#2f2142', line: '#3a2a52', 'line-soft': '#2f2142', text: '#ececf3', muted: '#aaa3bd' })) root.style.setProperty('--k-' + n, v);
  root.toggleAttribute('kaon-themed', true);
}
const themeDocObserver = { observe: (doc) => {
  try {
    themeDoc(doc);
  } catch (e) {
    console.warn('[kaon] couleurs de la page', e);
  }
} };
Services.obs.addObserver(themeDocObserver, 'document-element-inserted');
// changement de thème : les pages déjà ouvertes suivent (après applyAccent des fenêtres, d'où le report)
const themeOpenDocs = { observe: () => Services.tm.dispatchToMainThread(() => {
  for (const win of Services.wm.getEnumerator('navigator:browser'))
    for (const b of [...Cu.waiveXrays(win).gBrowser.browsers, win.document.getElementById('sidebar')]) themeDocObserver.observe(b?.contentDocument);
}) };
for (const n of ['kaon.theme', 'kaon.accent', 'kaon.theme.radius', 'kaon.forceDark']) Services.prefs.addObserver(n, themeOpenDocs);

// ---------- Barre d'adresse vide sur les pages de Kaon (pas d'identifiant interne « moz-extension://… » à l'écran) ----------
// Seulement ces pages, de cette extension. Firefox vérifie en plus que le contenu vient bien de cette adresse
// (checkEmptyPageOrigin) : une page web ne peut pas obtenir une barre vide. player.html garde son adresse.
function hideKaonUrls(win) {
  const policy = WebExtensionPolicy.getByID('kaon-core@kaon.local');
  if (!policy || !Array.isArray(win.gInitialPages)) return;
  for (const page of ['newtab', 'reglages', 'qs', 'downloads', 'firstrun']) {
    const url = policy.getURL(page + '.html');
    if (!win.gInitialPages.includes(url)) win.gInitialPages.push(url);
  }
  // page déjà affichée au moment de la préparation de la fenêtre : barre redessinée
  if (win.gBrowser?.selectedBrowser && win.gInitialPages.includes(win.gBrowser.currentURI.spec.split(/[?#]/)[0])) win.gURLBar.setURI();
}

