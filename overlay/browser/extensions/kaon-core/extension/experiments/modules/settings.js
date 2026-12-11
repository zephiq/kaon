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
const exportable = (n) => (PREFS.has(n) || EXPORT_EXTRA.includes(n)) && n !== 'kaon.version';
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
const NO_IMPORT = new Set(['network.trr.mode', 'dom.disable_open_during_load', 'privacy.query_stripping.enabled', 'dom.security.https_only_mode', 'network.cookie.cookieBehavior', 'browser.contentblocking.category', 'privacy.fingerprintingProtection',
  'media.peerconnection.ice.no_host', 'media.peerconnection.ice.default_address_only', 'kaon.tor.safest', 'kaon.tor.nowebrtc', 'kaon.tor.utc', 'kaon.tor.lang', 'kaon.tor.letterbox']);
function readSettings(data) {
  const P = Services.prefs, prefs = [], storage = {};
  for (const [n, v] of Object.entries(data?.prefs && typeof data.prefs === 'object' ? data.prefs : {})) {
    if (!exportable(n) || NO_IMPORT.has(n)) continue;
    if (n === 'network.trr.uri' && !DOH_OK.includes(v)) continue;
    const t = P.getPrefType(n);
    const ok = t === P.PREF_BOOL ? typeof v === 'boolean' : t === P.PREF_INT ? Number.isInteger(v) : t === P.PREF_STRING ? typeof v === 'string' : ['boolean', 'string'].includes(typeof v) || Number.isInteger(v);
    if (!ok) continue;
    if (n === 'kaon.spaces') {
      try {
        const l = JSON.parse(v);
        if (!Array.isArray(l) || !l.every((x) => Number.isInteger(x?.id) && typeof x.name === 'string')) continue;
      } catch {
        continue;
      }
    }
    prefs.push([n, v]);
  }
  const st = data?.storage && typeof data.storage === 'object' ? data.storage : {};
  for (const k of ['ntpPins', 'apps']) {
    const l = webList(st[k]);
    if (l) storage[k] = l;
  }
  if (typeof st.appsSuite === 'string' && st.appsSuite.length < 50) storage.appsSuite = st.appsSuite;
  return { prefs, storage };
}
