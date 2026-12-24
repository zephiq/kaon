'use strict';
// Lecteur Kaon : lit la vidéo repérée par le téléchargeur, par-dessus la page, sans charger le site.
const K = typeof browser === 'object' ? browser.kaon : null; // sans l'API, la lecture marche quand même (pas de téléchargement)
if (K) KaonTheme.live(K);
const $ = (id) => document.getElementById(id), v = $('v');
const q = new URLSearchParams(location.search), tabId = +q.get('tab'), src = q.get('src') || '';
const web = (u) => /^https?:\/\//i.test(u || '');
let sources = [];
try { sources = JSON.parse(q.get('q') || '[]').filter((x) => web(x?.u)); } catch {}
if (!sources.some((x) => x.u === src)) sources.unshift({ u: src, l: 'Qualité du flux' });
document.title = q.get('t') || 'Lecteur Kaon';
let msgTimer = 0;
const msg = (t, short) => { clearTimeout(msgTimer); $('msgText').textContent = t; $('msgActs').hidden = !!short; $('msgDl').hidden = !K || !web(cur); $('msg').hidden = !t; $('msg').classList.toggle('toast', !!short); if (short) msgTimer = setTimeout(msg, 6000, ''); }; // short : s'efface tout seul
const tabView = q.get('tab_view') === '1'; // lecteur ouvert dans un onglet, pas dans le cadre
const REFUSED = 'Le site refuse de fournir la vidéo hors de sa page. Essayez le bouton Télécharger.';
const PLAIN = 'Cette vidéo n’est pas servie en connexion sécurisée (https) : le lecteur ne peut pas l’ouvrir. Essayez le bouton Télécharger.';

// --- source et qualité (la position de lecture est gardée au changement) ---
// flux HLS : hls.js (qualités, langues audio et sous-titres du site) ; fichiers simples : lecteur natif
let hls = null, cur = src; // cur : adresse chargée
let pend = null; // position et lecture à rétablir quand les métadonnées arrivent ({ t, play }) ; non nul = chargement en cours
const imported = []; // pistes de sous-titres importées par l'utilisateur
const isHls = (u) => u === src && q.get('hls') === '1' || /\.m3u8(\?|#|$)/i.test(u);
function load(u, keep) {
  if (!web(u)) return msg('Adresse de vidéo invalide.');
  // deux changements rapprochés : la position en attente compte, pas celle (nulle) de la vidéo en train de charger
  pend = keep ? pend || { t: v.currentTime, play: !v.paused } : { t: Math.max(0, +q.get('at') || 0), play: true };
  cur = u; msg(''); $('spin').hidden = false;
  if (hls) { hls.destroy(); hls = null; }
  if (isHls(u)) {
    if (!window.Hls?.isSupported()) { $('spin').hidden = true; return msg('Ce flux ne peut pas être lu ici. Essayez le bouton Télécharger.'); }
    const h = hls = new Hls({ enableWorker: false, renderTextTracksNatively: true, startPosition: pend.t || -1 }); // pas de worker : la politique des pages d'extension refuse les blob:
    let recovered = 0;
    h.on(Hls.Events.MANIFEST_PARSED, () => { listLevels(); listAudio(); listSubs(); });
    h.on(Hls.Events.AUDIO_TRACKS_UPDATED, listAudio); h.on(Hls.Events.AUDIO_TRACK_SWITCHED, listAudio);
    h.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, listSubs);
    // piste activée par le flux lui-même (sous-titres par défaut) : le menu dit la vérité
    h.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (e, d) => { const s = $('subs'); if (d.id >= 0 && s.value[0] !== 'i') { s.value = 'h' + d.id; redraw.subs(); } });
    h.on(Hls.Events.ERROR, (e, d) => {
      if (!d.fatal) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && recovered++ < 3) { pend ||= { t: v.currentTime, play: !v.paused }; return h.recoverMediaError(); }
      // coupure réseau en pleine lecture : on reprend au retour de la connexion ou au prochain clic sur lecture
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR && v.played.length) {
        $('spin').hidden = true; msg('Connexion interrompue. La lecture reprendra au retour de la connexion.');
        const again = () => { if (hls !== h) return; removeEventListener('online', again); v.removeEventListener('play', again); msg(''); h.startLoad(); };
        addEventListener('online', again); v.addEventListener('play', again);
        return;
      }
      $('spin').hidden = true; msg(REFUSED);
    });
    h.loadSource(u); h.attachMedia(v);
  } else v.src = u;
}
v.addEventListener('loadedmetadata', async () => {
  const p = pend; pend = null;
  if (!hls) listAudio();
  if (!p) return;
  if (p.t && isFinite(v.duration)) v.currentTime = Math.min(p.t, Math.max(0, v.duration - 1));
  // la question de reprise passe avant la lecture ; réponse lente : la lecture démarre, la carte la mettra en pause
  await Promise.race([resumeInit(), new Promise((ok) => setTimeout(ok, 800))]);
  if (p.play && $('resume').hidden) v.play().catch(() => {});
});
v.onerror = () => { if (!hls) { $('spin').hidden = true; msg(/^http:/i.test(cur) ? PLAIN : REFUSED); } };
for (const s of sources) $('quality').add(new Option(s.l || 'Qualité', s.u));
$('quality').value = src; $('qRow').hidden = sources.length < 2;
function listLevels() {
  const lv = hls.levels || [];
  if (lv.length < 2 && sources.length > 1) return; // une adresse par qualité : la liste de départ reste la bonne
  $('quality').replaceChildren(new Option('Automatique', '-1'), ...lv.map((l, i) => new Option(l.height ? l.height + 'p' : Math.round((l.bitrate || 0) / 1000) + ' kb/s', i)).reverse());
  $('quality').value = '-1'; $('qRow').hidden = lv.length < 2;
}
$('quality').onchange = () => { const x = $('quality').value; if (web(x)) load(x, true); else if (hls) hls.currentLevel = +x; };

