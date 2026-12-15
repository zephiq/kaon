/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, espaces de travail.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Espaces de travail (comme l'ancien Kaon) ----------
// Pastilles à gauche des onglets : chaque onglet appartient à un espace, seuls ceux de l'espace actif sont affichés.
// Liste des espaces dans la préférence kaon.spaces ; espace de chaque onglet gardé par la restauration de session.
const { SessionStore } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStore.sys.mjs');
const SPACE_COLORS = ['#8b7bff', '#4ade80', '#f472b6', '#38bdf8', '#fbbf24', '#fb7185'];
const XHTML = 'http://www.w3.org/1999/xhtml';
// Boutons natifs (toolbarbutton) : Windows les exclut du déplacement de fenêtre, un seul clic suffit (comme le « + » des onglets)
function pillButton(d, cls, label) {
  const b = d.createXULElement('toolbarbutton');
  b.className = cls;
  b.setAttribute('label', label);
  // info-bulle XUL
  Object.defineProperty(b, 'title', { set: (v) => b.setAttribute('tooltiptext', v), get: () => b.getAttribute('tooltiptext') });
  return b;
}
function spacesList() {
  try {
    const l = JSON.parse(Services.prefs.getStringPref('kaon.spaces', ''));
    if (Array.isArray(l) && l.length) return l;
  } catch {
    // préférence absente ou illisible : espaces par défaut
  }
  return [{ id: 1, name: 'Perso' }];
}
const saveSpaces = (l) => Services.prefs.setStringPref('kaon.spaces', JSON.stringify(l));
const tabSpace = (tab, def) => +SessionStore.getCustomTabValue(tab, 'kaonSpace') || def;
const setTabSpace = (tab, id) => SessionStore.setCustomTabValue(tab, 'kaonSpace', String(id));
const allBrowserWindows = () => [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => w.__kaon && !w.closed);

function curSpace(win) {
  const l = spacesList();
  if (!l.some((s) => s.id === win.__kaonSpace))
    win.__kaonSpace = l.some((s) => s.id === Services.prefs.getIntPref('kaon.spaces.current', 0)) ? Services.prefs.getIntPref('kaon.spaces.current', 0) : l[0].id;
  return win.__kaonSpace;
}

// Affiche les onglets de l'espace actif, cache les autres
function applySpace(win, skip = new Set()) { // skip : onglets sur le point d'être fermés
  if (PrivateBrowsingUtils.isWindowPrivate(win)) return;
  const g = win.gBrowser, cur = curSpace(win), first = spacesList()[0].id, ids = new Set(spacesList().map((s) => s.id));
  for (const t of g.tabs) {
    let s = tabSpace(t, 0);
    if (!ids.has(s)) {
      s = first;
      setTabSpace(t, s);
    } t.__kaonSpace = s;
  }
  const mine = g.tabs.filter((t) => t.__kaonSpace === cur && !t.closing && !skip.has(t));
  if (!mine.length) {
    const t = g.addTrustedTab(win.BROWSER_NEW_TAB_URL);
    setTabSpace(t, cur);
    t.__kaonSpace = cur;
    mine.push(t);
  }
  if ((g.selectedTab.__kaonSpace !== cur && !g.selectedTab.pinned) || skip.has(g.selectedTab))
    g.selectedTab = mine.slice().sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  for (const t of g.tabs) (t.__kaonSpace === cur ? g.showTab(t) : g.hideTab(t));
  paintSpaces(win);
}
function switchSpace(win, id) {
  win.__kaonSpace = id;
  Services.prefs.setIntPref('kaon.spaces.current', id);
  applySpace(win);
}
function addSpace(win) {
  const l = spacesList(), id = Math.max(0, ...l.map((s) => s.id)) + 1;
  l.push({ id, name: 'Espace ' + id });
  saveSpaces(l);
  switchSpace(win, id);
  for (const w of allBrowserWindows()) if (w !== win) paintSpaces(w);
}
function renameSpace(win, id) {
  const l = spacesList(), s = l.find((x) => x.id === id), v = { value: s.name };
  if (Services.prompt.prompt(win, 'Renommer l\'espace', 'Nom de l\'espace :', v, null, {}) && v.value.trim()) {
    s.name = v.value.trim().slice(0, 30);
    saveSpaces(l);
  }
  for (const w of allBrowserWindows()) paintSpaces(w);
}
function deleteSpace(win, id) {
  const l = spacesList();
  if (l.length < 2) return;
  const tabs = win.gBrowser.tabs.filter((t) => tabSpace(t, 0) === id && !t.pinned);
  if (tabs.length && !Services.prompt.confirm(win, 'Supprimer l\'espace', `Supprimer « ${l.find((s) => s.id === id).name} » et fermer ses ${tabs.length} onglet(s) ?`)) return;
  saveSpaces(l.filter((s) => s.id !== id));
  applySpace(win, new Set(tabs));
  win.gBrowser.removeTabs(tabs);
  for (const w of allBrowserWindows()) if (w !== win) applySpace(w);
}
function moveTabToSpace(win, tab, id) {
  setTabSpace(tab, id);
  tab.__kaonSpace = id;
  applySpace(win);
}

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
    const name = d.createXULElement('label');
    name.className = 'kaon-space-name';
    name.setAttribute('value', s.name);
    const x = d.createXULElement('image');
    x.className = 'kaon-space-x';
    x.setAttribute('tooltiptext', 'Supprimer l\'espace et ses onglets');
    x.hidden = spacesList().length < 2;
    b.append(name, x);
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      deleteSpace(win, s.id);
    });
    b.title = s.name + ' · Double-clic : renommer · Clic droit : menu · Déposez un onglet ici pour l\'y déplacer';
    b.onclick = (e) => {
      if (!e.target.classList?.contains('kaon-space-x')) switchSpace(win, s.id);
    };
    b.ondblclick = () => renameSpace(win, s.id);
    // clic droit : menu de l'espace (et pas celui de la barre d'outils)
    b.setAttribute('context', '');
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      spaceMenu(win, s.id).openPopupAtScreen(e.screenX, e.screenY, true);
    }, true);
    b.ondragover = (e) => {
      if (e.dataTransfer.types.includes('application/x-moz-tabbrowser-tab')) {
        e.preventDefault();
        b.classList.add('drop');
      }
    };
    b.ondragleave = () => b.classList.remove('drop');
    b.ondrop = (e) => {
      e.preventDefault();
      b.classList.remove('drop');
      const tab = e.dataTransfer.mozGetDataAt('application/x-moz-tabbrowser-tab', 0);
      if (tab && Cu.waiveXrays(tab.ownerDocument.defaultView) === win) moveTabToSpace(win, tab, s.id);
    };
    box.append(b);
  });
  const add = pillButton(d, 'kaon-pill add', '+');
  add.title = 'Nouvel espace';
  add.onclick = () => addSpace(win);
  box.append(add);
}
function spaceMenu(win, id) {
  const d = win.document;
  d.getElementById('kaon-space-menu')?.remove();
  const pop = d.createXULElement('menupopup');
  pop.id = 'kaon-space-menu';
  const item = (label, fn, disabled) => {
    const m = d.createXULElement('menuitem');
    m.setAttribute('label', label);
    if (disabled) m.setAttribute('disabled', 'true');
    m.addEventListener('command', fn);
    pop.append(m);
  };
  item('Renommer', () => renameSpace(win, id));
  item('Supprimer l\'espace et ses onglets', () => deleteSpace(win, id), spacesList().length < 2);
  d.getElementById('mainPopupSet').append(pop);
  return pop;
}

