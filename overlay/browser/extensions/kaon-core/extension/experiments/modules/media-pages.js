/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, analyse d'une page vidéo : titre, flux, hauteurs, miniatures, liste des téléchargements.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Nom et image de la vidéo d'après la page ----------
// « Voir Spider-Man : Brand New Day (2026) en streaming VF — Cinova » → « Spider-Man : Brand New Day (2026) »
// Plusieurs titres possibles (partage, grand titre, onglet, lecteurs intégrés) : on garde le plus « titre de film »,
// sans le nom du site ni ses slogans (« films & séries », « streaming », « accueil »…)
const GENERIC = /\b(films?|s[ée]ries?|streaming|accueil|home|regarder|gratuit|vf|vostfr|en ligne|cat[ée]gories?|derniers?|nouveaut[ée]s?)\b/gi;
// numéro de saison ou d'épisode : « S01E05 », « 1x05 », « Saison 2 », « Épisode 5 », « Ep. 12 »
const EPISODE = /(?<![\p{L}\d])(?:s\d{1,3}\s*e\d{1,4}|\d{1,2}x\d{2,3}|(?:saison|season)\s*\d{1,3}|(?:[ée]pisode|ep)\.?\s*(?:n°\s*)?\d{1,4})(?!\d)/giu;
// noms techniques, qui ne disent rien de la vidéo
const NO_NAME = /^((jw|video|html5|web|embed(ded)?|media)?[\s_-]*(player|lecteur|embed|iframe)([\s_-]*(vid[ée]o|\d+))?|index|master|playlist|vid[ée]o|untitled|sans titre|document|loading|chargement|advertisement|publicit[ée]|\d{3,4}p|[\d\s._-]+)$/i;
const SEPARATOR = /\s+[|–—·•/]\s+|\s+-\s+/;
function titleScore(t, site) {
  if (!t || t.length < 2 || NO_NAME.test(t)) return -1;
  const bare = t.replace(EPISODE, '').replace(/[\s:,.-]+/g, '');
  let s = Math.min(t.length, 60);
  s -= (t.match(GENERIC) || []).length * 25;
  if (site && t.toLowerCase().includes(site) && !t.match(EPISODE)) s -= 40; // avec un numéro d'épisode : série du même nom que le site
  if (/\(\d{4}\)|\b(19|20)\d{2}\b/.test(t)) s += 10; // une année : souvent un titre de film
  if (bare !== t.replace(/[\s:,.-]+/g, '')) s += bare ? 15 : -50; // « Naruto - Épisode 5 » plutôt que « Naruto » ; « Épisode 5 » seul ne dit rien
  if (/^[\d\s/&|.-]+$/.test(t)) s -= 50;
  return s;
}
// un titre brut → le nom de la vidéo, avec son numéro d'épisode s'il est écrit quelque part dans le titre
function cleanOne(raw, site) {
  raw = String(raw).slice(0, 300).normalize('NFC') // titre venu de la page : un texte énorme figerait Kaon
    .replace(/\s+/g, ' ').trim().replace(/\.(mp4|mkv|webm|avi|mov|m3u8|mpd|html?|php)$/i, '');
  let parts = raw.split(SEPARATOR).map((x) => x.trim()).filter(Boolean);
  const only = (f) => { const l = parts.filter(f); if (l.length) parts = l; };
  only((p) => p.replace(EPISODE, '').replace(/[\s:,.-]+/g, '')); // pas le numéro seul : il est remis à la fin
  only((p) => !site || !p.toLowerCase().includes(site));
  const marks = raw.match(EPISODE) || [];
  let t = [...parts].sort((a, b) => b.length - a.length)[0] || '';
  if (marks.length) { // « Série - S01E05 - Titre de l'épisode » : la série vient en premier, même si le titre de l'épisode est plus long
    only((p) => p.replace(GENERIC, '').replace(/[^\p{L}\d]+/gu, '')); // slogan du site ; « Série X » ou « Regarder Naruto » restent
    t = parts[0] || '';
  }
  t = t.replace(/^(voir|regarder|watch|streaming)\s+(le\s+film\s+|la\s+série\s+|film\s+)?/i, '')
    .replace(/\s+(en\s+)?(streaming|stream)\b.*$/i, '')
    .replace(/(\s+|^)(vf|vostfr|vo|hd|full\s*hd|2160p|1080p|720p|480p|360p|gratuit|complet|en\s+ligne)(?=\s|$)/gi, ' ')
    .replace(/\s{2,}/g, ' ').trim();
  if (t) for (const m of marks) if (!t.toLowerCase().includes(m.toLowerCase())) t += ' - ' + m;
  return t;
}
function cleanTitle(pi, host) {
  const site = (pi.site || host.replace(/^www\./, '').split('.')[0] || '').toLowerCase();
  // meilleur nom d'une liste, ou rien : un slogan du site ne fait pas un nom
  const best = (list) => {
    const t = list.filter(Boolean).map((x) => cleanOne(x, site)).sort((a, b) => titleScore(b, site) - titleScore(a, site))[0] || '';
    return titleScore(t, site) > 0 ? t : '';
  };
  // titre dans l'adresse : /film/spider-man-brand-new-day/vf → « Spider Man Brand New Day »
  let slug = '';
  try {
    const seg = new URL(pi.url).pathname.split('/').map((x) => x.replace(/\.(html?|php)$/i, '')).filter((x) => /^[a-z0-9]+(-[a-z0-9]+){1,}$/i.test(x) && !/^\d+$/.test(x.replace(/-/g, ''))).sort((a, b) => b.length - a.length)[0];
    if (seg) slug = seg.replace(/-(\d{4})$/, ' ($1)').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  } catch {
    // adresse illisible : pas de titre tiré de l'adresse
  }
  // la page d'abord ; les lecteurs intégrés (parfois une publicité) seulement si elle ne dit rien d'utile
  return best([pi.og, pi.h1, pi.title]) || best([slug]) || best(pi.frameTitles || []);
}
// Listes HLS/DASH : une même vidéo arrive en plusieurs listes (une par qualité, dans le même dossier) : une seule gardée.
// Les paramètres de jeton ou de qualité ne font pas une autre vidéo ; les autres (id=5, id=6) oui.
const SAME_VIDEO = /^(.*token.*|.*sign(ature)?|sig|exp(ires?|iry)?|e|st|hash|hmac|hdn(ts|ea|tl)|md5|auth|key|policy|key-pair-id|x-amz-.*|session.*|sid|ts?|time(stamp)?|_|nonce|ip|q|quality|res(olution)?|height|bitrate|bandwidth|lang)$/i;
function pickLists(streams) {
  const groups = new Map(), list = [], hidden = [], path = (s) => s.url.split(/[?#]/)[0];
  for (const s of streams) {
    if (s.type !== 'HLS' && s.type !== 'DASH') { list.push(s); continue; }
    const id = (s.url.split('#')[0].split('?')[1] || '').split('&').filter((p) => p && !SAME_VIDEO.test(p.split('=')[0])).sort().join('&');
    const key = path(s).replace(/[^/]*$/, '') + '?' + id;
    if (!groups.has(key)) { groups.set(key, []); list.push(key); }
    groups.get(key).push(s);
  }
  // la liste principale (qualités connues, sinon la première demandée), dans sa version la plus récente : son jeton est encore valable
  const pick = (g) => {
    const main = path(g.find((s) => s.heights?.length) || g[0]);
    const s = g.filter((x) => path(x) === main).reduce((a, b) => ((b.at || 0) >= (a.at || 0) ? b : a));
    hidden.push(...g.filter((x) => x !== s));
    return s;
  };
  return { list: list.map((x) => (typeof x === 'string' ? pick(groups.get(x)) : x)), hidden };
}
// Nom de fichier vidéo écrit quelque part dans un texte (« Loki.S02E06.FiNAL.VOSTFR.1080p.WEB-DL ») : gardé tel quel, ou ''
const RELEASE_TAG = /(^|[._-])(\d{3,4}p|web(-?(dl|rip))?|blu-?ray|b[dr]rip|dvdrip|hdtv|[hx]\.?26[45]|hevc|vostfr|vf\d?|multi|(true)?french)(?=[._-]|$)/i;
function releaseName(text) {
  text = String(text || '').slice(0, 2000);
  // écrit avec des espaces : « Watch Loki S02E06 FiNAL VOSTFR 1080p WEB-DL » ; la suite « - Site » ou « | Site » est retirée
  const spaced = /\S\s+\S/.test(text) && text.length < 220 && !/:\/\//.test(text)
    ? text.replace(/\s+/g, ' ').trim().replace(/^(watch|voir|regarder|download|t[ée]l[ée]charger)\s+(video\s+)?/i, '').split(/\s[|»•–—]\s|\s-\s(?=[^\d]*$)/)[0].replace(/\.(mp4|mkv|webm|avi|mov)$|\s(mp4|mkv|avi)$/i, '').trim() : '';
  for (const raw of text.split(/[\s|"<>/\\?&=]+/)) {
    const t = raw.replace(/\.(mp4|mkv|webm|avi|mov|m3u8|mpd|html?|php|urlset)$/i, '');
    if (t.length < 8 || t.length > 200 || !/^[\p{L}\d[(]/u.test(t) || (t.match(/[._-]/g) || []).length < 2 || !/\p{L}{2}/u.test(t)) continue;
    if (/[._-]s\d{1,3}[._-]?e\d{1,4}(?!\d)/i.test(t) || (/[._(-](19|20)\d\d(?!\d)/.test(t) && RELEASE_TAG.test(t))) return t;
  }
  const words = spaced.replace(/ /g, '.');
  return / s\d{1,3} ?e\d{1,4}(?!\d)/i.test(spaced) && RELEASE_TAG.test(words) ? spaced : '';
}
const hasEpisode = (t) => /(^|[^\p{L}])([ée]pisode|ep)\.?\s*(n°\s*)?\d|e\d{1,4}(?!\d)|\d{1,2}x\d{2}/iu.test(t || '');
// Vrai nom de la vidéo d'après le lecteur qui la joue (pi : réponse de ce cadre) ; '' s'il ne dit rien de sûr.
// top : la vidéo est dans la page elle-même, dont le titre est déjà traité par cleanTitle
function playerName(pi, top) {
  const files = [...new Set((pi.texts || []).map(releaseName).filter(Boolean))];
  const exact = releaseName(pi.player) || (top ? '' : releaseName(pi.og) || releaseName(pi.title)) || (files.length === 1 ? files[0] : ''); // plusieurs fichiers cités : impossible de savoir lequel
  if (exact) return exact;
  const site = baseName(pi.frame).toLowerCase(), shown = pi.player ? cleanOne(pi.player, site) : '';
  if (shown && titleScore(shown, site) > 0) return shown;
  return top ? '' : [pi.og, pi.title].filter(hasEpisode).map((t) => cleanOne(t, site)).find((t) => titleScore(t, site) > 0) || ''; // titre du cadre : souvent une publicité s'il ne cite pas d'épisode
}
// « https://www.vidoza.net/embed-x.html » → « Vidoza »
function baseName(url) {
  let h = '';
  try {
    h = Services.io.newURI(url).host.replace(/^www\./, '');
    h = Services.eTLD.getBaseDomainFromHost(h).split('.')[0];
  } catch {
    // adresse IP, localhost ou page interne : hôte tel quel
  }
  return h.charAt(0).toUpperCase() + h.slice(1);
}
// Une même page peut proposer plusieurs lecteurs et plusieurs épisodes : chaque flux prend le nom donné par SON lecteur.
// Rend les flux dont le lecteur a été remplacé (épisode ou lecteur précédent), tant qu'un autre est ouvert.
function nameStreams(browser, streams, vids, pageName) {
  const parent = new Map(); // fenêtres ouvertes : numéro → numéro de celle qui la contient
  for (const bc of browser.browsingContext?.getAllBrowsingContextsInSubtree() || []) if (bc.currentWindowGlobal) parent.set(bc.currentWindowGlobal.innerWindowId, bc.parent?.currentWindowGlobal?.innerWindowId || 0);
  const gone = streams.filter((s) => s.win && !parent.has(s.win)), live = streams.filter((s) => !gone.includes(s));
  for (const s of live) {
    // le cadre du flux, puis ceux qui le contiennent, jusqu'à la page
    for (let w = s.win; w && !s.real; w = parent.get(w)) if (vids.infos?.has(w)) s.real = playerName(vids.infos.get(w), !parent.get(w));
    s.real ||= releaseName(decodeURIComponentSafe(s.url));
  }
  // épisode choisi dans la page : le cadre est remplacé quand on en change, ses flux sont donc ceux de cet épisode
  const ep = vids.top?.ep, lists = live.filter((s) => !s.real && !s.ep);
  if (ep && pageName && !hasEpisode(pageName)) for (const s of lists) if (s.frame || lists.length === 1) s.ep = pageName + ' - ' + ep;
  return live.some((s) => s.win) ? gone : [];
}
const decodeURIComponentSafe = (u) => {
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};
// Nom d'un flux : celui de son lecteur, sinon celui de la page où il a servi (après une navigation interne, l'ancien épisode est encore listé)
function streamName(s, browser, name) {
  if (s?.real || s?.ep) return s.real || s.ep;
  if (!s?.page || s.page === browser.currentURI.spec) return name;
  return s.name || cleanTitle({ title: s.title, url: s.page }, Services.io.newURI(s.page).host) || name;
}
// relu à chaque fois : sur un site à navigation interne, l'adresse change avant le titre, et le premier lu serait l'ancien
const pageInfos = new WeakMap(); // navigateur → { url, info } : dernière réponse, servie seulement si la page ne répond pas
async function pageInfo(browser) {
  const url = browser.currentURI.spec, cached = pageInfos.get(browser);
  let pi = null;
  try {
    pi = await Promise.race([
      browser.browsingContext.currentWindowGlobal.getActor('KaonCapture').sendQuery('info'),
      new Promise((r) => setTimeout(() => r(null), 1500))
    ]);
    // titres des lecteurs intégrés (souvent le vrai titre de la vidéo)
    if (pi) {
      const frames = await Promise.all(browser.browsingContext.getAllBrowsingContextsInSubtree().slice(1, 6).map(async (bc) => {
        try {
          return await Promise.race([
            bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info'),
            new Promise((r) => setTimeout(() => r(null), 800))
          ]);
        } catch {
          return null; // cadre fermé ou sans acteur
        }
      }));
      pi.frameTitles = frames.filter((f) => f?.videos?.length).flatMap((f) => [f.og, f.title]);
    }
  } catch {
    // page fermée ou en cours de chargement : pas d'informations
  }
  if (!pi) return cached?.url === url ? cached.info : { name: '', image: '', url };
  pi.url = url;
  // après une navigation interne, le titre et l'image de partage restent souvent ceux de la première page :
  // gardés seulement si le grand titre ou l'onglet les confirme
  const loaded = media.loaded.get(browser);
  if (loaded && loaded !== url && pi.og && (pi.h1 || pi.title)) {
    const main = pi.og.split(SEPARATOR).sort((a, b) => b.length - a.length)[0].trim().toLowerCase();
    if (![pi.h1, pi.title].some((t) => (t || '').toLowerCase().includes(main))) pi.og = pi.img = '';
  }
  let host = '';
  try {
    host = Services.io.newURI(url).host;
  } catch {
    // page interne (about:…) : pas d'hôte
  }
  const info = { name: cleanTitle(pi, host), image: pi.img || '', url };
  pageInfos.set(browser, { url, info });
  return info;
}
// identité du navigateur, rejouée vers les sites de vidéos (certains refusent les requêtes qui ne viennent pas d'un navigateur)
const BROWSER_UA = () => Cc['@mozilla.org/network/protocol;1?name=http'].getService(Ci.nsIHttpProtocolHandler).userAgent;
const AD_FRAME = /^https?:\/\/([^/]+\.)?(doubleclick\.net|googlesyndication\.com|adnxs\.com|exoclick\.com|exosrv\.com|magsrv\.com|juicyads\.com|trafficjunky\.net|popads\.net|adsterra\.com|teads\.tv)[:/]/i;
// Vidéos réellement présentes dans la page et ses cadres intégrés (le lecteur des sites de streaming est souvent dans un cadre)
async function pageVideos(browser) {
  const out = [];
  out.infos = new Map(); // numéro de fenêtre → réponse du cadre, pour nameStreams
  await Promise.all((browser.browsingContext?.getAllBrowsingContextsInSubtree() || []).map(async (bc) => {
    try {
      const pi = await Promise.race([
        bc.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info', { playing: bc === browser.browsingContext, names: true }),
        new Promise((r) => setTimeout(() => r(null), 2500)) // page chargée de publicités : réponse parfois lente
      ]);
      if (pi && bc.currentWindowGlobal) out.infos.set(bc.currentWindowGlobal.innerWindowId, pi);
      if (bc === browser.browsingContext) out.top = pi;
      for (const v of pi?.videos || []) out.push({ ...v, frame: pi.frame, win: bc.currentWindowGlobal?.innerWindowId || 0, top: bc === browser.browsingContext });
      if (bc === browser.browsingContext && pi?.playing) out.playing = pi.playing;
    } catch {
      // page fermée ou en cours de chargement : pas d'informations
    }
  }));
  // la vidéo principale d'abord : celle qui joue, puis la plus grande ; une publicité probable passe après, sans disparaître
  // (régie connue, ou vidéo courte nettement plus petite qu'une autre : une vidéo courte seule reste la principale)
  const top = Math.max(0, ...out.map((v) => v.area));
  const ad = (v) => AD_FRAME.test(v.frame) || (v.duration > 0 && v.duration <= 60 && v.area * 2 < top);
  return out.sort((a, b) => (ad(a) - ad(b)) || (b.playing - a.playing) || b.area - a.area);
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
// ---------- réseau local : jamais joint par Kaon au nom d'une page publique ----------
const localHost = (h) => {
  h = h.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h.includes(':')) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(h);
  return /^(localhost|.+\.(localhost|local|internal|lan|home\.arpa))$/.test(h) || !h.includes('.') || /^(127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h);
};
// url suggérée par le document base : web seulement, et une adresse locale seulement si base est cette même machine
// (un nom public qui répond par une adresse privée est refusé par pageGet)
function pageAllowed(url, base) {
  try {
    const u = new URL(url), b = new URL(base);
    return /^https?:$/.test(u.protocol) && (!localHost(u.hostname) || u.hostname === b.hostname);
  } catch {
    return false;
  }
}
// adresse locale citée par une page qui ne l'est pas : Kaon ne va pas la chercher à sa place
function lanFromWeb(url, page) {
  try {
    return localHost(new URL(url).hostname) && !localHost(new URL(page).hostname);
  } catch {
    return false;
  }
}
// headers : requête sans cookies ni cache, avec ces en-têtes (listes de lecture)
function pageGet(url, { principal, referrer, base, max = 2 * 1024 * 1024, head = 0, headers }) {
  const { NetUtil } = ChromeUtils.importESModule('resource://gre/modules/NetUtil.sys.mjs');
  return new Promise((done, fail) => {
    const ch = NetUtil.newChannel({
      uri: url, loadingPrincipal: principal, triggeringPrincipal: principal,
      securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL | (headers ? Ci.nsILoadInfo.SEC_COOKIES_OMIT : Ci.nsILoadInfo.SEC_COOKIES_SAME_ORIGIN),
      contentPolicyType: Ci.nsIContentPolicy.TYPE_OTHER,
    }).QueryInterface(Ci.nsIHttpChannel);
    // page publique : Firefox refuse alors toute adresse du réseau local, même derrière un nom public ou une redirection (sans cela, une
    // requête faite par Kaon n'a pas de page d'origine et passerait). Proxy et Tor : rien n'est résolu ici, donc rien n'est refusé.
    // shortcut: un site local servi sous un nom public est refusé aussi ; à revoir si Firefox expose l'espace d'adresses d'une page
    if (!localHost(new URL([referrer, base, url].find((u) => /^https?:/i.test(u || ''))).hostname)) ch.loadInfo.parentIpAddressSpace = Ci.nsILoadInfo.Public;
    if (/^https?:/.test(referrer || '')) {
      const info = Cc['@mozilla.org/referrer-info;1'].createInstance(Ci.nsIReferrerInfo);
      info.init(Ci.nsIReferrerInfo.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, true, Services.io.newURI(referrer));
      ch.referrerInfo = info;
    }
    if (headers) {
      ch.loadFlags |= Ci.nsIRequest.LOAD_BYPASS_CACHE | Ci.nsIRequest.INHIBIT_CACHING;
      if (ch.URI.schemeIs('http')) ch.loadInfo.httpsOnlyStatus |= Ci.nsILoadInfo.HTTPS_ONLY_EXEMPT; // la page l'a déjà chargée ainsi
      for (const [k, v] of Object.entries(headers)) ch.setRequestHeader(k, v, false);
    } else if (head) ch.setRequestHeader('Range', `bytes=0-${head - 1}`, false);
    ch.notificationCallbacks = {
      QueryInterface: ChromeUtils.generateQI(['nsIInterfaceRequestor', 'nsIChannelEventSink']),
      getInterface(iid) { return this.QueryInterface(iid); },
      // redirection vers une adresse locale : refusée avant la requête
      asyncOnChannelRedirect(a, b, flags, cb) {
        // autorisation du lecteur : jamais transmise à un autre site
        if (headers?.Authorization && a.URI.prePath !== b.URI.prePath) b.QueryInterface(Ci.nsIHttpChannel).setRequestHeader('Authorization', '', false);
        cb.onRedirectVerifyCallback(pageAllowed(b.URI.spec, base || url) ? Components.results.NS_OK : Components.results.NS_ERROR_ABORT);
      },
    };
    const chunks = [];
    let n = 0, total = 0, why = '', enough = false;
    const timer = setTimeout(() => {
      why = 'Le site ne répond pas.';
      ch.cancel(Components.results.NS_ERROR_NET_TIMEOUT);
    }, head ? 15000 : 300000);
    ch.asyncOpen({
      QueryInterface: ChromeUtils.generateQI(['nsIStreamListener', 'nsIRequestObserver']),
      onStartRequest() {
        if (!Components.isSuccessCode(ch.status)) return;
        const code = ch.responseStatus;
        if (code >= 400) why = code === 401 || code === 403 ? 'Le site refuse ce fichier.' : `Fichier indisponible (erreur ${code}).`;
        try {
          total = +(/\/(\d+)$/.exec(ch.getResponseHeader('Content-Range'))?.[1] || 0);
        } catch {
          // pas d'en-tête Content-Range
        }
        total ||= ch.contentLength > 0 ? ch.contentLength : 0;
        if (!head && total > max) why = 'Fichier trop gros pour être téléchargé ici.';
        if (why) ch.cancel(Components.results.NS_BINDING_ABORTED);
      },
      onDataAvailable(req, stream, off, count) {
        const bin = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
        bin.setInputStream(stream);
        const buf = new ArrayBuffer(count);
        bin.readArrayBuffer(count, buf);
        chunks.push(new Uint8Array(buf));
        n += count;
        if (head && n >= head) {
          enough = true;
          ch.cancel(Components.results.NS_BINDING_ABORTED);
        } else if (n > max) {
          why = 'Fichier trop gros pour être téléchargé ici.';
          ch.cancel(Components.results.NS_BINDING_ABORTED);
        }
      },
      onStopRequest(req, status) {
        clearTimeout(timer);
        if (why) return fail(new Error(why));
        if (!Components.isSuccessCode(status) && !enough) return fail(new Error('Fichier injoignable.'));
        const bytes = new Uint8Array(n);
        let at = 0;
        for (const c of chunks) {
          bytes.set(c, at);
          at += c.length;
        }
        done({ bytes, size: total || (head ? 0 : n) });
      },
    });
  });
}
async function hlsHeights(s, win, principal) {
  if ((s.type !== 'HLS' && s.type !== 'DASH') || s.heights || win.__kaonTor) return; // fenêtre Tor : aucune requête hors de Tor
  s.heights = [];
  s.audios = [];
  s.subs = [];
  try {
    const headers = { 'User-Agent': BROWSER_UA(), ...Object.fromEntries(Object.entries(s.headers || {}).filter(([, v]) => v)) };
    const text = new TextDecoder().decode((await pageGet(s.url, { principal, referrer: principal.spec, base: principal.spec, head: 2 * 1024 * 1024, headers })).bytes);
    const more = (l, e) => l.length < 100 && !l.some((a) => a.lang === e.lang && a.name === e.name); // liste piégée : nombre de pistes borné
    if (s.type === 'HLS') {
      s.heights = [...new Set([...text.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map((m) => +m[1]))].sort((a, b) => b - a).slice(0, 50);
      for (const m of text.matchAll(/#EXT-X-MEDIA:([^\n]+)/g)) {
        const at = (k) => (new RegExp(`${k}="([^"]*)"`).exec(m[1]) || /x/.exec(''))?.[1] || '';
        const t = /TYPE=(AUDIO|SUBTITLES)/.exec(m[1])?.[1], lang = at('LANGUAGE'), name = at('NAME');
        const entry = { lang, name: LANG(lang, name) };
        if (t === 'AUDIO' && more(s.audios, entry)) s.audios.push(entry);
        if (t === 'SUBTITLES' && more(s.subs, entry)) s.subs.push(entry);
      }
    } else {
      s.heights = [...new Set([...text.matchAll(/<Representation[^<>]*\bheight="(\d+)"/gi)].map((m) => +m[1]))].sort((a, b) => b - a).slice(0, 50);
      for (const m of text.matchAll(/<AdaptationSet([^<>]*)>/gi)) {
        const lang = /\blang="([^"]+)"/.exec(m[1])?.[1] || '', kind = /contentType="(\w+)"|mimeType="(\w+)\//.exec(m[1]);
        const t = (kind?.[1] || kind?.[2] || '').toLowerCase();
        if (lang && t === 'audio' && s.audios.length < 100 && !s.audios.some((a) => a.lang === lang)) s.audios.push({ lang, name: LANG(lang) });
        if (lang && (t === 'text' || t === 'application') && s.subs.length < 100 && !s.subs.some((a) => a.lang === lang)) s.subs.push({ lang, name: LANG(lang) });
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
      browser.browsingContext?.currentWindowGlobal?.getActor('KaonCapture').sendQuery('info', { playing: true }),
      new Promise((r) => setTimeout(() => r(null), 1000))
    ]);
    if (KNOWN_VIDEO.test(pi?.playing || '')) return pi.playing; // revérifié ici : la réponse vient du processus de la page
  } catch {
    // page fermée ou en cours de chargement : pas d'informations
  }
  return browser.currentURI.spec;
}
function analyzePage(win, url, browser) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  // Tor séparé : une analyse faite hors Tor (miniature) n'est jamais resservie à une fenêtre Tor
  const oa = cookieSpace(browser), key = spaceKey(oa, win.__kaonTor) + 'page|' + url;
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    const first = await analyzeUrl(win, url, oa);
    if (!first.error && first.heights?.length && !first.generic) return { ...first, target: url };
    // lecteurs intégrés contenant une vidéo (hors page elle-même), le principal d'abord
    const frames = [...new Set((await pageVideos(browser)).filter((v) => !v.top && /^https?:/.test(v.frame)).map((v) => v.frame))];
    for (const f of frames.slice(0, 3)) {
      const a = await analyzeUrl(win, f, oa, url);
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
function analyzeUrl(win, url, oa, referer) {
  if (!/^https?:/.test(url)) return Promise.resolve({ error: 'Page non prise en charge.' });
  const key = spaceKey(oa, win.__kaonTor) + url; // analyses privées, Tor et conteneurs séparées
  if (analyses.has(key)) return analyses.get(key);
  const p = (async () => {
    await mediaReady(win);
    // jamais d'analyse hors de Tor (erreur : pas gardée en cache)
    if (win.__kaonTor && tor.state !== 'ready') throw new Error('Tor n\'est pas connecté.');
    // analyse lancée dès l'ouverture du panneau, sur n'importe quel site (banque…) : votre session n'en sort pas sans clic sur Télécharger,
    // sauf sur les grands sites de vidéo
    const cookies = KNOWN_VIDEO.test(url) ? await cookieFile(url, oa) : null;
    try {
      const isTor = !!win.__kaonTor, net = await toolNet(url, isTor);
      if (isTor !== !!win.__kaonTor) throw new Error('Tor activé ou coupé pendant l\'analyse.');
      // lecteur intégré : il vérifie la page d'origine
      const args = [
        ...YTDLP_SAFE,
        ...(oa.privateBrowsingId ? ['--no-cache-dir'] : []),
        ...net.args,
        '-J',
        '--no-playlist',
        '--no-warnings',
        '--socket-timeout',
        '20',
        ...(cookies ? ['--cookies', cookies] : []),
        ...(refererFor(referer, url) ? ['--referer', refererFor(referer, url)] : []),
        '--',
        url
      ];
      const proc = await Subprocess.call({
        command: YTDLP(),
        arguments: args,
        workdir: mediaDir(),
        stderr: 'stdout',
        environment: { ...net.env, PYTHONUTF8: '1' },
        environmentAppend: true
      });
      withKaon(proc);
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
      return { title: j.title || '', uploader: j.uploader || j.channel || '', site: j.extractor_key || '', generic: /^(Generic|HTML5MediaEmbed)$/.test(j.extractor_key || ''),
        duration: j.duration || 0, thumb: win.__kaonTor || lanFromWeb(j.thumbnail, url) ? '' : j.thumbnail || '', heights, subs: !!Object.keys(j.subtitles || {}).length };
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
function ffCookies(url, oa) {
  try {
    const u = Services.io.newURI(url);
    let base = u.host;
    try {
      base = Services.eTLD.getBaseDomain(u);
    } catch {
      // adresse IP ou nom sans domaine : on garde l'hôte
    }
    return Services.cookies.getCookiesFromHost(base, oa)
      .filter((c) => !/[\r\n;]/.test(c.name + c.value) && (!c.isSecure || u.schemeIs('https'))) // cookie « Secure » : jamais en clair
      .map((c) => `${c.name}=${c.value}; path=${c.path || '/'}; domain=${c.host}`).join('\n');
  } catch {
    return '';
  }
}
// Fichiers temporaires dans le profil, jamais dans %TEMP% (lisible par d'autres programmes) : cookies, miniatures, captures et
// téléchargements privés. Vidé au lancement (parent.js) et à la fermeture de Kaon, avant qu'il ne s'arrête.
const tmpDir = () => PathUtils.join(PathUtils.profileDir, 'kaon-tmp');
// Téléchargements ordinaires : %TEMP%, dossier propre à ce profil (un autre Kaon ouvert à côté a le sien). Vidé au lancement (parent.js).
const workDir = () => PathUtils.join(PathUtils.tempDir, 'kaon-' + [...PathUtils.profileDir].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36));
const makeTmp = () => IOUtils.makeDirectory(tmpDir(), { ignoreExisting: true });
async function clearTmp() {
  const mine = async () => (await IOUtils.getChildren(tmpDir(), { ignoreAbsent: true })).filter((f) => !/-setup\.exe$/i.test(f)); // installateur en cours de lancement (updates.js)
  // un fichier reste verrouillé un court instant après l'arrêt de yt-dlp ou ffmpeg : quelques essais, 2 s au plus
  for (let i = 0, l; i < 10 && (l = await mine()).length; i++) {
    if (i) await new Promise((r) => setTimeout(r, 200));
    await Promise.all(l.map((f) => IOUtils.remove(f, { recursive: true, ignoreAbsent: true }).catch(() => { /* verrouillé : essai suivant */ })));
  }
}
let thumbSlots = 2;
const thumbWait = [];

async function streamThumb(s, oa) {
  const tkey = spaceKey(oa) + s.url;
  if (thumbs.has(tkey)) return thumbs.get(tkey);
  const p = (async () => {
    await mediaReady(false);
    if (thumbSlots > 0) thumbSlots--;
    else await new Promise((r) => thumbWait.push(r)); // jamais plus de 2 ffmpeg en même temps
    try {
    const net = await toolNet(s.url);
    // ffmpeg sortirait sans le proxy, ou hors de Tor activé pendant l'attente : pas d'aperçu
    if (net.offline || (oa.privateBrowsingId && torWindows().length)) throw new Error('Aperçu impossible par ce réseau.');
    const ck = streamCookies(s) ? ffCookies(s.url, oa) : '';
    const hdr = Object.entries(s.headers || {}).filter(([k, v]) => v && !/^(cookie|authorization)$/i.test(k)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    // une image du flux (aperçu) + ses informations (durée, résolution, image/son)
    await makeTmp();
    const jpg = PathUtils.join(tmpDir(), `kaon-capture-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
    const live = s.type === 'HLS' || s.type === 'DASH';
    const args = ['-hide_banner', '-y', '-ss', live ? '3' : '1', '-user_agent', BROWSER_UA(), ...FFMPEG_NET, ...(hdr ? ['-headers', hdr] : []), ...(ck ? ['-cookies', ck] : []), '-i', s.url,
      '-frames:v', '1', '-vf', 'scale=192:-2', '-f', 'image2', '-c:v', 'mjpeg', jpg];
    const proc = await Subprocess.call({
      command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'),
      arguments: args,
      workdir: mediaDir(),
      stderr: 'stdout',
      environment: net.env,
      environmentAppend: true
    });
    withKaon(proc);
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
      contentType: j.mime || (j.kind === 'MP3' ? 'audio/mpeg' : 'video/mp4'),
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
// Positions de lecture du lecteur (player-resume.js) : effacées avec l'historique, depuis la date demandée
async function forgetPositions(extension) {
  const { ExtensionStorageIDB } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
  const since = +Services.prefs.getStringPref('kaon.player.forget', '0') / 1000 || 0;
  const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension), false);
  const all = (await db.get('kaonResume')).kaonResume;
  if (all) {
    const keep = Object.fromEntries(Object.entries(all).filter(([, e]) => e.t < since));
    if (since && Object.keys(keep).length) await db.set({ kaonResume: keep });
    else await db.remove('kaonResume');
  }
  Services.prefs.clearUserPref('kaon.player.forget');
}
