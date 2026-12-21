/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, accent et jetons de thème appliqués à la fenêtre.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Couleur d'accent (comme l'ancien Kaon) : préférence kaon.accent, appliquée à toutes les fenêtres ----------
// Thème de Kaon (kaon.theme + accent, barre, arrondis), appliqué à chaque fenêtre : voir themes.js
const THEME_PREFS = ['kaon.theme', 'kaon.accent', 'kaon.theme.tb', 'kaon.theme.nt', 'kaon.theme.radius'];
let kaonThemeLib = null;
function themeTokens() {
  if (!kaonThemeLib) {
    kaonThemeLib = {};
    Services.scriptloader.loadSubScript('resource://builtin-addons/kaon-core/themes.js', kaonThemeLib);
  }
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
  set('--k-accent', k.accent);
  set('--k-accent2', k.accent2);
  set('--k-accent-ink', k.ink);
  set('--k-accent-bg', k.accent);
  set('--k-r-sm', k.radius + 'px');
  set('--k-r-md', Math.round(k.radius * 1.5) + 'px');
  set('--k-r-lg', k.radius * 2 + 'px');
  // fenêtres privées : elles gardent leur propre teinte (reconnaissables d'un coup d'œil)
  root.toggleAttribute('kaon-round', k.radius >= 12);
  root.toggleAttribute('kaon-bubble', k.radius >= 18);
  if (PrivateBrowsingUtils.isWindowPrivate(win)) {
    // fond violet sombre : accent d'un thème clair éclairci pour rester lisible
    const pa = kaonThemeLib.KaonTheme.privateAccent(k);
    set('--k-accent', pa.accent);
    set('--k-accent2', pa.accent2);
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
}
