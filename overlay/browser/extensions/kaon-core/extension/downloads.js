'use strict';
// Page des téléchargements de vidéos : toutes les vidéos téléchargées par Kaon, avec image, progression et actions.
const K = browser.kaon;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== '')); return e; };
const STATE = { queued: 'En attente', preparing: 'Préparation…', running: 'Téléchargement', done: 'Terminé', error: 'Échec', cancelled: 'Annulé' };
const SVG = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.5v13l11-6.5z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
  retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>',
};
const btn = (kind, title, action, id, prim, name) => { const b = el('button', { className: 'ib' + (prim ? ' prim' : ''), type: 'button', title }); b.setAttribute('aria-label', title + ' : ' + name); b.innerHTML = SVG[kind]; b.onclick = () => { if (action === 'cancel' && !confirm('Annuler ce téléchargement ? Le fichier partiel sera supprimé.')) return; b.disabled = true; K.mediaAction(id, action).then(render, () => { b.disabled = false; }); }; return b; };

async function render() {
  const n = (render.n = (render.n || 0) + 1), jobs = await K.mediaJobs();
  if (n !== render.n) return; // une réponse plus récente est déjà passée
  const key = JSON.stringify(jobs); if (key === render.key) return; render.key = key; // redessiner seulement si ça change : un clic n'est plus perdu
  const list = document.getElementById('list');
  if (!jobs.length) return list.replaceChildren(el('div', { className: 'empty' }, el('b', { textContent: 'Aucun téléchargement de vidéo' }), el('span', { textContent: 'Ouvrez une page avec une vidéo et utilisez le bouton de téléchargement de la barre d\'adresse.' })));
  list.replaceChildren(...jobs.map((j) => {
    const live = ['running', 'preparing', 'queued'].includes(j.state);
    const final = j.state === 'running' && j.pct >= 100; // étape finale : assemblage des pistes
    const step = j.total > 1 && j.state === 'running' && !final ? `Étape ${Math.min(j.step || 1, j.total)}/${j.total}` : '';
    const eta = j.eta && !/^(NA|Unknown)$/i.test(j.eta) ? 'reste ' + j.eta : '';
    const detail = j.state === 'error' ? j.error || STATE.error : final ? 'Assemblage final…'
      : j.state === 'running' ? [step, Math.round(j.pct) + ' %', j.speed, eta].filter(Boolean).join(' · ') : (j.state === 'cancelled' && j.error) || STATE[j.state] || '';
    const actions = live ? [btn('stop', 'Annuler', 'cancel', j.id, false, j.title)] : j.state === 'done' ? [btn('play', 'Lire la vidéo', 'open', j.id, true, j.title), btn('folder', 'Afficher dans le dossier', 'reveal', j.id, false, j.title)] : j.state === 'error' ? [btn('retry', 'Réessayer', 'retry', j.id, true, j.title)] : [];
    const bar = live ? el('div', { className: 'bar' + (final || j.state !== 'running' ? ' busy' : '') }, Object.assign(el('i'), { style: `width:${Math.max(0, Math.min(100, +j.pct || 0))}%` })) : '';
    return el('div', { className: 'card' },
      j.thumb ? el('img', { className: 'thumb', src: j.thumb, alt: '' }) : el('div', { className: 'thumb' }),
      el('div', { className: 'info' }, el('div', { className: 'title', title: j.title }, el('span', { className: 'badge', textContent: j.kind }), j.title),
        el('div', { className: 'status' + (j.state === 'done' ? ' ok' : j.state === 'error' ? ' err' : ''), textContent: (j.tor ? 'Tor · ' : '') + detail }), bar),
      el('div', { className: 'act' }, ...actions));
  }));
}
document.getElementById('folder').onclick = () => K.mediaAction(0, 'folder');
document.getElementById('clear').onclick = () => K.mediaAction(0, 'clear').then(render);
// rappel après la réponse (jamais d'appels empilés) ; onglet caché : arrêt, reprise dès qu'il redevient visible
let timer = 0, busy = false;
const tick = async () => {
  if (busy) return; busy = true; clearTimeout(timer);
  try { if (!document.hidden) await render(); } finally { busy = false; if (!document.hidden) timer = setTimeout(tick, 1000); }
};
document.addEventListener('visibilitychange', tick);
tick();

// couleur d'accent de Kaon
KaonTheme.live(K);
