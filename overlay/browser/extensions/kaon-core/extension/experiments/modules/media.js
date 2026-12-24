/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, téléchargeur de vidéos : outils yt-dlp et ffmpeg, repérage des flux, file d'attente.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Téléchargeur de vidéos (comme l'ancien Kaon) ----------
// 1) repère les flux vidéo/audio chargés par chaque onglet (fichiers, HLS .m3u8, DASH .mpd), avec les en-têtes du lecteur ;
// 2) télécharge la page entière ou un flux avec yt-dlp + ffmpeg (file d'attente de 3, cookies du site, Tor si la fenêtre l'utilise).
// yt-dlp et ffmpeg sont téléchargés à la première utilisation depuis leurs dépôts officiels, empreinte SHA-256 vérifiée.
const mediaDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-media');
const YTDLP = () => PathUtils.join(mediaDir(), 'yt-dlp.exe');
const FFMPEG_DIR = () => PathUtils.join(mediaDir(), 'ffmpeg');
// sécurité : un « yt-dlp.conf » ou un dossier de plugins déposé (Téléchargements, dossier courant) serait sinon lu par yt-dlp
// et pourrait lui faire exécuter n'importe quel programme (--exec) ; les outils tournent aussi dans leur propre dossier
const YTDLP_SAFE = ['--ignore-config', '--no-plugin-dirs'];
const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const media = { found: new WeakMap(), loaded: new WeakMap(), moved: new WeakMap(), jobs: [], nextId: 1, installing: null, status: '' };
const capture = { byBrowser: new WeakMap(), ids: new Set() }; // captures en cours (capture.js)
// travaux terminés gardés au plus 50 : la liste ne grossit pas sans fin pendant une longue session
const trimJobs = () => {
  let n = 0;
  media.jobs = media.jobs.filter((j) => {
    const keep = ['queued', 'preparing', 'running'].includes(j.state) || n++ < 50;
    if (!keep && j.state === 'error') removeParts(j); // partiels gardés pour « Réessayer »
    return keep;
  });
};

async function fetchVerified(url, sumsUrl, name) {
  const sums = await getText(sumsUrl);
  const expected = new RegExp(`^([0-9a-f]{64})\\s+\\*?${name.replace(/[.]/g, '\\.')}$`, 'm').exec(sums)?.[1];
  if (!expected) throw new Error(`Empreinte officielle de ${name} introuvable.`);
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Serveur injoignable (erreur ${r.status}).`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if ((await sha256(buf)) !== expected) throw new Error(`Empreinte de ${name} incorrecte : fichier rejeté.`);
  return buf;
}
// Texte fourni par un site, lu dans le processus principal : taille et durée bornées (le reste est ignoré)
async function siteText(url, opts = {}, max = 2 * 1024 * 1024) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    const rd = (await fetch(url, { ...opts, signal: stop.signal })).body?.getReader(), dec = new TextDecoder();
    let text = '';
    for (let n = 0; rd && n < max;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.length;
      text += dec.decode(value, { stream: true });
    }
    rd?.cancel().catch(() => { /* connexion déjà terminée */ });
    return text.slice(0, max);
  } finally {
    clearTimeout(timer);
  }
}

// --- Réseau de yt-dlp et ffmpeg : ils ne connaissent pas le proxy du navigateur, il faut le leur donner ---
// yt-dlp confie à ffmpeg les flux en direct ou protégés, même avec « --downloader native » ; ffmpeg ne sait pas passer par un
// proxy SOCKS et sortirait en direct : dans ce cas il n'a droit qu'aux fichiers locaux (l'assemblage marche toujours)
// rtmp : yt-dlp le confierait à rtmpdump, qui ignore le proxy
const FFMPEG_OFFLINE = ['--match-filters', 'protocol!*=?rtmp', '--downloader', 'native', '--downloader-args', 'ffmpeg_i:-protocol_whitelist file'];
const FFMPEG_NET = ['-protocol_whitelist', 'http,https,tls,tcp,crypto,httpproxy']; // httpproxy : adresses https à travers un proxy HTTP
const BLOCKED_BY_PROXY = 'Ce flux (en direct ou protégé) ne peut pas passer par Tor ni par un proxy SOCKS : téléchargement bloqué pour ne pas révéler votre adresse.';
// Réglages pour joindre url : args pour yt-dlp, env pour les deux (identifiants absents de la ligne de commande) ;
// offline : ffmpeg ne doit faire aucune requête
async function toolNet(url, isTor = false) {
  if (isTor) { // un circuit par site, comme les pages (IsolateSOCKSAuth)
    let site = 'kaon';
    try {
      const u = Services.io.newURI(url);
      try {
        site = Services.eTLD.getBaseDomain(u);
      } catch {
        site = u.asciiHost || site;
      }
    } catch {
      // adresse invalide : refusée plus loin
    }
    return { args: ['--proxy', `socks5h://${encodeURIComponent(site)}:kaon@127.0.0.1:${tor.socks}`, ...FFMPEG_OFFLINE], env: {}, offline: true };
  }
  const P = Services.prefs, type = P.getIntPref('network.proxy.type', 5);
  const str = (k) => P.getStringPref('network.proxy.' + k, ''), num = (k) => P.getIntPref('network.proxy.' + k, 0);
  const at = (h, p) => (h.includes(':') && !h.startsWith('[') ? `[${h}]` : h) + ':' + p;
  const http = async (h, p) => {
    // identifiants enregistrés par Firefox ; absents ou coffre verrouillé : le proxy refusera (erreur 407), rien ne sort en direct
    const [l] = await Services.logins.searchLoginsAsync({ origin: `moz-proxy://${h}:${p}` }).catch(() => []);
    return `http://${l ? encodeURIComponent(l.username) + ':' + encodeURIComponent(l.password) + '@' : ''}${at(h, p)}`;
  };
  let plain = '', secure = '', skip = [];
  if (type === 1) {
    const socks = str('socks') && num('socks_port') ? `${P.getIntPref('network.proxy.socks_version', 5) === 4 ? 'socks4a' : 'socks5h'}://${at(str('socks'), num('socks_port'))}` : '';
    plain = str('http') && num('http_port') ? await http(str('http'), num('http_port')) : socks;
    secure = str('ssl') && num('ssl_port') ? await http(str('ssl'), num('ssl_port')) : socks;
    // plages d'adresses et <local> : inconnues de ces outils, ces sites passent donc par le proxy (jamais l'inverse)
    skip = str('no_proxies_on').split(/[\s,]+/).filter((x) => x && !/[\/<]/.test(x)).map((x) => x.replace(/^\*\./, '.')).filter((x) => !x.includes('*'));
  } else if (type !== 0) { // système, configuration automatique : la réponse de Firefox pour cette adresse
    const info = await new Promise((ok, ko) => pps.asyncResolve(Services.io.newURI(url), 0, {
      QueryInterface: ChromeUtils.generateQI(['nsIProtocolProxyCallback']),
      onProxyAvailable: (r, u, i, status) => (status ? ko(new Error('Proxy du système introuvable : requête bloquée.')) : ok(i)),
    }));
    if (info && info.type !== 'direct') plain = secure = info.type === 'http' ? await http(info.host, info.port)
      : `${{ socks: 'socks5h', socks4: 'socks4a' }[info.type] || info.type}://${at(info.host, info.port)}`;
  }
  // « --proxy= » d'un seul tenant : sous Windows, un argument vide se perd et yt-dlp prendrait le suivant pour un proxy
  const offline = plain !== secure || (!!plain && !plain.startsWith('http://'));
  return { offline, args: !plain && !secure ? ['--proxy='] : offline ? FFMPEG_OFFLINE : [],
    env: { HTTP_PROXY: plain, HTTPS_PROXY: secure, ALL_PROXY: '', NO_PROXY: ['localhost', '127.0.0.1', '::1', ...skip].join(',') } };
}