// --- langues audio ---
// nom de piste parlant, sinon la langue en toutes lettres (« audio_2 » + « fra » → « Français »)
const langName = (c) => { try { const n = new Intl.DisplayNames(['fr'], { type: 'language' }).of(c); return n && n !== c ? n[0].toUpperCase() + n.slice(1) : ''; } catch { return ''; } };
const trackName = (a, i) => { const n = a.name || a.label || '', l = a.lang || a.language || ''; return (n && !/^(audio|track|piste)?[ _-]?\d*$/i.test(n) ? n : '') || langName(l) || l || 'Piste ' + (i + 1); };
function listAudio() {
  const list = hls ? hls.audioTracks : [...(v.audioTracks || [])];
  if (!list || list.length < 2) { $('aRow').hidden = true; return; }
  $('audio').replaceChildren(...list.map((a, i) => new Option(trackName(a, i), i)));
  $('audio').value = hls ? hls.audioTrack : list.findIndex((a) => a.enabled); $('aRow').hidden = false;
}
$('audio').onchange = () => { const i = +$('audio').value; if (hls) hls.audioTrack = i; else [...v.audioTracks].forEach((a, k) => { a.enabled = k === i; }); };

// --- sous-titres : ceux du site (HLS ou fichier) + fichiers importés (.srt converti en WebVTT) ---
function listSubs() {
  const cur = $('subs').value, opts = [new Option('Désactivés', '')];
  if (hls) hls.subtitleTracks.forEach((t, i) => opts.push(new Option(t.name || t.lang || 'Piste ' + (i + 1), 'h' + i)));
  else [...v.textTracks].forEach((t, i) => { if (!imported.includes(t)) opts.push(new Option(t.label || t.language || 'Piste ' + (i + 1), 'n' + i)); });
  imported.forEach((t, i) => opts.push(new Option(t.label + ' (importé)', 'i' + i)));
  $('subs').replaceChildren(...opts);
  if ([...$('subs').options].some((o) => o.value === cur)) $('subs').value = cur;
}
// commandes affichées : sous-titres remontés au-dessus de la barre (sauf ceux que le site place lui-même)
const lifted = new WeakSet();
function liftSubs() {
  const up = !stage.classList.contains('idle'), line = up ? Math.max(50, 100 - 9000 / (v.clientHeight || 720)) : 'auto'; // barre : 90 px
  for (const t of v.textTracks) for (const c of t.activeCues || []) {
    if ((c.line !== 'auto' && !lifted.has(c)) || c.line === line) continue;
    lifted.add(c);
    c.snapToLines = !up; c.lineAlign = up ? 'end' : 'start'; c.line = line;
  }
}
v.textTracks.onaddtrack = (e) => { e.track.addEventListener('cuechange', liftSubs); if (!hls) listSubs(); };
$('subs').onchange = () => {
  const val = $('subs').value, kind = val[0], i = +val.slice(1);
  if (hls) hls.subtitleTrack = kind === 'h' ? i : -1;
  [...v.textTracks].forEach((t, k) => { if (!hls || imported.includes(t)) t.mode = (kind === 'n' && k === i) || (kind === 'i' && imported[i] === t) ? 'showing' : 'disabled'; });
};
const srtToVtt = (s) => 'WEBVTT\n\n' + s.replace(/\r/g, '').replace(/^\uFEFF/, '').replace(/(\d{1,2}):(\d\d):(\d\d),(\d{3})/g, (m, h, ...x) => `${h.padStart(2, '0')}:${x[0]}:${x[1]}.${x[2]}`);
$('importSubs').onclick = () => $('subFile').click();
$('subFile').onchange = async () => {
  const f = $('subFile').files[0]; $('subFile').value = ''; if (!f) return;
  if (f.size > 5e6) return msg('Fichier de sous-titres trop gros.', true);
  const raw = await f.arrayBuffer(); let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { text = new TextDecoder('windows-1252').decode(raw); } // vieux .srt français
  if (!/^\uFEFF?WEBVTT/.test(text)) { if (!/-->/.test(text)) return msg('Ce fichier ne contient pas de sous-titres lisibles.', true); text = srtToVtt(text); }
  const tr = Object.assign(document.createElement('track'), { kind: 'subtitles', label: f.name.replace(/\.(srt|vtt)$/i, ''), src: URL.createObjectURL(new Blob([text], { type: 'text/vtt' })) });
  v.append(tr); imported.push(tr.track);
  listSubs(); choose('subs', 'i' + (imported.length - 1));
};
$('subSize').onchange = () => document.body.style.setProperty('--cue', $('subSize').value);

