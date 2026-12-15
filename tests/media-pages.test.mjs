// Vérifie le nettoyage des titres, le tri des listes et le repérage des anciens flux, sans navigateur : node tests/media-pages.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL('../overlay/browser/extensions/kaon-core/extension/experiments/modules/' + f, import.meta.url), 'utf8').replace("'use strict';", '');
const { cleanTitle, pickLists, media, staleStream, pageKey, pageVideos, releaseName, playerName } = vm.runInNewContext(read('media.js') + read('media-pages.js') + ';({ cleanTitle, pickLists, media, staleStream, pageKey, pageVideos, releaseName, playerName })', { Services: { io: { newURI: (u) => new URL(u) }, eTLD: { getBaseDomainFromHost: (h) => h.split('.').slice(-2).join('.') } }, URL, setTimeout });

// titres
const name = (pi, host = 'www.monsite.tv') => cleanTitle(typeof pi === 'string' ? { title: pi } : pi, host);
for (const [raw, want] of [
  ['Naruto - Épisode 5 - MonSite', 'Naruto - Épisode 5'],
  ['Naruto streaming épisode 5 VF', 'Naruto - épisode 5'],
  ['Épisode 5 - Naruto | MonSite', 'Naruto - Épisode 5'],
  ['Voir Naruto Saison 2 Épisode 5 en streaming VF', 'Naruto Saison 2 Épisode 5'],
  ['Breaking Bad - S01E05 - Gray Matter - MonSite', 'Breaking Bad - S01E05'],
  ['Voir Spider-Man : Brand New Day (2026) en streaming VF — MonSite', 'Spider-Man : Brand New Day (2026)'],
  ['Big Buck Bunny.mp4', 'Big Buck Bunny'],
  ['Série X - Épisode 3 - MonSite', 'Série X - Épisode 3'], ['Regarder Naruto - Épisode 5 - Super Anime', 'Naruto - Épisode 5'],
  ['index', ''], ['1080p', ''], ['.mp4', ''], ['index.html', ''], ['Épisode 5', ''],
]) assert.equal(name(raw), want, raw);
assert.equal(name('Naruto - Épisode 5', 'naruto.tv'), 'Naruto - Épisode 5'); // site du même nom que la série
assert.equal(name({ og: 'Naruto', title: 'Naruto - Épisode 5 - MonSite' }), 'Naruto - Épisode 5');
// le cadre intégré ne gagne que si la page ne dit rien
assert.equal(name({ title: 'Naruto - Épisode 5', frameTitles: ['Gagnez un téléphone dernier modèle en répondant à trois questions'] }), 'Naruto - Épisode 5');
assert.equal(name({ title: 'MonSite', frameTitles: ['JW Player', 'Le Grand Film (2024)'] }), 'Le Grand Film (2024)');
assert.equal(name({ title: 'index', url: 'https://monsite.tv/film/le-grand-film-2024.html' }), 'Le Grand Film (2024)');

// vrai nom donné par le lecteur intégré
const LOKI = 'Loki.S02E06.FiNAL.VOSTFR.VF2.1080p.WEB-DL.H264-FTMVHD';
for (const [raw, want] of [[LOKI + '.mp4', LOKI], ['Watch ' + LOKI + ' - Vidoza', LOKI], ['https://c.test/v/' + LOKI + '.mp4?token=a', LOKI], ['Inception.2010.MULTi.1080p.mkv', 'Inception.2010.MULTi.1080p'],
  ['https://cdn-2024.test/hls/a-b-1080p/index.m3u8', ''], ['Loki - Saison 2', ''], ['Watch Loki S02E06 FiNAL VOSTFR VF2 1080p WEB-DL H264-FTMVHD mp4 - Uqload', 'Loki S02E06 FiNAL VOSTFR VF2 1080p WEB-DL H264-FTMVHD'], ['Voir Loki S02E06 gratuit', ''], ['2024-11-25', ''], ['jquery.min-3.2.1', '']]) assert.equal(releaseName(raw), want, raw);
const inFrame = (pi, top) => playerName({ frame: 'https://www.vidoza.net/embed-a.html', ...pi }, top);
assert.equal(inFrame({ title: 'Vidoza', texts: [LOKI] }), LOKI);
assert.equal(inFrame({ title: 'Loki S02E06 - Vidoza' }), 'Loki S02E06');
assert.equal(inFrame({ player: 'Loki : épisode 6', title: 'x' }), 'Loki : épisode 6');
assert.equal(inFrame({ title: 'Gagnez un téléphone' }), ''); // publicité : le nom de la page reste
assert.equal(inFrame({ texts: [LOKI, LOKI.replace('E06', 'E05')] }, true), ''); // liste de fichiers : impossible de choisir

// listes
const H = (url, at, more) => ({ url: 'https://c.test/' + url, type: 'HLS', at, ...more });
const urls = (l) => l.map((s) => s.url.slice(15));
let r = pickLists([H('v/master.m3u8?token=a', 1, { heights: [720] }), H('v/720.m3u8?token=a', 2), H('v/master.m3u8?token=b', 3), H('v/720.m3u8?token=b', 4)]);
assert.deepEqual([...urls(r.list)], ['v/master.m3u8?token=b']);
assert.equal(r.hidden.length, 3);
r = pickLists([H('master.m3u8?id=5', 1), H('master.m3u8?id=6', 2), { url: 'https://c.test/a.mp4', type: 'MP4' }]);
assert.equal(r.list.length, 3);

// navigation interne
const tab = {}, now = Date.now();
assert.ok(!staleStream({ at: 1 }, tab));
media.moved.set(tab, { at: now });
assert.ok(staleStream({ at: now - 60000 }, tab));
assert.ok(!staleStream({ at: now - 1000 }, tab)); // demandé juste avant le changement d'adresse
assert.ok(staleStream({ at: now - 60000, live: now + 500 }, tab)); // dernier morceau en route
assert.ok(!staleStream({ at: now - 60000, live: now + 9000 }, tab)); // toujours en lecture
assert.equal(pageKey('https://a.test/v?t=5&id=1#x'), pageKey('https://a.test/v?id=1&t=90'));
assert.notEqual(pageKey('https://a.test/v?id=1'), pageKey('https://a.test/v?id=2'));

// ordre des vidéos : publicité déclassée mais gardée ; une vidéo courte seule reste la première
const page = (...videos) => { const l = videos.map((v) => ({ currentWindowGlobal: { getActor: () => ({ sendQuery: async () => ({ frame: v.frame || 'https://lecteur.test/', videos: [v] }) }) } })); return { browsingContext: { getAllBrowsingContextsInSubtree: () => l } }; };
const main = { src: 'main', area: 5e5, playing: false, duration: 1400 }, pub = { src: 'pub', area: 5e4, playing: true, duration: 15 };
assert.deepEqual([...(await pageVideos(page(pub, main)))].map((v) => v.src), ['main', 'pub']);
assert.equal((await pageVideos(page({ ...pub, area: 5e5 }, { ...main, area: 1e5 })))[0].src, 'pub');
console.log('OK');
process.exit(0); // minuteries des attentes encore en cours
