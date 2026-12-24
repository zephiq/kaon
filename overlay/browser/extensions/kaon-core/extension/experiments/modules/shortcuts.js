/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, raccourcis clavier de Kaon et leur pause pendant la saisie.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// Raccourcis de l'ancien Kaon. Ceux de Firefox déjà identiques (Ctrl+T, W, L, F, H, J, D, P, R, Tab, zoom, Ctrl+1…9,
// F11, Ctrl+M, Ctrl+Maj+B/O/T/Suppr) sont gardés ; les touches Firefox en conflit sont remplacées par celles de Kaon.
const SHORTCUTS = [
  // (Firefox : capture d'écran)
  { id: 'split', label: 'Écran partagé', key: 'S', mods: 'accel,shift', run: (w) => ACTIONS['kaon-split'](w) },
  // (Firefox : console web)
  { id: 'compact', label: 'Mode compact', key: 'K', mods: 'accel,shift', run: (w) => ACTIONS['kaon-compact'](w) },
  // (Firefox : fenêtre privée)
  { id: 'ontop', label: 'Toujours au premier plan', key: 'P', mods: 'accel,shift', soft: true, run: (w) => ACTIONS['kaon-ontop'](w) },
  // (Firefox : rouvrir une fenêtre)
  { id: 'private', label: 'Nouvelle fenêtre privée', key: 'N', mods: 'accel,shift', run: (w) => w.OpenBrowserWindow({ private: true }) },
  // (Firefox : ses propres paramètres)
  { id: 'settings', label: 'Réglages', key: ',', mods: 'accel', run: (w) => openReglages(w) },
  // (Firefox : recherche web)
  { id: 'palette', label: 'Palette de commandes', key: 'K', mods: 'accel', soft: true, run: (w) => openPalette(w) },
  // (Firefox : extensions)
  { id: 'tabsearch', label: 'Rechercher un onglet', key: 'A', mods: 'accel,shift', run: (w) => openPalette(w, 'tabs') },
  { id: 'pip', label: 'Incrustation vidéo', key: 'P', mods: 'alt', run: (w) => w.document.getElementById('View:PictureInPicture')?.doCommand() },
  { id: 'copylink', label: 'Copier le lien sans pistage', key: 'C', mods: 'accel,alt', soft: true, run: (w) => copyCleanLink(w) },
  { id: 'reader', label: 'Mode lecture', keycode: 'VK_F9', mods: '', run: (w) => w.document.getElementById('View:ReaderView')?.doCommand() },
  { id: 'spacenext', label: 'Espace suivant', keycode: 'VK_F8', mods: '', soft: true, run: (w) => stepSpace(w, 1) },
  { id: 'spaceprev', label: 'Espace précédent', keycode: 'VK_F8', mods: 'shift', soft: true, run: (w) => stepSpace(w, -1) },
];
function stepSpace(win, by) {
  if (PrivateBrowsingUtils.isWindowPrivate(win) || !win.toolbar.visible) return; // pas d'espaces en navigation privée ni dans une fenêtre surgissante
  const l = spacesList(), i = l.findIndex((s) => s.id === curSpace(win));
  if (l.length > 1) switchSpace(win, l[(i + by + l.length) % l.length].id);
}
// page Réglages de Kaon (rubrique au choix) : l'onglet déjà ouvert s'il existe
function openReglages(win, rubrique = '') {
  win.switchToTabHavingURI(kaonPage('reglages.html') + (rubrique && '#' + rubrique), true, {
    ignoreFragment: rubrique ? 'whenComparingAndReplace' : 'whenComparing',
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
}
const normMods = (m) => (m || '').split(/[\s,]+/).filter(Boolean).map((x) => (x === 'control' ? 'accel' : x)).sort().join(',');
// raccourcis choisis dans les réglages (kaon.shortcuts : { id: "accel,shift+S" }), sinon ceux de SHORTCUTS
function userShortcuts() {
  try {
    const o = JSON.parse(Services.prefs.getStringPref('kaon.shortcuts', '{}'));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
function effectiveShortcuts() {
  const u = userShortcuts();
  return SHORTCUTS.map((s) => {
    const p = u[s.id] && logic().parseCombo(u[s.id]);
    return p ? { ...s, key: p.key, keycode: p.keycode, mods: p.mods } : s;
  });
}
// texte affiché d'un raccourci (« Ctrl+Maj+S »), touche choisie dans les réglages comprise
function shortcutText(id) {
  const s = effectiveShortcuts().find((x) => x.id === id);
  return s ? logic().label(logic().comboOf(s)) : '';
}

// (re)construit les raccourcis de la fenêtre : appelé au démarrage et à chaque changement de kaon.shortcuts
function addShortcuts(win) {
  const d = win.document, w = Cu.waiveXrays(win);
  d.getElementById('kaon-keyset')?.remove();
  for (const old of d.querySelectorAll('key[kaon-off]')) {
    old.removeAttribute('disabled');
    old.removeAttribute('kaon-off');
  } // touches Firefox rendues
  const keyset = d.createXULElement('keyset');
  keyset.id = 'kaon-keyset';
  const oldKeys = [...d.querySelectorAll('key')]; // raccourcis de Firefox
  for (const s of effectiveShortcuts()) {
    for (const old of oldKeys) {
      const same = s.key ? (old.getAttribute('key') || '').toUpperCase() === s.key.toUpperCase() : old.getAttribute('keycode') === s.keycode;
      // désactivée, pas supprimée : Firefox relit certaines touches (mode lecture…) et planterait sans elles
      if (same && normMods(old.getAttribute('modifiers')) === normMods(s.mods) && old.getAttribute('disabled') !== 'true') {
        old.setAttribute('disabled', 'true');
        old.setAttribute('kaon-off', 'true');
      }
    }
    const el = d.createXULElement('key');
    if (s.key) el.setAttribute('key', s.key);
    else el.setAttribute('keycode', s.keycode);
    if (s.mods) el.setAttribute('modifiers', s.mods);
    // prioritaire sur la page, sauf les touches que les applications web utilisent (Ctrl+K : Slack, GitHub, Discord ; Ctrl+Maj+P : VS Code)
    if (!s.soft) el.setAttribute('reserved', 'true');
    el.addEventListener('command', () => {
      try {
        s.run(w);
      } catch (err) {
        Cu.reportError(err);
      }
    });
    keyset.append(el);
  }
  const main = d.getElementById('mainKeyset');
  if (main) main.after(keyset);
  else d.documentElement.append(keyset);
}
// pendant la saisie d'une combinaison dans les réglages : raccourcis de Kaon coupés, sinon la touche tapée lancerait l'action
// remis au bout de 15 s quoi qu'il arrive (panneau fermé pendant la saisie)
let pauseTimer = 0;
function pauseShortcuts(on) {
  clearTimeout(pauseTimer);
  if (on) pauseTimer = setTimeout(() => pauseShortcuts(false), 15000);
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    if (on) w.document.getElementById('kaon-keyset')?.remove();
    else addShortcuts(w);
  }
}