// Outils prêts : installés (hors Tor, donc jamais depuis une fenêtre Tor) et mis à jour chaque semaine
async function mediaReady(torOrWin) {
  const isTor = torOrWin === true || !!torOrWin?.__kaonTor;
  const have = (await IOUtils.exists(YTDLP())) && (await IOUtils.exists(PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe')));
  if (!have && isTor)
    throw new Error('Tor : installez d\'abord le téléchargeur depuis une fenêtre normale (son téléchargement ne passe pas par Tor).');
  if (!have) return mediaInstall();
  if (!isTor) {
    weekly('kaon.media.ytdlpChecked', ytdlpUpdate);
    weekly('kaon.media.ffmpegChecked', ffmpegUpdate);
  }
}
// Mise à jour hebdomadaire : réussite notée dans la préférence ; échec (hors ligne…) réessayé au plus une fois par heure
const weeklyTries = new Map();
function weekly(pref, fn) {
  const now = Math.floor(Date.now() / 1000), t = weeklyTries.get(pref);
  if (t?.running || now - Services.prefs.getIntPref(pref, 0) < 7 * 86400 || now - (t?.at || 0) < 3600) return;
  const me = { at: now, running: true };
  weeklyTries.set(pref, me);
  fn().then(() => Services.prefs.setIntPref(pref, now), (e) => Cu.reportError(e)).finally(() => {
    me.running = false;
  });
}
async function ytdlpUpdate() {
  // yt-dlp se met à jour lui-même depuis sa page officielle (empreinte vérifiée par yt-dlp)
  const net = await toolNet('https://github.com/');
  const p = await Subprocess.call({ command: YTDLP(), arguments: [...YTDLP_SAFE, ...net.args, '-U'], stderr: 'stdout', workdir: mediaDir(), environment: net.env, environmentAppend: true });
  for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
  if ((await p.wait()).exitCode !== 0) throw new Error('Mise à jour de yt-dlp impossible.');
}
const FFMPEG_BASE = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/',
  FFMPEG_ZIP = 'ffmpeg-master-latest-win64-gpl-shared.zip';
// ffmpeg téléchargé, vérifié et extrait à côté (ffmpeg-new) ; renvoie son empreinte
async function ffmpegFetch() {
  const zip = PathUtils.join(mediaDir(), 'kaon-' + FFMPEG_ZIP); // pas dans %TEMP% (échange possible entre vérification et extraction)
  const buf = await fetchVerified(FFMPEG_BASE + FFMPEG_ZIP, FFMPEG_BASE + 'checksums.sha256', FFMPEG_ZIP);
  await IOUtils.write(zip, buf);
  const tmp = PathUtils.join(mediaDir(), 'ffmpeg-tmp'), ready = PathUtils.join(mediaDir(), 'ffmpeg-new');
  await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
  await IOUtils.remove(ready, { recursive: true, ignoreAbsent: true });
  await IOUtils.makeDirectory(tmp, { ignoreExisting: true });
  const code = await untar(['-xf', zip, '-C', tmp]);
  await IOUtils.remove(zip, { ignoreAbsent: true });
  const top = (await IOUtils.getChildren(tmp))[0];
  if (code !== 0 || !top) throw new Error('Extraction de ffmpeg impossible.');
  await IOUtils.move(PathUtils.join(top, 'bin'), ready); // on ne garde que les programmes
  await IOUtils.remove(tmp, { recursive: true, ignoreAbsent: true });
  await IOUtils.remove(PathUtils.join(ready, 'ffplay.exe'), { ignoreAbsent: true }); // lecteur inutile ici
  if (!(await IOUtils.exists(PathUtils.join(ready, 'ffmpeg.exe')))) throw new Error('Programme ffmpeg absent du paquet.');
  return { ready, sha: await sha256(buf) };
}
async function ffmpegUpdate() {
  const sums = await getText(FFMPEG_BASE + 'checksums.sha256');
  const expected = new RegExp(`^([0-9a-f]{64})\\s+\\*?${FFMPEG_ZIP.replace(/[.]/g, '\\.')}$`, 'm').exec(sums)?.[1];
  if (expected && expected === Services.prefs.getStringPref('kaon.media.ffmpegSha', '')) return; // déjà la dernière
  const { ready, sha } = await ffmpegFetch();
  if (media.installing) throw new Error('Installation en cours.');
  // remplacement : un ffmpeg en cours d'usage verrouille son dossier, le renommage échoue alors et l'essai reprendra plus tard
  await (media.installing ??= (async () => {
    const old = PathUtils.join(mediaDir(), 'ffmpeg-old');
    await IOUtils.remove(old, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(FFMPEG_DIR(), old);
    try {
      await IOUtils.move(ready, FFMPEG_DIR());
    } catch (e) {
      await IOUtils.move(old, FFMPEG_DIR()); // jamais sans ffmpeg (fenêtre Tor : réinstallation impossible)
      throw e;
    }
    IOUtils.remove(old, { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] nettoyage de ffmpeg', e));
  })().finally(() => {
    media.installing = null;
  }));
  Services.prefs.setStringPref('kaon.media.ffmpegSha', sha);
}
function mediaInstall() {
  return (media.installing ??= (async () => {
    await IOUtils.makeDirectory(mediaDir(), { ignoreExisting: true });
    if (!(await IOUtils.exists(YTDLP()))) {
      media.status = 'Installation de yt-dlp…';
      const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
      await IOUtils.write(YTDLP() + '.tmp', await fetchVerified(base + 'yt-dlp.exe', base + 'SHA2-256SUMS', 'yt-dlp.exe'));
      await IOUtils.move(YTDLP() + '.tmp', YTDLP()); // jamais de yt-dlp.exe à moitié écrit après un plantage
    }
    if (!(await IOUtils.exists(PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe')))) {
      media.status = 'Installation de ffmpeg (88 Mo, une seule fois)…';
      const { ready, sha } = await ffmpegFetch();
      await IOUtils.remove(FFMPEG_DIR(), { recursive: true, ignoreAbsent: true });
      await IOUtils.move(ready, FFMPEG_DIR());
      Services.prefs.setStringPref('kaon.media.ffmpegSha', sha);
    }
    media.status = '';
  })().finally(() => {
    media.installing = null;
    media.status = '';
  }));
}

// --- Repérage des flux (filtres de l'ancien Kaon : petits fichiers et morceaux ignorés) ---
const STREAM_CT = /^(video\/|audio\/|application\/(vnd\.apple\.mpegurl|x-mpegurl|dash\+xml))/i;
const STREAM_URL = /\.(m3u8|mpd)(\?|$)|\/api\/playlist\/master\//i;
const mediaObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel);
      if (ch.responseStatus >= 400) return;
      const url = ch.URI.spec;
      let ct = '';
      try {
        ct = ch.getResponseHeader('Content-Type').split(';')[0].trim();
      } catch {
        // pas d'en-tête Content-Type
      }
      if (/^text\/html/i.test(ct)) return; // une page web n'est pas un flux, même si son adresse cite un .m3u8
      const isList = STREAM_URL.test(url) || /mpegurl|dash\+xml/i.test(ct);
      if (!isList && !STREAM_CT.test(ct)) return; // presque toutes les requêtes s'arrêtent ici, sans rien de coûteux
      const li = ch.loadInfo, browser = li?.browsingContext?.top?.embedderElement;
      if (!browser) return;
      if (/\.(ts|m4s|aac)(\?|$)|segment|\/seg-|chunk/i.test(url) && !isList) { // morceaux d'un flux HLS/DASH : il est en cours de lecture
        for (const s of media.found.get(browser)?.values() || []) if ((s.type === 'HLS' || s.type === 'DASH') && url.startsWith(s.url.split('?')[0].replace(/[^/]*$/, ''))) s.live = Date.now();
        return;
      }
      let size = 0;
      try {
        size = +(/\/(\d+)$/.exec(ch.getResponseHeader('Content-Range'))?.[1] || 0);
      } catch {
        // pas d'en-tête Content-Range
      }
      size ||= ch.contentLength > 0 ? ch.contentLength : 0;
      if (!isList && size && size < 500 * 1024) return; // trop petit pour être une vidéo
      const headers = {};
      for (const h of ['Referer', 'Origin', 'Authorization']) {
        try {
          headers[h] = ch.getRequestHeader(h);
        } catch {
          // en-tête absent de la requête
        }
      }
      let list = media.found.get(browser);
      if (!list) media.found.set(browser, (list = new Map()));
      const key = url.replace(/([?&])(range|bytestart|byteend|start|end|rn|rbuf|sq|cpn|ump|srfvp|pot)=[^&]*/gi, '$1');
      if (list.size >= 300) list.delete(list.keys().next().value); // la plus ancienne
      if (!list.has(key))
        list.set(
          key,
          {
            // jamais l'adresse d'un seul morceau (bytestart/byteend : Facebook…) : le fichier serait illisible
            url: url.replace(/(?<=[?&])(?:bytestart|byteend)=[^&]*(&|$)/gi, '').replace(/[?&]$/, ''),
            type: isList ? (/dash\+xml/i.test(ct) || (!/mpegurl/i.test(ct) && /\.mpd(\?|$)/i.test(url)) ? 'DASH' : 'HLS') : (ct.split('/')[1] || 'vidéo').toUpperCase(),
            size,
            mime: ct,
            headers
          }
        );
      // page où le flux a servi en dernier : une navigation interne (épisode suivant) ne vide pas la liste
      const page = browser.currentURI?.spec || '';
      if (/^https?:/.test(page)) Object.assign(list.get(key), { page, title: browser.contentTitle || '' });
      list.get(key).at = Date.now();
      const wg = li.browsingContext.currentWindowGlobal; // page ou lecteur intégré qui l'a demandé : donne le vrai nom (nameStreams)
      if (wg?.innerWindowId) Object.assign(list.get(key), { win: wg.innerWindowId, frame: li.browsingContext.parent ? wg.documentURI?.spec || '' : '' });
    } catch (e) {
      console.warn('[kaon] repérage des flux', e);
    }
  },
};
// Adresse d'une page sans ce qui change pendant une même vidéo (ancre, position de lecture)
const pageKey = (url) => {
  const [path, query = ''] = url.split('#')[0].split('?');
  return path + '?' + query.split('&').filter((p) => p && !/^(t|time|start|time_continue)=/i.test(p)).join('&');
};
// Flux d'avant la dernière navigation interne, dont plus aucun morceau n'est demandé depuis (3 s de marge des deux côtés)
function staleStream(s, browser) {
  const at = media.moved.get(browser)?.at;
  return !!at && (s.at || 0) < at - 3000 && !(s.live > at + 3000);
}
function watchMedia(win) {
  if (!win.gBrowser) return;
  // nouvelle page : la liste des flux repartit de zéro
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, req, loc, flags) {
      if (!progress.isTopLevel) return;
      const before = media.moved.get(browser)?.page, page = pageKey(loc.spec);
      if (flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) {
        if (before === page) return;
        // navigation interne (épisode suivant) : les flux d'avant seront écartés (staleStream), sauf ceux demandés juste avant
        const at = Date.now();
        media.moved.set(browser, { page, at });
        for (const s of media.found.get(browser)?.values() || []) if (at - (s.at || 0) < 3000) s.page = loc.spec;
        return;
      }
      media.moved.set(browser, { page, at: 0 });
      // nouvelle page : on ne garde que la vidéo ouverte directement (son adresse est celle de la page)
      media.loaded.set(browser, loc.spec);
      const list = media.found.get(browser);
      if (list) for (const [k, s] of list) if (s.url !== loc.spec) list.delete(k); else s.page = loc.spec;
    },
  });
  // onglet fermé pendant une capture : ce qui a été capturé est enregistré
  const save = (b) => captureStop(b).catch((e) => Cu.reportError(e));
  win.gBrowser.tabContainer.addEventListener('TabClose', (e) => {
    const b = e.target.linkedBrowser, st = capture.byBrowser.get(b), to = Cu.waiveXrays(e).detail?.adoptedBy?.linkedBrowser;
    if (!st) return;
    if (!to) return save(b);
    // onglet déplacé dans une autre fenêtre : la capture le suit (même browserId)
    capture.byBrowser.delete(b);
    capture.byBrowser.set(to, st);
    st.browser = to;
  });
  // fenêtre fermée : pas de TabClose pour ses onglets
  win.addEventListener('unload', () => {
    for (const b of win.gBrowser.browsers) {
      const st = capture.byBrowser.get(b);
      if (st && !Services.startup.shuttingDown) save(b);
      else if (st) removeParts({ tracks: [...st.tracks.values()] }); // Kaon se ferme (déjà confirmé) : plus le temps d'assembler
    }
  });
}

