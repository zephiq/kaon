/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, palette de commandes Ctrl+K.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// Icônes au trait (24×24) : dessinées en SVG avec currentColor, elles suivent le thème.
const PALETTE_ICONS = {
  tab: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',
  plus: 'M12 5v14M5 12h14',
  window: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M7 6.5h.01',
  private: 'M2 12h20M5 12l2-7h10l2 7M10 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 17q2-1.5 4 0',
  tor: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  space: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 14v6M13.5 17h6',
  go: 'M4 12h15M13 6l6 6-6 6',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  split: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 4v16',
  sidebar: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 4v16',
  pin: 'M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V17h14v-1.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z',
  compact: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
  crop: 'M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  brush: 'M9 15l11-11 0 3-8 9M9 15a3 3 0 0 0-3 3c0 1-1 2-2 2 1 1 3 1.5 4 1a3 3 0 0 0 1-6z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  pip: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 12h6v4h-6z',
  reader: 'M12 7v13M3 5h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v13h-6a3 3 0 0 0-3 2 3 3 0 0 0-3-2H3z',
  find: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4M14 3l5 5M15 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM21 22l-3-3',
  print: 'M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M7 14h10v7H7z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  download: 'M12 3v12M7 11l5 5 5-5M5 21h14',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  key: 'M8 11a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM11.5 12.5L20 4M16 8l3 3',
  puzzle: 'M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v5H6v-5h2a2 2 0 1 0 0-4H6V6h4z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  text: 'M5 5h14M5 10h14M5 15h14M5 20h8',
  camera: 'M4 7h4l2-3h4l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 9.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  link: 'M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7L12 17',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  calc: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
};
function paletteIcon(d, name) {
  const NS = 'http://www.w3.org/2000/svg', svg = d.createElementNS(NS, 'svg'), path = d.createElementNS(NS, 'path');
  svg.setAttribute('class', 'kcmd-ico');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', PALETTE_ICONS[name]);
  svg.append(path);
  return svg;
}
// ---------- Palette Ctrl+K (comme l'ancien Kaon) ----------
// Onglets ouverts (tous les espaces), actions et réglages, favoris, historique et recherche web, au clavier.
const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function paletteActions(win) {
  const cmd = (id) => () => win.document.getElementById(id)?.doCommand();
  const priv = PrivateBrowsingUtils.isWindowPrivate(win);
  return [
    ['Nouvel onglet', 'Ctrl+T', () => win.BrowserCommands.openTab(), 'plus'],
    ['Nouvelle fenêtre', 'Ctrl+N', () => win.OpenBrowserWindow(), 'window'],
    ['Nouvelle fenêtre privée', shortcutText('private'), () => win.OpenBrowserWindow({ private: true }), 'private'],
    ['Nouvelle fenêtre privée avec Tor', '', () => openTorWindow(win), 'tor'],
    ...(priv ? [] : [['Nouvel espace', '', () => addSpace(win), 'space'], ...spacesList().map((s) => [`Aller à l'espace « ${s.name} »`, '', () => switchSpace(win, s.id), 'go'])]),
    ['Rechercher un onglet ouvert ou fermé récemment', shortcutText('tabsearch'), () => win.setTimeout(() => openPalette(win, 'tabs'), 0), 'search'],
    ['Écran partagé', shortcutText('split'), () => ACTIONS['kaon-split'](win), 'split'],
    ['Onglets verticaux', '', () => ACTIONS['kaon-vtabs'](win), 'sidebar'],
    ['Toujours au premier plan', shortcutText('ontop'), () => ACTIONS['kaon-ontop'](win), 'pin'],
    ['Mode compact', shortcutText('compact'), () => ACTIONS['kaon-compact'](win), 'compact'],
    ['Détacher une zone en mini-fenêtre', '', () => selectZone(win), 'crop'],
    // outil de Firefox : absent tant que distribution/policies.json le coupe (DisableFirefoxScreenshots)
    ...(Services.prefs.getBoolPref('screenshots.browser.component.enabled', false) ? [['Capture d\'écran', '', () => Services.obs.notifyObservers(win, 'menuitem-screenshot'), 'camera']] : []),
    ['Bouclier', '', () => openShield(win), 'shield'],
    ['Copier le lien sans pistage', shortcutText('copylink'), () => copyCleanLink(win), 'link'],
    ...(canCopyPage(win.gBrowser.selectedBrowser) ? [['Copier la page en texte', '', () => copyPageText(win), 'text']] : []),
    ...(model3d.on && model3d.found.get(win.gBrowser.selectedBrowser) ? [['Modèles 3D de la page', '', () => openModels(win), 'cube']] : []),
    ...(canZap(win.gBrowser.selectedBrowser) ? [['Nettoyer la page (masquer des éléments)', '', () => startZap(win), 'brush']] : []),
    ['Personnaliser ce site (CSS)', '', () => openBoost(win), 'code'],
    [Services.prefs.getBoolPref('kaon.forceDark', false) ? 'Ne plus forcer le thème sombre sur les sites' : 'Forcer le thème sombre sur les sites', '', () => Services.prefs.setBoolPref('kaon.forceDark', !Services.prefs.getBoolPref('kaon.forceDark', false)), 'moon'],
    ['Incrustation vidéo', shortcutText('pip'), cmd('View:PictureInPicture'), 'pip'],
    ['Mode lecture', shortcutText('reader'), cmd('View:ReaderView'), 'reader'],
    ['Rechercher dans la page', 'Ctrl+F', () => win.gLazyFindCommand('onFindCommand'), 'find'],
    ['Imprimer', 'Ctrl+P', cmd('cmd_print'), 'print'],
    ['Plein écran', 'F11', () => win.BrowserCommands.fullScreen(), 'full'],
    ['Historique', 'Ctrl+H', () => win.SidebarController.toggle('viewHistorySidebar'), 'history'],
    ['Téléchargements', 'Ctrl+J', () => win.BrowserCommands.downloadsUI(), 'download'],
    ['Favoris', 'Ctrl+Maj+O', () => win.PlacesCommandHook.showPlacesOrganizer('AllBookmarks'), 'star'],
    ['Mots de passe', '', () => win.openTrustedLinkIn('about:logins', 'tab'), 'key'],
    ['Extensions', '', () => win.BrowserAddonUI.openAddonsMgr('addons://list/extension'), 'puzzle'],
    ['Effacer les données de navigation', 'Ctrl+Maj+Suppr', () => win.Sanitizer.showUI(win), 'trash'],
    ['Réglages', shortcutText('settings'), () => openReglages(win), 'settings'],
    ['Réglages : apparence', '', () => openReglages(win, 'apparence'), 'brush'],
    ['Réglages : confidentialité', '', () => openReglages(win, 'confidentialite'), 'lock'],
    ['Réglages : Tor', '', () => openReglages(win, 'tor'), 'tor'],
    ['Réglages : raccourcis clavier', '', () => openReglages(win, 'raccourcis'), 'settings'],
    ['Paramètres avancés (Firefox)', '', () => win.openPreferences(), 'settings'],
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
  const H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  const back = H('div');
  back.id = 'kaon-cmdk';
  back.className = 'k-veil kaon-cmdk';
  const box = H('div', 'kcmd-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', tabsOnly ? 'Recherche d\'onglets' : 'Palette de commandes');
  const input = H('input', 'kcmd-in');
  input.id = 'kaon-cmdk-in';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'kaon-cmdk-list');
  input.placeholder = tabsOnly ? 'Rechercher un onglet ouvert ou fermé récemment…' : 'Rechercher un onglet, une action, un favori ou sur le web…';
  const list = H('div', 'kcmd-list');
  list.id = 'kaon-cmdk-list';
  list.setAttribute('role', 'listbox');
  input.setAttribute('aria-label', input.placeholder);
  const top = H('div', 'kcmd-top'), foot = H('div', 'kcmd-foot');
  top.append(paletteIcon(d, 'search'), input);
  foot.setAttribute('aria-hidden', 'true');
  const keys = (...k) => k.map((x) => H('kbd', '', x));
  const [, enter, newTabHint] = [[['↑', '↓'], 'Naviguer'], [['Entrée'], 'Ouvrir'], ...(tabsOnly ? [] : [[['Ctrl', 'Entrée'], 'Nouvel onglet']]), [['Échap'], 'Fermer']].map(([k, what]) => {
    const hint = H('span');
    hint.append(...keys(...k), H('span', '', what));
    foot.append(hint);
    return hint;
  });
  box.append(top, list, foot);
  back.append(box);
  d.documentElement.append(back);
  let items = [], sel = 0, gen = 0;
  const close = () => {
    closeLayer(win, back);
    win.gBrowser.selectedBrowser.focus();
  };
  const host = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === 'moz-extension:' ? 'Kaon' : x.hostname.replace(/^www\./, '');
    } catch {
      return u;
    }
  }; // pas d'identifiant interne de l'extension
  const go = (url, newTab) => (newTab ? win.gBrowser.addTrustedTab(url, { inBackground: false }) : win.gBrowser.selectedBrowser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
  // surbrillance seule (sans reconstruire la liste) ; scroll : au clavier, l'en-tête de section reste visible
  const mark = (scroll) => {
    for (const r of list.querySelectorAll('.kcmd-row')) {
      const on = r.id === 'kcmd-opt-' + sel;
      r.classList.toggle('on', on);
      r.setAttribute('aria-selected', String(on));
      if (on && scroll) {
        if (!r.previousElementSibling?.classList.contains('kcmd-row')) r.previousElementSibling?.scrollIntoView({ block: 'nearest' });
        r.scrollIntoView({ block: 'nearest' });
      }
    }
    const calc = items[sel]?.kind === 'Calcul'; // Entrée copie : le pied le dit
    enter.lastChild.textContent = calc ? 'Copier' : 'Ouvrir';
    if (!tabsOnly) newTabHint.hidden = calc;
    if (items[sel]) input.setAttribute('aria-activedescendant', 'kcmd-opt-' + sel);
    else input.removeAttribute('aria-activedescendant');
  };
  const paint = () => {
    let group = null;
    list.replaceChildren();
    items.forEach((it, i) => {
      if (group?.getAttribute('aria-label') !== it.kind) {
        group = H('div');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', it.kind);
        const h = H('div', 'kcmd-head', it.kind);
        h.setAttribute('aria-hidden', 'true');
        group.append(h);
        list.append(group);
      }
      const r = H('div', 'kcmd-row');
      r.id = 'kcmd-opt-' + i;
      r.setAttribute('role', 'option');
      const ico = it.icon ? Object.assign(H('img', 'kcmd-ico'), { src: it.icon, alt: '' }) : paletteIcon(d, it.ico);
      const txt = H('div', 'kcmd-txt');
      txt.append(H('b', '', it.title), H('small', '', it.sub || ''));
      r.append(ico, txt);
      if (it.kbd) {
        const k = H('span', 'kcmd-keys');
        k.append(...it.kbd.split(/\+(?!$)/).map((x) => H('kbd', '', x)));
        r.append(k);
      }
      r.onmousemove = () => {
        if (sel !== i) {
          sel = i;
          mark();
        }
      };
      r.onclick = (e) => run(i, e.ctrlKey);
      group.append(r);
    });
    if (!items.length) list.append(H('div', 'kcmd-empty', 'Aucun onglet ne correspond.'));
    list.scrollTop = 0;
    mark();
  };
  const run = (i, newTab) => {
    const it = items[i];
    if (!it || !back.id) return; // déjà lancée (Entrée tapée deux fois pendant la recherche)
    close();
    it.run(newTab);
  };
  const render = async () => {
    dirty = false;
    const raw = input.value.trim(), q = norm(raw), words = q.split(/\s+/).filter(Boolean), my = ++gen;
    const hit = (...t) => {
      const s = norm(t.join(' '));
      return words.every((w) => s.includes(w));
    };
    const next = [], calc = tabsOnly ? null : calculate(raw); // en tête : Entrée copie le résultat
    if (calc) next.push({ kind: 'Calcul', ico: 'calc', title: [readable(calc.value), calc.unit].filter(Boolean).join(' '), sub: 'Entrée pour copier', run: () => copyText(win, calc.value) });
    // puis, si l'on cherche, les autres fenêtres de même sorte (normale, privée et Tor ne se voient jamais entre elles)
    const kin = (w) => w !== win && PrivateBrowsingUtils.isWindowPrivate(w) === PrivateBrowsingUtils.isWindowPrivate(win) && !!w.__kaonTor === !!win.__kaonTor;
    for (const w of [win, ...(q || tabsOnly ? allBrowserWindows().filter(kin) : [])]) for (const t of w.gBrowser.tabs) {
      const u = t.linkedBrowser.currentURI.spec;
      if (t.closing || (/^about:(newtab|home|blank)/.test(u) || /^moz-extension:.*\/newtab\.html/.test(u)) || !hit(t.label, u)) continue;
      next.push({ kind: w === win ? 'Onglets ouverts' : 'Autres fenêtres', ico: 'tab', title: t.label, sub: host(u), icon: t.image || '', run: () => {
          if (w.closed || t.closing) return;
          if (t.__kaonSpace && t.__kaonSpace !== curSpace(w)) switchSpace(w, t.__kaonSpace);
          w.gBrowser.selectedTab = t;
          if (w !== win) w.focus();
        } });
    }
    if (tabsOnly) {
      let closed = [];
      try {
        closed = win.SessionStore.getClosedTabDataForWindow(win);
      } catch (e) {
        Cu.reportError(e);
      }
      for (const c of closed) {
        const e = c.state?.entries?.[(c.state.index || 1) - 1], u = e?.url || '';
        if (!u || !hit(c.title, u)) continue;
        next.push({ kind: 'Fermés récemment', ico: 'history', title: c.title || u, sub: host(u), run: () => win.SessionStore.undoCloseById(c.closedId, true, win) });
      }
      items = next.slice(0, 60);
      sel = 0;
      return paint();
    }
    next.splice(20); // beaucoup d'onglets ne doivent pas chasser les actions ni la recherche web ; Ctrl+Maj+A les montre tous
    for (const [label, kbd, fn, ico] of paletteActions(win)) if (!q || hit(label)) next.push({ kind: 'Actions', ico, title: label, kbd, run: fn });
    if (q) {
      const p = PrivateBrowsingUtils.isWindowPrivate(win) ? { bm: [], hist: [] } : await placesMatches(words).catch(() => ({ bm: [], hist: [] }));
      if (my !== gen) return;
      for (const b of p.bm) next.push({ kind: 'Favoris', ico: 'star', title: b.title || b.url, sub: host(b.url), run: (nt) => go(b.url, nt) });
      for (const h of p.hist) if (!p.bm.some((b) => b.url === h.url)) next.push({ kind: 'Historique', ico: 'history', title: h.title || h.url, sub: host(h.url), run: (nt) => go(h.url, nt) });
      const addr = logic().webUrl(raw), looksUrl = !!addr && /^https?:/i.test(addr); // même règle que la page d'accueil
      next.push({ kind: 'Web', ico: looksUrl ? 'globe' : 'search', title: looksUrl ? `Aller sur ${raw}` : `Rechercher « ${raw} »`,
        run: async (nt) => go(looksUrl ? addr : (await SearchService.getDefault()).getSubmission(raw).uri.spec, nt) }); // moteur choisi dans Kaon
    }
    items = next;
    sel = 0;
    paint();
  };
  // Entrée tapée avant la fin de la recherche : on attend les résultats du texte saisi, sinon l'ancienne liste serait lancée
  let typing = 0, dirty = false, ready = null;
  input.oninput = () => {
    dirty = true;
    win.clearTimeout(typing);
    typing = win.setTimeout(() => (ready = render()), 120);
  }; // une recherche dans l'historique par pause de frappe, pas par touche
  input.onkeydown = (e) => {
    // Tab / Maj+Tab : comme les flèches, le focus reste dans le champ (sinon Échap ne fermait plus la palette)
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      sel = Math.max(0, Math.min(items.length - 1, sel + 1));
      mark(true);
    }
    else if (e.key === 'ArrowUp' || e.key === 'Tab') {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
      mark(true);
    }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const nt = e.ctrlKey;
      if (dirty) {
        win.clearTimeout(typing);
        ready = render();
      }
      ready.then(() => run(sel, nt));
    }
    else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  back.onmousedown = (e) => {
    if (e.target === back) close();
  };
  // le clavier est parti ailleurs (Ctrl+T, Ctrl+L, F8) : la palette s'efface sans reprendre le focus ; changer de fenêtre ne la ferme pas
  input.onblur = () => win.setTimeout(() => {
    const a = d.activeElement;
    if (back.id && a && a !== d.documentElement && a !== d.body && !back.contains(a)) closeLayer(win, back);
  }, 0);
  ready = render();
  input.focus();
}
