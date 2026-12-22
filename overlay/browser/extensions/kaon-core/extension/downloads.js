'use strict';
// Page des téléchargements de vidéos : toutes les vidéos téléchargées par Kaon, avec image, progression et actions.
const K = browser.kaon;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== '')); return e; };
const STATE = { queued: 'En attente', preparing: 'Préparation…', running: 'Téléchargement', done: 'Terminé', error: 'Échec', cancelled: 'Annulé' };
// chemins constants, jamais de donnée
const SVG = {
  play: 'M7 5.5v13l11-6.5z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  stop: 'M7 7l10 10M17 7 7 17',
  retry: 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5',
  down: 'M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  film: 'M4 5h16v14H4zM10 9.5v5l4.5-2.5z',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  alert: 'M12 8v5M12 16.5v.5M12 3 2.5 20h19z',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
};
function svg(kind) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', SVG[kind]); s.append(p);
  return s;
}
// label : texte visible ; sans lui, bouton à icône seule
const btn = (kind, label, title, action, id, name) => {
  const b = el('button', { className: 'btn' + (label ? '' : ' ghost icon'), type: 'button', title }, svg(kind), label);
  b.setAttribute('aria-label', title + ' : ' + name);
  b.onclick = () => { if (action === 'cancel' && !confirm('Annuler ce téléchargement ? Le fichier partiel sera supprimé.')) return; b.disabled = true; K.mediaAction(id, action).then(render, () => { b.disabled = false; }); };
  return b;
};

async function render() {
  const n = (render.n = (render.n || 0) + 1), jobs = await K.mediaJobs();
  if (n !== render.n) return; // une réponse plus récente est déjà passée
  const key = JSON.stringify(jobs); if (key === render.key) return; render.key = key; // redessiner seulement si ça change : un clic n'est plus perdu
  const list = document.getElementById('list');
  const live1 = (j) => ['running', 'preparing', 'queued'].includes(j.state);
  document.getElementById('clear').hidden = !jobs.some((j) => !live1(j));
  const running = jobs.filter(live1), past = jobs.filter((j) => !live1(j));
  const count = (s) => jobs.filter((j) => j.state === s).length, plural = (n, one, many) => n && `${n} ${n > 1 ? many : one}`;
  document.getElementById('sum').textContent = [plural(running.length - count('queued'), 'en cours', 'en cours'), plural(count('queued'), 'en attente', 'en attente'),
    plural(count('done'), 'terminé', 'terminés'), plural(count('error'), 'échec', 'échecs')].filter(Boolean).join(' · ');
  if (!jobs.length) render.shape = '';
  if (!jobs.length) return list.replaceChildren(el('div', { className: 'empty' }, el('img', { src: 'mascotte-vide.svg', alt: '' }), el('strong', { textContent: 'Aucun téléchargement de vidéo' }), el('span', { textContent: 'Ouvrez une page avec une vidéo et utilisez le bouton de téléchargement de la barre d\'adresse.' })));
  const focused = document.activeElement?.getAttribute('aria-label'); // la liste est redessinée chaque seconde : le clavier reste sur son bouton
  // une ligne ne change de forme qu'avec l'état ; entre deux, seuls le texte et la barre bougent (sinon la barre repartirait à chaque seconde)
  const shape = JSON.stringify(jobs.map((j) => [j.id, j.state, j.state === 'running' && j.pct >= 100, j.title, j.thumb, j.kind, j.error, j.tor]));
  const place = (bar, j) => {
    if (!bar || bar.classList.contains('busy')) return;
    bar.firstChild.style.transform = `translateX(${Math.max(0, Math.min(100, +j.pct || 0)) - 100}%)`;
    bar.setAttribute('aria-valuenow', Math.round(j.pct) || 0);
  };
  const describe = (j) => {
    const final = j.state === 'running' && j.pct >= 100; // étape finale : assemblage des pistes
    const step = j.total > 1 && j.state === 'running' && !final ? `Étape ${Math.min(j.step || 1, j.total)}/${j.total}` : '';
    const eta = j.eta && !/^(NA|Unknown)$/i.test(j.eta) ? 'reste ' + j.eta : '';
    return j.state === 'error' ? j.error || STATE.error : final ? 'Assemblage final…'
      : j.state === 'running' ? [step, Math.round(j.pct) + ' %', j.speed, eta].filter(Boolean).join(' · ') : (j.state === 'cancelled' && j.error) || STATE[j.state] || '';
  };
  if (shape === render.shape) {
    for (const j of running) {
      const li = list.querySelector(`[data-id="${j.id}"]`), st = li.querySelector('.status');
      st.title = describe(j); st.lastChild.data = (j.tor ? 'Tor · ' : '') + st.title;
      place(li.querySelector('.bar'), j);
    }
    return;
  }
  render.shape = shape;
  const row = (j) => {
    const live = ['running', 'preparing', 'queued'].includes(j.state);
    const detail = describe(j);
    const actions = live ? [btn('stop', 'Annuler', 'Annuler', 'cancel', j.id, j.title)]
      : j.state === 'done' ? [btn('play', 'Lire', 'Lire la vidéo', 'open', j.id, j.title), btn('folder', '', 'Afficher dans le dossier', 'reveal', j.id, j.title)]
      : j.state === 'error' ? [btn('retry', 'Réessayer', 'Réessayer', 'retry', j.id, j.title)] : [];
    let bar = '';
    if (live && j.state !== 'queued') { // en attente : le texte suffit, pas de barre vide
      bar = el('div', { className: 'bar' + (j.state !== 'running' || j.pct >= 100 ? ' busy' : ''), role: 'progressbar', ariaLabel: 'Progression' }, el('i'));
      place(bar, j);
    }
    const mark = { done: 'check', error: 'alert', queued: 'clock' }[j.state];
    const li = el('li', { className: 'item ' + j.state },
      el('div', { className: 'thumb' }, j.thumb ? el('img', { src: j.thumb, alt: '' }) : svg('film'), el('span', { className: 'badge', textContent: j.kind })),
      el('div', { className: 'txt' }, el('div', { className: 'title', title: j.title, textContent: j.title }),
        el('div', { className: 'status' + (j.state === 'done' ? ' ok' : j.state === 'error' ? ' err' : ''), title: detail }, mark ? svg(mark) : '', (j.tor ? 'Tor · ' : '') + detail), bar),
      el('div', { className: 'act' }, ...actions));
    li.dataset.id = j.id;
    return li;
  };
  list.replaceChildren(...[['En cours', running], ['Historique', past]].filter(([, l]) => l.length)
    .map(([title, l]) => el('section', {}, el('h2', { textContent: title }), el('ul', { className: 'group' }, ...l.map(row)))));
  if (focused) [...list.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === focused)?.focus({ preventScroll: true });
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
