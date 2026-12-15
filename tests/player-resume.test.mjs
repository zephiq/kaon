// Vérifie la reprise de lecture (player-resume.js) sans navigateur : node tests/player-resume.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../overlay/browser/extensions/kaon-core/extension/player-resume.js', import.meta.url), 'utf8');
const bytes = (n, seed) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 7 + seed * 101) & 255);
// site : chemin (sans jeton) → contenu ; sent compte les octets envoyés
function load({ site = {}, priv = false, ranges = true, status = 206 } = {}) {
  const store = {}, log = { asked: 0, sent: 0, stored: 0 };
  const fetch = async (url, { headers } = {}) => {
    log.asked++;
    const path = new URL(url).pathname;
    let data = site[path];
    if (data === undefined) return new Response('', { status: 404 });
    if (typeof data === 'string') data = new TextEncoder().encode(data);
    const m = ranges && /bytes=(\d+)-(\d+)/.exec(headers?.Range || ''), total = data.length;
    if (m) data = data.subarray(+m[1], +m[2] + 1);
    let pos = 0;
    const body = new ReadableStream({ pull(c) {
      if (pos >= data.length) return c.close();
      const part = data.slice(pos, pos += 16384); log.sent += part.length; c.enqueue(part);
    } });
    return new Response(body, m ? { status, headers: { 'Content-Range': `bytes ${m[1]}-${+m[1] + data.length - 1}/${total}` } } : {});
  };
  const local = { get: async (k) => { log.stored++; return structuredClone({ [k]: store[k] }); }, set: async (o) => { log.stored++; Object.assign(store, structuredClone(o)); } };
  let queue = Promise.resolve();
  const locks = { request: (n, fn) => (queue = queue.then(fn)) };
  const window = {};
  vm.runInNewContext(code, { window, fetch, crypto, URL, AbortSignal, TextEncoder, TextDecoder, Uint8Array, setTimeout, clearTimeout, navigator: { locks }, browser: { extension: { inIncognitoContext: priv }, storage: { local } } });
  return { R: window.kaonResume, store, log };
}
const video = { readyState: 1, duration: 1440 };
const file = (opts, q = '', v = video) => load(opts).R.identify({ video: v, src: 'https://a.test/v.mp4' + q });
const hls = (opts, src = '/m.m3u8') => load(opts).R.identify({ video, src: 'https://a.test' + src, hls: true });

// fichier
const film = bytes(2e6, 1), other = film.slice(); other[1e6 + 5] ^= 1; // même début, même taille, milieu différent
const id = await file({ site: { '/v.mp4': film } }, '?token=1');
assert.match(id, /^[0-9a-f]{64}$/);
assert.equal(await file({ site: { '/v.mp4': film } }, '?token=2'), id);
assert.notEqual(await file({ site: { '/v.mp4': other } }), id);
assert.equal(await file({ site: { '/v.mp4': film } }, '', { readyState: 1, duration: Infinity }), null);
const full = load({ site: { '/v.mp4': film }, ranges: false });
assert.equal(await full.R.identify({ video, src: 'https://a.test/v.mp4' }), null);
assert.ok(full.log.sent < 1e5, 'Range ignoré : téléchargement non coupé');

// HLS : même découpage partout, seuls les contenus changent
const media = (tok, end = '#EXT-X-ENDLIST') => '#EXTM3U\n' + Array.from({ length: 8 }, (_, i) => `#EXTINF:6.0,\n${tok}/s${i}.ts?t=${tok}\n`).join('') + end;
const master = (tok, order = 0) => { const v = [`#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=1,BANDWIDTH=9000\nhi.m3u8?${tok}\n`, `#EXT-X-STREAM-INF:BANDWIDTH=500\nlow.m3u8?${tok}\n`]; return '#EXTM3U\n' + (order ? v.reverse() : v).join(''); };
const stream = (tok, seed, o = {}) => ({ '/m.m3u8': master(tok, o.order), '/low.m3u8': media(tok, o.end), ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`/${tok}/s${i}.ts`, o.same ?? bytes(1e5, seed * 10 + i)])) });
const ep = await hls({ site: stream('aa', 1) });
assert.match(ep, /^[0-9a-f]{64}$/);
assert.equal(await hls({ site: stream('bb', 1, { order: 1 }) }), ep);
assert.notEqual(await hls({ site: stream('aa', 2) }), ep);
assert.equal(await hls({ site: stream('aa', 1, { end: '' }) }), null);
assert.equal(await hls({ site: stream('aa', 1, { same: '<html>expiré</html>' }) }), null);
assert.equal(await hls({ site: {} }), null);
// segments pris dans un seul fichier (EXT-X-BYTERANGE, décalage implicite)
const one = { '/m.m3u8': '#EXTM3U\n' + [0, 1, 2, 3].map((i) => `#EXTINF:6,\n#EXT-X-BYTERANGE:1000${i ? '' : '@50'}\nall.mp4\n`).join('') + '#EXT-X-ENDLIST', '/all.mp4': film };
assert.match(await hls({ site: one }), /^[0-9a-f]{64}$/);
assert.equal(await hls({ site: one, ranges: false }), null);

// positions
const { R, store } = load();
await R.save('a', 600.7, 1440); assert.deepEqual({ ...(await R.get('a')) }, { at: 600, dur: 1440 });
assert.deepEqual(Object.keys(store.kaonResume.a).sort(), ['at', 'dur', 't']);
for (const [at, dur] of [[9, 1440], [1400, 1440], [75, 100]]) { await R.save('b', at, dur); assert.equal(await R.get('b'), null); }
await R.clear('a'); assert.equal(await R.get('a'), null);
await Promise.all(Array.from({ length: 205 }, (_, i) => R.save('n' + i, 100, 1000)));
assert.equal(Object.keys(store.kaonResume).length, 200);

// fenêtre privée : ni réseau ni stockage
const p = load({ priv: true, site: { '/v.mp4': film } });
assert.equal(await p.R.identify({ video, src: 'https://a.test/v.mp4' }), null);
await p.R.save('a', 600, 1440); await p.R.clear('a'); assert.equal(await p.R.get('a'), null);
assert.deepEqual(p.log, { asked: 0, sent: 0, stored: 0 });
console.log('OK');
