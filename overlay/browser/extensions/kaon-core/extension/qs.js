'use strict';
// Panneau rapide : l'essentiel à un clic ; tout le reste est dans la page Réglages. Lignes : reglages-data.js
/* global K, REGLAGES, buildRow, buildAccents, readPrefs, KaonTheme */
const PAGE = browser.runtime.getURL('reglages.html');
if (new URLSearchParams(location.search).has('full')) location.replace(PAGE); // ancienne adresse de la page Réglages (sessions restaurées, favoris)
const $ = (id) => document.getElementById(id);
const syncs = [];
const refresh = async () => { const p = await readPrefs(); for (const f of syncs) f(p); };
const changed = async (pref, value, theme) => {
  await refresh();
  if (theme) { KaonTheme.applyPage(await K.getPrefs(KaonTheme.PREFS)); browser.runtime.sendMessage({ theme: 1 }).catch(() => {}); }
};
for (const g of document.querySelectorAll('[data-rows]')) for (const key of g.dataset.rows.split(' ')) {
  const r = buildRow(key, changed); r.title = REGLAGES[key].desc || ''; syncs.push(r.sync); g.append(r);
}
const acc = buildAccents(changed), line = document.createElement('div');
line.className = 'item'; line.append(acc); syncs.push(acc.sync); $('look').prepend(line);
for (const b of document.querySelectorAll('[data-run]')) b.onclick = () => { K.run(b.dataset.run).catch(console.error); window.close(); };
$('more').onclick = async () => {
  const [t] = await browser.tabs.query({ url: PAGE, currentWindow: true });
  if (t) await browser.tabs.update(t.id, { active: true }); else await browser.tabs.create({ url: PAGE });
  window.close();
};
// réglages importés pendant que la page était fermée
K.takeImported().then((st) => st && browser.storage.local.set(st));

// Tor : section propre à la fenêtre privée courante
K.getTor().then((t) => {
  $('torOpen').hidden = t.private; $('torSec').hidden = !t.private;
  $('torOn').checked = t.on; $('torNew').hidden = !(t.on && t.state === 'ready');
  if (t.on) $('torState').textContent = t.state === 'ready' ? 'Connecté : les sites ne voient pas votre adresse IP.' : t.state === 'error' ? `Tor indisponible : ${t.message}` : `${t.message || 'Connexion à Tor…'} ${t.pct ? t.pct + ' %' : ''}`;
  $('torOn').onchange = () => { K.run('torToggle').catch(console.error); window.close(); };
});
KaonTheme.live(K);
refresh();
