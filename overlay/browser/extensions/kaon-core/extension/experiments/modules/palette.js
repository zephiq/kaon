/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, palette de commandes Ctrl+K.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Palette Ctrl+K (comme l'ancien Kaon) ----------
// Onglets ouverts (tous les espaces), actions et réglages, favoris, historique et recherche web, au clavier.
const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function paletteActions(win) {
  const cmd = (id) => () => win.document.getElementById(id)?.doCommand();
  const priv = PrivateBrowsingUtils.isWindowPrivate(win);
  return [
    ['Nouvel onglet', 'Ctrl+T', () => win.BrowserCommands.openTab()],
    ['Nouvelle fenêtre', 'Ctrl+N', () => win.OpenBrowserWindow()],
    ['Nouvelle fenêtre privée', shortcutText('private'), () => win.OpenBrowserWindow({ private: true })],
    ['Nouvelle fenêtre privée avec Tor', '', () => openTorWindow(win)],
    ...(priv ? [] : [['Nouvel espace', '', () => addSpace(win)], ...spacesList().map((s) => [`Aller à l'espace « ${s.name} »`, '', () => switchSpace(win, s.id)])]),
    ['Rechercher un onglet ouvert ou fermé récemment', shortcutText('tabsearch'), () => win.setTimeout(() => openPalette(win, 'tabs'), 0)],
    ['Écran partagé', shortcutText('split'), () => ACTIONS['kaon-split'](win)],
    ['Onglets verticaux', '', () => ACTIONS['kaon-vtabs'](win)],
    ['Toujours au premier plan', shortcutText('ontop'), () => ACTIONS['kaon-ontop'](win)],
    ['Mode compact', shortcutText('compact'), () => ACTIONS['kaon-compact'](win)],
    ['Détacher une zone en mini-fenêtre', '', () => selectZone(win)],
    ['Bouclier', '', () => openShield(win)],
    ...(canZap(win.gBrowser.selectedBrowser) ? [['Nettoyer la page (masquer des éléments)', '', () => startZap(win)]] : []),
    ['Personnaliser ce site (CSS)', '', () => openBoost(win)],
    [Services.prefs.getBoolPref('kaon.forceDark', false) ? 'Ne plus forcer le thème sombre sur les sites' : 'Forcer le thème sombre sur les sites', '', () => Services.prefs.setBoolPref('kaon.forceDark', !Services.prefs.getBoolPref('kaon.forceDark', false))],
    ['Incrustation vidéo', shortcutText('pip'), cmd('View:PictureInPicture')],
    ['Mode lecture', shortcutText('reader'), cmd('View:ReaderView')],
    ['Rechercher dans la page', 'Ctrl+F', () => win.gLazyFindCommand('onFindCommand')],
    ['Imprimer', 'Ctrl+P', cmd('cmd_print')],
    ['Plein écran', 'F11', () => win.BrowserCommands.fullScreen()],
    ['Historique', 'Ctrl+H', () => win.SidebarController.toggle('viewHistorySidebar')],
    ['Téléchargements', 'Ctrl+J', () => win.BrowserCommands.downloadsUI()],
    ['Favoris', 'Ctrl+Maj+O', () => win.PlacesCommandHook.showPlacesOrganizer('AllBookmarks')],
    ['Mots de passe', '', () => win.openTrustedLinkIn('about:logins', 'tab')],
    ['Extensions', '', () => win.BrowserAddonUI.openAddonsMgr('addons://list/extension')],
    ['Effacer les données de navigation', 'Ctrl+Maj+Suppr', () => win.Sanitizer.showUI(win)],
    ['Paramètres', shortcutText('settings'), () => win.openPreferences()],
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
  const H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  const back = H('div');
  back.id = 'kaon-cmdk';
  const box = H('div', 'kcmd-box');
  const input = H('input', 'kcmd-in');
  input.id = 'kaon-cmdk-in';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'kaon-cmdk-list');
  input.placeholder = tabsOnly ? 'Rechercher un onglet ouvert ou fermé récemment…' : 'Rechercher un onglet, une action, un favori ou sur le web…';
  const list = H('div', 'kcmd-list');
  list.id = 'kaon-cmdk-list';
  list.setAttribute('role', 'listbox');
  box.append(input, list);
  back.append(box);
  d.documentElement.append(back);
  let items = [], sel = 0, gen = 0;
  const close = () => {
    back.remove();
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
  const paint = () => {
    list.replaceChildren(...items.map((it, i) => {
      const r = H('div', 'kcmd-row' + (i === sel ? ' on' : ''));
      r.id = 'kcmd-opt-' + i;
      r.setAttribute('role', 'option');
      r.setAttribute('aria-selected', String(i === sel));
      const ico = it.icon ? Object.assign(H('img', 'kcmd-ico'), { src: it.icon }) : H('span', 'kcmd-ico kcmd-' + it.kindId);
      const txt = H('div');
      txt.append(H('b', '', it.title), H('small', '', it.sub || ''));
      r.append(ico, txt, H('span', 'kcmd-kind', it.kind));
      r.onmousemove = () => {
        if (sel !== i) {
          sel = i;
          paint();
        }
      };
      r.onclick = (e) => run(i, e.ctrlKey);
      return r;
    }));
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
    if (items[sel]) input.setAttribute('aria-activedescendant', 'kcmd-opt-' + sel);
    else input.removeAttribute('aria-activedescendant');
  };
  const run = (i, newTab) => {
    const it = items[i];
    if (!it || !back.isConnected) return; // déjà lancée (Entrée tapée deux fois pendant la recherche)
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
    const next = [];
    for (const t of win.gBrowser.tabs) {
      const u = t.linkedBrowser.currentURI.spec;
      if (t.closing || (/^about:(newtab|home|blank)/.test(u) || /^moz-extension:.*\/newtab\.html/.test(u)) || !hit(t.label, u)) continue;
      next.push({ kind: 'Onglet', kindId: 'tab', title: t.label, sub: host(u), icon: t.image || '', run: () => {
          if (t.__kaonSpace && t.__kaonSpace !== curSpace(win)) switchSpace(win, t.__kaonSpace);
          win.gBrowser.selectedTab = t;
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
        next.push({ kind: 'Fermé', kindId: 'hist', title: c.title || u, sub: host(u), run: () => win.SessionStore.undoCloseById(c.closedId, true, win) });
      }
      items = next.slice(0, 60);
      sel = 0;
      return paint();
    }
    next.splice(20); // beaucoup d'onglets ne doivent pas chasser les actions ni la recherche web ; Ctrl+Maj+A les montre tous
    for (const [label, kbd, fn] of paletteActions(win)) if (!q || hit(label)) next.push({ kind: 'Action', kindId: 'act', title: label, sub: kbd, run: fn });
    if (q) {
      const p = PrivateBrowsingUtils.isWindowPrivate(win) ? { bm: [], hist: [] } : await placesMatches(words).catch(() => ({ bm: [], hist: [] }));
      if (my !== gen) return;
      for (const b of p.bm) next.push({ kind: 'Favori', kindId: 'bm', title: b.title || b.url, sub: host(b.url), run: (nt) => go(b.url, nt) });
      for (const h of p.hist) if (!p.bm.some((b) => b.url === h.url)) next.push({ kind: 'Historique', kindId: 'hist', title: h.title || h.url, sub: host(h.url), run: (nt) => go(h.url, nt) });
      const addr = logic().webUrl(raw), looksUrl = !!addr && /^https?:/i.test(addr); // même règle que la page d'accueil
      next.push({ kind: 'Web', kindId: 'web', title: looksUrl ? `Aller sur ${raw}` : `Rechercher « ${raw} »`, sub: 'Entrée',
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
      paint();
    }
    else if (e.key === 'ArrowUp' || e.key === 'Tab') {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
      paint();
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
  // le clavier est parti ailleurs (Ctrl+T, Ctrl+L) : la palette s'efface sans reprendre le focus ; changer de fenêtre ne la ferme pas
  input.onblur = () => win.setTimeout(() => {
    const a = d.activeElement;
    if (back.isConnected && a && a !== d.documentElement && a !== d.body && !back.contains(a)) back.remove();
  }, 0);
  ready = render();
  input.focus();
}
