/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, « Nettoyer la page » : masquer d'un clic des éléments d'un site, retenus pour les visites suivantes.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// kaon.zaps : { "domaine": [{ s: sélecteur, l: nom affiché }] }. Appliqué par la feuille des Boosts (applyBoosts).
const zap = { priv: {}, on: new WeakMap() }; // priv : navigation privée, en mémoire seulement ; on : choix de la séance en cours
function zapList() {
  try {
    const o = JSON.parse(Services.prefs.getStringPref('kaon.zaps', '{}'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}
const zapPrivate = (b) => !!b.browsingContext?.usePrivateBrowsing;
// éléments masqués sur le site de cet onglet ; en privé, ceux de la navigation normale s'appliquent aussi mais ne se modifient pas
function siteZaps(b) {
  const l = (zapPrivate(b) ? zap.priv : zapList())[siteDomain(b)];
  return Array.isArray(l) ? l : [];
}
function writeZaps(b, fn) {
  const dom = siteDomain(b), priv = zapPrivate(b), all = priv ? zap.priv : zapList();
  const l = fn(Array.isArray(all[dom]) ? all[dom] : []);
  if (l.length) all[dom] = l;
  else delete all[dom];
  if (priv) zapPrivSheet();
  else Services.prefs.setStringPref('kaon.zaps', JSON.stringify(all)); // l'observateur refait la feuille
}
// navigation privée : la feuille n'est chargée que dans les pages privées, jamais dans une fenêtre normale
function zapPrivSheet() {
  const css = logic().zapSheet(zap.priv);
  Services.ppmm.sharedData.set('kaon:zapPriv', css); // lu par chaque nouvelle page privée
  Services.ppmm.sharedData.flush();
  for (const w of Services.wm.getEnumerator('navigator:browser'))
    if (PrivateBrowsingUtils.isWindowPrivate(w)) for (const b of Cu.waiveXrays(w).gBrowser?.browsers || []) zapActor(b)?.sendAsyncMessage('sheet', { css });
}
function registerZap(rootURI) {
  try {
    ChromeUtils.registerWindowActor('KaonZap', {
      parent: { esModuleURI: rootURI + 'zap-parent.mjs' },
      child: { esModuleURI: rootURI + 'zap-child.mjs', events: { DOMWindowCreated: {} } },
      messageManagerGroups: ['browsers'],
    });
  } catch {} // déjà enregistré
  ChromeUtils.importESModule(rootURI + 'zap-parent.mjs').KaonZap.handler = (b, name, data) => {
    const mine = zap.on.get(b);
    if (!mine || mine.dom !== siteDomain(b)) return; // rien n'est accepté d'une page hors d'un nettoyage lancé par l'utilisateur
    const actor = zapActor(b);
    if (name === 'done') {
      zap.on.delete(b);
      actor?.sendAsyncMessage('stop');
      return;
    }
    if (name === 'pick') {
      if (!logic().okSelector(data?.s) || siteZaps(b).length >= 200) return;
      writeZaps(b, (l) => [...l.filter((x) => x.s !== data.s), { s: data.s, l: String(data.l || '').slice(0, 60) }]);
      mine.picked.push(data.s);
    } else if (name === 'undo' && mine.picked.length) {
      const s = mine.picked.pop();
      writeZaps(b, (l) => l.filter((x) => x.s !== s));
    }
    actor?.sendAsyncMessage('count', { n: mine.picked.length });
  };
  Services.obs.addObserver(() => {
    zap.priv = {};
    zapPrivSheet();
  }, 'last-pb-context-exited');
}
function zapActor(b) {
  try {
    return b.browsingContext.currentWindowGlobal.getActor('KaonZap');
  } catch {
    return null; // page sans acteur (page interne)
  }
}
const canZap = (b) => logic().okDomain(siteDomain(b));
function startZap(win) {
  const b = win.gBrowser.selectedBrowser;
  if (!canZap(b)) return;
  zap.on.set(b, { dom: siteDomain(b), picked: [] });
  b.focus();
  zapActor(b)?.sendAsyncMessage('start');
}
