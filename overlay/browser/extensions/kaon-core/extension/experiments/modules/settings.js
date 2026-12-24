/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, uBlock Origin, export et import des réglages.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- uBlock Origin manquant ----------
// Installé par la règle ExtensionSettings (ou fourni dans distribution\extensions) ; sans réseau au premier lancement, il peut manquer.
const UBLOCK = 'uBlock0@raymondhill.net';
const UBLOCK_URL = 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi'; // même adresse que policies.json
async function checkUblock() {
  if (await AddonManager.getAddonByID(UBLOCK)) return; // installé ; désactivé = choix de l'utilisateur
  const w = Services.wm.getMostRecentWindow('navigator:browser'), win = w && Cu.waiveXrays(w);
  if (!win || win.__kaonTor) return; // pas de téléchargement hors de Tor depuis une fenêtre Tor
  const box = win.gNotificationBox;
  if (box.getNotificationWithValue('kaon-ublock')) return;
  await box.appendNotification('kaon-ublock', {
    label: 'Le bloqueur de pubs (uBlock Origin) n\'est pas installé : vous n\'êtes pas protégé contre les publicités et les traqueurs.',
    priority: box.PRIORITY_WARNING_MEDIUM
  }, [{
    label: 'Réessayer l\'installation',
    callback: () => {
      (async () => {
        const inst = await AddonManager.getInstallForURL(UBLOCK_URL, { telemetryInfo: { source: 'enterprise-policy' } });
        await inst.install();
      })().catch((e) => {
        Cu.reportError(e);
        setTimeout(() => checkUblock().catch((e) => Cu.reportError(e)), 1000);
      }); // échec : le message revient
    },
  }]);
}

