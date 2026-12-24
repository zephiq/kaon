// Vérifie que yt-dlp et ffmpeg ne sortent jamais en direct (Tor, proxy) et à qui partent cookies et provenance : node tests/media-net.test.mjs
// Tout est local (127.0.0.1). Programmes : dossier kaon-media d'un profil, donné par KAON_MEDIA ; absents, seule la logique est vérifiée.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL('../overlay/browser/extensions/kaon-core/extension/experiments/modules/' + f, import.meta.url), 'utf8').replace("'use strict';", '');
const TOOLS = process.env.KAON_MEDIA || '', // jamais le profil de l'utilisateur par défaut : une copie des outils
  tools = existsSync(path.join(TOOLS, 'yt-dlp.exe')) && existsSync(path.join(TOOLS, 'ffmpeg', 'ffmpeg.exe'));
const tmp = mkdtempSync(path.join(os.tmpdir(), 'kaon-net-')), out = path.join(tmp, 'out'), www = path.join(tmp, 'www');
for (const d of [out, www, path.join(tmp, 'kaon-media')]) mkdirSync(d);
const prefs = {}, jar = [], calls = [], errors = [];
let logins = [], torWins = [], system = null;
const uri = (s) => { const u = new URL(s); return { spec: u.href, host: u.hostname, prePath: `${u.protocol}//${u.username ? u.username + '@' : ''}${u.host}`, specIgnoringRef: u.href.replace(/#.*/, ''), schemeIs: (x) => u.protocol === x + ':' }; };
const start = async ({ command, arguments: args, environment, workdir }) => {
  calls.push({ args, environment });
  const c = spawn(command, args, { cwd: workdir && tmp, env: { ...process.env, ...environment }, windowsHide: true }), q = [];
  c.stdout.on('data', (x) => q.push(x)); c.stderr.on('data', (x) => q.push(x));
  const end = new Promise((r) => c.on('close', (exitCode) => r({ exitCode })));
  const readString = async () => { while (!q.length) if (await Promise.race([end.then(() => 1), new Promise((r) => setTimeout(r, 20))])) break; return Buffer.concat(q.splice(0)).toString(); };
  return { pid: c.pid, stdout: { readString }, wait: () => end, kill: () => c.kill() };
};
const ctx = vm.createContext({
  URL, setTimeout, clearTimeout, TextDecoder, AbortController, fetch, console, btoa,
  Cu: { reportError: (e) => errors.push(String(e)) }, Ci: {}, ChromeUtils: { generateQI: () => null, importESModule() { throw new Error('absent'); } },
  Services: {
    prefs: { getIntPref: (n, d) => prefs[n] ?? d, getStringPref: (n, d) => prefs[n] ?? d, setIntPref() {}, setStringPref() {} },
    io: { newURI: uri }, eTLD: { getBaseDomain: (u) => { if (/^[\d.]+$/.test(u.host)) throw new Error('ip'); return u.host.split('.').slice(-2).join('.'); } },
    cookies: { getCookiesFromHost: (h, oa) => jar.filter((c) => c.host.replace(/^\./, '').endsWith(h) && c.ctx === (oa.userContextId || 0)) },
    logins: { searchLoginsAsync: async ({ origin }) => logins.filter((l) => l.origin === origin) }, dirsvc: { get: () => ({ path: process.env.WINDIR }) },
  },
  Cc: { '@mozilla.org/network/protocol;1?name=http': { getService: () => ({ userAgent: 'KaonUA' }) } },
  pps: { asyncResolve: (u, f, cb) => cb.onProxyAvailable(null, u, system, system === 'erreur' ? 0x80004005 : 0) },
  PathUtils: { profileDir: tmp, tempDir: tmp, join: path.join, parent: path.dirname, filename: path.basename },
  IOUtils: {
    exists: async (f) => existsSync(f), remove: (f) => fs.rm(f, { recursive: true, force: true }), makeDirectory: (d) => fs.mkdir(d, { recursive: true }),
    getChildren: async (d) => readdirSync(d).map((x) => path.join(d, x)), writeUTF8: (f, t) => fs.writeFile(f, t), read: (f) => fs.readFile(f), stat: async (f) => fs.stat(f), move: (a, b) => fs.rename(a, b),
  },
  Downloads: { getPreferredDownloadsDirectory: async () => out, createDownload: async () => ({}), getList: async () => ({ add() {} }) },
  PrivateBrowsingUtils: { isBrowserPrivate: (b) => !!b.priv, isWindowPrivate: (w) => !!w.priv }, Subprocess: { call: start },
  ExtensionUtils: { ExtensionError: Error }, tor: { state: 'ready', socks: 0 }, torWindows: () => torWins,
});
const K = vm.runInContext(read('media.js') + read('media-pages.js') + `;mediaReady = async () => {}; YT = 0;
({ toolNet, refererFor, streamCookies, ffCookies, cookieSpace, spaceKey, siteText, cleanTitle, safeName, removeParts, mediaQuitCheck, mediaStart, mediaRun, streamThumb, analyzeUrl, media, tor, BLOCKED_BY_PROXY, FFMPEG_NET })`, ctx);
const eq = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);

// --- proxy du navigateur ---
const P = (o) => { for (const k of Object.keys(prefs)) delete prefs[k]; for (const [k, v] of Object.entries(o)) prefs['network.proxy.' + k] = v; };
const U = 'https://video.test/a';
P({ type: 0 }); eq((await K.toolNet(U)).args, ['--proxy=']);
P({ type: 1, socks: 'px.test', socks_port: 1080, no_proxies_on: 'localhost, 192.168.0.0/16, <local>, *.intranet, .a.test exemple.test' });
let n = await K.toolNet(U);
assert.ok(n.offline && n.args.includes('ffmpeg_i:-protocol_whitelist file'));
assert.equal(n.env.HTTPS_PROXY, 'socks5h://px.test:1080');
assert.equal(n.env.NO_PROXY, 'localhost,127.0.0.1,::1,localhost,.intranet,.a.test,exemple.test');
logins = [{ origin: 'moz-proxy://px.test:8080', username: 'us@er', password: 'p:/é' }];
P({ type: 1, http: 'px.test', http_port: 8080, ssl: 'px.test', ssl_port: 8080 });
n = await K.toolNet(U);
assert.ok(!n.offline && !n.args.length && n.env.HTTP_PROXY === 'http://us%40er:p%3A%2F%C3%A9@px.test:8080');
P({ type: 1, ssl: 'px.test', ssl_port: 8080 }); assert.ok((await K.toolNet(U)).offline); // http en direct, https par proxy : ffmpeg ne sait pas faire
P({ type: 5 }); eq((await K.toolNet(U)).args, ['--proxy=']);
system = { type: 'socks', host: 'fd00::1', port: 9 }; assert.equal((await K.toolNet(U)).env.HTTP_PROXY, 'socks5h://[fd00::1]:9');
system = 'erreur'; await assert.rejects(K.toolNet(U)); system = null;

// --- provenance, cookies, conteneurs ---
assert.equal(K.refererFor('https://a.site.test/v?token=1#x', 'https://cdn.site.test/v'), 'https://a.site.test/v?token=1');
assert.equal(K.refererFor('https://a.site.test/v?token=1#x', 'https://autre.test/v'), 'https://a.site.test/');
assert.equal(K.refererFor('https://u:p@a.site.test/v?token=1', 'http://a.site.test/v'), 'https://a.site.test/');
assert.equal(K.refererFor('about:blank', U), '');
const s = (url, o) => K.streamCookies({ url, ...o });
assert.ok(s('https://cdn.site.test/v', { headers: { Referer: 'https://www.site.test/' } }) && s('https://cdn.site.test/v', { page: 'https://www.site.test/x' }));
assert.ok(!s('https://www.facebook.com/v', { headers: { Referer: 'https://piege.test/' } }) && !s('https://www.facebook.com/v', { page: 'https://piege.test/' }) && !s('https://www.facebook.com/v', {}));
jar.push({ host: '.site.test', name: 'sid', value: 'S', path: '/', isSecure: true, ctx: 0 }, { host: '.site.test', name: 'vu', value: '1', path: '/', ctx: 0 }, { host: '.site.test', name: 'pro', value: 'P', path: '/', ctx: 3 });
assert.match(K.ffCookies('https://cdn.site.test/v', {}), /sid=S[^]*vu=1/);
assert.doesNotMatch(K.ffCookies('http://cdn.site.test/v', {}), /sid=S/);
const oa = K.cookieSpace({ getAttribute: () => '3' });
assert.match(K.ffCookies('https://cdn.site.test/v', oa), /^pro=P/);
assert.notEqual(K.spaceKey(oa), K.spaceKey({}));

// --- nom de fichier : jamais coupé au milieu d'un emoji ---
assert.equal(K.safeName('a'.repeat(119) + '😀 suite'), 'a'.repeat(119) + '😀');

// --- Kaon fermé pendant un téléchargement : question posée, « non » annule la fermeture ---
const quit = (answer) => { const c = { data: false, QueryInterface: () => c }; ctx.Services.prompt = { confirm: (w, t, m) => (quit.m = m, answer) }; ctx.Services.wm = { getMostRecentWindow: () => null }; K.mediaQuitCheck(c); return c.data; };
quit.m = ''; assert.equal(quit(false), false); assert.equal(quit.m, ''); // rien en cours : aucune question
K.media.jobs.push({ state: 'running' }); assert.equal(quit(false), true); assert.match(quit.m, /perdu/); assert.equal(quit(true), false); K.media.jobs.length = 0;

// --- page piégée : titre énorme, liste sans fin ---
const t0 = Date.now(); K.cleanTitle({ title: Array.from({ length: 40000 }, (_, i) => `s${i % 1000}e${i}`).join(' ') }, 'a.test');
assert.ok(Date.now() - t0 < 200, 'titre énorme : trop lent');

// --- serveurs factices ---
const proxied = new Set(), seen = [];
const TYPE = { m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t', mp4: 'video/mp4' };
const web = http.createServer((q, r) => {
  const f = q.url.slice(1).split('?')[0]; seen.push({ f, direct: !proxied.has(q.socket.remotePort), cookie: q.headers.cookie });
  r.on('error', () => {});
  if (f === 'sansfin') { const go = () => { while (!r.destroyed && r.write('x'.repeat(65536))); r.once('drain', go); }; return go(); }
  if (!existsSync(path.join(www, f))) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', TYPE[f.split('.').pop()] || 'text/plain'); r.end(readFileSync(path.join(www, f)));
});
const pipe = (c, port, hello) => { const o = net.connect(port, '127.0.0.1', () => { proxied.add(o.localPort); c.write(hello); c.pipe(o); o.pipe(c); }); o.on('error', () => c.destroy()); };
const socks = net.createServer((c) => { c.on('error', () => {}); c.once('data', () => { c.write(Buffer.from([5, 0])); c.once('data', (b) => pipe(c, b.readUInt16BE(b.length - 2), Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))); }); });
const asked = [];
const prox = http.createServer((q, r) => { // proxy HTTP avec identifiant ; « video.invalid » y désigne le serveur local
  if (!q.headers['proxy-authorization']) { r.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="x"' }); return r.end(); }
  asked.push(q.url);
  const o = http.get({ port: web.address().port, path: new URL(q.url).pathname }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
  o.on('socket', (k) => k.on('connect', () => proxied.add(k.localPort)));
}).on('connect', (q, c) => { asked.push(q.url); c.end('HTTP/1.1 502 x\r\n\r\n'); });
const on = (x) => new Promise((ok) => x.listen(0, '127.0.0.1', () => ok(x.address().port)));
const wp = await on(web), sp = await on(socks), pp = await on(prox), W = `http://127.0.0.1:${wp}/`;
assert.equal((await K.siteText(W + 'sansfin')).length, 2 * 1024 * 1024);

if (!tools) console.log('yt-dlp et ffmpeg absents (KAON_MEDIA) : essais réels sautés');
else {
  const FF = path.join(TOOLS, 'ffmpeg', 'ffmpeg.exe');
  Object.assign(ctx, { YT: path.join(TOOLS, 'yt-dlp.exe'), FD: path.join(TOOLS, 'ffmpeg') });
  ctx.Subprocess.call = (o) => start({ ...o, command: /yt-dlp\.exe$/.test(o.command) ? ctx.YT : /ffmpeg\.exe$/.test(o.command) ? FF : o.command, arguments: o.arguments.map((a) => (a === path.join(tmp, 'kaon-media', 'ffmpeg') ? ctx.FD : a)) });
  const ff = (...a) => { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { cwd: www }); assert.equal(r.status, 0, String(r.stderr)); };
  ff('-f', 'lavfi', '-i', 'testsrc=s=320x180:d=4:r=10', '-c:v', 'libx264', '-g', '10', '-hls_time', '2', '-hls_playlist_type', 'vod', 'v.m3u8');
  ff('-f', 'lavfi', '-i', 'sine=d=4', '-c:a', 'aac', '-hls_time', '2', '-hls_playlist_type', 'vod', 'a.m3u8');
  ff('-f', 'lavfi', '-i', 'testsrc=s=320x180:d=4:r=10', '-c:v', 'libx264', 'v.mp4'); ff('-f', 'lavfi', '-i', 'sine=d=4', '-c:a', 'aac', 'a.mp4');
  const put = (f, t) => fs.writeFile(path.join(www, f), t), EXT = '#EXTM3U\n#EXT-X-TARGETDURATION:5\n';
  await put('master.m3u8', '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="VF",LANGUAGE="fr",DEFAULT=YES,URI="a.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=320x180,CODECS="avc1.64000c,mp4a.40.2",AUDIO="a"\nv.m3u8\n');
  await put('protege.m3u8', EXT + '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k.bin"\n#EXTINF:2,\nv0.ts\n#EXT-X-ENDLIST\n');
  await put('direct.m3u8', EXT + '#EXT-X-MEDIA-SEQUENCE:7\n#EXTINF:2,\nv0.ts\n');
  const win = { priv: true, __kaonTor: false }, b = { priv: true, getAttribute: () => null };
  // un téléchargement complet par le vrai mediaRun ; more : champs posés par mediaDownload
  const go = async (file, isTor, more = {}) => {
    seen.length = calls.length = 0; win.__kaonTor = isTor; torWins = isTor ? [win] : [];
    const id = await K.mediaStart(win, b, { url: /^http/.test(file) ? file : W + file, preset: 'best', title: 'essai ' + K.media.nextId }), j = K.media.jobs.find((x) => x.id === id);
    Object.assign(j, { stream: true }, more);
    for (const end = Date.now() + 90000; ['queued', 'preparing', 'running'].includes(j.state);) { assert.ok(Date.now() < end, file + ' : trop long'); await new Promise((r) => setTimeout(r, 50)); }
    return j;
  };
  const streams = (f) => String(spawnSync(FF, ['-hide_banner', '-i', f]).stderr).match(/Stream .*?(Video|Audio):/g) || [];
  K.tor.socks = sp; P({ type: 0 });
  for (const [label, isTor, conf] of [['Tor', true, { type: 0 }], ['proxy SOCKS', false, { type: 1, socks: '127.0.0.1', socks_port: sp }]]) {
    P(conf);
    if (!isTor) ctx.Services.prefs.getStringPref = (k, d) => prefs[k] ?? d;
    // les exceptions habituelles viseraient notre serveur local : autre nom, résolu par le proxy
    const at = isTor ? '' : `http://video.invalid:${wp}/`;
    let j = await go(at + 'master.m3u8', isTor);
    assert.equal(j.state, 'done', label + ' : ' + j.error);
    assert.equal(streams(j.file).length, 2, label + ' : image et son réunis');
    assert.ok(seen.length && seen.every((x) => !x.direct), label + ' : requête en direct ' + JSON.stringify(seen));
    for (const f of ['protege.m3u8', 'direct.m3u8']) {
      j = await go(at + f, isTor);
      assert.equal(j.error, K.BLOCKED_BY_PROXY, label + ', ' + f);
      assert.ok(seen.length && seen.every((x) => !x.direct), label + ', ' + f + ' : requête en direct');
    }
    const pair = { video: { url: (at || W) + 'v.mp4' }, audio: { url: (at || W) + 'a.mp4' } };
    j = await go(at + 'v.mp4', isTor, pair);
    assert.ok(j.state === 'error' && /sans révéler votre adresse/.test(j.error) && !seen.length, label + ' : image et son séparés');
  }
  eq(await K.streamThumb({ url: `http://video.invalid:${wp}/v.mp4`, type: 'MP4' }, {}), { img: '', duration: 0 }); assert.ok(!seen.length); // aperçu : rien par SOCKS
  // proxy HTTP avec identifiant : yt-dlp, flux confiés à ffmpeg, ffmpeg seul
  logins = [{ origin: `moz-proxy://127.0.0.1:${pp}`, username: 'us@er', password: 'p:ss' }];
  P({ type: 1, http: '127.0.0.1', http_port: pp, ssl: '127.0.0.1', ssl_port: pp });
  const V = 'http://video.invalid/';
  for (const [f, more] of [['master.m3u8'], ['v.mp4', { video: { url: V + 'v.mp4' }, audio: { url: V + 'a.mp4' } }]]) {
    const j = await go(V + f, false, more);
    assert.equal(j.state, 'done', 'proxy HTTP, ' + f + ' : ' + j.error); assert.equal(streams(j.file).length, 2);
    assert.ok(seen.length && seen.every((x) => !x.direct));
    assert.ok(!calls.some((c) => c.args.join(' ').includes('p%3Ass')), 'identifiant visible dans la ligne de commande');
  }
  asked.length = 0; await go(V + 'protege.m3u8', false); assert.ok(asked.some((u) => /k\.bin/.test(u)), 'ffmpeg lancé par yt-dlp : pas par le proxy');
  const thumb = await K.streamThumb({ url: V + 'v.mp4', type: 'MP4' }, {}); assert.ok(thumb.img && thumb.hasVideo, 'aperçu par proxy HTTP');
  asked.length = 0; await K.streamThumb({ url: 'https://video.invalid/v.mp4', type: 'MP4' }, {}); assert.deepEqual([...asked], ['video.invalid:443']);
  logins = []; assert.match((await go(V + 'master.m3u8', false)).error, /Le proxy demande un identifiant/);
  // site exempté et connexion directe
  seen.length = 0; await go('v.mp4', false); assert.ok(seen.some((x) => x.f === 'v.mp4' && x.direct), 'exception du proxy ignorée');
  P({ type: 0 }); assert.equal((await go('master.m3u8', false)).state, 'done');
  // « Effacer les terminés » : un travail en erreur dont le nom a été repris n'efface jamais la vidéo réussie
  const bad = await go('absent.m3u8', false, { title: 'même nom' }); assert.equal(bad.state, 'error');
  const good = await go('master.m3u8', false, { title: 'même nom' }); assert.equal(good.state, 'done'); assert.equal(path.basename(good.file), 'même nom.mp4');
  await K.removeParts(bad); assert.ok(existsSync(good.file), 'vidéo réussie effacée');
  // morceau HLS manquant : erreur, jamais une vidéo trouée marquée « Terminé »
  await put('troue.m3u8', EXT + '#EXTINF:2,\nv0.ts\n#EXTINF:2,\nmanque.ts\n#EXT-X-ENDLIST\n');
  assert.equal((await go('troue.m3u8', false)).state, 'error');
  // Tor activé après coup : une nouvelle tentative ne part plus en direct
  const j = await go('absent.m3u8', false); assert.equal(j.state, 'error');
  seen.length = 0; torWins = [win]; j.state = 'queued'; await K.mediaRun(j); assert.ok(j.tor && seen.length && seen.every((x) => !x.direct), 'nouvelle tentative en direct');
}
rmSync(tmp, { recursive: true, force: true });
console.log('OK');
// sortie différée : un process.exit immédiat fait planter libuv sous Windows (requête « sansfin » encore en fermeture), code 127
setTimeout(() => process.exit(0), 200);
