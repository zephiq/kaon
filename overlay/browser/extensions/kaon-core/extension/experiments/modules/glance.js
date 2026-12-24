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
      // fenêtre Tor : un onglet, seul à recevoir toutes les protections (torFP) ; l'aperçu n'en fait pas partie
      if (win.__kaonTor) return orig.call(this, url, 'tab', params);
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
  back.className = 'k-veil kaon-glance';
  const box = H('div', 'kgl-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Aperçu du lien');
  if (params.player) { back.classList.add('kgl-player'); box.setAttribute('aria-label', 'Lecteur Kaon'); }
  const bar = H('div', 'kgl-bar'), title = H('span', 'kgl-title', params.player ? params.title : url);
  const openTab = H('button', 'kgl-btn', 'Ouvrir dans un onglet'), close = H('button', 'kgl-btn', 'Fermer');
  close.title = 'Fermer (Échap)';
  bar.append(title, ...(params.player ? [] : [openTab]), close);
  const b = d.createXULElement('browser');
  b.className = 'kgl-browser';
  for (const [k, v] of [['type', 'content'], ['remote', 'true'], ['maychangeremoteness', 'true'], ['flex', '1'], ['context', 'contentAreaContextMenu'], ['tooltip', 'aHTMLTooltip'], ['autocompletepopup', 'PopupAutoComplete'],
    ['remoteType', ChromeUtils.predictRemoteTypeForURI(url, { window: win })]]) b.setAttribute(k, v);
  // conteneur de l'onglet d'origine : ses cookies, pas ceux du conteneur par défaut
  if (params.userContextId) b.setAttribute('usercontextid', String(params.userContextId));
  // lecteur : page de kaon-core, chargée dans le processus des extensions pour recevoir l'API browser.*
  if (params.player) { b.setAttribute('remoteType', 'extension'); b.setAttribute('messagemanagergroup', 'webext-browsers'); b.setAttribute('webextension-view-type', 'tab'); }
  box.append(bar, b);
  back.append(box);
  d.documentElement.append(back);
  // la barre d'adresse est dans la couche supérieure : l'aperçu couvre seulement la zone des pages, sous la barre d'outils
  const fit = () => {
    if (back.classList.contains('kgl-full')) return Object.assign(back.style, { top: '0', left: '0', width: '100%', height: '100%' });
    const area = d.getElementById('tabbrowser-tabbox')?.getBoundingClientRect();
    if (area) Object.assign(back.style, { top: area.top + 'px', left: area.left + 'px', width: area.width + 'px', height: area.height + 'px' });
  };
  fit();
  win.addEventListener('resize', fit);
  // plein écran du lecteur : la page d'extension n'a pas droit au plein écran DOM dans ce cadre ; la fenêtre passe
  // en plein écran et le lecteur la recouvre entièrement
  back.__full = (on) => {
    back.classList.toggle('kgl-full', on);
    win.fullScreen = on;
    fit();
    return on;
  };
  let playerId = 0;
  const drop = () => dropReferer(playerId);
  win.addEventListener('unload', drop); // fenêtre fermée avec le lecteur ouvert
  const done = () => {
    if (back.classList.contains('kgl-full')) back.__full(false);
    win.removeEventListener('resize', fit);
    win.removeEventListener('keydown', onKey, true);
    win.gBrowser.tabContainer.removeEventListener('TabSelect', done);
    win.removeEventListener('unload', drop);
    drop();
    closeLayer(win, back);
    win.gBrowser.selectedBrowser.focus();
  };
  back.__close = done;
  // lecteur dans un vrai onglet, à côté de la page d'origine (l'onglet sélectionné : en changer ferme ce cadre)
  if (params.player) back.__tab = (at) => {
    const u = b.currentURI.spec.replace(/#.*$/, '').replace(/&(at|tab_view)=[^&]*/g, '') + `&at=${at}&tab_view=1`;
    const tab = win.gBrowser.addTab(u, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      relatedToCurrent: true,
      userContextId: params.userContextId || 0
    });
    setReferer(tab.linkedBrowser, u, params.referer); // même tour de boucle que addTab : avant la première requête
    followPlayer(tab, tab.linkedBrowser.browserId);
    win.gBrowser.selectedTab = tab;
    done();
  };
  // Échap : vu par la fenêtre avant la page (événements clavier du chrome d'abord)
  const onKey = (e) => {
    if (e.key === 'Escape') {
      if (back.__menu && d.activeElement === b) return; // menu ouvert : le lecteur le ferme lui-même
      e.preventDefault();
      e.stopPropagation();
      if (back.classList.contains('kgl-full')) back.__full(false); // Échap quitte d'abord le plein écran
      else done();
    }
  };
  win.addEventListener('keydown', onKey, true);
  close.onclick = done;
  back.onmousedown = async (e) => {
    // un clic à côté ne jette pas un texte tapé dans l'aperçu (Échap et Fermer, si)
    if (e.target === back && (params.player || !await hasDraft({ linkedBrowser: b })) && back.id) done();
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
  // le site d'abord, toujours : une page choisit son titre et pourrait s'appeler « accounts.google.com »
  const showTitle = () => {
    let host = '';
    try {
      host = b.currentURI.displayHost;
    } catch {
      // page sans hôte
    }
    title.textContent = [host, b.contentTitle || (host ? '' : b.currentURI?.spec || url)].filter(Boolean).join(' · ');
  };
  if (!params.player) back.__nav = { // gardé ici : le navigateur n'en tient qu'une référence faible
    QueryInterface: ChromeUtils.generateQI(['nsIWebProgressListener', 'nsISupportsWeakReference']),
    onLocationChange: (progress) => { if (progress.isTopLevel) showTitle(); }
  };
  if (!params.player) b.addProgressListener(back.__nav, Ci.nsIWebProgress.NOTIFY_LOCATION);
  if (!params.player) b.addEventListener('pagetitlechanged', () => {
    showTitle();
  });
  if (params.player) setReferer(b, url, params.referer);
  playerId = b.browserId; // lu maintenant : il n'existe plus une fois le cadre retiré
  b.loadURI(
    Services.io.newURI(url),
    {
      triggeringPrincipal: params.player ? Services.scriptSecurityManager.getSystemPrincipal() : params.triggeringPrincipal || Services.scriptSecurityManager.createNullPrincipal({}),
      referrerInfo: params.referrerInfo,
      policyContainer: params.policyContainer,
      hasValidUserGestureActivation: true
    }
  );
  win.gBrowser.tabContainer.addEventListener('TabSelect', done); // autre onglet : l'aperçu se ferme
  b.focus();
}