// --- Cookies du site pour yt-dlp (fichier temporaire, supprimé après usage) ---
// Sites vidéo connus : leurs lecteurs intégrés reçoivent vos cookies (vidéos réservées aux abonnés, âge…).
// Une adresse imposée par une page vers un autre site, elle, part sans cookies (sinon : requête avec votre session).
const KNOWN_VIDEO = /^https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com|tiktok\.com|instagram\.com|x\.com|twitter\.com|facebook\.com|vimeo\.com|dailymotion\.com|twitch\.tv)(\/|$)/i;
function sameSite(a, b) {
  try {
    const base = (u) => {
      const x = Services.io.newURI(u);
      try {
        return Services.eTLD.getBaseDomain(x);
      } catch {
        return x.host;
      }
    };
    return base(a) === base(b);
  } catch {
    return false;
  }
}
const cookiesAllowed = (url, from) => !from || KNOWN_VIDEO.test(url) || sameSite(url, from);
// flux : une page peut citer n'importe quelle adresse ; cookies seulement si la page (ou le lecteur intégré) est du même site
const streamCookies = (s) => sameSite(s.url, s.headers?.Referer || s.page || '');
// espace de cookies de l'onglet : navigation privée et conteneur
const cookieSpace = (browser) => ({ privateBrowsingId: PrivateBrowsingUtils.isBrowserPrivate(browser) ? 1 : 0, userContextId: +browser.getAttribute('usercontextid') || 0 });
// début des clés de cache : « p| » (effacées avec la navigation privée) ou « n| », puis Tor et conteneur, jamais mélangés
const spaceKey = (oa, isTor) => (oa.privateBrowsingId ? 'p|' : 'n|') + (isTor ? 't|' : '') + (oa.userContextId ? `c${oa.userContextId}|` : '');
// Provenance annoncée : l'adresse de la page (sans ancre) pour son propre site, son origine seule pour les autres
function refererFor(page, url) {
  if (!/^https?:/i.test(page || '')) return '';
  const p = Services.io.newURI(page);
  return sameSite(page, url) && !(p.schemeIs('https') && !/^https:/i.test(url)) ? p.specIgnoringRef.replace(/^(https?:\/\/)[^/]*@/i, '$1') : p.prePath.replace(/\/\/[^/]*@/, '//') + '/';
}
async function cookieFile(url, oa) {
  const host = Services.io.newURI(url).host;
  let base = host;
  try {
    base = Services.eTLD.getBaseDomain(Services.io.newURI(url));
  } catch {
    // adresse IP ou nom sans domaine : on garde l'hôte
  }
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of Services.cookies.getCookiesFromHost(base, oa)) {
    const exp = c.isSession ? 0 : Math.floor(c.expiry > 1e12 ? c.expiry / 1000 : c.expiry);
    lines.push([c.host, c.host.startsWith('.') ? 'TRUE' : 'FALSE', c.path, c.isSecure ? 'TRUE' : 'FALSE', exp, c.name, c.value].join('\t'));
  }
  const tmp = PathUtils.join(PathUtils.profileDir, 'kaon-tmp'); // dans le profil : jamais dans %TEMP%, lisible par d'autres programmes
  await IOUtils.makeDirectory(tmp, { ignoreExisting: true });
  const f = PathUtils.join(tmp, `kaon-cookies-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  await IOUtils.writeUTF8(f, lines.join('\n') + '\n');
  return f;
}

const PRESET_FORMAT = {
  best: 'bv*+ba/b',
    2160: 'bv*[height<=2160]+ba/b[height<=2160]',
    1440: 'bv*[height<=1440]+ba/b[height<=1440]',
    1080: 'bv*[height<=1080]+ba/b[height<=1080]',
    360: 'bv*[height<=360]+ba/b[height<=360]',
  720: 'bv*[height<=720]+ba/b[height<=720]', 480: 'bv*[height<=480]+ba/b[height<=480]', audio: 'ba/b',
};
// noms réservés de Windows (CON, NUL…) : ce seraient des périphériques, pas des fichiers
// « $ » et « ~ » au début : yt-dlp les remplacerait par une variable ou un dossier de Windows
// coupé par caractères, jamais au milieu d'un emoji (deux unités UTF-16)
const safeName = (s) => [...(s || '').replace(
  /[\\/:*?"<>|\x00-\x1f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g,
  ' '
).replace(/\$/g, '＄').replace(/\s+/g, ' ').replace(/^[~\s]+/, '').trim()].slice(0, 120).join('').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1') || 'video';
// nom de fichier libre dans le dossier : « titre », puis « titre (2) »… (jamais d'écrasement ni de saut)
// Nom libre : aucun fichier du dossier ne commence par « nom. » (l'annulation efface les fichiers à ce nom : jamais ceux de l'utilisateur)
const reservedBases = new Set();
async function uniqueBase(dir, base) {
  const names = new Set((await IOUtils.getChildren(dir).catch(() => [])).map((f) => PathUtils.filename(f).toLowerCase()));
  const used = (b) => {
    const p = b.toLowerCase() + '.';
    for (const n of names) if (n.startsWith(p)) return true;
    return false;
  };
  for (let n = 1; ; n++) {
    const b = n === 1 ? base : `${base} (${n})`;
    // aussi les noms pris par un autre téléchargement en cours (ses fichiers n'existent pas encore)
    if (!used(b) && !reservedBases.has(b.toLowerCase())) {
      reservedBases.add(b.toLowerCase());
      return b;
    }
  }
}

async function mediaStart(win, browser, { url, preset = 'best', headers = {}, title }) {
  if (!/^https?:\/\//i.test(url || '')) throw new ExtensionUtils.ExtensionError('Adresse de vidéo non prise en charge.'); // jamais file:, data:… (fichiers locaux)
  const job = {
    id: media.nextId++,
    title: title || url,
    url,
    preset,
    state: 'queued',
    pct: 0,
    speed: '',
    eta: '',
    file: '',
    error: '',
    proc: null
  };
  job.priv = PrivateBrowsingUtils.isWindowPrivate(win);
  job.tor = !!win.__kaonTor;
  job.oa = cookieSpace(browser);
  job.headers = headers;
  media.jobs.unshift(job);
  trimJobs();
  mediaPump();
  return job.id;
}
function mediaPump() {
  while (media.jobs.filter((j) => j.state === 'running' || j.state === 'preparing').length < 3) {
    const j = media.jobs.filter((x) => x.state === 'queued').pop();
    if (!j) return;
    mediaRun(j);
  }
}
// Annule un téléchargement ; why : raison affichée quand ce n'est pas l'utilisateur qui l'a demandé
async function cancelJob(j, why = '') {
  j.state = 'cancelled';
  j.error = why;
  if (j.proc) await killTree(j.proc);
  else removeParts(j);
  mediaPump();
}
async function mediaRun(j) {
  j.state = 'preparing';
  if (j.priv && torWindows().length) j.tor = true; // Tor activé depuis (nouvelle tentative, file d'attente) : plus jamais en direct
  if (j.base) {
    if (reservedBases.has(j.base.toLowerCase())) j.base = null;
    else reservedBases.add(j.base.toLowerCase());
  } // nouvelle tentative
  let cookies = null;
  try {
    await mediaReady(j.tor);
    if (j.state === 'cancelled') return;
    if (j.tor && tor.state !== 'ready')
      throw new Error('Tor n\'est pas connecté : téléchargement bloqué pour ne pas révéler votre adresse.');
    const dir = await Downloads.getPreferredDownloadsDirectory();
    const net = await toolNet(j.url, j.tor);
    if (!j.audio && (j.stream ? streamCookies(j) : cookiesAllowed(j.url, j.headers?.Referer))) cookies = await cookieFile(j.url, j.oa);
    // ffmpeg ne sait pas passer par Tor : en fenêtre Tor, on refuse plutôt que de révéler votre adresse
    if (j.audio && j.tor)
      throw new Error('Image et son séparés : impossible par Tor sans révéler votre adresse. Choisissez « Audio MP3 » ou une autre qualité.');
    // ffmpeg lit aussi les fichiers locaux (file:, concat:…) : seulement des adresses web
    if (j.audio && ![j.video?.url, j.audio?.url].every((u) => /^https?:\/\//i.test(u || '')))
      throw new Error('Adresse de flux non prise en charge.');
    // proxy que ffmpeg ne connaît pas (SOCKS) : même règle
    if (j.audio && net.offline) throw new Error('Image et son séparés : impossible par un proxy SOCKS sans révéler votre adresse. Choisissez « Audio MP3 » ou une autre qualité.');
    if (j.audio) { // image et son en deux fichiers (TikTok, Instagram…) : ffmpeg les télécharge et les réunit
      const hdr = (s) => {
        const h = Object.entries(s.headers || {}).filter(([k, v]) => v && !/^(cookie|authorization)$/i.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
        return h ? ['-headers', h] : [];
      };
      // entrée réseau robuste (coupures, flux lents) ; branche jamais utilisée en Tor (refusée plus haut)
      const input = (s) => {
        const ck = streamCookies(s) ? ffCookies(s.url, j.oa) : '';
        return [...FFMPEG_NET, '-rw_timeout', '30000000', '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
          '-user_agent', BROWSER_UA(), ...hdr(s), ...(ck ? ['-cookies', ck] : []), '-i', s.url];
          };
      const final = PathUtils.join(dir, (j.base ??= await uniqueBase(dir, safeName(j.title), ['.mp4'])) + '.mp4');
      // assemblé à part : une vidéo inachevée n'apparaît jamais dans Téléchargements (privé : dans le profil, vidé à la fermeture)
      j.tmp ??= PathUtils.join(j.priv ? tmpDir() : workDir(), `dl-${j.id}-${Date.now()}`);
      await IOUtils.makeDirectory(j.tmp, { ignoreExisting: true });
      const out = PathUtils.join(j.tmp, 'video.mp4');
      if (j.state === 'cancelled') return;
      j.state = 'running';
      j.speed = 'téléchargement et assemblage…';
      const proc = j.proc = await Subprocess.call({ command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'), workdir: mediaDir(), stderr: 'stdout', environment: net.env, environmentAppend: true,
        arguments: [
          '-hide_banner',
          '-nostats',
          '-xerror', // morceau illisible ou coupure : erreur, jamais une vidéo tronquée marquée « Terminé »
          ...input(j.video),
          ...input(j.audio),
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c',
          'copy',
          '-y',
          out
        ] });
      if (j.state === 'cancelled') {
        killTree(proc).catch(() => { /* processus déjà arrêté */ });
        return;
      } // annulé pendant le lancement
      lowPriority(proc);
      let log = '';
      for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
      const { exitCode } = await proc.wait();
      if (j.state === 'cancelled') return;
      if (exitCode !== 0) throw new Error(friendlyError(log.trim().split(/\r?\n/).pop().slice(0, 200)) || 'Assemblage impossible.');
      await IOUtils.move(out, final, { noOverwrite: true });
      j.file = final;
      j.state = 'done';
      j.pct = 100;
      j.speed = '';
      addToDownloadsList(j);
      IOUtils.remove(j.tmp, { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] nettoyage', e));
      return;
    }

    // fichiers intermédiaires dans un dossier temporaire : seul le fichier final arrive dans Téléchargements
    // privé : dans le profil (tmpDir), vidé à la fermeture ; nom court, car Windows limite un chemin à 260 caractères
    if (j.priv) {
      j.tmp ??= PathUtils.join(tmpDir(), `d${j.id}-${Date.now().toString(36)}`);
      j.base ??= await uniqueBase(dir, safeName([...j.title].slice(0, 80).join('')));
    }
    j.tmp ??= PathUtils.join(workDir(), `dl-${j.id}-${Date.now()}`);
    await IOUtils.makeDirectory(j.tmp, { ignoreExisting: true });
    // flux : toutes les pistes de son (VF, VO…) dans le même fichier ; la langue choisie en premier, donc lue par défaut
    const size = /^\d+$/.test(j.preset) ? `[height<=${j.preset}]` : '', all = 'mergeall[vcodec=none]';
    const first = j.lang ? `bv*${size}+ba[language=${j.lang}]+${all}[language!=?${j.lang}]/bv*${size}+ba[language=${j.lang}]/` : '';
    const args = [...YTDLP_SAFE, '--encoding', 'utf-8', '--newline', '--progress', '--no-playlist', '-P', `temp:${j.tmp}`, '-P', `home:${dir}`,
      // étapes : formats demandés (« 5500+audio-Français+audio-English ») puis progression par format
      '--print',
        'before_dl:KAONFMT:%(format_id)s',
        '--progress-template',
        'download:KAONPROG %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(info.format_id)s',
        '--no-warnings',
        '--no-mtime',
        '--ffmpeg-location',
        FFMPEG_DIR(),
      ...(cookies ? ['--cookies', cookies] : []), '-f', j.stream && j.preset !== 'audio'
        ? `${first}bv*${size}+${all}/bv*+${all}/b`
        : (j.preset === 'audio' && j.lang ? `ba[language=${j.lang}]/` : '') + (PRESET_FORMAT[j.preset] || (/^\d+$/.test(j.preset) ? `bv*[height<=${j.preset}]+ba/b[height<=${j.preset}]` : PRESET_FORMAT.best)),
      ...(j.stream && j.preset !== 'audio' ? ['--audio-multistreams'] : []),
      '--print', 'after_move:KAONFILE:%(filepath)s',
      '-S', 'res,vcodec:h264,acodec:m4a', // à résolution égale, formats lisibles partout (lecteur de Windows compris)
      '--continue',
        '--retries',
        '30',
        '--fragment-retries',
        '30',
        '--abort-on-unavailable-fragments', // morceau HLS manquant : erreur plutôt qu'une vidéo trouée
        '--extractor-retries',
        '10',
        '--retry-sleep',
        '2',
        '--socket-timeout',
        '30',
      // assemblage : 2 cœurs au plus, le reste du PC reste libre // reprise du fichier partiel et nouvelles tentatives, comme l'ancien Kaon
      '--postprocessor-args', 'ffmpeg:-threads 2',
      // nom choisi par Kaon (unique dans le dossier) ; les « % » du titre sont doublés pour yt-dlp
      '-o', (j.base ??= await uniqueBase(dir, safeName(j.title), ['.mp4', '.mp3', '.mkv', '.webm'])).replace(/%/g, '%%') + '.%(ext)s'];
    j.dir = dir; // nom unique gardé pour une reprise ; sert aussi à retrouver les fichiers partiels
    // tous les sous-titres disponibles, intégrés à la vidéo (pas de fichier à côté ; jamais le fil de discussion en direct)
    // sous-titres incrustés, aucun fichier .vtt laissé à côté
    if (j.preset !== 'audio') args.push('--ignore-errors', '--sub-langs', 'all,-live_chat', '--embed-subs'); // un sous-titre absent ne fait pas perdre la vidéo
    if (j.preset === 'audio') args.push('-x', '--audio-format', 'mp3');
    else args.push('--merge-output-format', 'mp4');
    // jamais d'autorisation recopiée (redirections)
    for (const [k, v] of Object.entries(j.headers || {})) if (v && !/^(cookie|authorization)$/i.test(k)) args.push('--add-header', `${k}:${v}`);
    args.push(...net.args); // Tor ou proxy du navigateur
    args.push('--', j.url); // « -- » : l'adresse (venue de la page) n'est jamais lue comme une option de yt-dlp
    if (j.priv || j.tor) args.unshift('--no-cache-dir'); // cache de yt-dlp commun à toutes les sessions : jamais pour le privé ni Tor
    if (j.state === 'cancelled') return;
    j.state = 'running';
    const proc = j.proc = await Subprocess.call({
      command: YTDLP(),
      arguments: args,
      workdir: mediaDir(),
      stderr: 'stdout',
      environment: { ...net.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      environmentAppend: true
    });
    if (j.state === 'cancelled') {
      killTree(proc).catch(() => { /* processus déjà arrêté */ });
      return;
    } // annulé pendant le lancement
    lowPriority(proc);
    let buf = '', last = '';
    for (;;) {
      const chunk = await proc.stdout.readString().catch(() => '');
      if (!chunk) break;
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) {
        if (l.startsWith('KAONFMT:')) {
          j.formats = l.slice(8).trim().split('+');
          j.total = j.formats.length;
        }
        const kp = /^KAONPROG\s*([\d.]+)%\|([^|]*)\|([^|]*)\|(.*)$/.exec(l.trim());
        if (kp) {
          j.pct = +kp[1];
          j.speed = kp[2].trim();
          j.eta = kp[3].trim();
          const i = (j.formats || []).indexOf(kp[4].trim());
          if (i >= 0) j.step = i + 1;
          continue;
        }
        const p = /\[download\]\s+([\d.]+)%(?:.*?at\s+(\S+))?(?:.*?ETA\s+(\S+))?/.exec(l);
        if (p) {
          j.pct = +p[1];
          j.speed = p[2] || '';
          j.eta = p[3] || '';
        }
        else if (/^\[(Merger|ExtractAudio|FixupM3u8|VideoConvertor|EmbedSubtitle|Metadata)/.test(l)) {
          j.state = 'running';
          j.pct = 100;
          j.speed = 'assemblage…';
        }
        // chemin rebâti depuis le nom choisi par Kaon : la sortie de yt-dlp abîme les caractères comme « ’ »
        if (l.startsWith('KAONFILE:')) {
          const f = l.slice(9).trim();
          j.file = PathUtils.join(j.dir, j.base + (/\.[a-z0-9]+$/i.exec(f)?.[0] || '.mp4'));
        }
        const dest = /^\[download\] Destination: (.+)$/.exec(l) || /^\[Merger\] Merging formats into "(.+)"$/.exec(l);
        if (dest) {
          const f = dest[1].trim(), dir = PathUtils.parent(f);
          if ((dir === j.dir || dir === j.tmp) && PathUtils.filename(f).startsWith(j.base + '.')) (j.parts ??= []).push(f);
        } // jamais un autre fichier
        if (/ERROR/.test(l)) last = l.replace(/^.*ERROR:\s*/, '');
      }
    }
    const { exitCode } = await proc.wait();
    if (j.state === 'cancelled') return;
    if (exitCode !== 0 && net.offline && /ffmpeg exited/i.test(last)) throw new Error(BLOCKED_BY_PROXY);
    if (exitCode !== 0) throw new Error(friendlyError(last) || `yt-dlp s'est arrêté (code ${exitCode}).`);
    j.state = 'done';
    j.pct = 100;
    j.speed = '';
    j.eta = '';
    addToDownloadsList(j);
    if (j.tmp) IOUtils.remove(j.tmp, { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] nettoyage', e));
  } catch (e) {
    if (j.state !== 'cancelled') {
      // nettoyage avant d'afficher l'erreur (« Réessayer » ne peut pas partir au milieu), puis plus rien à effacer dans
      // Téléchargements : « Effacer les terminés » ne doit jamais toucher la vidéo d'un autre travail qui aurait repris ce nom.
      // Le dossier temporaire reste : « Réessayer » reprend où yt-dlp s'est arrêté. Jamais en privé, ni pour ffmpeg (sans reprise)
      await removeParts(j, !j.priv && !j.tor && !j.audio);
      j.dir = '';
    }
    if (j.state !== 'cancelled') {
      j.state = 'error';
      j.error = String(e.message || e).slice(0, 300);
    }
  } finally {
    j.proc = null;
    // nom rendu (repris par « Réessayer » s'il est encore libre)
    if ((j.state === 'cancelled' || j.state === 'error') && j.base) reservedBases.delete(j.base.toLowerCase());
    if (j.state === 'cancelled') removeParts(j); // annulé : aucun fichier partiel laissé dans Téléchargements
    if (cookies) IOUtils.remove(cookies, { ignoreAbsent: true });
    mediaPump();
  }
}
// Kaon fermé pendant un téléchargement : on demande d'abord, comme Firefox pour les siens (observateur « quit-application-requested »)
function mediaQuitCheck(subject) {
  const cancel = subject.QueryInterface(Ci.nsISupportsPRBool);
  const n = media.jobs.filter((j) => ['queued', 'preparing', 'running'].includes(j.state)).length + capture.ids.size;
  if (cancel.data || !n) return; // déjà refusé ailleurs, ou rien en cours
  const ok = Services.prompt.confirm(Services.wm.getMostRecentWindow('navigator:browser'), 'Téléchargements en cours',
    n > 1 ? `${n} téléchargements ou captures de vidéos sont en cours. Si vous quittez Kaon maintenant, ils seront perdus. Quitter quand même ?`
      : 'Un téléchargement ou une capture de vidéo est en cours. Si vous quittez Kaon maintenant, la vidéo sera perdue. Quitter quand même ?');
  if (!ok) cancel.data = true;
}
// Erreurs de yt-dlp traduites en phrase claire ; le message d'origine reste si rien ne correspond
const DL_ERRORS = [
  [/Error 407|407 Proxy|Proxy Authentication/i, 'Le proxy demande un identifiant : enregistrez-le dans Kaon (gestionnaire de mots de passe) puis réessayez.'],
  [/proxy (type|URL)|ProxyError|connect to proxy/i, 'Le proxy ne répond pas ou son réglage est faux. Vérifiez-le dans les paramètres réseau de Kaon.'],
  [/Unsupported URL/i, 'Site ou page non pris en charge.'],
  [/Sign in|login required|confirm (you|your age)|age.restricted|private video|cookies/i, 'Cette vidéo demande d\'être connecté au site (ou est privée). Connectez-vous dans Kaon puis réessayez.'],
  [/HTTP Error 429|Too Many Requests|rate.limit/i, 'Le site limite les téléchargements pour le moment. Réessayez dans quelques minutes.'],
  [/HTTP Error 403|Forbidden/i, 'Le site a refusé l\'accès à la vidéo. Rechargez la page puis réessayez.'],
  [/HTTP Error 404|not found|has been removed|unavailable/i, "La vidéo n'existe plus ou n'est pas disponible."],
  [/not available in your country|geo.?restrict/i, "La vidéo n'est pas disponible dans votre pays."],
  [/DRM/i, 'Cette vidéo est protégée contre la copie (DRM) et ne peut pas être téléchargée.'],
  [/Requested format is not available/i, "La qualité demandée n'existe pas pour cette vidéo. Essayez « Meilleure qualité »."],
  [/timed out|Connection reset|Unable to download webpage|getaddrinfo|network/i, 'Connexion interrompue. Vérifiez votre connexion puis réessayez.'],
  [/No space left|Errno 28/i, "Il n'y a plus assez d'espace disque."],
];
function friendlyError(msg) {
  return msg && (DL_ERRORS.find(([re]) => re.test(msg))?.[1] || msg);
}

