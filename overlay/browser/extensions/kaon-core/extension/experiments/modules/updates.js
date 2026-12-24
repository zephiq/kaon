/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, mises à jour de Kaon et alerte sur la version du moteur.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Mises à jour de Kaon ----------
// Fichier de version publié à l'adresse kaon.update.url : { "version": "1.0.1", "url": "https://…/Kaon-setup.exe", "sha256": "<empreinte de l'exe>", "notes": "…" }
// La mise à jour = le nouvel installateur, lancé par-dessus : profil et données sont conservés.
const RELEASES = 'https://github.com/zephiq/kaon/releases'; // version portable : à télécharger à la main
const KAON_VERSION = () => Services.prefs.getStringPref('kaon.version', '1.0.0');
const newer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
let update = null;
// installateur : seulement parmi les versions publiées du même dépôt (ou, pour une autre source, sur le même serveur)
function sameSource(from, file) {
  const repo = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\//.exec(from), f = URL.parse(file);
  return !!f && (repo ? f.href.startsWith(`https://github.com/${repo[1]}/releases/download/`) : f.host === URL.parse(from)?.host);
}
async function checkUpdate() {
  const url = Services.prefs.getStringPref('kaon.update.url', '');
  // la version portable se met à jour en remplaçant son dossier : nouvelle version annoncée (next), jamais installée
  const portable = Services.prefs.getBoolPref('kaon.portable', false);
  if (!/^https:\/\//.test(url)) return { state: portable ? 'portable' : 'nourl', version: KAON_VERSION() };
  const r = await fetch(url, { credentials: 'omit', cache: 'no-store' }).catch(() => { throw new Error('Pas de connexion au serveur des mises à jour.'); });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  if (!r.url.startsWith('https://')) throw new Error('Redirection non sécurisée refusée.');
  const m = await r.json().catch(() => null);
  if (!m || typeof m !== 'object') throw new Error('Réponse illisible du serveur des mises à jour.');
  Services.prefs.setIntPref('kaon.update.lastCheck', Math.floor(Date.now() / 1000));
  if (portable) return { state: 'portable', version: KAON_VERSION(), next: newer(m.version, KAON_VERSION()) ? String(m.version).slice(0, 20) : '' };
  if (!/^https:\/\/\S+$/i.test(m.url || '') || !sameSource(url, m.url) || !/^[0-9a-f]{64}$/i.test(m.sha256 || '') || !newer(m.version, KAON_VERSION()))
    return { state: 'uptodate', version: KAON_VERSION() };
  update = { version: String(m.version).slice(0, 20), url: m.url, sha256: m.sha256.toLowerCase(), notes: String(m.notes || '').slice(0, 500) };
  return { state: 'available', version: KAON_VERSION(), ...update };
}
const MAX_SETUP = 400 * 1024 * 1024;
let installing = null;
function installUpdate() {
  // double clic (barre et réglages) : un seul téléchargement, un seul installateur lancé
  return (installing ??= installUpdateOnce().finally(() => {
    installing = null;
  }));
}
async function installUpdateOnce() {
  if (!update) throw new Error('Aucune mise à jour trouvée.');
  // serveur muet ou fichier démesuré : bouton jamais bloqué sur « Téléchargement… »
  // AbortController (importé par parent.js) : AbortSignal n'existe pas ici, son absence cassait le bouton en 1.3.2
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 600000);
  let buf;
  try {
    const r = await fetch(update.url, { credentials: 'omit', signal: stop.signal });
    if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
    if (Number(r.headers.get('content-length')) > MAX_SETUP) throw new Error('Installateur trop gros : refusé.');
    if (!r.url.startsWith('https://')) throw new Error('Redirection non sécurisée refusée.');
    buf = new Uint8Array(await r.arrayBuffer());
  } catch (e) {
    throw stop.signal.aborted ? new Error('Téléchargement trop long : réessayez plus tard.') : e;
  } finally {
    clearTimeout(timer);
  }
  if (buf.length > MAX_SETUP) throw new Error('Installateur trop gros : refusé.');
  // empreinte annoncée dans le fichier de version : un installateur modifié n'est jamais lancé
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== update.sha256) throw new Error('Installateur corrompu ou modifié : refusé.');
  // dans le profil, pas dans %TEMP% : un programme local ne peut pas remplacer l'exe vérifié avant son lancement
  const dir = PathUtils.join(PathUtils.profileDir, 'kaon-tmp');
  await IOUtils.makeDirectory(dir, { ignoreExisting: true });
  const file = PathUtils.join(dir, `Kaon-${update.version.replace(/[^\d.]/g, '')}-setup.exe`);
  await IOUtils.write(file, buf);
  // pas File.launch() : il rend la main avant l'ouverture, et Kaon se fermait sans que l'installateur soit lancé
  const setup = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess);
  setup.init(new FileUtils.File(file));
  setup.run(false, [], 0); // l'installateur s'ouvre ; Kaon se ferme pour le laisser remplacer ses fichiers
  Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
}
// Vérification à chaque lancement de Kaon (first), puis une fois par jour, signalée par une barre en haut de la fenêtre.
// Un seul minuteur pour tout Kaon ; serveur injoignable : nouvel essai une heure plus tard
function scheduleUpdateCheck(first = false) {
  let failed = false; // échec : lastAuto n'a pas bougé, l'attente calculée dessus pourrait atteindre 22 h
  autoUpdateCheck(first).then((ok) => { failed = ok === false; }, (e) => { failed = true; Cu.reportError(e); }).finally(() => {
    const wait = failed ? 3600 : Services.prefs.getIntPref('kaon.update.lastAuto', 0) + 86400 - Date.now() / 1000;
    setTimeout(() => scheduleUpdateCheck(), Math.min(86400, Math.max(3600, wait)) * 1000);
  });
}
// Alerte moteur d'après les versions ESR publiées par Mozilla (toutes les clés FIREFOX_ESR*, car deux branches coexistent
// quelques semaines) : correctif dans notre branche, préavis d'une nouvelle branche, ou branche abandonnée (critique).
function engineAlert(version, versions) {
  const clean = (v) => String(v || '').replace(/esr$/, ''), major = (v) => parseInt(v, 10) || 0;
  const mine = clean(version),
    all = Object.entries(versions || {}).filter(([k]) => /^FIREFOX_ESR/.test(k)).map(([, v]) => clean(v)).filter(Boolean);
  const same = all.filter((v) => major(v) === major(mine)).sort((x, y) => (newer(x, y) ? -1 : 1));
  const later = all.filter((v) => major(v) > major(mine)).sort((x, y) => (newer(x, y) ? -1 : 1));
  if (!mine || !all.length) return null;
  if (!same.length && later.length) return { id: 'kaon-engine-eol', critical: true, label: `Le moteur de Kaon (ESR ${major(mine)}) n'est plus maintenu par Mozilla : plus aucun correctif de sécurité. Kaon doit être recompilé sur l'ESR ${later[0]}.` };
  if (same.length && newer(same[0], mine)) return { id: 'kaon-engine', label: `Correctif de sécurité du moteur disponible (${same[0]}, vous avez la version ${mine}). Une nouvelle version de Kaon doit intégrer ce correctif.` };
  if (later.length) return { id: 'kaon-engine-next', label: `La prochaine branche du moteur (ESR ${later[0]}) est publiée : Kaon devra migrer.` };
  return null;
}
async function autoUpdateCheck(force = false) {
  if (!torWindows().length) weekly('kaon.tor.updateChecked', torUpdateFetch); // Tor : préparé ici, appliqué au prochain démarrage de Tor
  if (!force && Date.now() / 1000 - Services.prefs.getIntPref('kaon.update.lastAuto', 0) < 86400) return;
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  if (!w) return;
  const win = Cu.waiveXrays(w); // gNotificationBox n'est pas visible à travers l'enveloppe de sécurité
  const bar = (
    id,
    label,
    buttons = [],
    priority = win.gNotificationBox.PRIORITY_INFO_MEDIUM
  ) => {
    // une ancienne barre (autre version, autre texte) est remplacée, pas conservée à la place de la nouvelle
    const old = win.gNotificationBox.getNotificationWithValue(id);
    if (old) win.gNotificationBox.removeNotification(old, true);
    return win.gNotificationBox.appendNotification(id, { label, priority }, buttons);
  };
  const u = await checkUpdate().catch(() => null);
  if (u) Services.prefs.setIntPref('kaon.update.lastAuto', Math.floor(Date.now() / 1000));
  if (u?.next) bar('kaon-update', `Kaon ${u.next} est disponible (vous avez la version portable ${KAON_VERSION()}). Pour l'installer, remplacez le dossier App.`, [{ label: 'Voir la page des versions', callback: () => {
      win.openTrustedLinkIn(RELEASES, 'tab');
    } }]);
  // le clic remplace la barre : téléchargement en cours, puis l'échec et sa raison
  const install = () => {
    bar('kaon-update', `Téléchargement de Kaon ${u.version}… Kaon se fermera pour lancer l'installation.`);
    installUpdate().then(() => {
      const b = !win.closed && win.gNotificationBox.getNotificationWithValue('kaon-update');
      if (b) win.gNotificationBox.removeNotification(b, true); // fermeture refusée (téléchargement en cours) : l'installateur est déjà ouvert
    }).catch((e) => {
      Cu.reportError(e);
      if (!win.closed) bar('kaon-update', `Mise à jour impossible. ${e.message || e}`, [{ label: 'Réessayer', callback: install }], win.gNotificationBox.PRIORITY_WARNING_HIGH);
    });
  };
  if (u?.state === 'available') bar('kaon-update', `Kaon ${u.version} est disponible (vous avez la version ${KAON_VERSION()}).`, [{ label: 'Installer maintenant', callback: install }]);
  // correctifs de sécurité du moteur : Kaon ne les reçoit pas tout seul, il faut une nouvelle version compilée.
  // Seul le numéro de la dernière version ESR publiée par Mozilla est lu (rien n'est envoyé, aucun cookie).
  try {
    const r = await fetch('https://product-details.mozilla.org/1.0/firefox_versions.json', { credentials: 'omit', cache: 'no-store' });
    const a = engineAlert(Services.appinfo.version, await r.json()); // lastAuto : posé seulement si update.json a répondu (sinon nouvel essai dans une heure)
    if (a) bar(a.id, a.label, [], a.critical ? win.gNotificationBox.PRIORITY_CRITICAL_HIGH : undefined);
  } catch (e) {
    Cu.reportError(e);
  }
  return !!u; // faux : update.json n'a pas répondu, le planificateur réessaie dans une heure
}
