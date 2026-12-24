// Capture en direct (comme l'ancien Kaon) : côté page. Pendant la capture, chaque morceau d'image ou de son que la page
// donne à son lecteur (MediaSource : SourceBuffer.appendBuffer) est copié et envoyé à Kaon, piste par piste.
// Rien n'est copié hors capture ; la page fonctionne normalement.
export class KaonCaptureChild extends JSWindowActorChild {
  // nouvelle page (ou rechargement) pendant une capture : elle est capturée aussi
  handleEvent(event) {
    if (event.type !== 'DOMWindowCreated') return this.typing(event);
    // fenêtre ouverte par une page Tor : fuseau et langue repris tout de suite, la page peut la lire avant que le navigateur les pose
    const bc = this.browsingContext, from = bc.top === bc && bc.opener?.top;
    if (from?.timezoneOverride && !bc.timezoneOverride) bc.timezoneOverride = from.timezoneOverride;
    if (from?.languageOverride && !bc.languageOverride) bc.languageOverride = from.languageOverride;
    // drapeau partagé lu sur place : aucun message au navigateur tant qu'aucune capture ne tourne
    if (Services.cpmm.sharedData.get('kaon:capture')?.includes(this.browsingContext.browserId)) this.start();
  }

  receiveMessage(msg) {
    if (msg.name === 'info') return this.info(!!msg.data?.playing, !!msg.data?.names);
    if (msg.name === 'start') return this.start();
    if (msg.name === 'stop') return this.stop();
    if (msg.name === 'draft') return this.draft();
    return null;
  }

  // Texte tapé et pas encore envoyé : l'onglet n'est ni mis en veille ni archivé (modules/tabs.js).
  // Seuls les champs touchés sont retenus, avec leur texte d'avant ; le texte ne quitte jamais la page (réponse oui ou non).
  textOf(el) {
    if (el.localName === 'input') return el.mozIsTextField(true) ? el.value : ''; // jamais un mot de passe
    return el.localName === 'textarea' ? el.value : el.localName === 'select' ? '' : el.textContent;
  }

  typing(event) {
    const el = event.composedTarget, fields = this.fields ??= new Map();
    if (!el.localName || fields.has(el)) return;
    for (const old of fields.keys()) if (!old.isConnected) fields.delete(old);
    fields.set(el, event.type === 'beforeinput' ? this.textOf(el) : el.defaultValue ?? '');
  }

  draft() {
    for (const [el, before] of this.fields || []) {
      // recherche (souvent déjà lancée) et champ rempli par Kaon : rien à perdre
      if (!el.isConnected || el.matches(':autofill') || (el.localName === 'input' && (el.type === 'search' || /^(q|query|search)/i.test(el.name) || el.closest('[role="search"], [role="searchbox"]')))) continue;
      const text = this.textOf(el);
      if (text.trim() && text !== before) return true;
    }
    return false;
  }

  start() {
    const w = this.contentWindow?.wrappedJSObject;
    if (!w?.SourceBuffer || this.orig) return false;
    const self = this, proto = w.SourceBuffer.prototype, msProto = w.MediaSource?.prototype;
    this.tracks = new Map(); // SourceBuffer → { id, mime }
    this.nextId = 1;
    // copies locales : une référence gardée par la page après stop() appelle toujours l'original (jamais null)
    const orig = this.orig = proto.appendBuffer;
    const origAdd = this.origAdd = msProto?.addSourceBuffer;
    const track = (sb, mime) => {
      let t = self.tracks.get(sb);
      if (!t) { t = { id: self.nextId++, mime: mime || '' }; self.tracks.set(sb, t); }
      else if (mime && !t.mime) t.mime = mime;
      return t;
    };
    if (msProto && this.origAdd) {
      msProto.addSourceBuffer = Cu.exportFunction(function (mime) {
        const sb = origAdd.call(this, mime);
        try { track(sb, String(mime)); } catch {}
        return sb;
      }, w);
    }
    proto.appendBuffer = Cu.exportFunction(function (data) {
      const done = orig.call(this, data); // refusé par le lecteur (tampon plein) : le site le redonnera, rien n'est copié
      if (self.tracks) try { // capture arrêtée : rien n'est copié
        const t = track(this);
        const view = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
        const bytes = new Uint8Array(view); // copie dans Kaon : la page peut réutiliser son tampon
        self.sendAsyncMessage('chunk', { id: t.id, win: self.manager.innerWindowId, mime: t.mime, bytes }); // win : un rechargement renumérote ses pistes
      } catch {}
      return done;
    }, w);
    return true;
  }

