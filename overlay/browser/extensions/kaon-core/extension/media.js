'use strict';
// Panneau du téléchargeur : page entière (yt-dlp) ou flux repérés ; suivi des téléchargements en direct.
const K = browser.kaon;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const size = (n) => (!n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n > 1e6 ? (n / 1e6).toFixed(0) + ' Mo' : (n / 1e3).toFixed(0) + ' Ko');
const STATE = { queued: 'En attente', preparing: 'Préparation…', running: 'Téléchargement', done: 'Terminé', error: 'Échec', cancelled: 'Annulé' };
let tabId;
const thumbs = new Map(); // url → { img, duration } : demandé une seule fois par flux
function thumbOf(url) {
  if (!thumbs.has(url)) { thumbs.set(url, { img: '', duration: '' }); K.mediaThumb(tabId, url).then((t) => { thumbs.set(url, t); refresh(); }); }
  return thumbs.get(url);
}

async function refresh() {
  const info = await K.mediaInfo(tabId);
  $('ptitle').textContent = (info.title || info.url) + ($('ptitle').dataset.dur ? ' · ' + $('ptitle').dataset.dur : '');
  $('page').disabled = !/^https?:/.test(info.url);
  $('streams').replaceChildren(...(info.items.length ? info.items.map((s) => { const th = thumbOf(s.url); return el('div', { className: 'item sitem' }, Object.assign(el('img', { className: 'thumb', alt: '' }), th.img ? { src: th.img } : {}), el('div', {},
    el('b', { textContent: s.name, title: s.url }),
    el('div', { className: 'row2' }, el('small', { textContent: [s.type, th.duration, size(s.size)].filter(Boolean).join(' · ') }),
      Object.assign(el('button', { textContent: 'Télécharger' }), { onclick: () => K.mediaDownload(tabId, { url: s.url, stream: true, preset: $('preset').value }).then(refresh) })))); }) :
    [el('div', { className: 'empty', textContent: 'Aucun flux repéré. Lancez la lecture de la vidéo, puis rouvrez ce panneau.' })]));
  $('jobs').replaceChildren(...(info.jobs.length ? info.jobs.map((j) => {
    const live = j.state === 'running' || j.state === 'preparing' || j.state === 'queued';
    const detail = j.state === 'error' ? j.error : j.state === 'running' ? [Math.round(j.pct) + ' %', j.speed, j.eta && 'reste ' + j.eta].filter(Boolean).join(' · ') : STATE[j.state];
    const btns = live ? [Object.assign(el('button', { className: 'sec', textContent: 'Annuler' }), { onclick: () => K.mediaAction(j.id, 'cancel').then(refresh) })]
      : j.state === 'done' ? [Object.assign(el('button', { textContent: 'Ouvrir' }), { onclick: () => K.mediaAction(j.id, 'open') }),
        Object.assign(el('button', { className: 'sec', textContent: 'Dossier' }), { onclick: () => K.mediaAction(j.id, 'reveal') })] : [];
    return el('div', { className: 'item' }, el('b', { textContent: j.title, title: j.title }),
      el('div', { className: 'row2' }, el('small', { className: j.state === 'error' ? 'err' : j.state === 'done' ? 'ok' : '', textContent: (j.tor ? 'Tor · ' : '') + detail }), el('span', {}, ...btns)),
      live ? el('div', { className: 'bar' }, Object.assign(el('i'), { style: `width:${j.pct || 0}%` })) : '');
  }) : [el('div', { className: 'empty', textContent: 'Aucun téléchargement.' })]));
  $('status').textContent = info.status;
}

(async () => {
  [{ id: tabId }] = await browser.tabs.query({ active: true, currentWindow: true });
  $('page').onclick = async () => { await K.mediaDownload(tabId, { preset: $('preset').value }); refresh(); };
  $('folder').onclick = () => K.mediaAction(0, 'folder');
  $('clear').onclick = () => K.mediaAction(0, 'clear').then(refresh);
  K.mediaThumb(tabId).then((t) => { if (t.img) $('pthumb').src = t.img; if (t.duration) $('ptitle').dataset.dur = t.duration; refresh(); });
  await refresh();
  setInterval(refresh, 1000); // progression en direct tant que le panneau est ouvert
})();
