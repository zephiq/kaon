/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, aperçu de lien Glance.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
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
      try {
        return openGlance(win, url, params);
      } catch (e) {
        Cu.reportError(e);
      }
    }
    return orig.apply(this, arguments);
  };
}
function openGlance(win, url, params) {
  const d = win.document;
  d.getElementById('kaon-glance')?.__close();
  const H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  const back = H('div');
  back.id = 'kaon-glance';
  const box = H('div', 'kgl-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Aperçu du lien');
  const bar = H('div', 'kgl-bar'), title = H('span', 'kgl-title', url);
  const openTab = H('button', 'kgl-btn', 'Ouvrir dans un onglet'), close = H('button', 'kgl-btn', 'Fermer');
  close.title = 'Fermer (Échap)';
  bar.append(title, openTab, close);
  const b = d.createXULElement('browser');
  b.className = 'kgl-browser';
  for (const [k, v] of [['type', 'content'], ['remote', 'true'], ['maychangeremoteness', 'true'], ['flex', '1'], ['context', 'contentAreaContextMenu'], ['tooltip', 'aHTMLTooltip'], ['autocompletepopup', 'PopupAutoComplete'],
    ['remoteType', ChromeUtils.predictRemoteTypeForURI(url, { window: win })]]) b.setAttribute(k, v);
  // conteneur de l'onglet d'origine : ses cookies, pas ceux du conteneur par défaut
  if (params.userContextId) b.setAttribute('usercontextid', String(params.userContextId));
  box.append(bar, b);
  back.append(box);
  d.documentElement.append(back);
  // la barre d'adresse est dans la couche supérieure : l'aperçu couvre seulement la zone des pages, sous la barre d'outils
  const fit = () => {
    const area = d.getElementById('tabbrowser-tabbox')?.getBoundingClientRect();
    if (area) Object.assign(back.style, { top: area.top + 'px', left: area.left + 'px', width: area.width + 'px', height: area.height + 'px' });
  };
  fit();
  win.addEventListener('resize', fit);
  const done = () => {
    win.removeEventListener('resize', fit);
    win.removeEventListener('keydown', onKey, true);
    win.gBrowser.tabContainer.removeEventListener('TabSelect', done);
    back.remove();
    win.gBrowser.selectedBrowser.focus();
  };
  back.__close = done;
  // Échap : vu par la fenêtre avant la page (événements clavier du chrome d'abord)
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      done();
    }
  };
  win.addEventListener('keydown', onKey, true);
  close.onclick = done;
  back.onmousedown = (e) => {
    if (e.target === back) done();
  };
  openTab.onclick = () => {
    const u = b.currentURI?.spec;
    // l'onglet recharge la page (l'état du panneau, comme un formulaire en cours, n'est pas transféré)
    if (/^https?:/i.test(u || ''))
      win.gBrowser.selectedTab = win.gBrowser.addTab(
        u,
        {
          triggeringPrincipal: b.contentPrincipal || params.triggeringPrincipal,
          relatedToCurrent: true,
          userContextId: params.userContextId || 0
        }
      );
    done();
  };
  b.addEventListener('pagetitlechanged', () => {
    title.textContent = b.contentTitle || b.currentURI?.spec || url;
  });
  b.loadURI(
    Services.io.newURI(url),
    {
      triggeringPrincipal: params.triggeringPrincipal || Services.scriptSecurityManager.createNullPrincipal({}),
      referrerInfo: params.referrerInfo,
      policyContainer: params.policyContainer,
      hasValidUserGestureActivation: true
    }
  );
  win.gBrowser.tabContainer.addEventListener('TabSelect', done); // autre onglet : l'aperçu se ferme
  b.focus();
}