// ---------- Export / import des réglages ----------
// Fichier JSON : préférences autorisées (PREFS + espaces) et données de la page d'accueil. À l'import, seules ces clés,
// avec le bon type, sont acceptées ; le reste du fichier est ignoré.
const EXPORT_EXTRA = ['kaon.spaces'];
const STORE_KEYS = ['ntpPins', 'apps', 'appsSuite'];
const exportable = (n) => (PREFS.has(n) || EXPORT_EXTRA.includes(n)) && !['kaon.version', 'kaon.theme.draft', 'kaon.theme.systemDark'].includes(n); // état du moment, pas un réglage
async function pickFile(save) {
  const win = Services.wm.getMostRecentWindow('navigator:browser');
  const fp = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker);
  fp.init(
    win.browsingContext,
    save ? 'Exporter mes réglages' : 'Importer des réglages',
    save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen
  );
  fp.appendFilter('Réglages Kaon (*.json)', '*.json');
  if (save) {
    fp.defaultString = 'reglages-kaon.json';
    fp.defaultExtension = 'json';
  }
  const r = await new Promise((res) => fp.open(res));
  return r === Ci.nsIFilePicker.returnCancel ? null : fp.file.path;
}
const webList = (v) => Array.isArray(v) ? v.filter((p) => p && typeof p.url === 'string' && /^https?:\/\//i.test(p.url)).slice(0, 500).map((p) => ({ name: String(p.name || '').slice(0, 100), url: p.url })) : null;
// Import de réglages : un fichier piégé ne doit ni détourner le DNS ni couper les protections.
// DNS chiffré : seulement les fournisseurs proposés ; protections et Tor : jamais repris d'un fichier.
const DOH_OK = ['https://mozilla.cloudflare-dns.com/dns-query', 'https://dns.quad9.net/dns-query', 'https://dns.mullvad.net/dns-query'];
const NO_IMPORT = new Set(['network.trr.mode', 'dom.disable_open_during_load', 'privacy.query_stripping.enabled', 'dom.security.https_only_mode', 'network.cookie.cookieBehavior', 'browser.contentblocking.category', 'privacy.fingerprintingProtection', 'privacy.trackingprotection.enabled',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'kaon.tor.safest', 'kaon.tor.nowebrtc', 'kaon.tor.utc', 'kaon.tor.lang', 'kaon.tor.letterbox',
  // vie privée : un fichier partagé ne doit pas l'affaiblir en silence
  'privacy.sanitize.sanitizeOnShutdown', 'signon.rememberSignons', 'browser.search.suggest.enabled', 'privacy.globalprivacycontrol.enabled', 'cookiebanners.service.mode']);
// valeurs qui ne font que RENFORCER la protection : reprises même pour une clé de NO_IMPORT (un fichier ne peut pas affaiblir, seulement durcir)
const STRONGER = { 'kaon.tor.safest': true, 'kaon.tor.nowebrtc': true, 'kaon.tor.utc': true, 'kaon.tor.lang': true, 'kaon.tor.letterbox': true,
  'privacy.sanitize.sanitizeOnShutdown': true, 'signon.rememberSignons': false, 'browser.search.suggest.enabled': false, 'privacy.globalprivacycontrol.enabled': true,
  'dom.disable_open_during_load': true, 'privacy.query_stripping.enabled': true, 'dom.security.https_only_mode': true, 'privacy.fingerprintingProtection': true,
  'privacy.trackingprotection.enabled': true, 'media.peerconnection.ice.no_host': true, 'media.peerconnection.ice.default_address_only': true };
const nowValue = (n) => { const P = Services.prefs, t = P.getPrefType(n); return t === P.PREF_BOOL ? P.getBoolPref(n) : t === P.PREF_INT ? P.getIntPref(n) : t === P.PREF_STRING ? P.getStringPref(n) : undefined; };
// valeurs que les réglages proposent : un fichier ne peut pas en poser d'autres (listes déroulantes vides, onglets fermés après 1 h…)
const ALLOWED = { 'kaon.archive.hours': [0, 12, 24, 168], 'kaon.sleep.minutes': [10, 30, 60, 120], 'browser.uidensity': [0, 1, 2], 'kaon.theme.radius': [3, 8, 12, 18], 'browser.startup.page': [1, 3], 'kaon.ui.motion': ['normal', 'less', 'none'], 'kaon.ui.tabShape': ['normal', 'pill', 'square'],
  'kaon.theme.tb': ['plain', 'tinted', 'gradient'], 'kaon.theme.nt': ['theme', 'glow', 'solid', 'grad', 'mesh', 'grain', 'image'], 'browser.toolbars.bookmarks.visibility': ['always', 'newtab', 'never'],
  'kaon.ui.textSize': ['small', 'normal', 'large'], 'kaon.ntp.tiles': ['small', 'normal', 'large'] };
// préférences que l'import remet à leur valeur par défaut : exportables, importables, et absentes du fichier
// (sauf le fournisseur DNS : jamais changé sans être nommé dans le fichier)
function absentPrefs(data) {
  const sent = data?.prefs && typeof data.prefs === 'object' ? data.prefs : {};
  return [...PREFS, ...EXPORT_EXTRA].filter((n) => exportable(n) && !NO_IMPORT.has(n) && n !== 'network.trr.uri' && !(n in sent) && Services.prefs.prefHasUserValue(n));
}
function readSettings(data) {
  const P = Services.prefs, prefs = [], storage = {};
  let ignored = 0; // protections du fichier laissées telles quelles (valeur différente de la vôtre) : à régler à la main
  for (const [n, v] of Object.entries(data?.prefs && typeof data.prefs === 'object' ? data.prefs : {})) {
    if (!exportable(n)) continue;
    if (NO_IMPORT.has(n) && STRONGER[n] !== v) { if (nowValue(n) !== v) ignored++; continue; }
    if (n === 'network.trr.uri' && !DOH_OK.includes(v)) continue;
    const t = P.getPrefType(n);
    const ok = t === P.PREF_BOOL ? typeof v === 'boolean' : t === P.PREF_INT ? Number.isInteger(v) : t === P.PREF_STRING ? typeof v === 'string' : ['boolean', 'string'].includes(typeof v) || Number.isInteger(v);
    if (!ok || (ALLOWED[n] && !ALLOWED[n].includes(v))) continue;
    if (n === 'kaon.shortcuts') { // combinaisons valides et distinctes, sinon une touche de Kaon resterait muette
      try {
        const o = JSON.parse(v), c = Object.values(o);
        if (!o || typeof o !== 'object' || Array.isArray(o) || c.some((x) => !logic().parseCombo(x)) || new Set(c).size !== c.length) continue;
      } catch {
        continue;
      }
    }
    if (n === 'kaon.themes.custom') { // un seul thème douteux : toute la liste est refusée
      try {
        const l = JSON.parse(v);
        if (!Array.isArray(l) || themeLib().KaonTheme.customList(v).length !== l.length) continue;
      } catch {
        continue;
      }
    }
    if (n === 'kaon.spaces' && !validSpaces(v)) continue;
    if (n === 'kaon.ntp.message' && v.length > 60) continue;
    prefs.push([n, v]);
  }
  const st = data?.storage && typeof data.storage === 'object' ? data.storage : {};
  for (const k of ['ntpPins', 'apps']) {
    const l = webList(st[k]);
    if (l) storage[k] = l;
  }
  if (typeof st.appsSuite === 'string' && st.appsSuite.length < 50) storage.appsSuite = st.appsSuite;
  return { prefs, storage, ignored };
}
