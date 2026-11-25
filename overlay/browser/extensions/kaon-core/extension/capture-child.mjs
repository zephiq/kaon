// Capture en direct (comme l'ancien Kaon) : côté page. Pendant la capture, chaque morceau d'image ou de son que la page
// donne à son lecteur (MediaSource : SourceBuffer.appendBuffer) est copié et envoyé à Kaon, piste par piste.
// Rien n'est copié hors capture ; la page fonctionne normalement.
export class KaonCaptureChild extends JSWindowActorChild {
  // nouvelle page (ou rechargement) pendant une capture : elle est capturée aussi
  handleEvent(event) {
    if (event.type !== 'DOMWindowCreated') return;
    this.sendQuery('active').then((on) => { if (on) this.start(); }).catch(() => {});
  }

  receiveMessage(msg) {
    if (msg.name === 'info') return this.info();
    if (msg.name === 'start') return this.start();
    if (msg.name === 'stop') return this.stop();
    return null;
  }

  start() {
    const w = this.contentWindow?.wrappedJSObject;
    if (!w?.SourceBuffer || this.orig) return false;
    const self = this, proto = w.SourceBuffer.prototype, msProto = w.MediaSource?.prototype;
    this.tracks = new Map(); // SourceBuffer → { id, mime }
    this.nextId = 1;
    this.orig = proto.appendBuffer;
    this.origAdd = msProto?.addSourceBuffer;
    const track = (sb, mime) => {
      let t = self.tracks.get(sb);
      if (!t) { t = { id: self.nextId++, mime: mime || '' }; self.tracks.set(sb, t); }
      else if (mime && !t.mime) t.mime = mime;
      return t;
    };
    if (msProto && this.origAdd) {
      msProto.addSourceBuffer = Cu.exportFunction(function (mime) {
        const sb = self.origAdd.call(this, mime);
        try { track(sb, String(mime)); } catch {}
        return sb;
      }, w);
    }
    proto.appendBuffer = Cu.exportFunction(function (data) {
      try {
        const t = track(this);
        const view = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
        const bytes = new Uint8Array(view); // copie dans Kaon : la page peut réutiliser son tampon
        self.sendAsyncMessage('chunk', { id: t.id, mime: t.mime, bytes });
      } catch {}
      return self.orig.call(this, data);
    }, w);
    return true;
  }

  // Nom et image de la vidéo d'après la page : titre de partage, grand titre, titre de l'onglet ; affiche ou image de partage
  info() {
    const d = this.document;
    if (!d) return null;
    const meta = (...names) => { for (const n of names) { const v = d.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content; if (v) return v.trim(); } return ''; };
    const video = [...d.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    let img = meta('og:image', 'og:image:url', 'twitter:image') || video?.poster || '';
    try { img = img ? new URL(img, d.baseURI).href : ''; } catch { img = ''; }
    // vidéos présentes dans ce cadre : adresse directe si elle existe (pas blob:), taille affichée, lecture en cours
    const videos = [...d.querySelectorAll('video')].map((v) => ({ src: /^https?:/.test(v.currentSrc || '') ? v.currentSrc : '', area: v.clientWidth * v.clientHeight, playing: !v.paused && !v.ended, duration: Number.isFinite(v.duration) ? v.duration : 0 }));
    return { frame: d.location.href, videos, og: meta('og:title', 'twitter:title'), h1: (d.querySelector('h1')?.textContent || '').trim().slice(0, 200), title: d.title || '', site: meta('og:site_name'), img: /^https?:/.test(img) ? img : '' };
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
