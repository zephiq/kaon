'use strict';
KaonTheme.live(browser.kaon); // couleurs du thème choisi
// Panneau du téléchargeur (mise en page de l'ancien Kaon) : vidéo de la page analysée par yt-dlp, flux repérés
// regroupés (qualités d'une même vidéo, image + son séparés), téléchargements en direct.
const K = browser.kaon;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== '')); return e; };
const size = (n) => (!n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n > 1e6 ? (n / 1e6).toFixed(0) + ' Mo' : (n / 1e3).toFixed(0) + ' Ko');
const dur = (s) => { s = Math.round(s || 0); if (!s) return ''; const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const STATE = { queued: 'En attente', preparing: 'Préparation…', running: 'Téléchargement', done: 'Terminé', error: 'Échec', cancelled: 'Annulé' };
const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
const DL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
const FILM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM10 9.5v5l4.5-2.5z"/></svg>';
let tabId, info = null, analysis = null, seq = 0; // seq : défilement rapide ou relance, seule la réponse de la dernière analyse compte
const analyse = () => { const n = ++seq; return K.mediaThumb(tabId).then((a) => { if (n !== seq) return; analysis = a; renderPage(); renderStreams(); }, () => { if (n === seq) { analysis = { error: 1 }; renderPage(); } }); };
const previews = new Map(); // url du flux → { img, duration, height, hasVideo, hasAudio }

// un seul clic compte : le bouton reste inactif jusqu'à la réponse (un double clic lançait deux téléchargements)
function goButton(onclick) {
  const b = el('button', { className: 'btn icon go', type: 'button', title: 'Télécharger' }); b.innerHTML = DL_ICON; b.setAttribute('aria-label', 'Télécharger');
  b.onclick = async () => { b.disabled = true; try { await onclick(); } catch (e) { $('status').textContent = e.message; } b.disabled = false; };
  return b;
}
// lecteur épuré de Kaon : la vidéo seule dans un onglet, sans le site autour (pubs, anti-bloqueurs)
function watchButton(url, title, sources) {
  const b = el('button', { className: 'btn icon watch', type: 'button', title: 'Regarder ici, sans le site' }); b.innerHTML = PLAY_ICON;
  b.setAttribute('aria-label', 'Regarder ici');
  b.onclick = async () => { b.disabled = true; try { await K.mediaWatch(tabId, { src: url, sources, title }); window.close(); } catch (e) { $('status').textContent = e.message; b.disabled = false; } };
  return b;
}
function row({ thumb, badge, name, sub, select, onGo, watch }) {
  const prev = thumb ? el('img', { className: 'mp-prev', src: thumb, alt: '' }) : el('span', { className: 'mp-prev' });
  if (!thumb) prev.innerHTML = FILM_ICON;
  return el('div', { className: 'item mp-row' }, prev,
    el('div', { className: 'mp-info' }, el('b', {}, el('span', { className: 'badge', textContent: badge, title: badge === 'HLS' || badge === 'DASH' ? `Flux en morceaux (${badge})` : '' }), name), el('small', { textContent: sub })),
    select || null, watch || null, goButton(() => onGo(select ? select.value : 'best')));
}
const options = (list) => { const s = el('select'); s.setAttribute('aria-label', 'Qualité'); for (const [v, l] of list) s.add(new Option(l, v)); return s; };

function renderPage() {
  // nom : celui du site de vidéos s'il est reconnu, sinon le titre nettoyé de la page (« Voir … en streaming — Site » → titre)
  const a = analysis, title = (a && !a.generic && a.title) || info.name || info.title || host(info.url);
  $('htitle').textContent = title;
  const web = /^https?:/.test(info.url || ''); // page interne (ce panneau ouvert dans un onglet…) : pas d'identifiant moz-extension affiché
  $('hsub').textContent = [a?.uploader && 'par ' + a.uploader, web && host(info.url), dur(a?.duration)].filter(Boolean).join(' · ');
  // rien à proposer : état vide au lieu de sections vides
  document.body.classList.toggle('novideo', !info.items.length && (!web || !!a && (!!a.error || !a.heights)));
  $('empty').hidden = !document.body.classList.contains('novideo');
  const pic = (a && !a.generic && a.thumb) || info.image || a?.thumb;
  if (pic) { $('hthumb').src = pic; $('hthumb').hidden = false; $('hthumb').onerror = () => { $('hthumb').hidden = true; }; } else $('hthumb').hidden = true; // vidéo suivante sans image : pas celle de la précédente
  $('pageHead').textContent = info.target && info.target !== info.url ? 'Vidéo en cours de lecture' : 'Vidéo de la page';
  const box = $('page');
  if (!a) return box.replaceChildren(el('div', { className: 'mp-wait', textContent: 'Analyse de la vidéo en cours…' }));
  if (a.error || !a.heights) return box.replaceChildren(el('div', { className: 'mp-note', textContent: 'Site non reconnu. Lancez la lecture : la vidéo apparaîtra dans les flux repérés.' }));
  // qualités connues ; sinon (fichier vidéo simple) la meilleure disponible
  const sel = options([...(a.heights.length ? a.heights.map((h) => [String(h), h + 'p']) : [['best', 'Meilleure qualité']]), ['audio', 'Audio MP3']]);
  box.replaceChildren(row({ thumb: (!a.generic && a.thumb) || info.image || a.thumb, badge: a.generic ? 'PAGE' : (a.site || 'SITE').slice(0, 10).toUpperCase(), name: 'Image + son',
    sub: [a.heights.length ? `jusqu'à ${a.heights[0]}p` : '', a.uploader ? 'par ' + a.uploader : '', a.via ? 'via ' + a.via : ''].filter(Boolean).join(' · '), select: sel,
    onGo: (preset) => K.mediaDownload(tabId, { preset, title: !a.generic && a.title ? [a.uploader, a.title].filter(Boolean).join(' - ') : info.name || '' }).then(renderJobs) }),
  a.subs ? el('div', { className: 'mp-note', textContent: 'Sous-titres disponibles : ils sont inclus dans la vidéo.' }) : '');
}

// Une image sans son + un son de même durée = une vidéo complète ; les qualités d'une même vidéo sur une seule ligne
function renderStreams() {
  const items = info.items.map((s) => ({ ...s, pv: previews.get(s.url) }));
  for (const s of items) if (!previews.has(s.url)) { previews.set(s.url, null); K.mediaThumb(tabId, s.url).then((p) => { previews.set(s.url, p); renderStreams(); }); }
  const audios = items.filter((s) => s.pv && !s.pv.hasVideo && s.pv.hasAudio);
  const groups = [];
  const isStream = (s) => s.type === 'HLS' || s.type === 'DASH'; // un flux a ses propres qualités et langues : jamais mêlé à un fichier direct
  for (const s of items) {
    if (audios.includes(s)) continue;
    const g = s.pv?.duration && groups.find((x) => x.list[0].name === s.name && isStream(x.list[0]) === isStream(s) && Math.abs(x.duration - s.pv.duration) < 1.5); // même nom : deux épisodes de même durée ne sont pas deux qualités
    if (g) g.list.push(s); else groups.push({ duration: s.pv?.duration || 0, list: [s] });
  }
  for (const a of audios) if (!groups.some((g) => g.duration && g.list[0].name === a.name && Math.abs(g.duration - a.pv.duration) < 1.5)) groups.push({ duration: a.pv.duration, list: [a] });
  $('streamsTitle').textContent = `Vidéos détectées${groups.length ? ' (' + groups.length + ')' : ''}`;
  if (!groups.length) return $('streams').replaceChildren(el('div', { className: 'mp-note', textContent: 'Lancez la lecture : les flux chargés apparaîtront ici.' }));
  // un aperçu qui arrive redessine la liste : la qualité déjà choisie reste choisie
  const chosen = new Map([...$('streams').querySelectorAll('select[data-k]')].map((x) => [x.dataset.k, x.value]));
  $('streams').replaceChildren(...groups.map((g) => {
    g.list.sort((x, y) => (y.pv?.height || 0) - (x.pv?.height || 0));
    const m = g.list[0], pv = m.pv;
    // liste avec ses qualités : yt-dlp y trouve lui-même le son et respecte la qualité choisie
    const pair = pv?.hasVideo && !pv.hasAudio && !m.heights?.length ? audios.find((a) => g.duration && a.name === m.name && Math.abs(a.pv.duration - g.duration) < 1.5) : null;
    const content = pair ? 'Image + son' : pv && !pv.hasVideo && pv.hasAudio ? 'Audio seul' : pv?.hasVideo && !pv.hasAudio ? 'Image seule' : pv ? 'Image + son' : 'analyse…';
    const stream = isStream(m);
    const sizeOf = (s) => (s.size || 0) + (pair?.size || 0);
    // seulement les qualités réellement proposées par le site ; sinon celle du flux lui-même
    const sel = stream && m.heights?.length ? options([...m.heights.map((h) => [String(h), h + 'p']), ['audio', 'Audio MP3']])
      : stream ? options([['best', pv?.height ? pv.height + 'p' : 'Qualité du flux'], ['audio', 'Audio MP3']])
      : content === 'Audio seul' ? options([['best', 'Original'], ['audio', 'Audio MP3']])
      : options([...g.list.map((s, i) => [String(i), [s.pv?.height ? s.pv.height + 'p' : 'Qualité ' + (i + 1), size(sizeOf(s))].filter(Boolean).join(' · ')]), ['audio', 'Audio MP3']]);
    sel.dataset.k = m.url;
    if ([...sel.options].some((o) => o.value === chosen.get(m.url))) sel.value = chosen.get(m.url);
    // langues audio et sous-titres annoncés par le site (VF, VO…)
    const lang = (a) => { if (a.name && !/^(audio|track|piste)?[ _-]?\d*$/i.test(a.name)) return a.name; try { const l = new Intl.DisplayNames('fr', { type: 'language' }).of(a.lang); return l[0].toUpperCase() + l.slice(1); } catch { return a.lang || a.name; } }; // « audio_2 » → « Français »
    const langs = (m.audios || []).map(lang), stl = (m.subs || []).map((a) => a.name || a.lang);
    const sub = [m.name !== (info.name || info.title) ? m.name : '', m.from ? 'lecteur ' + m.from : '', pv?.height ? pv.height + 'p' : '', g.list.length > 1 ? g.list.length + ' qualités' : '', dur(g.duration), !stream && g.list.length === 1 ? size(sizeOf(m)) : '',
      langs.length ? 'Audio : ' + langs.join(', ') : '', stl.length ? `Sous-titres : ${stl.length > 3 ? stl.length : stl.join(', ')}` : ''].filter(Boolean).join(' · ');
    // lecteur : flux HLS (qualités, langues, sous-titres gérés par hls.js) et fichiers avec image et son ensemble
    const watch = m.type === 'HLS' ? watchButton(m.url, m.name || '', []) : !stream && content === 'Image + son' && !pair ? watchButton(m.url, m.name || '', g.list.map((x, i) => ({ u: x.url, l: x.pv?.height ? x.pv.height + 'p' : 'Qualité ' + (i + 1) }))) : null;
    const r = row({ watch, thumb: pv?.img || (analysis && !analysis.generic && analysis.thumb) || info.image || analysis?.thumb, badge: m.type, name: content, sub, select: sel, onGo: (v) => {
      const s = stream || v === 'audio' || v === 'best' ? m : g.list[+v] || m;
      return K.mediaDownload(tabId, { url: s.url, stream: true, preset: stream ? v : v === 'audio' ? 'audio' : 'best', audioUrl: v !== 'audio' && pair ? pair.url : '' }).then(renderJobs); // toutes les langues et tous les sous-titres inclus
    } });
    return r;
  }));
}

async function renderJobs() {
  const n = (renderJobs.n = (renderJobs.n || 0) + 1), jobs = await K.mediaJobs(); // léger : pas d'analyse de la page
  if (n !== renderJobs.n) return; // une réponse plus récente est déjà passée
  const key = JSON.stringify(jobs); if (key === renderJobs.key) return; renderJobs.key = key; // redessiner seulement si ça change : un clic n'est plus perdu
  // une ligne ne change de forme qu'avec l'état ; entre deux, seuls le texte et la barre bougent (bouton survolé et barre gardés)
  const shape = JSON.stringify(jobs.map((j) => [j.id, j.state, j.title, j.thumb, j.kind, j.error, j.tor]));
  const place = (bar, j) => { bar.firstChild.style.transform = `translateX(${Math.max(0, Math.min(100, +j.pct || 0)) - 100}%)`; };
  const describe = (j) => {
    // étape en cours quand plusieurs fichiers sont téléchargés puis réunis (image, chaque langue…) : « 2/4 »
    const step = j.total > 1 && j.state === 'running' ? `Étape ${Math.min(j.step || 1, j.total)}/${j.total}` : '';
    const eta = j.eta && !/^(NA|Unknown)$/i.test(j.eta) ? 'reste ' + j.eta : '';
    return j.state === 'error' ? j.error || STATE.error : j.state === 'cancelled' && j.error ? 'Annulé. ' + j.error : j.state === 'running' && j.pct >= 100 ? 'Assemblage final…'
      : j.state === 'running' ? [step, Math.round(j.pct) + ' %', j.speed, eta].filter(Boolean).join(' · ') : STATE[j.state] || '';
  };
  if (jobs.length && shape === renderJobs.shape) {
    jobs.forEach((j, i) => {
      const row = $('jobs').children[i], small = row.querySelector('small'), bar = row.querySelector('.bar');
      small.title = describe(j); small.textContent = (j.tor ? 'Tor · ' : '') + small.title;
      if (bar) place(bar, j);
    });
    return;
  }
  renderJobs.shape = shape;
  $('jobs').replaceChildren(...(jobs.length ? jobs.map((j) => {
    const live = ['running', 'preparing', 'queued'].includes(j.state);
    const detail = describe(j), bar = live && j.state !== 'queued' ? el('div', { className: 'bar' }, el('i')) : ''; // en attente : le texte suffit
    if (bar) place(bar, j);
    const icon = (svg, title, action) => { const b = el('button', { className: 'btn icon jb', type: 'button', title }); b.setAttribute('aria-label', title + ' : ' + j.title); b.innerHTML = svg; b.onclick = () => { if (action === 'cancel' && !confirm('Annuler ce téléchargement ? Le fichier partiel sera supprimé.')) return; b.disabled = true; K.mediaAction(j.id, action).then(renderJobs, () => { b.disabled = false; }); }; return b; };
    const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5v13l11-6.5z"/></svg>';
    const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
    const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
    const RETRY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>';
    const actions = live ? [icon(STOP, 'Annuler', 'cancel')] : j.state === 'done' ? [icon(PLAY, 'Lire la vidéo', 'open'), icon(FOLDER, 'Afficher dans le dossier', 'reveal')] : j.state === 'error' ? [icon(RETRY, 'Réessayer', 'retry')] : [];
    const pic = j.thumb ? el('img', { className: 'job-thumb', src: j.thumb, alt: '' }) : el('span', { className: 'job-thumb' });
    return el('div', { className: 'item job' },
      el('div', { className: 'job-main' }, pic,
        el('div', { className: 'job-info' }, el('b', {}, el('span', { className: 'badge', textContent: j.kind }), j.title),
          el('small', { className: j.state === 'error' ? 'err' : j.state === 'done' ? 'ok' : '', textContent: (j.tor ? 'Tor · ' : '') + detail, title: detail })),
        el('span', { className: 'job-act' }, ...actions)),
      bar);
  }) : [el('div', { className: 'mp-note', textContent: 'Aucun téléchargement.' })]));
}

(async () => {
  const [t] = await browser.tabs.query({ active: true, currentWindow: true });
  tabId = t ? t.id : null; // sans onglet actif : null (jamais d'attente sans fin)
  if (/[?&]tab=(\d+)/.test(location.search)) tabId = +RegExp.$1; // ouverture directe pour un onglet donné (vérifications)
  $('folder').onclick = () => K.mediaAction(0, 'folder');
  $('clear').onclick = () => K.mediaAction(0, 'clear').then(renderJobs);
  info = await K.mediaInfo(tabId).catch(() => ({ items: [], others: [], url: '', status: 'Onglet inaccessible.' })); // jamais une page blanche
  $('status').textContent = info.status;
  renderPage(); renderStreams(); renderJobs();
  analyse();
  // progression en direct ; les nouveaux flux apparaissent pendant la lecture
  // rappel seulement après la réponse précédente : jamais d'appels qui s'empilent sur une page lourde (YouTube)
  const tick = async () => { try { const n = await K.mediaInfo(tabId); $('status').textContent = n.status; const moved = n.target !== info.target; // vidéo suivante (TikTok, Shorts) : nouvelle analyse
      const changed = moved || JSON.stringify(n.items) !== JSON.stringify(info.items) || n.name !== info.name;
      info = n; // toujours : « Autres éléments » (renderOthers) lit info.others
      if (changed) { renderStreams(); renderPage(); }
      if (moved) { analysis = null; renderPage(); analyse(); } renderOthers(); await renderJobs(); } finally { setTimeout(tick, 1500); } };
  tick();
})();

// Capture en direct : démarrer, suivre la taille capturée, arrêter et enregistrer
(async () => {
  while (tabId === undefined) await new Promise((r) => setTimeout(r, 50));
  if (tabId === null) return;
  const btn = document.getElementById('rec');
  const paintRec = (st) => {
    btn.classList.toggle('on', st.on);
    btn.textContent = st.on ? `Arrêter et enregistrer · ${size(st.bytes) || '0 Ko'}` : 'Démarrer la capture';
  };
  paintRec(await K.mediaCapture(tabId, 'status'));
  btn.onclick = async () => {
    btn.disabled = true;
    try { const st = await K.mediaCapture(tabId, 'status'); paintRec(await K.mediaCapture(tabId, st.on ? 'stop' : 'start')); }
    catch (e) { $('status').textContent = e.message; }
    btn.disabled = false;
    recTick();
    renderJobs();
  };
  // suivi chaque seconde seulement pendant une capture
  let recTimer = 0;
  const recTick = async () => { clearTimeout(recTimer); const st = await K.mediaCapture(tabId, 'status').catch(() => ({ on: false })); paintRec(st); if (st.on) recTimer = setTimeout(recTick, 1000); };
  recTick();
})();
// « Autres éléments détectés » : tout ce qui a été écarté, replié en bas du panneau (téléchargeable quand même)
function renderOthers() {
  const list = info.others || [];
  const key = JSON.stringify(list); if (key === renderOthers.key) return; renderOthers.key = key;
  document.getElementById('othersBox').hidden = !list.length;
  document.getElementById('othersTitle').textContent = `Autres éléments détectés (${list.length})`;
  document.getElementById('others').replaceChildren(...list.map((s) => row({ badge: s.type, name: s.url.split('?')[0].split('/').slice(-2).join('/'), sub: size(s.size),
    onGo: () => K.mediaDownload(tabId, { url: s.url, stream: true, preset: 'best' }).then(renderJobs) })));
}
// Bouton ⟳ : relance toute la détection de la page
document.getElementById('redetect').onclick = async () => {
  const btn = document.getElementById('redetect');
  if (btn.disabled || !info) return; // pas de relance en double, ni avant le premier affichage
  btn.disabled = true; btn.classList.add('spin');
  try {
    analysis = null; previews.clear(); renderPage();
    await K.mediaRefresh(tabId);
    info = await K.mediaInfo(tabId);
    renderStreams(); renderPage();
    await analyse();
  } catch (e) { $('status').textContent = e.message; }
  btn.disabled = false; btn.classList.remove('spin');
};
// page complète des téléchargements de vidéos, dans un onglet
document.getElementById('allDl').onclick = () => { browser.tabs.create({ url: browser.runtime.getURL('downloads.html') }); window.close(); };