// Lecteur Kaon : beaucoup de sites ne servent la vidéo qu'à leur propre page. Les requêtes faites par la page du
// lecteur, dans son cadre ou son onglet (et seulement elles), reçoivent la page d'origine comme provenance.
// Rangée par browserId : il survit au changement de processus et au déplacement de l'onglet vers une autre fenêtre.
const referers = new Map(); // browserId → { ref, page }
function setReferer(browser, url, ref) {
  if (!ref) return;
  const id = browser.browserId;
  dropReferer(id);
  referers.set(id, { ref, page: url.split('?')[0] });
  if (referers.size === 1) Services.obs.addObserver(refererObserver, 'http-on-modify-request');
}
// plus aucun lecteur ouvert : les requêtes du navigateur ne passent plus par ici
function dropReferer(id) {
  if (referers.delete(id) && !referers.size) Services.obs.removeObserver(refererObserver, 'http-on-modify-request');
}
// onglet du lecteur : provenance gardée s'il change de fenêtre, oubliée quand il se ferme
function followPlayer(tab, id) {
  const win = tab.ownerDocument.defaultView;
  const end = (e) => {
    tab.removeEventListener('TabClose', end);
    win.removeEventListener('unload', end);
    const to = e.type === 'TabClose' && e.detail?.adoptedBy;
    if (to) followPlayer(to, id);
    else dropReferer(id);
  };
  tab.addEventListener('TabClose', end);
  win.addEventListener('unload', end);
}
const refererObserver = {
  observe(ch) {
    if (!(ch instanceof Ci.nsIHttpChannel)) return;
    const top = ch.loadInfo?.browsingContext?.top, r = top && referers.get(top.browserId);
    // l'onglet part vers un autre site : ni cette navigation ni les pages suivantes ne reçoivent la provenance
    if (!r || ch.loadInfo.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_DOCUMENT || top.currentWindowGlobal?.documentURI?.spec.split('?')[0] !== r.page) return;
    const ref = refererFor(r.ref, ch.URI.spec); // les serveurs d'un autre site n'ont que l'origine de la page
    try {
      ch.setRequestHeader('Referer', ref, false);
      if (ch.getRequestHeader('Origin')) ch.setRequestHeader('Origin', Services.io.newURI(ref).prePath, false);
    } catch {} // pas d'en-tête Origin : rien à remplacer
  }
};