function setupSpaces(win, tries = 0) {
  const d = win.document, bar = d.getElementById('TabsToolbar');
  // la barre d'onglets peut ne pas être encore construite : on réessaie un peu plus tard
  if (!bar?.querySelector('.toolbar-items')) {
    if (tries < 20) win.setTimeout(() => setupSpaces(win, tries + 1), 250);
    else Cu.reportError('Kaon : barre d\'onglets introuvable, tentatives : ' + tries + ', ' + win.location.href);
    return;
  }
  if (d.getElementById('kaon-spaces')) return;
  const box = d.createElementNS(XHTML, 'div');
  box.id = 'kaon-spaces';
  bar.querySelector('.toolbar-items').before(box);
  placePills(win);
  // zone « non déplaçable » : sinon Windows prend le clic pour déplacer la fenêtre. Posée en style direct, car Firefox
  // ignore cette propriété dans une feuille d'extension.
  box.style.setProperty('-moz-window-dragging', 'no-drag');

  // menu clic droit d'un onglet : « Déplacer vers l'espace »
  const ctx = d.getElementById('tabContextMenu');
  if (ctx && !PrivateBrowsingUtils.isWindowPrivate(win)) {
    const menu = d.createXULElement('menu');
    menu.id = 'kaon-move-space';
    menu.setAttribute('label', 'Déplacer vers l\'espace');
    const pop = d.createXULElement('menupopup');
    menu.append(pop);
    const at = ctx.querySelector('#context_moveTabOptions');
    if (at) at.before(menu);
    else ctx.prepend(menu); // before() renvoie undefined : pas de ??
    ctx.addEventListener('popupshowing', (e) => {
      if (e.target !== ctx) return;
      const tab = win.TabContextMenu.contextTab, others = spacesList().filter((s) => s.id !== tabSpace(tab, 0));
      menu.hidden = !others.length;
      pop.replaceChildren(...others.map((s) => {
        const m = d.createXULElement('menuitem');
        m.setAttribute('label', s.name);
        m.addEventListener('command', () => moveTabToSpace(win, tab, s.id));
        return m;
      }));
    });
  }
  // nouvel onglet : dans l'espace actif ; onglets restaurés : on réapplique l'espace
  win.gBrowser.tabContainer.addEventListener('TabOpen', (e) => {
    if (!tabSpace(e.target, 0)) {
      setTabSpace(e.target, curSpace(win));
      e.target.__kaonSpace = curSpace(win);
    }
  });
  win.addEventListener('SSWindowRestored', () => applySpace(win));
  let apT = 0; // restauration de nombreux onglets : un seul passage regroupé
  win.gBrowser.tabContainer.addEventListener('SSTabRestored', () => {
    win.clearTimeout(apT);
    apT = win.setTimeout(() => applySpace(win), 150);
  });
  // onglets d'une fenêtre neuve (popup, onglet détaché) : dans l'espace actif, sinon ils seraient cachés derrière un onglet vide
  for (const t of win.gBrowser.tabs) if (!tabSpace(t, 0)) {
    setTabSpace(t, curSpace(win));
    t.__kaonSpace = curSpace(win);
  }
  applySpace(win);
  paintSpaces(win);
}

// Pastilles (espaces, Tor) : barre d'onglets en mode horizontal, barre de navigation en mode vertical (la barre d'onglets y est masquée)
// menu clic droit d'un onglet : « Ouvrir dans une fenêtre privée » (comme l'ancien Kaon), absent des fenêtres privées
function privateTabMenu(win) {
  const d = win.document, ctx = d.getElementById('tabContextMenu');
  if (!ctx || d.getElementById('kaon-tab-private') || PrivateBrowsingUtils.isWindowPrivate(win)) return;
  const m = d.createXULElement('menuitem');
  m.id = 'kaon-tab-private';
  m.setAttribute('label', 'Ouvrir dans une fenêtre privée');
  const at = d.getElementById('context_openTabInWindow');
  if (at) at.after(m);
  else ctx.prepend(m);
  ctx.addEventListener('popupshowing', (e) => {
    if (e.target !== ctx) return;
    m.hidden = !/^https?:/i.test(win.TabContextMenu.contextTab?.linkedBrowser.currentURI.spec || '');
  });
  m.addEventListener(
    'command',
    () => win.openTrustedLinkIn(win.TabContextMenu.contextTab.linkedBrowser.currentURI.spec, 'window', { private: true })
  );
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
