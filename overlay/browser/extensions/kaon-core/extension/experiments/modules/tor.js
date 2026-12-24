/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, Tor des fenêtres privées : installation, lancement, aiguillage réseau, empreinte, bouton de la fenêtre.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Tor pour les fenêtres privées ----------
// Paquet officiel « Tor Expert Bundle » téléchargé depuis dist.torproject.org à la première utilisation, empreinte SHA-256
// comparée à la liste publiée par le Tor Project avant toute utilisation. Lancé quand une fenêtre privée active Tor,
// arrêté quand plus aucune ne l'utilise. Ports aléatoires, accessibles uniquement en local.
// Le trafic des fenêtres privées en mode Tor passe par Tor (résolution DNS comprise) ; si Tor n'est pas prêt, il est bloqué.
const TOR_DIST = 'https://dist.torproject.org/torbrowser/';
const torDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-tor');
const torExe = () => PathUtils.join(torDir(), 'tor', 'tor.exe');
const tor = { proc: null, killing: null, socks: 0, control: 0, ready: null, state: 'off', pct: 0, message: '', born: new Set() };

function torStatus(s) {
  Object.assign(tor, s);
  for (const w of Services.wm.getEnumerator('navigator:browser')) paintTor(Cu.waiveXrays(w));
}
function freePort() {
  const s = Cc['@mozilla.org/network/server-socket;1'].createInstance(Ci.nsIServerSocket);
  s.init(-1, true, -1); // port libre choisi par le système, boucle locale uniquement
  const p = s.port;
  s.close();
  return p;
}
// tar de Windows (System32), fourni avec Windows 10 et 11 ; code de sortie seul (sa sortie brute n'est jamais affichée)
async function untar(args) {
  const tar = PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'tar.exe');
  const p = await Subprocess.call({ command: tar, arguments: args, stderr: 'stdout' });
  for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
  return (await p.wait()).exitCode;
}
// Dernier paquet Tor pour Windows publié : { file, version }
async function torLatest() {
  const versions = [...(await getText(TOR_DIST)).matchAll(/href="(\d+\.\d+(?:\.\d+)?)\/"/g)].map((m) => m[1])
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions.slice(0, 6)) {
    const m = /tor-expert-bundle-windows-x86_64-[\d.]+\.tar\.gz/.exec(await getText(TOR_DIST + v + '/'));
    if (m) return { file: m[0], version: v };
  }
  throw new Error('Paquet Tor pour Windows introuvable.');
}
// Télécharge, vérifie (empreinte officielle) et extrait Tor dans dest
async function torFetch(dest, { file, version }) {
  const buf = await fetchVerified(`${TOR_DIST}${version}/${file}`, `${TOR_DIST}${version}/sha256sums-signed-build.txt`, file);
  await IOUtils.makeDirectory(dest, { ignoreExisting: true });
  // pas dans %TEMP% : un autre programme pourrait l'échanger entre vérification et extraction
  const archive = PathUtils.join(PathUtils.profileDir, `kaon-${file}`);
  await IOUtils.write(archive, buf);
  const code = await untar(['-xzf', archive, '-C', dest]);
  await IOUtils.remove(archive, { ignoreAbsent: true });
  if (code !== 0 || !(await IOUtils.exists(PathUtils.join(dest, 'tor', 'tor.exe')))) throw new Error('Extraction de Tor impossible.');
}
async function torInstall() {
  if (await IOUtils.exists(torExe())) return;
  torStatus({ state: 'installing', pct: 0, message: 'Téléchargement de Tor…' });
  let latest;
  try {
    latest = await torLatest();
    await torFetch(torDir(), latest);
  } catch (e) {
    Cu.reportError(e); // détail technique (souvent en anglais) gardé pour la console
    throw new Error('Téléchargement de Tor impossible : vérifiez votre connexion, puis recliquez sur Tor.');
  }
  Services.prefs.setStringPref('kaon.tor.version', latest.version);
}
// Mise à jour de Tor : préparée à côté (kaon-tor-new), appliquée au prochain démarrage de Tor (jamais pendant son usage)
const torNewDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-tor-new');
async function torUpdateFetch() {
  if (!(await IOUtils.exists(torExe()))) return; // pas encore installé : rien à mettre à jour
  const latest = await torLatest();
  if (!newer(latest.version, Services.prefs.getStringPref('kaon.tor.version', ''))) return; // jamais une version plus ancienne
  // ancienne version préparée oubliée d'abord : torApplyUpdate ne doit jamais déplacer un dossier à moitié extrait
  Services.prefs.clearUserPref('kaon.tor.staged');
  await IOUtils.remove(torNewDir(), { recursive: true, ignoreAbsent: true });
  await torFetch(torNewDir(), latest);
  Services.prefs.setStringPref('kaon.tor.staged', latest.version);
}
async function torApplyUpdate() {
  const v = Services.prefs.getStringPref('kaon.tor.staged', '');
  if (!v || !(await IOUtils.exists(PathUtils.join(torNewDir(), 'tor', 'tor.exe')))) return;
  // programmes et fichiers geoip remplacés ; état (state) et torrc gardés
  for (const f of await IOUtils.getChildren(torNewDir())) {
    const to = PathUtils.join(torDir(), PathUtils.filename(f));
    await IOUtils.remove(to, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(f, to);
  }
  await IOUtils.remove(torNewDir(), { recursive: true, ignoreAbsent: true });
  Services.prefs.setStringPref('kaon.tor.version', v);
  Services.prefs.clearUserPref('kaon.tor.staged');
}

function torStart() {
  if (tor.ready) return tor.ready;
  const mine = tor.ready = (async () => {
    await tor.killing; // ancien tor.exe arrêté d'abord : il verrouille encore son DataDirectory
    if (tor.ready !== mine) throw new Error('Tor arrêté.');
    await torApplyUpdate().catch((e) => Cu.reportError(e));
    await torInstall();
    if (tor.ready !== mine) throw new Error('Tor arrêté.'); // torStop pendant l'installation
    tor.socks = freePort();
    tor.control = freePort();
    const data = PathUtils.join(torDir(), 'data');
    const geo = (f) => PathUtils.join(data, f);
    // configuration écrite dans un fichier : une option avec espace (« IsolateSOCKSAuth ») serait coupée en ligne de commande
    const torrc = PathUtils.join(torDir(), 'torrc');
    const q = (p) => JSON.stringify(p); // chemins entre guillemets (espaces possibles dans le nom d'utilisateur)
    const conf = [`SocksPort 127.0.0.1:${tor.socks} IsolateSOCKSAuth`, `ControlPort 127.0.0.1:${tor.control}`, 'CookieAuthentication 1',
      `DataDirectory ${q(PathUtils.join(torDir(), 'state'))}`, 'ClientOnly 1', 'AvoidDiskWrites 1', 'Log notice stdout',
      `__OwningControllerProcess ${Services.appinfo.processID}`, // Tor s'arrête seul si Kaon disparaît (plantage compris)
      ...((await IOUtils.exists(geo('geoip'))) ? [`GeoIPFile ${q(geo('geoip'))}`, `GeoIPv6File ${q(geo('geoip6'))}`] : [])];
    await IOUtils.writeUTF8(torrc, conf.join('\n') + '\n');
    const args = ['-f', torrc];
    torStatus({ state: 'starting', pct: 0, message: 'Connexion à Tor…' });
    const proc = await Subprocess.call({ command: torExe(), arguments: args, stderr: 'stdout' });
    if (tor.ready !== mine) {
      killTree(proc).catch(() => { /* processus déjà arrêté */ });
      throw new Error('Tor arrêté.');
    } // torStop pendant le lancement
    tor.proc = proc;
    return new Promise((resolve, reject) => {
      let last = '', buf = '';
      const timer = setTimeout(() => {
        if (tor.proc === proc) tor.proc = null;
        killTree(proc).catch(() => { /* processus déjà arrêté */ });
        reject(new Error('Connexion à Tor trop longue (90 s) : votre réseau bloque peut-être Tor (entreprise, école, pays). Essayez un autre réseau, puis recliquez sur Tor.'));
      }, 90000);
      (async () => {
        for (;;) {
          const chunk = await proc.stdout.readString().catch(() => '');
          if (!chunk) break;
          buf += chunk;
          const lines = buf.split(/\r?\n/);
          buf = lines.pop();
          for (const line of lines) {
            const m = /Bootstrapped (\d+)%/.exec(line);
            if (m) {
              torStatus({ state: +m[1] >= 100 ? 'ready' : 'starting', pct: +m[1] });
              if (+m[1] >= 100) {
                clearTimeout(timer);
                resolve(tor.socks);
              }
            }
            if (/\[(warn|err)\]/.test(line)) last = line.replace(/^.*\[(warn|err)\]\s*/, '');
          }
        }
        const { exitCode } = await proc.wait();
        clearTimeout(timer);
        if (tor.proc !== proc) return reject(new Error('Tor redémarré.')); // ancien processus : l'état appartient au nouveau
        tor.proc = null;
        tor.ready = null;
        // arrêt imprévu (plantage, processus tué) : erreur visible, et Tor relancé tant qu'une fenêtre l'utilise (3 fois au plus, pas de boucle)
        const msg = 'Tor s\'est arrêté' + (last || exitCode ? ` (${last || 'code ' + exitCode})` : '') + '.';
        torStatus({ state: 'error', pct: 0, message: msg });
        if (torWindows().length && (tor.restarts = (tor.restarts || 0) + 1) <= 3)
          setTimeout(() => !tor.ready && torWindows().length && torStart().catch((e) => Cu.reportError(e)), 2000);
        reject(new Error(msg));
      })();
    });
  })().catch((err) => {
    if (tor.ready === mine) {
      torStatus({ state: 'error', pct: 0, message: err.message });
      tor.ready = null;
    } throw err;
  });
  return mine;
}
function torStop() {
  const p = tor.proc, prev = tor.ready;
  // le prochain lancement attend aussi l'ancien (installation en cours) : jamais deux extractions dans le même dossier
  tor.killing = Promise.all([tor.killing, prev?.catch(() => {}), p && killTree(p).catch(() => { /* processus déjà arrêté */ })]);
  tor.proc = null;
  tor.ready = null;
  torStatus({ state: 'off', pct: 0, message: '' });
}

// « Nouvelle identité » : nouveaux circuits (SIGNAL NEWNYM, authentifié par le cookie de contrôle) et données privées effacées
async function torNewIdentity() {
  if (!tor.proc) throw new Error('Tor n\'est pas lancé.');
  const cookie = [...(await IOUtils.read(PathUtils.join(
    torDir(),
    'state',
    'control_auth_cookie'
  )))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const t = Cc['@mozilla.org/network/socket-transport-service;1'].getService(Ci.nsISocketTransportService).createTransport(
    [],
    '127.0.0.1',
    tor.control,
    null,
    null
  );
  const inp = t.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream);
  const out = t.openOutputStream(Ci.nsITransport.OPEN_BLOCKING, 0, 0);
  const cmd = `AUTHENTICATE ${cookie}\r\nSIGNAL NEWNYM\r\nQUIT\r\n`;
  out.write(cmd, cmd.length);
  // réponse lue : sans « 250 » aux deux commandes, Tor n'a pas changé de circuits
  const reply = await new Promise((resolve) => {
    let s = '';
    const sis = Cc['@mozilla.org/scriptableinputstream;1'].createInstance(Ci.nsIScriptableInputStream);
    sis.init(inp);
    const timer = setTimeout(() => resolve(s), 5000);
    const wait = () => inp.asyncWait({ onInputStreamReady() {
      try {
        s += sis.read(sis.available());
      } catch {
        clearTimeout(timer);
        return resolve(s); // connexion fermée par Tor (QUIT)
      }
      if (/^250 closing|^[45]\d\d /m.test(s)) {
        clearTimeout(timer);
        return resolve(s);
      }
      wait();
    } }, 0, 0, Services.tm.mainThread);
    wait();
  });
  out.close();
  inp.close();
  if (!/^250 OK\r?\n250 OK/.test(reply)) throw new Error(`Nouvelle identité refusée par Tor (${reply.split(/\r?\n/)[0] || 'pas de réponse'}).`);
  await torRenewTabs(privateWindows(), clearPrivateData);
}
const privateWindows = () => [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => !w.closed && PrivateBrowsingUtils.isWindowPrivate(w));
// Onglets web des fenêtres privées remplacés par des neufs : sessionStorage, window.name et history.state survivent à un rechargement.
// Pages vidées d'abord (about:blank) et change() appelé ensuite : leurs envois de sortie (pagehide) partent avec l'ancien réglage, jamais en direct.
// load false (Tor coupé) : onglets refaits sans être chargés, sinon chaque page de la session Tor serait redemandée aussitôt
// avec la vraie adresse (et le site relierait les deux) ; l'utilisateur rouvre lui-même ceux qu'il veut.
async function torRenewTabs(wins, change, load = true) {
  const old = [];
  for (const w of wins) for (const t of w.gBrowser?.tabs || []) { // fenêtre encore en ouverture : rien à refaire
    const b = t.linkedBrowser, url = b?.currentURI?.spec || '';
    if (!url || url.startsWith('about:')) continue;
    old.push([w, t, url, t.label]);
    b.loadURI(Services.io.newURI('about:blank'), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  }
  for (let i = 0; i < 30 && old.some(([, t]) => t.linkedBrowser && t.linkedBrowser.currentURI.spec !== 'about:blank'); i++) await new Promise((r) => setTimeout(r, 100));
  if (old.length) await new Promise((r) => setTimeout(r, 500)); // requêtes de sortie : leur aiguillage est décidé un peu après
  change();
  for (const [w, t, url, label] of old) {
    if (t.closing || !t.linkedBrowser) continue;
    const n = w.gBrowser.addTrustedTab(url, { index: t._tPos + 1, pinned: t.pinned, userContextId: t.userContextId, createLazyBrowser: !load, lazyTabTitle: label });
    if (w.gBrowser.selectedTab === t) w.gBrowser.selectedTab = load ? n : w.gBrowser.addTrustedTab(w.BROWSER_NEW_TAB_URL); // onglet paresseux choisi : il se chargerait
    w.gBrowser.removeTab(t);
  }
}
// Efface cookies, cache et stockage de la navigation privée (toutes les fenêtres privées)
function clearPrivateData() {
  Services.obs.notifyObservers(null, 'last-pb-context-exited');
}

// Fenêtres ouvertes pendant une session Tor et pas encore prêtes (tor.born : browsingContext.id, stable pendant leur chargement).
// Elles sont déjà Tor : si la dernière fenêtre Tor se ferme avant qu'elles soient prêtes, elles ne doivent jamais passer en direct.
const torOn = () => torWindows().length > 0 || tor.born.size > 0 || !!tor.draining;
function torBornWatch(subject, topic) {
  const w = Cu.waiveXrays(subject), id = w.browsingContext?.id;
  if (topic === 'domwindowclosed') {
    if (tor.born.delete(id)) torLeave();
    return;
  }
  if (!torWindows().length && !tor.born.size) return;
  tor.born.add(id);
  w.addEventListener('load', () => { // boîte de dialogue, Bibliothèque, fenêtre normale : pas concernées
    if (w.document.documentElement.getAttribute('windowtype') === 'navigator:browser' && PrivateBrowsingUtils.isWindowPrivate(w)) return;
    if (tor.born.delete(id)) torLeave();
  }, { once: true });
}
// Plus aucune fenêtre Tor, ni prête ni en ouverture : Tor s'arrête. Aiguillage gardé : les envois de sortie des pages (beacon,
// keepalive de pagehide) partent après la fermeture ; ils sont bloqués au lieu de sortir en direct. Levé dans setupWindow, sinon
// au bout de 30 s : les fenêtres normales retrouvent leurs réglages (appels vidéo, vérification des téléchargements).
function torLeave() {
  if (!torHooks || torOn()) return;
  torStop();
  tor.draining = true;
  clearTimeout(tor.drainTimer);
  tor.drainTimer = setTimeout(() => {
    if (!tor.draining || Services.startup.shuttingDown) return;
    tor.draining = false;
    torGlobals(false);
  }, 30000);
}
const torWindows = () => [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w)).filter((w) => w.__kaonTor && !w.closed);
async function setTor(win, on) {
  if (!win || !PrivateBrowsingUtils.isWindowPrivate(win)) return;
  tor.restarts = 0; // choix de l'utilisateur : relances automatiques permises à nouveau
  tor.draining = false;
  // un seul espace de cookies pour toutes les fenêtres privées : Tor pour toutes ou pour aucune, y compris celles ouvertes
  // pendant la bascule (elles gardent l'ancien mode jusqu'au tour suivant)
  for (let n = 0; n < 5; n++) {
    const privs = privateWindows().filter((w) => w.__kaon && (n === 0 || !!w.__kaonTor !== on));
    if (!privs.length) return;
    await torRenewTabs(privs, () => setTorNow(privs, on), on);
    for (let i = 0; i < 100 && tor.born.size; i++) await new Promise((r) => setTimeout(r, 100));
  }
}
function setTorNow(privs, on) {
  for (const w of privs) w.__kaonTor = on;
  // WebRTC : tant qu'une fenêtre Tor est ouverte, uniquement par le proxy (sinon il contournerait Tor)
  torGlobals(torWindows().length > 0 || tor.born.size > 0);
  clearPrivateData(); // pas de cookies partagés entre l'avant et l'après
  // téléchargements privés déjà lancés hors de Tor (pas les enregistrements, locaux et sans adresse) : arrêtés (après l'effacement ci-dessus, pour rester visibles dans la liste)
  const late = on ? media.jobs.filter((j) => j.url && j.priv && !j.tor && ['queued', 'preparing', 'running'].includes(j.state)) : [];
  for (const j of late) j.state = 'cancelled'; // tous d'abord : en arrêter un ferait démarrer le suivant
  for (const j of late) cancelJob(j, 'Tor vient d\'être activé : téléchargement arrêté pour ne pas révéler votre adresse. Relancez-le depuis la page.').catch((e) => Cu.reportError(e));
  if (on) {
    if (!tor.ready) torStatus({ state: 'starting', pct: 0, message: '' });
    torStart().catch((e) => Cu.reportError(e));
  } // pas de « Tor indisponible » le temps du lancement
  else if (!torWindows().length && !tor.born.size) torStop();
  for (const w of privs) {
    try {
      torFP(w);
      paintTor(w);
      w.document.getElementById('kaon-glance')?.__close(); // aperçu ou lecteur ouvert : ses connexions dateraient d'avant
    } catch (e) {
      Cu.reportError(e);
    }
  }
}

// Aiguillage réseau : requêtes des fenêtres privées en mode Tor → SOCKS de Tor, isolées par site (comme le Tor Browser)
const pps = Cc['@mozilla.org/network/protocol-proxy-service;1'].getService(Ci.nsIProtocolProxyService);
// téléchargement relancé (Réessayer, reprise après veille) : canal du système, privé seulement par setPrivate
const isPrivateChannel = (ch) => ch.loadInfo?.originAttributes?.privateBrowsingId > 0 || (ch instanceof Ci.nsIPrivateBrowsingChannel && ch.isChannelPrivate);
const torProxy = (port, site) => pps.newProxyInfoWithAuth('socks', '127.0.0.1', port, site, 'kaon', '', '',
  Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null);
const torFilter = {
  QueryInterface: ChromeUtils.generateQI(['nsIProtocolProxyChannelFilter']),
  applyFilter(channel, proxy, cb) {
    let result = proxy;
    try {
      const li = channel.loadInfo;
      // tor.draining : dernière fenêtre Tor fermée, ses envois de sortie restent bloqués (voir window.js)
      if (isPrivateChannel(channel) && torOn()) {
        const bc = li.browsingContext?.top;
        const win = bc?.embedderElement?.ownerDocument?.defaultView; // ownerGlobal n'est pas visible à travers le filtre
        // fenêtre identifiée : Tor si elle est en mode Tor ; requête sans fenêtre (service worker…) : Tor par prudence
        if (!win || Cu.waiveXrays(win).__kaonTor !== false) { // fenêtre pas encore marquée (ouverte depuis Tor) : Tor
          // navigation de premier niveau : le site visé, pas la page quittée (documentURI)
          const u = channel.URI;
          let site = 'kaon';
          try {
            site = u.asciiHost || site;
          } catch {
            // adresse sans hôte (about:, data:) : site inchangé
          }
          try {
            // circuit du site visité, pas celui de la ressource : un pisteur présent sur plusieurs sites change de circuit
            // isTopLevelLoad est vrai aussi pour les images de la page principale : seule la navigation (TYPE_DOCUMENT) vise un nouveau site
            const page = li.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT && (bc?.currentWindowGlobal?.documentPrincipal || li.loadingPrincipal);
            // worker sans onglet (lancé par une iframe) : site de premier niveau de sa partition, pas celui du pisteur qui l'a lancé
            const top = !bc && /^\(\w+,([^,)]+)/.exec(li.cookieJarSettings?.partitionKey || '')?.[1];
            if (top) site = top;
            else if (page?.isContentPrincipal && page.baseDomain) site = page.baseDomain; // adresse IP : l'hôte
            else site = Services.eTLD.getBaseDomain(u);
          } catch {
            // adresse sans hôte
          }
          result = torProxy(tor.state === 'ready' ? tor.socks : 1, site); // port 1 : bloqué tant que Tor n'est pas prêt
        }
      }
    } catch (e) {
      Cu.reportError(e);
      if (torOn()) result = torProxy(1, 'kaon'); // dans le doute : bloqué, jamais en direct
    }
    cb.onProxyFilterResult(result);
  },
};

// ---------- Options d'anonymat des fenêtres Tor (comme l'ancien Kaon) ----------
// Appliquées onglet par onglet, seulement dans les fenêtres en mode Tor :
// fuseau horaire UTC, langue anglaise (JavaScript et en-tête Accept-Language), taille d'affichage arrondie à 100 px.
const torOpt = (k) => Services.prefs.getBoolPref('kaon.tor.' + k, true);
function torFP(win) {
  const on = !!win.__kaonTor && !win.closed;
  const utc = on && torOpt('utc'), lang = on && torOpt('lang');
  for (const b of win.gBrowser.browsers) {
    const bc = b.browsingContext;
    if (!bc) continue;
    try {
      if (bc.timezoneOverride !== (utc ? 'UTC' : '')) bc.timezoneOverride = utc ? 'UTC' : '';
    } catch (e) {
      Cu.reportError(e);
    }
    try {
      if (bc.languageOverride !== (lang ? 'en-US' : '')) bc.languageOverride = lang ? 'en-US' : '';
    } catch (e) {
      Cu.reportError(e);
    }
    // niveau « le plus sûr » : JavaScript coupé dans cet onglet (le réglage global toucherait aussi les fenêtres normales)
    const js = !(on && Services.prefs.getBoolPref('kaon.tor.safest', false)) || /^(moz-extension|chrome|about)$/.test(b.currentURI?.scheme || '');
    try {
      if (bc.allowJavascript !== js) bc.allowJavascript = js;
    } catch (e) {
      Cu.reportError(e);
    }
  }
  letterbox(win, on && torOpt('letterbox'));
}

// Réglages communs à tout le navigateur tant qu'une fenêtre Tor est ouverte (Firefox ne les permet pas fenêtre par fenêtre) :
// WebRTC uniquement par le proxy, pas de signal GPC (absent du Tor Browser, il distinguerait l'utilisateur),
// taille d'écran = taille de la page (arrondie par letterbox), comme le Tor Browser.
const TOR_FPP = ['+ScreenRect', '+ScreenAvailRect', '+WindowOuterSize', '+WindowScreenXY'];
let torHooks = false;
// Fin de Tor, une autre fenêtre privée restant ouverte : un téléchargement inachevé serait relancé en direct, avec la vraie adresse
async function dropPrivateDownloads() {
  try {
    const list = await Downloads.getList(Downloads.PRIVATE);
    for (const d of await list.getAll()) if (!d.succeeded) {
      await list.remove(d);
      await d.finalize(true);
    }
  } catch (e) {
    Cu.reportError(e);
  }
}
// valeurs posées pendant une session Tor ; celles de l'utilisateur sont gardées dans kaon.tor.saved, puis rendues (même après un plantage)
const TOR_PREFS = {
  'network.proxy.allow_hijacking_localhost': true, // 127.0.0.1, localhost : sinon Firefox les joint en direct, une page Tor pourrait sonder les services du PC
  'network.dns.disablePrefetch': true, // résolutions DNS anticipées : elles sortiraient hors de Tor
  'dom.serviceWorkers.privateBrowsing.enabled': false, // un service worker ne reçoit ni le fuseau ni la langue de Tor : il donnerait les vrais
  'media.peerconnection.ice.proxy_only': true,
  'browser.safebrowsing.downloads.remote.enabled': false, // vérification chez Google : sa requête n'est pas « privée », elle sortirait hors de Tor
  'privacy.globalprivacycontrol.functionality.enabled': false
};
function torGlobals(open) {
  // Kaon se ferme pendant une session Tor : les pages envoient encore leurs dernières requêtes. Aiguillage et réglages
  // gardés jusqu'à la coupure du réseau, avant l'enregistrement des préférences.
  if (!open && torHooks && Services.startup.shuttingDown && !tor.netDown) {
    tor.draining = true;
    tor.quit ??= Services.obs.addObserver(() => {
      tor.netDown = true;
      torGlobals(false);
    }, 'profile-change-teardown') || true;
    return;
  }
  if (!open && torHooks && torOn() && !tor.netDown) open = true; // session Tor en cours ou envois de sortie à bloquer
  if (open !== torHooks) {
    torHooks = open;
    if (open) {
      pps.registerChannelFilter(torFilter, 0);
      Services.ww.registerNotification(torBornWatch);
      Services.obs.addObserver(torLangObserver, 'http-on-modify-request');
    }
    else {
      dropPrivateDownloads();
      pps.unregisterChannelFilter(torFilter);
      Services.ww.unregisterNotification(torBornWatch);
      tor.born.clear();
      Services.obs.removeObserver(torLangObserver, 'http-on-modify-request');
    }
  // rien posé par Kaon : réglages de l'utilisateur intacts
  } else if (!open && !Services.prefs.getBoolPref('kaon.tor.globalsSet', false)) return;
  const P = Services.prefs;
  if (open) {
    if (!P.getBoolPref('kaon.tor.globalsSet', false)) // déjà posées : ce serait enregistrer nos propres valeurs
      P.setStringPref('kaon.tor.saved', JSON.stringify(Object.fromEntries(Object.keys(TOR_PREFS).filter((n) => P.prefHasUserValue(n)).map((n) => [n, P.getBoolPref(n)]))));
    P.setBoolPref('kaon.tor.globalsSet', true);
    for (const [n, v] of Object.entries(TOR_PREFS)) P.setBoolPref(n, v);
  } else {
    let saved = {};
    try {
      saved = JSON.parse(P.getStringPref('kaon.tor.saved', '{}')) || {};
    } catch {
      // préférence illisible : valeurs par défaut
    }
    for (const n of Object.keys(TOR_PREFS)) if (typeof saved[n] === 'boolean') P.setBoolPref(n, saved[n]); else P.clearUserPref(n);
    P.setBoolPref('kaon.tor.globalsSet', false);
    P.clearUserPref('kaon.tor.saved');
  }
  const k = 'privacy.fingerprintingProtection.overrides';
  const mine = Services.prefs.getStringPref(k, '').split(',').filter((t) => t && !TOR_FPP.includes(t)); // réglages de l'utilisateur gardés
  const v = (open ? [...mine, ...TOR_FPP] : mine).join(',');
  if (v) Services.prefs.setStringPref(k, v);
  else Services.prefs.clearUserPref(k);
  // WebRTC entièrement coupé pendant une session Tor (option) ; rétabli seulement si c'est Kaon qui l'a coupé
  const rtc = 'media.peerconnection.enabled', mark = 'kaon.tor.webrtcSet';
  if (open && Services.prefs.getBoolPref('kaon.tor.nowebrtc', false)) {
    if (Services.prefs.getBoolPref(rtc, true)) {
      Services.prefs.setBoolPref(rtc, false);
      Services.prefs.setBoolPref(mark, true);
    }
  } else if (Services.prefs.getBoolPref(mark, false)) {
    Services.prefs.clearUserPref(rtc);
    Services.prefs.clearUserPref(mark);
  }
}
// Taille d'affichage arrondie : les sites voient une taille commune (multiple de 100 px), comme le Tor Browser
function letterbox(win, on) {
  for (const b of win.gBrowser.browsers) {
    const stack = b.parentNode;
    // taille retirée avant la mesure : sinon l'ancienne taille tient le conteneur ouvert et la page ne rétrécit jamais
    for (const p of ['width', 'height', 'margin']) b.style.removeProperty(p);
    if (!on || !stack) continue;
    const r = stack.getBoundingClientRect();
    const w = Math.max(100, Math.floor(r.width / 100) * 100), h = Math.max(100, Math.floor(r.height / 100) * 100);
    // taille explicite (dans la grille du conteneur, une simple taille maximale réduirait la page à zéro), centrée
    b.style.setProperty('width', w + 'px');
    b.style.setProperty('height', h + 'px');
    b.style.setProperty('margin', 'auto');
  }
}
function watchTorFP(win) {
  win.gBrowser.addTabsProgressListener({ onLocationChange(b, progress, req, loc, flags) {
    // pas à chaque défilement de Shorts
    if (win.__kaonTor && progress.isTopLevel && !(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) torFP(win);
  } });
  win.gBrowser.tabContainer.addEventListener('TabOpen', () => {
    if (win.__kaonTor) win.setTimeout(() => torFP(win), 0);
  });
  let t = 0;
  win.addEventListener('resize', () => {
    if (!win.__kaonTor) return;
    win.clearTimeout(t);
    t = win.setTimeout(() => letterbox(win, torOpt('letterbox')), 150);
  });
}
// En-tête de langue des requêtes d'une fenêtre Tor (le réglage JavaScript ne le change pas)
const torLangObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel), li = ch.loadInfo;
      if (!isPrivateChannel(ch)) return;
      const win = li?.browsingContext?.top?.embedderElement?.ownerDocument?.defaultView;
      // niveau « le plus sûr » : JavaScript coupé avant que la page arrive (torFP, après coup, laisserait ses scripts s'exécuter)
      if (win && Cu.waiveXrays(win).__kaonTor && li.externalContentPolicyType === Ci.nsIContentPolicy.TYPE_DOCUMENT && Services.prefs.getBoolPref('kaon.tor.safest', false))
        li.browsingContext.allowJavascript = false;
      if (!torOpt('lang')) return;
      if (win ? Cu.waiveXrays(win).__kaonTor : torWindows().length) ch.setRequestHeader('Accept-Language', 'en-US', false); // comme navigator.languages
    } catch (e) {
      console.warn('[kaon] langue des requêtes Tor', e);
    }
  },
};