// --- commandes du lecteur ---
const ICON = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  back: '<path d="M12 4.5a8 8 0 1 1-8 8M14.5 1.5l-3 3 3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="15.4" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor">10</text>',
  fwd: '<path d="M12 4.5a8 8 0 1 0 8 8M9.5 1.5l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><text x="12" y="15.4" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor">10</text>',
  left: '<path d="M11 6 5 12l6 6M19 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="m13 6 6 6-6 6M5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  vol1: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  vol2: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor"/><path d="m16 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  lang: '<path d="M5 4h14a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 19 17h-6.5L8 21v-4H5a2.5 2.5 0 0 1-2.5-2.5v-8A2.5 2.5 0 0 1 5 4zM6.5 9h5M14.5 9h3M6.5 12.5h3M12.5 12.5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  set: '<path d="M3.5 7.5H12M18 7.5h2.5M3.5 16.5H6M12 16.5h8.5M18 7.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM12 16.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  dl: '<path d="M12 4v10.5M7.5 10.5 12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  ok: '<path d="m7 12.5 3.5 3.5 6.5-7.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  err: '<path d="M12 6.5v7M12 17.2v.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  pip: '<path d="M20.5 9.5v-3a2 2 0 0 0-2-2h-13a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2H9M14 13.5h6.5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H14a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  tab: '<path d="M14 4h6v6M20 4l-9 9M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  exit: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
};
const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const fmt = (t) => { if (t === Infinity) return 'Direct'; t = Math.max(0, Math.floor(t || 0)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const stage = $('stage');
for (const [b, n] of [['bBack', 'back'], ['bFwd', 'fwd'], ['bLang', 'lang'], ['bSet', 'set'], ['bPip', 'pip'], ['bTab', 'tab'], ['dlIn', 'dl']]) $(b).innerHTML = svg(n);

// lecture / pause, avec l'animation au centre
const flash = (n) => { const f = $('flash'); f.innerHTML = svg(n); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); };
const toggle = () => { if (v.paused) { v.play().catch(() => {}); flash('play'); } else { v.pause(); flash('pause'); } };
const sync = () => { $('bPlay').innerHTML = svg(v.paused ? 'play' : 'pause'); $('bPlay').setAttribute('aria-label', v.paused ? 'Lecture' : 'Pause'); };
v.addEventListener('play', sync); v.addEventListener('pause', sync); sync();
$('bPlay').onclick = toggle;
v.onclick = () => { if (!closePops()) toggle(); };
v.ondblclick = () => full();

// avance / recul, avec l'animation sur le côté (les secondes s'additionnent en cas d'appuis rapides)
let seekSum = 0, seekTimer = 0;
function seek(d) {
  if (!isFinite(v.duration)) return;
  v.currentTime = Math.max(0, Math.min(v.duration - 0.1, v.currentTime + d));
  seekSum = Math.sign(seekSum) === Math.sign(d) ? seekSum + d : d;
  const el = d < 0 ? $('seekL') : $('seekR');
  el.firstElementChild.innerHTML = svg(d < 0 ? 'left' : 'right') + (seekSum > 0 ? '+' : '−') + Math.abs(seekSum) + ' s';
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  clearTimeout(seekTimer); seekTimer = setTimeout(() => { seekSum = 0; }, 700);
  wake();
}
$('bBack').onclick = () => seek(-10); $('bFwd').onclick = () => seek(10);

// volume
let lastVol = 0.5; // dernier volume audible, rendu quand on remet le son depuis 0 %
const volPct = () => (v.muted ? 0 : Math.round(v.volume * 100)); // entier : 0,05 × n n'a pas de reste flottant
const syncVol = () => {
  const p = volPct(), off = !p;
  if (v.volume > 0) lastVol = v.volume;
  $('bMute').innerHTML = svg(off ? 'mute' : p <= 50 ? 'vol1' : 'vol2'); $('vol').value = off ? 0 : v.volume;
  $('bMute').title = (off ? 'Remettre le son' : 'Couper le son') + ' (M)'; $('bMute').setAttribute('aria-label', off ? 'Remettre le son' : 'Couper le son');
};
v.addEventListener('volumechange', syncVol); syncVol();
const toggleMute = () => { if (volPct()) v.muted = true; else { if (!Math.round(v.volume * 100)) v.volume = Math.max(lastVol, 0.25); v.muted = false; } };
$('bMute').onclick = toggleMute;
$('vol').oninput = () => { v.volume = +$('vol').value; v.muted = !v.volume; };
$('vol').onpointerup = () => $('vol').blur(); // sinon le curseur garde le clavier et les raccourcis ne répondent plus

// temps, progression, mémoire tampon, chargement
v.addEventListener('timeupdate', () => {
  $('now').textContent = fmt(v.currentTime); $('dur').textContent = ' / ' + fmt(v.duration);
  $('played').style.width = (v.duration ? (v.currentTime / v.duration) * 100 : 0) + '%';
  $('track').setAttribute('aria-valuenow', Math.floor(v.currentTime)); $('track').setAttribute('aria-valuetext', fmt(v.currentTime));
});
v.addEventListener('durationchange', () => $('track').setAttribute('aria-valuemax', isFinite(v.duration) ? Math.floor(v.duration) : 0));
v.addEventListener('progress', () => {
  const b = v.buffered; let end = 0; // la zone chargée autour de la position, pas la dernière de la liste
  for (let i = 0; i < b.length; i++) if (b.start(i) <= v.currentTime + 0.5) end = b.end(i);
  if (v.duration) $('buf').style.width = (end / v.duration) * 100 + '%';
});
v.addEventListener('waiting', () => { $('spin').hidden = false; });
for (const e of ['playing', 'canplay', 'seeked', 'pause']) v.addEventListener(e, () => { $('spin').hidden = true; });

// barre de progression : clic, glisser, survol avec le temps et une image de ce moment
const at = (e) => { const r = $('track').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
let drag = false;
$('track').onpointerdown = (e) => { if (e.button) return; drag = true; $('track').setPointerCapture(e.pointerId); if (isFinite(v.duration)) v.currentTime = at(e) * v.duration; };
$('track').onpointerup = $('track').onlostpointercapture = () => { drag = false; wake(); }; // geste interrompu par le système compris
$('track').onpointermove = (e) => {
  if (!(v.duration > 0 && isFinite(v.duration))) return;
  const p = at(e), t = p * v.duration;
  if (drag) v.currentTime = t;
  const tip = $('tip'), w = $('track').clientWidth;
  tip.hidden = false; tip.style.left = Math.max(84, Math.min(w - 84, p * w)) + 'px';
  $('tipTime').textContent = fmt(t);
  preview(t);
};
$('track').onpointerleave = () => { if (!drag) $('tip').hidden = true; };
$('track').onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); seek(e.key === 'ArrowLeft' ? -5 : 5); } };

