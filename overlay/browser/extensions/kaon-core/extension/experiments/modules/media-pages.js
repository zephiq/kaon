/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, analyse d'une page vidéo : titre, flux, hauteurs, miniatures, liste des téléchargements.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Nom et image de la vidéo d'après la page ----------
// « Voir Spider-Man : Brand New Day (2026) en streaming VF — Cinova » → « Spider-Man : Brand New Day (2026) »
// Plusieurs titres possibles (partage, grand titre, onglet, lecteurs intégrés) : on garde le plus « titre de film »,
// sans le nom du site ni ses slogans (« films & séries », « streaming », « accueil »…)
const GENERIC = /\b(films?|s[ée]ries?|streaming|accueil|home|regarder|gratuit|vf|vostfr|en ligne|cat[ée]gories?|derniers?|nouveaut[ée]s?)\b/gi;
function titleScore(t, site) {
  if (!t || t.length < 2) return -1;
  let s = Math.min(t.length, 60);
  s -= (t.match(GENERIC) || []).length * 25;
  if (site && t.toLowerCase().includes(site)) s -= 40;
  if (/\(\d{4}\)|\b(19|20)\d{2}\b/.test(t)) s += 10; // une année : souvent un titre de film
  if (/^[\d\s/&|.-]+$/.test(t)) s -= 50;
  return s;
}
function cleanTitle(pi, host) {
  const site = (pi.site || host.replace(/^www\./, '').split('.')[0] || '').toLowerCase();
  const cands = [];
  for (const raw of [pi.og, pi.h1, pi.title, ...(pi.frameTitles || [])]) {
    if (!raw) continue;
    let parts = raw.split(/\s+[|–—·•/]\s+|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) parts = parts.filter((p) => !site || !p.toLowerCase().includes(site));
    let t = parts.sort((a, b) => b.length - a.length)[0] || '';
    t = t.replace(/^(voir|regarder|watch|streaming)\s+(le\s+film\s+|la\s+série\s+|film\s+)?/i, '')
      .replace(/\s+(en\s+)?(streaming|stream)\b.*$/i, '')
      .replace(/(\s+|^)(vf|vostfr|vo|hd|full\s*hd|1080p|720p|gratuit|complet|en\s+ligne)\b/gi, ' ')
      .replace(/\s{2,}/g, ' ').trim();
    if (t.length >= 2) cands.push(t);
  }
  // titre dans l'adresse : /film/spider-man-brand-new-day/vf → « Spider Man Brand New Day »
  try {
    const seg = new URL(pi.url).pathname.split('/').filter((x) => /^[a-z0-9]+(-[a-z0-9]+){1,}$/i.test(x) && !/^\d+$/.test(x.replace(/-/g, ''))).sort((a, b) => b.length - a.length)[0];
    if (seg) cands.push(seg.replace(/-(\d{4})$/, ' ($1)').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
  } catch {
    // adresse illisible : pas de titre tiré de l'adresse
  }
  const best = cands.sort((a, b) => titleScore(b, site) - titleScore(a, site))[0] || '';
  return titleScore(best, site) > 0 ? best : ''; // un slogan du site ne fait pas un nom
}
const pageInfos = new WeakMap(); // navigateur → { url, info }
async function pageInfo(browser) {
  const url = browser.currentURI.spec, cached = pageInfos.get(browser);
  if (cached?.url === url && cached.info) return cached.info;
  let pi = null;
  try {
    pi = await Promise.race([
      browser.browsingContext.currentWindowGlobal.getActor('KaonCapture').sendQuery('info'),
      new Promise((r) => setTimeout(() => r(null), 1500))
    ]);
    // titres des lecteurs intégrés (souvent le vrai titre de la vidéo)
    if (pi) pi.frameTitles = [];
    for (const bc of browser.browsingContext.getAllBrowsingContextsInSubtree().slice(1, 6)) {
      const f = await Promise.race([
        bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'),
        new Promise((r) => setTimeout(() => r(null), 800))
      ]).catch(() => null);
      if (f?.videos?.length && pi) pi.frameTitles.push(f.og, f.title);
    }
  } catch {
    // page fermée ou en cours de chargement : pas d'informations
  }
  if (pi) pi.url = url;
  const info = { name: pi ? cleanTitle(pi, browser.currentURI.host || '') : '', image: pi?.img || '' };
  if (pi) pageInfos.set(browser, { url, info });
  return info;
}
// identité du navigateur, rejouée vers les sites de vidéos (certains refusent les requêtes qui ne viennent pas d'un navigateur)
const BROWSER_UA = () => Cc['@mozilla.org/network/protocol;1?name=http'].getService(Ci.nsIHttpProtocolHandler).userAgent;
// Vidéos réellement présentes dans la page et ses cadres intégrés (le lecteur des sites de streaming est souvent dans un cadre)
async function pageVideos(browser) {
  const out = [];
  await Promise.all((browser.browsingContext?.getAllBrowsingContextsInSubtree() || []).map(async (bc) => {
    try {
      const pi = await Promise.race([
        bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'),
        new Promise((r) => setTimeout(() => r(null), 1000))
      ]);
      for (const v of pi?.videos || []) out.push({ ...v, frame: pi.frame, top: bc === browser.browsingContext });
      if (bc === browser.browsingContext && pi?.playing) out.playing = pi.playing;
    } catch {
      // page fermée ou en cours de chargement : pas d'informations
    }
  }));
  // la vidéo principale d'abord : celle qui joue, puis la plus grande
  return out.sort((a, b) => (b.playing - a.playing) || b.area - a.area);
}
// Qualités réelles d'une liste HLS principale (lignes EXT-X-STREAM-INF), lues une fois avec les en-têtes du lecteur
// … et les langues audio et sous-titres annoncés (HLS : EXT-X-MEDIA ; DASH : AdaptationSet)
const LANG = (code, name) => {
  try {
    return name || new Intl.DisplayNames(['fr'], { type: 'language' }).of(code);
  } catch {
    return name || code;
  }
};
async function hlsHeights(s, win) {
  if ((s.type !== 'HLS' && s.type !== 'DASH') || s.heights || win.__kaonTor) return; // fenêtre Tor : aucune requête hors de Tor
  s.heights = [];
  s.audios = [];
  s.subs = [];
  try {
    const headers = { 'User-Agent': BROWSER_UA(), ...Object.fromEntries(Object.entries(s.headers || {}).filter(([, v]) => v)) };
    const text = await (await fetch(s.url, { credentials: 'omit', headers, cache: 'no-store' })).text();
    if (s.type === 'HLS') {
      s.heights = [...new Set([...text.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map((m) => +m[1]))].sort((a, b) => b - a);
      for (const m of text.matchAll(/#EXT-X-MEDIA:([^\n]+)/g)) {
        const at = (k) => (new RegExp(`${k}="([^"]*)"`).exec(m[1]) || /x/.exec(''))?.[1] || '';
        const t = /TYPE=(AUDIO|SUBTITLES)/.exec(m[1])?.[1], lang = at('LANGUAGE'), name = at('NAME');
        const entry = { lang, name: LANG(lang, name) };
        if (t === 'AUDIO' && !s.audios.some((a) => a.lang === lang && a.name === entry.name)) s.audios.push(entry);
        if (t === 'SUBTITLES' && !s.subs.some((a) => a.lang === lang && a.name === entry.name)) s.subs.push(entry);
      }
    } else {
      s.heights = [...new Set([...text.matchAll(/<Representation[^>]*\bheight="(\d+)"/gi)].map((m) => +m[1]))].sort((a, b) => b - a);
      for (const m of text.matchAll(/<AdaptationSet([^>]*)>/gi)) {
        const lang = /\blang="([^"]+)"/.exec(m[1])?.[1] || '', kind = /contentType="(\w+)"|mimeType="(\w+)\//.exec(m[1]);
        const t = (kind?.[1] || kind?.[2] || '').toLowerCase();
        if (lang && t === 'audio' && !s.audios.some((a) => a.lang === lang)) s.audios.push({ lang, name: LANG(lang) });
        if (lang && (t === 'text' || t === 'application') && !s.subs.some((a) => a.lang === lang)) s.subs.push({ lang, name: LANG(lang) });
      }
    }
  } catch {
    // liste de lecture injoignable : hauteurs inconnues
  }
}
const thumbs = new Map();
// caches bornés (les plus anciens sortent) ; ceux de la navigation privée effacés avec elle (onStartup)
const CACHE_MAX = 60;
const remember = (map, k, p) => {
  map.set(k, p);
  if (map.size > CACHE_MAX) map.delete(map.keys().next().value);
};
// Analyse de la vidéo de la page par yt-dlp (comme l'ancien Kaon) : titre, auteur, site, durée, miniature officielle,
// qualités réellement disponibles, sous-titres. Gardée en mémoire par adresse.
const analyses = new Map();
// Analyse de la vidéo de la page : la page elle-même, puis (si elle n'est pas reconnue) le lecteur intégré qui contient la vidéo
// Adresse de la vidéo en cours de lecture (fil TikTok, Shorts…), sinon celle de la page
async function playingTarget(browser) {
  try {
    const pi = await Promise.race([
      browser.browsingContext?.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'),
      new Promise((r) => setTimeout(() => r(null), 1000))
    ]);
    if (/^https:\/\//.test(pi?.playing || '')) return pi.playing;
  } catch {
    // page fermée ou en cours de chargement : pas d'informations
  }
  return browser.currentURI.spec;
}
function analyzePage(win, url, browser) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  // Tor séparé : une analyse faite hors Tor (miniature) n'est jamais resservie à une fenêtre Tor
  const key = (PrivateBrowsingUtils.isWindowPrivate(win) ? 'p|' : 'n|') + (win.__kaonTor ? 't|' : '') + 'page|' + url;
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    const first = await analyzeUrl(win, url);
    if (!first.error && first.heights?.length && !first.generic) return { ...first, target: url };
    // lecteurs intégrés contenant une vidéo (hors page elle-même), le principal d'abord
    const frames = [...new Set((browser ? await pageVideos(browser) : []).filter((v) => !v.top && /^https?:/.test(v.frame)).map((v) => v.frame))];
    for (const f of frames.slice(0, 3)) {
      const a = await analyzeUrl(win, f, url);
      if (!a.error && a.heights?.length) return { ...a, target: f, via: new URL(f).hostname.replace(/^www\./, '') };
    }
    return first.error ? first : { ...first, target: url };
  })();
  remember(analyses, key, p);
  p.then((r) => {
    if (r.error) analyses.delete(key);
  });
  return p;
}
function analyzeUrl(win, url, referer) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  const key = (PrivateBrowsingUtils.isWindowPrivate(win) ? 'p|' : 'n|') + (win.__kaonTor ? 't|' : '') + url; // analyses privées et Tor séparées
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    await mediaReady(win);
    // jamais d'analyse hors de Tor (erreur : pas gardée en cache)
    if (win.__kaonTor && tor.state !== 'ready') throw new Error('Tor n\'est pas connecté.');
    const cookies = cookiesAllowed(url, referer) ? await cookieFile(url, PrivateBrowsingUtils.isWindowPrivate(win)) : null;
    try {
      // lecteur intégré : il vérifie la page d'origine
      const args = [
        ...YTDLP_SAFE,
        ...(PrivateBrowsingUtils.isWindowPrivate(win) ? ['--no-cache-dir'] : []),
        '-J',
        '--no-playlist',
        '--no-warnings',
        '--socket-timeout',
        '20',
        ...(cookies ? ['--cookies', cookies] : []),
        ...(referer ? ['--referer', referer] : []),
        '--',
        url
      ];
      if (win.__kaonTor) args.unshift('--proxy', `socks5h://127.0.0.1:${tor.socks}`);
      const proc = await Subprocess.call({
        command: YTDLP(),
        arguments: args,
        workdir: mediaDir(),
        stderr: 'stdout',
        environment: { PYTHONUTF8: '1' },
        environmentAppend: true
      });
      // site muet : jamais d'analyse (gardée en cache) bloquée sans fin
      const kill = setTimeout(() => killTree(proc).catch(() => { /* processus déjà arrêté */ }), 90000);
      let out = '';
      for (let c; (c = await proc.stdout.readString().catch(() => ''));) out += c;
      await proc.wait();
      clearTimeout(kill);
      const line = out.split(/\r?\n/).find((l) => l.startsWith('{')); // la ligne JSON (les avertissements éventuels sont à part)
      if (!line) throw new Error(out.trim().split(/\r?\n/).pop() || 'Aucune réponse.');
      const j = JSON.parse(line);
      const heights = [...new Set((j.formats || []).filter((f) => f.vcodec !== 'none' && f.height).map((f) => f.height))].sort((a, b) => b - a);
      return { title: j.title || '', uploader: j.uploader || j.channel || '', site: j.extractor_key || '', generic: j.extractor_key === 'Generic',
        duration: j.duration || 0, thumb: win.__kaonTor ? '' : j.thumbnail || '', heights, subs: !!Object.keys(j.subtitles || {}).length };
    } finally {
      if (cookies) IOUtils.remove(cookies, { ignoreAbsent: true });
    }
  })().catch((e) => {
    Cu.reportError('Kaon analyse : ' + e);
    analyses.delete(key);
    return { error: /Tor/.test(e.message) ? e.message : 'Site non reconnu.' };
  });
  remember(analyses, key, p);
  return p;
}
// Durée, hauteur et pistes d'un flux repéré, lues par ffmpeg (l'image affichée est la miniature officielle de la page) (une seule fois par flux)
// cookies du site (TikTok refuse ses vidéos sans eux) pour l'option -cookies de ffmpeg : envoyés seulement au domaine
// auquel ils appartiennent. Jamais dans -headers, que ffmpeg recopie vers tout serveur après une redirection.
function ffCookies(url, priv) {
  try {
    const u = Services.io.newURI(url);
    let base = u.host;
    try {
      base = Services.eTLD.getBaseDomain(u);
    } catch {
      // adresse IP ou nom sans domaine : on garde l'hôte
    }
    return Services.cookies.getCookiesFromHost(base, priv ? { privateBrowsingId: 1 } : {})
      .filter((c) => !/[\r\n;]/.test(c.name + c.value))
      .map((c) => `${c.name}=${c.value}; path=${c.path || '/'}; domain=${c.host}`).join('\n');
  } catch {
    return '';
  }
}
let thumbSlots = 2;
const thumbWait = [];