function paintTor(win) {
  const box = win.document.getElementById('kaon-torbox');
  if (!box) return;
  const on = !!win.__kaonTor, st = on ? tor.state : 'off';
  win.document.documentElement.toggleAttribute('kaon-tor', on); // thème Tor de la fenêtre
  const [btn, state, renew] = box.children;
  btn.classList.toggle('active', on);
  btn.title = on ? 'Désactiver Tor dans cette fenêtre' : 'Faire passer cette fenêtre privée par le réseau Tor';
  state.hidden = !on;
  state.dataset.state = st;
  state.textContent = st === 'ready' ? 'Connecté à Tor' : st === 'starting' ? `Connexion… ${tor.pct} %` : st === 'installing' ? 'Téléchargement de Tor…' : 'Tor indisponible';
  state.title = st === 'ready' ? 'Les sites ne voient pas votre adresse IP.' : st === 'error' ? `${tor.message}${/[.!?…]$/.test(tor.message) ? '' : '.'} Le trafic de cette fenêtre est bloqué.` : 'Le trafic de cette fenêtre est bloqué jusqu\'à la connexion.';
  renew.hidden = !(on && st === 'ready');
}
function setupTorBox(win, tries = 0) {
  if (!PrivateBrowsingUtils.isWindowPrivate(win) || win.document.getElementById('kaon-torbox')) return;
  if (!win.document.getElementById('TabsToolbar')?.querySelector('.toolbar-items')) {
    if (tries < 20) win.setTimeout(() => setupTorBox(win, tries + 1), 250);
    return;
  }
  const d = win.document, H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    x.className = cls;
    if (txt) x.textContent = txt;
    return x;
  };
  const box = H('div', '');
  box.id = 'kaon-torbox';
  const btn = pillButton(d, 'kaon-pill kaon-torbtn', 'Tor');
  const state = H('span', 'kaon-pill kaon-torstate');
  const renew = pillButton(d, 'kaon-torrenew', '↻');
  renew.title = 'Nouvelle identité : nouveaux circuits Tor, données privées effacées';
  btn.onclick = async () => {
    if (btn.hasAttribute('busy')) return;
    btn.setAttribute('busy', 'true');
    try {
      await setTor(win, !win.__kaonTor);
    } finally {
      btn.removeAttribute('busy');
    }
  };
  renew.onclick = async () => {
    try {
      await torNewIdentity(); // onglets de toutes les fenêtres privées refaits à neuf
    } catch (e) {
      Cu.reportError(e);
      Services.prompt.alert(win, 'Nouvelle identité', e.message);
    }
  };
  box.append(btn, state, renew);
  // zone « non déplaçable » : sinon Windows prend le clic pour déplacer la fenêtre. Posée en style direct, car Firefox
  // ignore cette propriété dans une feuille d'extension.
  box.style.setProperty('-moz-window-dragging', 'no-drag');

  d.getElementById('TabsToolbar').querySelector('.toolbar-items').after(box);
  placePills(win);
  watchTorFP(win);
  paintTor(win);
}