// image d'aperçu : une seconde vidéo muette, sans affichage, déplacée au moment survolé puis dessinée.
// Créée au premier survol seulement : sans survol, aucune seconde connexion au site.
let pv = null, pvReady = false, pvBusy = false, pvWant = -1;
const cv = $('tipImg'), cx = cv.getContext('2d');
const pvFail = () => { pvReady = false; cv.hidden = true; }; // aperçu impossible : le temps seul
const pvGo = () => { pvBusy = true; pv.currentTime = pvWant; pvWant = -1; };
function previewSource() {
  pv = Object.assign(document.createElement('video'), { muted: true, preload: 'metadata' });
  pv.addEventListener('error', pvFail);
  pv.addEventListener('loadeddata', () => { pvReady = true; if (pvWant >= 0) pvGo(); }, { once: true });
  pv.addEventListener('seeked', () => {
    pvBusy = false;
    try { cx.drawImage(pv, 0, 0, cv.width, cv.height); cv.hidden = false; } catch { cv.hidden = true; } // image refusée par le site : le temps seul
    if (pvWant >= 0) pvGo();
  });
  if (!hls) { pv.src = v.currentSrc || cur; return; }
  // mémoire tampon réduite au minimum : sinon l'aperçu télécharge des minutes de vidéo en double
  const h = new Hls({ enableWorker: false, startLevel: 0, maxBufferLength: 2, maxMaxBufferLength: 4, maxBufferSize: 0, backBufferLength: 0 });
  h.on(Hls.Events.MANIFEST_PARSED, () => { h.loadLevel = 0; });
  h.on(Hls.Events.ERROR, (e, d) => { if (d.fatal) { h.destroy(); pvFail(); } });
  h.loadSource(cur); h.attachMedia(pv);
}
function preview(t) {
  pvWant = t;
  if (!pv) { if (!pend) previewSource(); } else if (pvReady && !pvBusy) pvGo(); // une recherche à la fois : la dernière position demandée suit
}

