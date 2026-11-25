'use strict';
// Panneau du téléchargeur (mise en page de l'ancien Kaon) : vidéo de la page analysée par yt-dlp, flux repérés
// regroupés (qualités d'une même vidéo, image + son séparés), téléchargements en direct.
const K = browser.kaon;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== '')); return e; };
const size = (n) => (!n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n > 1e6 ? (n / 1e6).toFixed(0) + ' Mo' : (n / 1e3).toFixed(0) + ' Ko');
const dur = (s) => { s = Math.round(s || 0); if (!s) return ''; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const STATE = { queued: 'En attente', preparing: 'Préparation…', running: 'Téléchargement', done: 'Terminé', error: 'Échec', cancelled: 'Annulé' };
const DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
let tabId, info = null, analysis = null;
const previews = new Map(); // url du flux → { img, duration, height, hasVideo, hasAudio }

function goButton(onclick) { const b = el('button', { className: 'go', title: 'Télécharger' }); b.innerHTML = DL_ICON; b.onclick = onclick; return b; }
function row({ thumb, icon = '🎞', badge, name, sub, select, onGo }) {
  const prev = thumb ? el('img', { className: 'mp-prev', src: thumb, alt: '' }) : el('span', { className: 'mp-prev', textContent: icon });
  return el('div', { className: 'mp-row' }, prev,
    el('div', { className: 'mp-info' }, el('b', {}, el('span', { className: 'badge', textContent: badge }), name), el('small', { textContent: sub })),
    select || null, goButton(() => onGo(select ? select.value : 'best')));
}
const options = (list) => { const s = el('select'); for (const [v, l] of list) s.add(new Option(l, v)); return s; };

function renderPage() {
  // nom : celui du site de vidéos s'il est reconnu, sinon le titre nettoyé de la page (« Voir … en streaming — Site » → titre)
  const a = analysis, title = (a && !a.generic && a.title) || info.name || info.title || host(info.url);
  $('htitle').textContent = title;
  $('hsub').textContent = [a?.uploader && 'par ' + a.uploader, host(info.url), dur(a?.duration)].filter(Boolean).join(' · ');
  const pic = (a && !a.generic && a.thumb) || info.image || a?.thumb;
  if (pic) { $('hthumb').src = pic; $('hthumb').hidden = false; $('hthumb').onerror = () => { $('hthumb').hidden = true; }; }
  const box = $('page');
  if (!a) return box.replaceChildren(el('div', { className: 'mp-wait', textContent: '⟳ Analyse de la vidéo en cours…' }));
  if (a.error || !a.heights) return box.replaceChildren(el('div', { className: 'mp-note', textContent: 'Site non reconnu. Lancez la lecture : la vidéo apparaîtra dans les flux repérés.' }));
  // qualités connues ; sinon (fichier vidéo simple) la meilleure disponible
  const sel = options([...(a.heights.length ? a.heights.map((h) => [String(h), h + 'p']) : [['best', 'Meilleure qualité']]), ['audio', 'Audio MP3']]);
  const subs = a.subs ? el('input', { type: 'checkbox' }) : null;
  box.replaceChildren(row({ thumb: (!a.generic && a.thumb) || info.image || a.thumb, badge: a.generic ? 'PAGE' : (a.site || 'SITE').slice(0, 10).toUpperCase(), name: 'Image + son',
    sub: [a.heights.length ? `jusqu'à ${a.heights[0]}p` : '', a.uploader ? 'par ' + a.uploader : '', a.via ? 'via ' + a.via : ''].filter(Boolean).join(' · '), select: sel,
    onGo: (preset) => K.mediaDownload(tabId, { preset, subs: !!subs?.checked, title: !a.generic && a.title ? [a.uploader, a.title].filter(Boolean).join(' - ') : info.name || '' }).then(renderJobs) }),
  subs ? el('label', { className: 'mp-subs' }, subs, 'Inclure les sous-titres (français, anglais)') : '');
}

// Une image sans son + un son de même durée = une vidéo complète ; les qualités d'une même vidéo sur une seule ligne
function renderStreams() {
  const items = info.items.map((s) => ({ ...s, pv: previews.get(s.url) }));
  for (const s of items) if (!previews.has(s.url)) { previews.set(s.url, null); K.mediaThumb(tabId, s.url).then((p) => { previews.set(s.url, p); renderStreams(); }); }
  const audios = items.filter((s) => s.pv && !s.pv.hasVideo && s.pv.hasAudio);
  const groups = [];
  for (const s of items) {
    if (audios.includes(s)) continue;
    const g = s.pv?.duration && groups.find((x) => Math.abs(x.duration - s.pv.duration) < 1.5);
    if (g) g.list.push(s); else groups.push({ duration: s.pv?.duration || 0, list: [s] });
  }
  for (const a of audios) if (!groups.some((g) => g.duration && Math.abs(g.duration - a.pv.duration) < 1.5)) groups.push({ duration: a.pv.duration, list: [a] });
  $('streamsTitle').textContent = `Flux repérés${groups.length ? ' (' + groups.length + ')' : ''}`;
  if (!groups.length) return $('streams').replaceChildren(el('div', { className: 'mp-note', textContent: 'Lancez la lecture : les flux chargés apparaîtront ici.' }));
  $('streams').replaceChildren(...groups.map((g) => {
    g.list.sort((x, y) => (y.pv?.height || 0) - (x.pv?.height || 0));
    const m = g.list[0], pv = m.pv;
    const pair = pv?.hasVideo && !pv.hasAudio ? audios.find((a) => g.duration && Math.abs(a.pv.duration - g.duration) < 1.5) : null;
    const content = pair ? 'Image + son' : pv && !pv.hasVideo && pv.hasAudio ? 'Son seul' : pv?.hasVideo && !pv.hasAudio ? 'Image seule' : pv ? 'Image + son' : 'analyse…';
    const stream = m.type === 'HLS' || m.type === 'DASH';
    const sizeOf = (s) => (s.size || 0) + (pair?.size || 0);
    // seulement les qualités réellement proposées par le site ; sinon celle du flux lui-même
    const sel = stream && m.heights?.length ? options([...m.heights.map((h) => [String(h), h + 'p']), ['audio', 'Audio MP3']])
      : stream ? options([['best', pv?.height ? pv.height + 'p' : 'Qualité du flux'], ['audio', 'Audio MP3']])
      : content === 'Son seul' ? options([['best', 'Original'], ['audio', 'MP3']])
      : options([...g.list.map((s, i) => [String(i), [s.pv?.height ? s.pv.height + 'p' : 'Qualité ' + (i + 1), size(sizeOf(s))].filter(Boolean).join(' · ')]), ['audio', 'Audio MP3']]);
    // langues audio et sous-titres annoncés par le site (VF, VO…)
    const langs = (m.audios || []).map((a) => a.name || a.lang), stl = (m.subs || []).map((a) => a.name || a.lang);
    const sub = [pv?.height ? pv.height + 'p' : '', g.list.length > 1 ? g.list.length + ' qualités' : '', dur(g.duration), !stream && g.list.length === 1 ? size(sizeOf(m)) : '',
      langs.length ? 'Audio : ' + langs.join(', ') : '', stl.length ? `Sous-titres : ${stl.length > 3 ? stl.length : stl.join(', ')}` : ''].filter(Boolean).join(' · ');
    const langSel = (m.audios || []).length > 1 ? options(m.audios.map((a) => [a.lang, a.name || a.lang])) : null;
    if (langSel) langSel.title = 'Langue audio';
    const subsBox = (m.subs || []).length ? el('input', { type: 'checkbox' }) : null;
    const r = row({ thumb: (analysis && !analysis.generic && analysis.thumb) || info.image || analysis?.thumb, badge: m.type, name: content, sub, select: sel, onGo: (v) => {
      const s = stream || v === 'audio' || v === 'best' ? m : g.list[+v] || m;
      K.mediaDownload(tabId, { url: s.url, stream: true, preset: stream ? v : v === 'audio' ? 'audio' : 'best', audioUrl: v !== 'audio' && pair ? pair.url : '', lang: langSel?.value || '', subs: !!subsBox?.checked }).then(renderJobs);
    } });
    if (langSel) r.insertBefore(langSel, r.lastChild);
    if (!subsBox) return r;
    const wrap = el('div', {}, r, el('label', { className: 'mp-subs' }, subsBox, `Inclure les sous-titres (${stl.join(', ')})`));
    return wrap;
  }));
}

async function renderJobs() {
  const jobs = (await K.mediaInfo(tabId)).jobs;
  $('jobs').replaceChildren(...(jobs.length ? jobs.map((j) => {
    const live = ['running', 'preparing', 'queued'].includes(j.state);
    const detail = j.state === 'error' ? j.error : j.state === 'running' ? [Math.round(j.pct) + ' %', j.speed, j.eta && 'reste ' + j.eta].filter(Boolean).join(' · ') : STATE[j.state];
    const btn = (label, action, prim) => Object.assign(el('button', { className: prim ? 'prim' : '', textContent: label }), { onclick: () => K.mediaAction(j.id, action).then(renderJobs) });
    return el('div', { className: 'job' }, el('b', {}, el('span', { className: 'badge', textContent: j.kind }), j.title),
      el('div', { className: 'row2' }, el('small', { className: j.state === 'error' ? 'err' : j.state === 'done' ? 'ok' : '', textContent: (j.tor ? 'Tor · ' : '') + detail, title: detail }),
        el('span', {}, ...(live ? [btn('Annuler', 'cancel')] : j.state === 'done' ? [btn('Ouvrir', 'open', true), btn('Dossier', 'reveal')] : j.state === 'error' ? [btn('Réessayer', 'retry', true)] : []))),
      live ? el('div', { className: 'bar' }, Object.assign(el('i'), { style: `width:${j.pct || 0}%` })) : '');
  }) : [el('div', { className: 'mp-note', textContent: 'Aucun téléchargement.' })]));
}

(async () => {
  [{ id: tabId }] = await browser.tabs.query({ active: true, currentWindow: true });
  if (/[?&]tab=(\d+)/.test(location.search)) tabId = +RegExp.$1; // ouverture directe pour un onglet donné (vérifications)
  $('folder').onclick = () => K.mediaAction(0, 'folder');
  $('clear').onclick = () => K.mediaAction(0, 'clear').then(renderJobs);
  info = await K.mediaInfo(tabId);
  $('status').textContent = info.status;
  renderPage(); renderStreams(); renderJobs();
  K.mediaThumb(tabId).then((a) => { analysis = a; renderPage(); renderStreams(); });
  // progression en direct ; les nouveaux flux apparaissent pendant la lecture
  setInterval(async () => { const n = await K.mediaInfo(tabId); $('status').textContent = n.status; if (JSON.stringify(n.items) !== JSON.stringify(info.items) || n.name !== info.name) { info = n; renderStreams(); renderPage(); } renderJobs(); }, 1000);
})();

// Capture en direct : démarrer, suivre la taille capturée, arrêter et enregistrer
(async () => {
  while (tabId === undefined) await new Promise((r) => setTimeout(r, 50));
  const btn = document.getElementById('rec');
  const paintRec = (st) => {
    btn.classList.toggle('on', st.on);
    btn.textContent = st.on ? `■ Arrêter et enregistrer · ${size(st.bytes) || '0 Ko'}` : '● Démarrer la capture';
  };
  paintRec(await K.mediaCapture(tabId, 'status'));
  btn.onclick = async () => {
    const st = await K.mediaCapture(tabId, 'status');
    btn.disabled = true;
    paintRec(await K.mediaCapture(tabId, st.on ? 'stop' : 'start'));
    btn.disabled = false;
    renderJobs();
  };
  setInterval(async () => paintRec(await K.mediaCapture(tabId, 'status')), 1000);
})();
// « Autres éléments détectés » : tout ce qui a été écarté, replié en bas du panneau (téléchargeable quand même)
function renderOthers() {
  const list = info.others || [];
  document.getElementById('othersBox').hidden = !list.length;
  document.getElementById('othersTitle').textContent = `Autres éléments détectés (${list.length})`;
  document.getElementById('others').replaceChildren(...list.map((s) => row({ badge: s.type, name: s.url.split('?')[0].split('/').slice(-2).join('/'), sub: size(s.size),
    onGo: () => K.mediaDownload(tabId, { url: s.url, stream: true, preset: 'best' }).then(renderJobs) })));
}
setInterval(() => { if (info) renderOthers(); }, 1000);
// Bouton ⟳ : relance toute la détection de la page
document.getElementById('redetect').onclick = async () => {
  const btn = document.getElementById('redetect');
  btn.classList.add('spin');
  analysis = null; previews.clear(); renderPage();
  await K.mediaRefresh(tabId);
  info = await K.mediaInfo(tabId);
  renderStreams(); renderPage();
  analysis = await K.mediaThumb(tabId);
  renderPage(); renderStreams();
  btn.classList.remove('spin');
};