  // La vidéo visible en train de jouer, et l'adresse de SA page (fil TikTok, Shorts, Reels, X…) :
  // yt-dlp ne sait pas analyser un fil, mais il sait analyser la vidéo elle-même (auteur, image, qualités).
  playingPage() {
    const d = this.document, w = this.contentWindow;
    if (!d || !w) return '';
    const vis = [...d.querySelectorAll('video')].filter((v) => { const r = v.getBoundingClientRect(); return r.width > 80 && r.height > 80 && r.bottom > 0 && r.top < w.innerHeight; });
    const v = vis.find((x) => !x.paused && !x.ended) || vis[0];
    if (!v) return '';
    // ancré sur le domaine : une adresse d'un autre site qui contiendrait « youtube.com/shorts/ » est refusée
    const good = /^https:\/\/([a-z0-9-]+\.)*(tiktok\.com\/@[^/]+\/video\/\d+|youtube\.com\/shorts\/|instagram\.com\/(reel|reels|p)\/|(twitter|x)\.com\/[^/]+\/status\/\d+|facebook\.com\/(reel|watch|[^/]+\/videos)\/)/;
    const tiktok = d.location.hostname.endsWith('tiktok.com');
    for (let el = v, i = 0; el && i < 14; el = el.parentElement, i++) {
      const links = [...el.querySelectorAll('a[href]')].map((a) => a.href);
      const hit = links.find((h) => good.test(h));
      if (hit) return hit;
      if (tiktok) {
        // fil TikTok : l'identifiant de la vidéo est dans l'id du lecteur (« xgwrapper-0-74412… »)
        const id = /(\d{17,21})/.exec(el.id || '') || /(\d{17,21})/.exec(el.getAttribute('data-e2e-id') || '');
        if (id) {
          const author = links.map((h) => /tiktok\.com\/@([^/?#]+)/.exec(h)).find(Boolean);
          return `https://www.tiktok.com/@${author ? author[1] : '_'}/video/${id[1]}`;
        }
      }
    }
    return '';
  }

  // Nom et image de la vidéo d'après la page : titre de partage, grand titre, titre de l'onglet ; affiche ou image de partage
  // playing : adresse de la vidéo en lecture, coûteuse à chercher et utile seulement pour la page principale
  // names : noms écrits par le lecteur lui-même (cherchés dans le texte de la page, donc sur demande seulement)
  info(playing, names) {
    const d = this.document;
    if (!d) return null;
    const meta = (...names) => { for (const n of names) { const v = d.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content; if (v) return v.trim().slice(0, 2000); } return ''; };
    const video = [...d.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    let img = meta('og:image', 'og:image:url', 'twitter:image') || video?.poster || '';
    try { img = img ? new URL(img, d.baseURI).href : ''; } catch { img = ''; }
    // vidéos présentes dans ce cadre : adresse directe si elle existe (pas blob:), taille affichée, lecture en cours
    const videos = [...d.querySelectorAll('video')].map((v) => ({ src: /^https?:/.test(v.currentSrc || '') ? v.currentSrc : '', area: v.clientWidth * v.clientHeight, playing: !v.paused && !v.ended, duration: Number.isFinite(v.duration) ? v.duration : 0 }));
    return { ...(names ? this.names() : {}), frame: d.location.href, playing: playing ? this.playingPage() : '', videos, og: meta('og:title', 'twitter:title'), h1: (d.querySelector('h1')?.textContent || '').trim().slice(0, 200), title: (d.title || '').slice(0, 300), site: meta('og:site_name'), img: /^https?:/.test(img) ? img : '' };
  }

  // player : titre affiché par le lecteur (JW Player, Video.js…) ; texts : textes qui ressemblent à un nom de fichier vidéo
  // (« Loki.S02E06.VOSTFR.1080p ») ; ep : épisode choisi dans la liste de la page, s'il n'y en a qu'un
  names() {
    const d = this.document, w = this.contentWindow, texts = new Set();
    let player = [...d.querySelectorAll('.jw-title-primary, .vjs-title-bar-title, .vjs-dock-title, .plyr__title')].map((e) => e.textContent.trim()).find(Boolean) || '';
    try {
      const t = player || w.wrappedJSObject.jwplayer().getPlaylistItem().title || ''; // code de la page, exécuté avec ses droits : seul un texte est gardé
      player = typeof t === 'string' ? t : '';
    } catch {
      // pas de JW Player ici
    }
    player = (player || w.navigator.mediaSession?.metadata?.title || '').trim().slice(0, 300);
    const add = (t) => { t = (t || '').trim(); if (t && t.length < 600 && texts.size < 5 && /[\s._-]s\d{1,3}[\s._-]?e\d|[._(-](19|20)\d\d[._)-]|[\s._-]\d{3,4}p/i.test(t)) texts.add(t); };
    const it = d.createTreeWalker(d.body || d, 4 /* textes */);
    for (let n, i = 0; i < 5000 && (n = it.nextNode()); i++) if (n.data.length < 300 && !/^(script|style|noscript)$/i.test(n.parentNode?.nodeName)) add(n.data);
    // lecteur intégré : nom parfois écrit seulement dans une description, une infobulle ou un lien de téléchargement
    if (w !== w.top) for (const e of [...d.querySelectorAll('meta[content], [title], input[value], textarea, a[href*="."]')].slice(0, 400)) add(e.content || e.title || e.value || e.getAttribute('href'));
    const eps = new Set([...[...d.querySelectorAll('select')].slice(0, 30).map((s) => s.selectedOptions[0]?.textContent), ...[...d.querySelectorAll('.active, .selected, .current, [aria-selected="true"], [aria-current]')].slice(0, 200).map((e) => (e.childElementCount < 4 ? e.textContent : ''))]
      .map((t) => (t || '').replace(/\s+/g, ' ').trim()).filter((t) => /^([ée]pisode|ep\.?)\s*\d{1,4}$/i.test(t)));
    return { player, texts: [...texts], ep: eps.size === 1 ? [...eps][0] : '' };
  }

  stop() {
    const w = this.contentWindow?.wrappedJSObject;
    if (w && this.orig) {
      w.SourceBuffer.prototype.appendBuffer = this.orig;
      if (this.origAdd) w.MediaSource.prototype.addSourceBuffer = this.origAdd;
    }
    this.orig = this.origAdd = null;
    this.tracks = null;
    return true;
  }

  didDestroy() { this.stop(); }
}