// réveil des commandes : masquées après 3 s sans bouger pendant la lecture
let idle = 0;
function wake() { stage.classList.remove('idle'); liftSubs(); clearTimeout(idle); idle = setTimeout(() => { if (!v.paused && $('langPop').hidden && $('setPop').hidden && !drag) { stage.classList.add('idle'); liftSubs(); } }, 3000); }
stage.onpointermove = wake; v.addEventListener('pause', wake); v.addEventListener('play', wake); document.addEventListener('focusin', wake); wake();

// menus Langue et Réglages
const pops = [['bLang', 'langPop'], ['bSet', 'setPop']];
const focusIn = (el) => { const l = [...el.querySelectorAll('button')].filter((x) => x.offsetParent); (l.find((x) => x.getAttribute('aria-checked') === 'true') || l[0])?.focus(); };
function closePops() { let was = false; for (const [b, p] of pops) { if (!$(p).hidden) was = true; $(p).hidden = true; $(b).setAttribute('aria-expanded', 'false'); } if (was) { wake(); K?.playerMenu(false); } return was; }
for (const [b, p] of pops) $(b).onclick = (e) => { e.stopPropagation(); const o = $(p).hidden; closePops(); $(p).hidden = !o; $(b).setAttribute('aria-expanded', String(o)); if (o) { setView(); focusIn($(p)); K?.playerMenu(true); } };
// Réglages : lignes principales, ou la sous-liste Qualité (la vitesse est affichée dans les lignes principales)
function setView(sub) {
  $('setMain').hidden = !!sub;
  $('qualitySub').hidden = !sub;
}
for (const b of document.querySelectorAll('[data-sub]')) b.onclick = () => { setView(b.dataset.sub); focusIn($(b.dataset.sub + 'Sub')); };
const backToSet = () => { setView(); $('qRow').focus(); };
for (const b of document.querySelectorAll('.back')) b.onclick = backToSet;
// vitesse par défaut aussi : le navigateur y revient à chaque changement de source
$('rate').onchange = () => { v.defaultPlaybackRate = v.playbackRate = +$('rate').value; };

