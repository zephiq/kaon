/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, mise en veille et archivage des onglets, notes d'onglet.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Mise en veille des onglets inactifs (comme l'ancien Kaon) ----------
// Toutes les minutes : un onglet non affiché depuis kaon.sleep.minutes est déchargé (sa page est rechargée au retour).
// Jamais l'onglet affiché, un onglet épinglé, qui joue du son, en incrustation vidéo ou en écran partagé,
// ni un onglet utilisé par Kaon (capture, zone détachée) ou où un texte tapé serait perdu.
const isPlayer = (t) => t.linkedBrowser.currentURI.spec.startsWith(kaonPage('player.html')); // lecteur Kaon : rouvert, il perdrait sa provenance (Referer)
const inUse = (t) => t.linkedBrowser.currentURI.spec === LIBRARY || neverSleep(t) || capture.ids.has(t.linkedBrowser.browserId) || [...zones.values()].includes(t.linkedBrowser);
// Texte tapé dans la page ou un de ses cadres (capture-child.mjs) ; page figée : on ne sait pas, donc oui
async function hasDraft(t) {
  const asked = (t.linkedBrowser.browsingContext?.getAllBrowsingContextsInSubtree() || []).map(async (bc) => {
    try {
      return await bc.currentWindowGlobal.getActor('KaonCapture').sendQuery('draft');
    } catch {
      return false; // cadre fermé ou sans acteur : rien à perdre
    }
  });
  return Promise.race([Promise.all(asked).then((l) => l.includes(true)), new Promise((r) => setTimeout(r, 3000, true))]);
}
async function sleepTabs() {
  const span = Math.max(1, Services.prefs.getIntPref('kaon.sleep.minutes', 30)) * 60000, limit = Date.now() - span;
  let next = Date.now() + span; // aucun onglet candidat : nouvelle vérification dans une durée de veille
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const g = Cu.waiveXrays(w).gBrowser;
    if (!g) continue;
    const awake = (t) => t.closing || t.selected || t.pinned || !t.linkedPanel || inUse(t) || isPlayer(t) || t.soundPlaying || t.pictureinpicture || t.splitview || t.hasAttribute('busy') || t.hasAttribute('sharing'); // sharing : caméra, micro ou écran partagé (appel en cours)
    for (const t of [...g.tabs]) {
      if (awake(t)) continue;
      if ((t.lastAccessed || Date.now()) > limit) {
        next = Math.min(next, (t.lastAccessed || Date.now()) + span);
        continue;
      }
      try {
        if (await hasDraft(t) || awake(t)) continue; // l'onglet a pu changer pendant la question
        g.discardBrowser(t);
      } catch (e) {
        Cu.reportError(e);
      }
    }
  }
  return next;
}
let sleepTimer = 0;
function scheduleSleep() {
  clearTimeout(sleepTimer);
  sleepTimer = 0;
  if (!Services.prefs.getBoolPref('kaon.sleep.enabled', true)) return; // réglage coupé : aucun minuteur
  const id = sleepTimer = setTimeout(scheduleSleep, 10 * 60000); // filet si la passe échoue
  sleepTabs().then((next) => {
    if (sleepTimer !== id) return; // réglage changé entre-temps
    clearTimeout(id);
    sleepTimer = setTimeout(scheduleSleep, Math.max(60000, next - Date.now()));
  }).catch((e) => Cu.reportError(e));
}

// ---------- Archivage des onglets inutilisés ----------
// kaon.archive.hours (0 = jamais) : toutes les 30 min, les onglets non affichés depuis ce délai sont fermés.
// Fermés normalement : récupérables par Ctrl+Maj+T et la recherche d'onglets (Ctrl+Maj+A).
async function archiveTabs() {
  const ms = Services.prefs.getIntPref('kaon.archive.hours', 0) * 3600e3;
  for (const w of Services.wm.getEnumerator('navigator:browser')) {
    const g = Cu.waiveXrays(w).gBrowser;
    if (!g) continue;
    const cands = g.tabs.filter((t) => !t.closing).map((t) => ({
      tab: t,
        pinned: t.pinned,
        selected: t.selected,
        soundPlaying: t.soundPlaying,
        lastAccessed: t.lastAccessed,
        busy: t.hasAttribute('busy'),
      // incrustation, écran partagé, Bibliothèque, capture, zone détachée, ou page qui retiendrait sa fermeture (beforeunload : brouillon, formulaire)
      keep: t.hasAttribute('sharing') || t.pictureinpicture || t.splitview || inUse(t) || (!!t.linkedPanel && t.linkedBrowser.hasBeforeUnload), // en veille : plus de page, la lecture échouerait et arrêterait tout l'archivage
    }));
    for (const c of logic().tabsToArchive(cands, Date.now(), ms)) {
      // formulaire modifié : la restauration de session garde son contenu (formdata) ; on n'y touche pas
      try {
        if (JSON.parse(SessionStore.getTabState(c.tab)).formdata) continue;
      } catch {
        // état de l'onglet illisible : onglet traité normalement
      }
      try {
        if (await hasDraft(c.tab) || c.tab.selected || c.tab.closing) continue;
        g.removeTab(c.tab, { animate: false });
      } catch (e) {
        Cu.reportError(e);
      }
    }
  }
}
let archiveTimer = 0;
function scheduleArchive() {
  clearTimeout(archiveTimer);
  archiveTimer = 0;
  if (Services.prefs.getIntPref('kaon.archive.hours', 0) <= 0) return; // « jamais » : aucun minuteur
  archiveTimer = setTimeout(() => {
    archiveTabs().catch((e) => Cu.reportError(e));
    scheduleArchive();
  }, 30 * 60000);
}

// ---------- Notes d'onglet : fonction native de Firefox (browser.tabs.notes.enabled, prefs/kaon.js) ----------
// Firefox fournit « Ajouter une note » / « Modifier la note », l'éditeur, l'icône sur l'onglet et l'aperçu au survol ;
// notes rangées par adresse dans tabnotes.sqlite. Kaon ajoute seulement « Supprimer la note » au menu de l'onglet.
function tabNoteMenu(win) {
  // navigation privée : une note écrirait l'adresse de la page sur le disque
  if (PrivateBrowsingUtils.isWindowPrivate(win)) return void Object.defineProperty(win.gBrowser, '_tabNotesEnabled', { value: false });
  const d = win.document, ctx = d.getElementById('tabContextMenu');
  if (!ctx || d.getElementById('kaon-del-note') || !Services.prefs.getBoolPref('browser.tabs.notes.enabled', false)) return;
  const { TabNotes } = ChromeUtils.importESModule('moz-src:///browser/components/tabnotes/TabNotes.sys.mjs');
  const m = d.createXULElement('menuitem');
  m.id = 'kaon-del-note';
  m.setAttribute('label', 'Supprimer la note');
  m.hidden = true;
  const at = d.getElementById('context_editNote');
  if (at) at.after(m);
  else ctx.append(m);
  ctx.addEventListener('popupshowing', (e) => {
    if (e.target !== ctx) return;
    const tab = win.TabContextMenu.contextTab;
    m.hidden = true;
    if (TabNotes.isEligible(tab)) TabNotes.has(tab).then((has) => {
      m.hidden = !has;
    }).catch(() => { /* onglet fermé pendant l'ouverture du menu */ });
  });
  m.addEventListener('command', () => TabNotes.delete(win.TabContextMenu.contextTab).catch((e) => Cu.reportError(e)));
}
