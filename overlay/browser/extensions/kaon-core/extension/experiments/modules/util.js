/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, modules Firefox importés, listes autorisées (préférences, extensions, boutons), minuteries, logic.js, getText.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// Partie privilégiée de Kaon : thème et boutons dans chaque fenêtre, réglages rapides.
const { CustomizableUI } = ChromeUtils.importESModule('moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs');
const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
const { ExtensionUtils } = ChromeUtils.importESModule('resource://gre/modules/ExtensionUtils.sys.mjs');
const { PrivateBrowsingUtils } = ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');
// Firefox 153 : le service de recherche n'est plus dans Services.search
const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs');

// Seules ces préférences peuvent être lues ou changées par le panneau de réglages rapides
const PREFS = new Set([
  'privacy.fingerprintingProtection', 'privacy.trackingprotection.enabled', 'dom.security.https_only_mode', 'privacy.query_stripping.enabled',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'dom.disable_open_during_load',
  'network.trr.mode', 'network.trr.uri', 'network.cookie.cookieBehavior', 'browser.contentblocking.category',
  'sidebar.verticalTabs',
    'sidebar.position_start',
    'kaon.ui.toolbarBottom',
    'browser.toolbars.bookmarks.visibility',
    'browser.search.suggest.enabled',
  'signon.rememberSignons', 'privacy.globalprivacycontrol.enabled', 'cookiebanners.service.mode',
  'media.videocontrols.picture-in-picture.enabled',
    'browser.tabs.unloadOnLowMemory',
    'privacy.sanitize.sanitizeOnShutdown',
    'browser.startup.page',
    'kaon.accent',
    'kaon.version',
    'kaon.theme',
    'kaon.theme.tb',
    'kaon.theme.nt',
    'kaon.theme.radius',
    'browser.uidensity',
    'layers.acceleration.disabled',
    'gfx.webrender.dcomp-video-hw-overlay-win',
    'kaon.sleep.enabled',
    'kaon.sleep.minutes',
    'kaon.tor.utc',
    'kaon.tor.lang',
    'kaon.tor.letterbox',
  'browser.download.useDownloadDir', 'media.videocontrols.picture-in-picture.video-toggle.enabled', 'kaon.tor.safest', 'kaon.tor.nowebrtc',
  'kaon.shortcuts', 'kaon.archive.hours', 'kaon.forceDark', 'kaon.model3d.enabled', 'kaon.sleep.never',
  'kaon.theme.auto', 'kaon.theme.light', 'kaon.theme.dark', 'kaon.theme.systemDark', 'kaon.theme.draft', 'kaon.themes.custom', 'kaon.ui.motion', 'kaon.ui.tabShape',
  'kaon.ui.textSize', 'kaon.spaces', 'kaon.ntp.tiles', 'kaon.ntp.toplinks', 'kaon.ntp.clock', 'kaon.ntp.message',
]);
const ADDONS = new Set(['uBlock0@raymondhill.net']);
const WIDGETS = ['kaon-split', 'kaon-vtabs', 'kaon-ontop', 'kaon-compact', 'kaon-zone', 'kaon-shield'];
const QS = 'kaon-core_kaon_local-browser-action'; // bouton du panneau de réglages rapides
// icônes que l'on peut afficher ou retirer depuis les réglages rapides
const TOOLBAR_CHOICES = [
  ['kaon-shield', 'Bouclier'],
    ['unified-extensions-button', 'Extensions'],
    ['kaon-split', 'Écran partagé'],
    ['kaon-vtabs', 'Onglets verticaux'],
  ['kaon-ontop', 'Toujours au premier plan'], ['kaon-compact', 'Mode compact'], ['kaon-zone', 'Détacher une zone'],
  ['downloads-button', 'Téléchargements'],
    ['history-panelmenu', 'Historique'],
    ['bookmarks-menu-button', 'Favoris'],
    ['print-button', 'Imprimer'],
];
const kaonPage = (file) => WebExtensionPolicy.getByID('kaon-core@kaon.local').getURL(file); // adresse d'une page de l'extension
let kaonLogicLib = null;
const logic = () => {
  if (!kaonLogicLib) {
    kaonLogicLib = {};
    Services.scriptloader.loadSubScript('resource://builtin-addons/kaon-core/logic.js', kaonLogicLib);
  } return kaonLogicLib.KaonLogic;
};
const { setTimeout, clearTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
// chargés au premier usage seulement (Tor, téléchargeur, mises à jour) : rien au démarrage
ChromeUtils.defineESModuleGetters(globalThis, {
  Subprocess: 'resource://gre/modules/Subprocess.sys.mjs',
  FileUtils: 'resource://gre/modules/FileUtils.sys.mjs',
  Downloads: 'resource://gre/modules/Downloads.sys.mjs',
});
const getText = async (u) => {
  const r = await fetch(u, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  return r.text();
};
// Mouvement permis dans cette fenêtre : 'normal', 'less' (fondus) ou 'none' (Windows ou réglage Animations)
const motion = (win) => themeLib().KaonTheme.motion(win.document.documentElement);
// Ferme un voile (palette, aperçu, personnalisation) : il perd son nom tout de suite (rien ne le retrouve, un autre peut s'ouvrir),
// puis s'efface le temps de chrome.css (.k-out, --k-t-out) sans gêner ni la souris ni le clavier.
function closeLayer(win, el) {
  if (!el.id) return;
  el.removeAttribute('id');
  if (motion(win) === 'none') return el.remove();
  el.inert = true;
  el.classList.add('k-out');
  win.setTimeout(() => el.remove(), 120);
}