// listes à coches : boutons dessinés par Kaon, reflets des <select> cachés qui portent la logique
const redraw = {};
const choose = (id, val) => { $(id).value = val; $(id).dispatchEvent(new Event('change')); };
function mirror(id) {
  const sel = $(id), box = $(id + 'List'), val = $(id + 'Val');
  const draw = redraw[id] = () => {
    const had = box.contains(document.activeElement);
    box.replaceChildren(...[...sel.options].map((o) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: o.text });
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(o.selected));
      b.onclick = () => { choose(id, o.value); if (val) backToSet(); };
      return b;
    }));
    if (val) val.textContent = sel.selectedOptions[0]?.text || '';
    if (had) box.querySelector('[aria-checked="true"]')?.focus(); // le clavier reste dans la liste redessinée
  };
  new MutationObserver(draw).observe(sel, { childList: true }); sel.addEventListener('change', draw); draw();
}
for (const id of ['audio', 'subs', 'subSize', 'quality', 'rate']) mirror(id);

// image dans l'image, si le navigateur la propose
if (document.pictureInPictureEnabled) {
  $('bPip').hidden = false;
  $('bPip').onclick = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => msg('Image dans l’image impossible pour le moment.', true));
}

// même lecteur dans un onglet, à la même position ; le cadre est ensuite fermé par l'API
$('bTab').hidden = tabView || !K?.playerTab;
$('bTab').onclick = async () => {
  const play = !v.paused; v.pause();
  try { await K.playerTab({ at: pend ? pend.t : v.currentTime }); } catch (e) { msg(e.message, true); if (play) v.play().catch(() => {}); }
};