// Priorité basse (Windows « inactive ») pour yt-dlp et ffmpeg : le PC sert d'abord vos autres programmes.
// Héritée par les programmes qu'ils lancent (l'assemblage par ffmpeg compris).
const lowPriority = (proc) => withKaon(proc, true);
// … et dans tous les cas arrêtés avec Kaon (analyses et aperçus compris)
let setPrio = null;
function withKaon(proc, low = false) {
  try {
    if (!setPrio) {
      const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
      const k32 = ctypes.open('kernel32.dll');
      const open = k32.declare('OpenProcess', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.uint32_t, ctypes.int32_t, ctypes.uint32_t);
      const prio = k32.declare('SetPriorityClass', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t);
      const close = k32.declare('CloseHandle', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t);
      // Kaon planté : sans ceci yt-dlp et ffmpeg continueraient seuls (la tâche Windows de Subprocess ne les arrête pas).
      // Une tâche « tuer à la fermeture » par programme (Windows refuse d'en réunir plusieurs, chacun a déjà celle de Subprocess),
      // dont Kaon garde la poignée jusqu'à sa mort ; les programmes lancés par yt-dlp en héritent.
      const newJob = k32.declare('CreateJobObjectW', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.voidptr_t);
      const info = new (ctypes.uint32_t.array(ctypes.voidptr_t.size === 8 ? 36 : 28))(); // JOBOBJECT_EXTENDED_LIMIT_INFORMATION
      info[4] = 0x2000; // LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE (après deux LARGE_INTEGER)
      const setJob = k32.declare('SetInformationJobObject', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t);
      const assign = k32.declare('AssignProcessToJobObject', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.voidptr_t);
      setPrio = (pid, idle) => {
        const h = open(0x0200 | 0x1000 | 0x0100 | 0x0001, 0, pid); // + PROCESS_SET_QUOTA, PROCESS_TERMINATE pour la tâche
        if (!h.isNull()) {
          if (idle) prio(h, 0x40 /* IDLE_PRIORITY_CLASS */);
          const job = newJob(null, null);
          if (!job.isNull()) {
            setJob(job, 9, info.address(), info.constructor.size);
            assign(job, h);
          }
          close(h);
        }
      };
    }
    setPrio(proc.pid, low);
  } catch (e) {
    Cu.reportError(e);
  }
}
// yt-dlp.exe lance un second processus qui continuerait seul : on arrête tout l'arbre (taskkill /T)
async function killTree(proc) {
  if (!proc) return;
  try {
    const tk = PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'taskkill.exe');
    const p = await Subprocess.call({ command: tk, arguments: ['/PID', String(proc.pid), '/T', '/F'], stderr: 'stdout' });
    for (let c; (c = await p.stdout.readString().catch(() => ''));) {}
    await p.wait();
  } catch {
    try {
      proc.kill();
    } catch {
      // processus déjà terminé
    }
  }
}
// Fichiers partiels d'un téléchargement annulé (yt-dlp : .part, .ytdl, pistes .fNNN avant assemblage) ou d'une capture
async function removeParts(j, keepTmp = false) {
  for (const t of j.tracks || []) t.queue.then(() => IOUtils.remove(t.file, { ignoreAbsent: true })).catch((e) => console.warn('[kaon] nettoyage', e));
  j.tracks = null;
  // le fichier reste verrouillé un court instant après l'arrêt du processus : quelques essais espacés
  // yt-dlp ne cite pas ses fichiers temporaires (mode --print) : tout ce qui porte le nom unique du téléchargement
  if (j.tmp && !keepTmp) {
    await IOUtils.remove(j.tmp, { recursive: true, ignoreAbsent: true }).catch((e) => console.warn('[kaon] nettoyage', e));
  } // dossier temporaire du téléchargement
  if (j.dir && j.base) {
    for (const f of await IOUtils.getChildren(j.dir).catch(() => [])) {
      const name = PathUtils.filename(f);
      // seulement les fichiers que yt-dlp crée (pistes .fNNN, .part, .ytdl, sous-titres…) : jamais un autre fichier de l'utilisateur au même nom
      if (name.startsWith(j.base + '.') && /^(f[\w-]+\.)?(mp4|m4a|mp3|webm|mkv|ts|aac|opus|vtt|srt|ass|temp\.\w+)(\.(part|ytdl))*$|^\w+\.(part|ytdl)$/i.test(name.slice(j.base.length + 1))) (j.parts ??= []).push(f);
    }
  }
  for (const p of j.parts || []) {
    if (keepTmp && PathUtils.parent(p) === j.tmp) continue;
    for (const f of [p, p + '.part', p + '.ytdl']) {
      for (let i = 0; i < 10 && (await IOUtils.exists(f)); i++) {
        await IOUtils.remove(f).catch(() => new Promise((r) => setTimeout(r, 500)));
      }
    }
  }
  j.parts = [];
}
