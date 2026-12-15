'use strict';
// Reprise de lecture du lecteur Kaon : reconnaît une vidéo à son contenu (jamais à son adresse ni à son titre) et garde
// la position atteinte. Dans le moindre doute, identify() répond null : mieux vaut ne rien proposer que se tromper de vidéo.
// Stockage : { kaonResume: { empreinte: { at, dur, t } } }, rien d'autre. Effacé avec l'historique (forgetPositions).
(() => {
  const KEY = 'kaonResume', MAX = 200, HEAD = 128 * 1024, SAMPLE = 64 * 1024, LIST_MAX = 8 * 1024 * 1024;
  const api = typeof browser === 'object' ? browser : null;
  // fenêtre privée (ou réponse absente) : rien n'est lu, écrit ni demandé au site
  const allowed = () => api?.extension?.inIncognitoContext === false && !!api.storage?.local;

  const hash = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
  // au plus max octets, puis la connexion est coupée : un serveur qui envoie tout ne fait pas télécharger la vidéo
  async function readMax(r, max) {
    const out = new Uint8Array(max), rd = r.body.getReader();
    let n = 0;
    while (n < max) {
      const { done, value } = await rd.read();
      if (done) break;
      const part = value.subarray(0, max - n);
      out.set(part, n); n += part.length;
    }
    rd.cancel().catch(() => {}); // déjà terminé
    return out.subarray(0, n);
  }
  const ask = (url, opts) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000), ...opts });
  // octets [from, from + len[ : exactement ceux demandés, sinon null
  async function range(url, from, len, opts) {
    const r = await ask(url, { ...opts, headers: { Range: `bytes=${from}-${from + len - 1}` } });
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range') || '');
    if (r.status !== 206 || !m || +m[1] !== from) { r.body?.cancel().catch(() => {}); return null; } // Range ignoré
    const data = await readMax(r, len), total = +m[3];
    return data.length === Math.min(len, total - from) ? { data, total } : null;
  }

  // --- fichier : taille, début et milieu (deux vidéos peuvent avoir le même générique), durée ---
  const metadata = (video) => new Promise((done) => {
    if (video.readyState >= 1) return done(video.duration);
    const end = () => { clearTimeout(timer); video.removeEventListener('loadedmetadata', end); done(video.duration); };
    const timer = setTimeout(end, 30000);
    video.addEventListener('loadedmetadata', end);
  });
  async function fileId(src, video) {
    const opts = { credentials: 'include' }, dur = await metadata(video); // mêmes cookies que la balise <video>
    if (!(Number.isFinite(dur) && dur > 0)) return null; // direct, ou durée inconnue
    const head = await range(src, 0, HEAD, opts);
    if (!head || head.total < HEAD + 2 * SAMPLE) return null;
    const mid = await range(src, Math.floor(head.total / 2), SAMPLE, opts);
    if (!mid || mid.total !== head.total) return null;
    return `f|${head.total}|${Math.round(dur)}|${await hash(head.data)}|${await hash(mid.data)}`;
  }

  // --- HLS : durées exactes des segments et contenu de deux d'entre eux ---
  // Les noms des segments ne comptent pas : ils portent parfois un jeton, et « seg-1.ts » ne distingue rien.
  async function playlist(url) {
    const r = await ask(url), data = r.ok ? await readMax(r, LIST_MAX) : [];
    const text = data.length && data.length < LIST_MAX ? new TextDecoder().decode(data).trim() : '';
    return text.startsWith('#EXTM3U') ? { base: r.url || url, lines: text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) } : null;
  }
  // variante au plus petit débit : la même quelle que soit la qualité regardée
  function lowest({ base, lines }) {
    let best = null;
    lines.forEach((l, i) => {
      if (!l.startsWith('#EXT-X-STREAM-INF:')) return;
      const bw = +(/[:,]BANDWIDTH=(\d+)/.exec(l)?.[1] || Infinity), uri = lines.slice(i + 1).find((x) => !x.startsWith('#'));
      if (uri && (!best || bw < best.bw)) best = { bw, url: new URL(uri, base).href };
    });
    return best?.url;
  }
  function segments({ base, lines }) {
    const out = [];
    let dur = 0, br = null, next = 0;
    for (const l of lines) {
      if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8));
      else if (l.startsWith('#EXT-X-BYTERANGE:')) { const [len, from] = l.slice(17).split('@').map(Number); br = { len, from: from ?? next }; next = br.from + br.len; }
      else if (!l.startsWith('#')) { out.push({ url: new URL(l, base).href, dur, br }); br = null; }
    }
    return out;
  }
  async function segmentHash(s) {
    if (s.br) { const p = await range(s.url, s.br.from, Math.min(s.br.len, SAMPLE)); return p && hash(p.data); }
    const r = await ask(s.url);
    if (!r.ok) return null;
    const data = await readMax(r, SAMPLE);
    return data.length ? hash(data) : null;
  }
  async function hlsId(src) {
    let list = await playlist(src);
    const low = list && lowest(list);
    if (low) list = await playlist(low);
    if (!list || !list.lines.some((l) => l.startsWith('#EXT-X-ENDLIST'))) return null; // direct : pas de fin annoncée
    const segs = segments(list);
    if (segs.length < 2 || !segs.every((s) => s.dur >= 0)) return null;
    const a = await segmentHash(segs[Math.floor(segs.length / 2)]), b = await segmentHash(segs[Math.floor(segs.length / 4)]);
    if (!a || !b || a === b) return null; // deux fois le même contenu : page d'erreur du site, pas la vidéo
    return `h|${segs.map((s) => s.dur).join()}|${a}|${b}`;
  }

  // Identité de la vidéo ouverte au départ (src du lecteur) ; elle reste valable quand la qualité change ensuite
  async function identify({ video, src, hls }) {
    if (!allowed() || !/^https?:\/\//i.test(src || '')) return null;
    try {
      const id = await (hls ? hlsId(src) : fileId(src, video));
      return id && await hash(new TextEncoder().encode(id));
    } catch {
      return null; // site injoignable ou réponse inattendue : rien de sûr
    }
  }

  // trop près du début ou de la fin : rien à reprendre
  const useful = (at, dur) => at >= 10 && dur - at >= Math.max(30, dur * 0.05);
  const read = async () => (await api.storage.local.get(KEY))[KEY] || {};
  // un seul changement à la fois, même avec plusieurs lecteurs ouverts : aucune position perdue
  const change = (fn) => navigator.locks.request(KEY, async () => {
    const all = await read();
    fn(all);
    await api.storage.local.set({ [KEY]: all });
  });
  async function get(id) {
    if (!allowed() || !id) return null;
    const e = (await read().catch(() => ({})))[id];
    return e && useful(e.at, e.dur) ? { at: e.at, dur: e.dur } : null;
  }
  async function save(id, at, dur) {
    if (!allowed() || !id || !Number.isFinite(at) || !Number.isFinite(dur)) return;
    await change((all) => {
      delete all[id];
      if (useful(at, dur)) all[id] = { at: Math.floor(at), dur: Math.floor(dur), t: Date.now() };
      for (const [old] of Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(MAX)) delete all[old];
    });
  }
  async function clear(id) {
    if (allowed() && id) await change((all) => { delete all[id]; });
  }
  window.kaonResume = { identify, get, save, clear };
})();