// plein écran : celui de la fenêtre dans le cadre (le plein écran DOM n'y est pas permis), celui de la page dans un onglet
let isFull = false, fullTimer = 0;
const showFull = (on) => { isFull = on; $('bFull').innerHTML = svg(on ? 'exit' : 'full'); $('bFull').setAttribute('aria-label', on ? 'Quitter le plein écran' : 'Plein écran'); };
async function full() {
  const want = !isFull, r = !tabView && K ? await K.playerFull(want).catch(() => null) : null;
  if (want && !r) await document.documentElement.requestFullscreen().catch(() => {});
  else if (!want && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  showFull(!!r || !!document.fullscreenElement);
}
showFull(false); $('bFull').onclick = full;
document.addEventListener('fullscreenchange', () => showFull(!!document.fullscreenElement));
// Échap géré par la fenêtre : bouton remis à jour quand la taille est stable (elle passe aussi par des étapes à l'entrée)
addEventListener('resize', () => { clearTimeout(fullTimer); fullTimer = setTimeout(() => { if (isFull && !document.fullscreenElement && innerHeight < screen.height - 40) showFull(false); }, 400); });

// raccourcis clavier
let byTab = false; // focus posé au clavier (:focus-visible ne suffit pas : il apparaît aussi à la première touche après un clic)
document.addEventListener('pointerdown', () => { byTab = false; }, true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') byTab = true;
  if (!$('resume').hidden) return; // carte de reprise : Tab, Entrée et Espace agissent sur ses boutons
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const pop = e.target.closest?.('.pop');
  if (pop && e.target.matches('button') && /^Arrow/.test(e.key)) { // flèches : d'une ligne de menu à l'autre, ← revient des sous-listes
    e.preventDefault();
    if (e.key === 'ArrowLeft' && e.target.closest('#qualitySub')) return backToSet();
    const all = [...pop.querySelectorAll('button')].filter((x) => x.offsetParent);
    return all[(all.indexOf(e.target) + (/Up|Left/.test(e.key) ? -1 : 1) + all.length) % all.length].focus();
  }
  if (e.key === ' ' && e.target.matches?.('button') && (pop || byTab)) return; // bouton choisi au clavier : Espace l'active
  if ( /^(SELECT|INPUT)$/.test(e.target.tagName) && e.key !== 'Escape') return;
  const k = e.key.toLowerCase(), act = {
    ' ': toggle, k: toggle, arrowleft: () => seek(-5), arrowright: () => seek(5), j: () => seek(-10), l: () => seek(10),
    arrowup: () => { v.muted = false; v.volume = Math.min(1, v.volume + 0.05); }, arrowdown: () => { v.volume = Math.max(0, v.volume - 0.05); },
    m: toggleMute, f: full, c: () => { const s = $('subs'); choose('subs', s.options[s.selectedIndex > 0 ? 0 : Math.min(1, s.options.length - 1)].value); },
    escape: () => { const b = $('langPop').hidden ? 'bSet' : 'bLang'; closePops(); $(b).focus(); }
  }[k];
  if (!act) return;
  if (k === 'escape' && $('langPop').hidden && $('setPop').hidden) return; // Échap sans menu ouvert : la fenêtre ferme le lecteur
  e.preventDefault(); e.stopPropagation(); act(); wake();
});

// --- reprise : position gardée par player-resume.js ; sans lui, rien n'est proposé ni gardé ---
const R = window.kaonResume;
let rid = null, asked = false, canSave = false, lastSave = 0;
// une seule fois par lecteur : changer de qualité ne repose pas la question et garde la même identité
async function resumeInit() {
  if (asked || !R) return;
  asked = true;
  try {
    rid = await R.identify({ video: v, src: cur, hls });
    if (!rid) return;
    const p = q.has('at') ? null : await R.get(rid);
    if (p?.at > 0) askResume(p); else canSave = true;
  } catch { canSave = !!rid; }
}
function askResume({ at: t, dur }) {
  closePops(); v.pause();
  $('resumeGo').textContent = 'Reprendre à ' + fmt(t);
  $('resumeBar').style.width = Math.min(100, (t / (dur || v.duration)) * 100 || 0) + '%';
  $('ctl').inert = true; $('resume').hidden = false; $('resumeGo').focus();
  const pick = (to) => {
    $('resume').hidden = true; $('ctl').inert = false; canSave = true;
    if (pend) Object.assign(pend, { t: to, play: true }); else { v.currentTime = to; v.play().catch(() => {}); }
    $('bPlay').focus({ focusVisible: false });
  };
  $('resumeGo').onclick = () => pick(t);
  $('resumeNo').onclick = () => { R.clear(rid).catch(() => {}); pick(0); };
}
$('resume').onmousedown = (e) => { if (!e.target.closest('button')) e.preventDefault(); }; // un clic à côté garde le focus sur la carte
function savePos() {
  // onglet rouvert (session restaurée) : la lecture repart d'ici, pas de la position d'ouverture
  if (tabView && !pend && !v.ended && v.currentTime > 0) { q.set('at', v.currentTime.toFixed(1)); lastSave = Date.now(); history.replaceState(null, '', '?' + q); }
  if (!canSave || pend || v.ended || !(v.currentTime > 0) || !isFinite(v.duration)) return;
  lastSave = Date.now(); R.save(rid, v.currentTime, v.duration).catch(() => {});
}
v.addEventListener('timeupdate', () => { if (!v.paused && Date.now() - lastSave > 5000) savePos(); });
v.addEventListener('pause', savePos); addEventListener('pagehide', savePos);
v.addEventListener('ended', () => { if (canSave) R.clear(rid).catch(() => {}); });