async function streamThumb(s, priv) {
  const tkey = (priv ? 'p|' : 'n|') + s.url;
  if (thumbs.has(tkey)) return thumbs.get(tkey);
  const p = (async () => {
    await mediaReady(false);
    if (thumbSlots > 0) thumbSlots--;
    else await new Promise((r) => thumbWait.push(r)); // jamais plus de 2 ffmpeg en même temps
    try {
    const ck = ffCookies(s.url, priv);
    const hdr = Object.entries(s.headers || {}).filter(([k, v]) => v && !/^(cookie|authorization)$/i.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    // une image du flux (aperçu) + ses informations (durée, résolution, image/son)
    const jpg = PathUtils.join(PathUtils.tempDir, `kaon-capture-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
    const live = s.type === 'HLS' || s.type === 'DASH';
    const args = ['-hide_banner', '-y', '-ss', live ? '3' : '1', '-user_agent', BROWSER_UA(), '-protocol_whitelist', 'http,https,tls,tcp,crypto', ...(hdr ? ['-headers', hdr] : []), ...(ck ? ['-cookies', ck] : []), '-i', s.url,
      '-frames:v', '1', '-vf', 'scale=192:-2', '-f', 'image2', '-c:v', 'mjpeg', jpg];
    const proc = await Subprocess.call({
      command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'),
      arguments: args,
      workdir: mediaDir(),
      stderr: 'stdout'
    });
    const kill = setTimeout(() => killTree(proc).catch(() => { /* processus déjà arrêté */ }), 20000); // flux muet ou bloqué : jamais d'attente sans fin
    let log = '';
    for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
    await proc.wait();
    clearTimeout(kill);
    let img = '';
    try {
      const b = await IOUtils.read(jpg);
      if (b.length > 500) {
        let t = '';
        for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
        img = 'data:image/jpeg;base64,' + btoa(t);
      }
    } catch {
      // miniature absente ou illisible : pas d'image
    }
    IOUtils.remove(jpg, { ignoreAbsent: true }).catch((e) => console.warn('[kaon] nettoyage de la miniature', e));
    const d = /Duration: (\d+):(\d+):(\d+)/.exec(log), hv = /Stream .*Video:.*?, (\d{2,5})x(\d{2,5})/.exec(log);
    return {
      img,
      duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
      height: hv ? +hv[2] : 0,
      hasVideo: /Stream .*Video:/.test(log),
      hasAudio: /Stream .*Audio:/.test(log)
    };
    } finally {
      const next = thumbWait.shift();
      if (next) next();
      else thumbSlots++;
    }
  })().catch(() => ({ img: '', duration: 0 }));
  remember(thumbs, tkey, p);
  return p;
}// Téléchargement de vidéo terminé : ajouté à la liste des téléchargements du navigateur (bouton Téléchargements, Bibliothèque)
async function addToDownloadsList(j) {
  try {
    if (!j.file || !(await IOUtils.exists(j.file))) return;
    const { size } = await IOUtils.stat(j.file);
    const dl = await Downloads.createDownload({
      source: { url: /^https?:/.test(j.url || '') ? j.url : 'about:blank', isPrivate: !!j.priv },
      target: { path: j.file }, succeeded: true, hasProgress: true, totalBytes: size, currentBytes: size, startTime: new Date(),
      contentType: j.kind === 'MP3' ? 'audio/mpeg' : 'video/mp4',
    });
    await (await Downloads.getList(j.priv ? Downloads.PRIVATE : Downloads.PUBLIC)).add(dl);
  } catch (e) {
    Cu.reportError(e);
  }
}
const mediaPublic = (j) => ({
  id: j.id,
  kind: j.kind || 'MP4',
  thumb: j.thumb || '',
  step: j.step || 0,
  total: j.total || 0,
  title: j.title,
  preset: j.preset,
  state: j.state,
  pct: j.pct,
  speed: j.speed,
  eta: j.eta,
  file: j.file,
  error: j.error,
  tor: j.tor
});
