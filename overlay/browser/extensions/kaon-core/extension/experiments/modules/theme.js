/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, accent et jetons de thème appliqués à la fenêtre.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Couleur d'accent (comme l'ancien Kaon) : préférence kaon.accent, appliquée à toutes les fenêtres ----------
// Thème de Kaon (kaon.theme + accent, barre, arrondis), appliqué à chaque fenêtre : voir themes.js
const THEME_PREFS = ['kaon.theme', 'kaon.accent', 'kaon.theme.tb', 'kaon.theme.nt', 'kaon.theme.radius', 'kaon.theme.auto', 'kaon.theme.light',
  'kaon.theme.dark', 'kaon.theme.systemDark', 'kaon.theme.draft', 'kaon.themes.custom', 'kaon.ui.motion', 'kaon.ui.tabShape', 'kaon.ui.textSize'];
Services.prefs.clearUserPref('kaon.theme.draft'); // aperçu resté d'une session précédente
for (const n of [...THEME_PREFS, 'kaon.forceDark']) Services.prefs.addObserver(n, themeOpenDocs); // pages ouvertes (window-chrome.js)
Services.prefs.addObserver('kaon.spaces', () => { for (const w of allBrowserWindows()) paintSpaces(w); });
let kaonThemeLib = null;
const themeLib = () => {
  if (!kaonThemeLib) {
    kaonThemeLib = {};
    Services.scriptloader.loadSubScript('resource://builtin-addons/kaon-core/themes.js', kaonThemeLib);
  }
  return kaonThemeLib;
};
function themeTokens(win) {
  themeLib();
  const p = { 'kaon.theme.space': JSON.stringify(spaceLook(win)) };
  for (const n of THEME_PREFS) {
    const t = Services.prefs.getPrefType(n);
    // accent : seulement s'il a été choisi (sinon celui du thème)
    if (n === 'kaon.accent' && !Services.prefs.prefHasUserValue(n)) continue;
    p[n] = t === Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(n) : t === Services.prefs.PREF_INT ? Services.prefs.getIntPref(n) : t === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(n) : undefined;
  }
  return kaonThemeLib.KaonTheme.tokens(p);
}
// mode clair ou sombre de Windows (et non celui que Kaon impose aux pages), noté pour le thème automatique
function watchSystem(win) {
  if (win.__kaonSystem || win.document.documentElement.getAttribute('windowtype') !== 'navigator:browser') return;
  const q = win.__kaonSystem = win.matchMedia('(-moz-system-dark-theme)');
  const note = () => Services.prefs.setBoolPref('kaon.theme.systemDark', q.matches);
  q.addEventListener('change', note);
  note();
}
function applyAccent(win) {
  watchSystem(win);
  const k = themeTokens(win), root = win.document.documentElement, set = (n, v) => root.style.setProperty(n, v);
  // de sombre à clair ou l'inverse : aucun fondu, sinon texte et fond se croisent (chrome.css)
  root.toggleAttribute('kaon-snap', !PrivateBrowsingUtils.isWindowPrivate(win) && !!k.dark === root.hasAttribute('kaon-light'));
  root.setAttribute('kaon-text', Services.prefs.getStringPref('kaon.ui.textSize', 'normal'));
  for (const [n, v] of [['xs', 11], ['sm', 12], ['md', 13], ['lg', 15], ['xl', 22]])
    if (k.textScale === 1) root.style.removeProperty('--k-fs-' + n); else set('--k-fs-' + n, Math.round(v * k.textScale * 10) / 10 + 'px');
  root.setAttribute('kaon-motion', k.motion);
  root.setAttribute('kaon-tabs', Services.prefs.getStringPref('kaon.ui.tabShape', 'normal'));
  set('--k-accent', k.accent);
  set('--k-accent2', k.accent2);
  set('--k-accent-text', k.accentText);
  set('--k-accent-ink', k.ink);
  set('--k-accent-bg', k.accent);
  set('--k-r-sm', k.radius + 'px');
  set('--k-r-md', Math.round(k.radius * 1.5) + 'px');
  set('--k-r-lg', k.radius * 2 + 'px');
  // fenêtres privées : elles gardent leur propre teinte (reconnaissables d'un coup d'œil)
  root.toggleAttribute('kaon-round', k.radius >= 12);
  root.toggleAttribute('kaon-bubble', k.radius >= 18);
  if (PrivateBrowsingUtils.isWindowPrivate(win)) {
    // accent violet fixe, lisible sur le fond violet sombre
    const pa = kaonThemeLib.KaonTheme.privateAccent();
    set('--k-accent', pa.accent);
    set('--k-accent2', pa.accent2);
    set('--k-accent-text', pa.accent2);
    set('--k-accent-ink', pa.ink);
    set('--k-accent-bg', pa.accent);
    root.style.colorScheme = 'dark';
    if (win.document.documentElement.getAttribute('windowtype') === 'navigator:browser') windowCorners(win, k.radius, '#3a2a52');
    return;
  }
  for (const [n, v] of [
    ['bg', k.bg],
    ['s1', k.s1],
    ['s2', k.s2],
    ['s3', k.s3],
    ['s4', k.s4],
    ['line', k.line],
    ['line-soft', kaonThemeLib.KaonTheme.mix(k.line, k.bg, 0.4)],
    ['text', k.text],
    ['muted', k.tbMuted] // lisible aussi sur la barre en dégradé
  ])
    set('--k-' + n, v);
  set('--k-toolbox-bg', k.tbFlat);
  set('--k-toolbar-bg', k.tbImage === 'none' ? k.tbFlat : 'transparent');
  set('--k-tb-image', k.tbImage);
  // traits entre les boutons : sur un dégradé, --k-line ferait des taches
  set('--k-sep', k.tbImage === 'none' ? 'var(--k-line)' : 'color-mix(in srgb, var(--k-text) 28%, transparent)');
  set('--k-tb-accent', k.tbAccent); // bouclier : lisible sur la barre, même en dégradé
  // couleur sous les boutons de droite, pour détourer le compteur du bouclier (le dégradé y est aux trois quarts)
  set('--k-tb-under', k.tbImage === 'none' ? k.tbFlat : kaonThemeLib.KaonTheme.mix(k.tb1, k.tb2, 0.75));
  root.style.colorScheme = k.dark ? 'dark' : 'light'; // menus, barres de défilement et champs natifs suivent le thème
  // les sites (prefers-color-scheme : YouTube, etc.) suivent le thème Kaon : 0 = sombre, 1 = clair
  // kaon.forceDark : sites toujours en sombre, même avec un thème Kaon clair
  Services.prefs.setIntPref(
    'layout.css.prefers-color-scheme.content-override',
    k.dark || Services.prefs.getBoolPref('kaon.forceDark', false) ? 0 : 1
  );
  if (win.document.documentElement.getAttribute('windowtype') === 'navigator:browser') windowCorners(win, k.radius, k.line);
  root.toggleAttribute('kaon-round', k.radius >= 12);
  root.toggleAttribute('kaon-bubble', k.radius >= 18);
  root.toggleAttribute('kaon-light', !k.dark);
  if (root.hasAttribute('kaon-snap')) {
    root.getBoundingClientRect(); // styles calculés sans transition, avant de les rendre
    root.removeAttribute('kaon-snap');
  }
}