// --- téléchargement de la qualité choisie : progression, fin et échec visibles sur le bouton ---
if (!K) $('dl').hidden = true;
function dlShow(state, pct, text) {
  const b = $('dl'), busy = state === 'busy';
  b.dataset.state = state; b.setAttribute('aria-disabled', String(busy)); b.title = text; b.setAttribute('aria-label', text);
  $('dlArc').setAttribute('stroke-dasharray', pct + ' 100');
  if (busy) $('dlIn').textContent = Math.round(pct) + '%'; else $('dlIn').innerHTML = svg({ done: 'ok', error: 'err' }[state] || 'dl');
}
const dlFail = (t) => { dlShow('error', 100, 'Échec : ' + t + ' (cliquer pour réessayer)'); msg('Téléchargement impossible : ' + t, true); };
$('dl').onclick = async () => {
  if ($('dl').dataset.state === 'busy') return;
  dlShow('busy', 0, 'Téléchargement : préparation…');
  try {
    // HLS : la qualité et la langue choisies ; fichier simple : l'adresse de la qualité choisie
    const lvl = hls && hls.levels[+$('quality').value], a = hls && hls.audioTracks[hls.audioTrack];
    follow(await K.mediaDownload(tabId, { url: cur, stream: true, preset: lvl?.height ? String(lvl.height) : 'best', lang: a?.lang || '', title: q.get('t') || '' }));
  } catch (e) { dlFail(e.message); }
};
const STATE = { queued: 'en attente', preparing: 'préparation…' };
async function follow(id, miss = 0) {
  const j = (await K.mediaJobs().catch(() => [])).find((x) => x.id === id);
  if (!j) return miss < 5 ? setTimeout(follow, 1000, id, miss + 1) : dlShow('', 0, 'Télécharger cette vidéo'); // retiré de la liste
  const pct = Math.max(0, Math.min(100, +j.pct || 0));
  if (['running', 'preparing', 'queued'].includes(j.state)) {
    dlShow('busy', pct, 'Téléchargement : ' + (STATE[j.state] || [Math.round(pct) + ' %', j.speed, j.eta && !/^(NA|Unknown)$/i.test(j.eta) ? 'reste ' + j.eta : ''].filter(Boolean).join(' · ')));
    setTimeout(follow, 1000, id);
  } else if (j.state === 'done') { dlShow('done', 100, 'Téléchargé : dans votre dossier Téléchargements'); msg('Téléchargement terminé : dans votre dossier Téléchargements.', true); }
  else if (j.state === 'error') dlFail(j.error || 'erreur inconnue');
  else dlShow('', 0, 'Télécharger cette vidéo'); // annulé
}

$('msgRetry').onclick = () => location.reload();
$('msgDl').onclick = () => $('dl').click();
load(src);
