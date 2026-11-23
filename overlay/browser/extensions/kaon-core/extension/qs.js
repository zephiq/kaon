'use strict';
// Panneau de réglages rapides : chaque interrupteur lit et écrit directement le réglage du navigateur.
const K = browser.kaon;
const boxes = [...document.querySelectorAll('input[data-pref]')];
// Valeur « activée » / « désactivée » : booléen par défaut, sinon data-on / data-off (nombre ou texte)
const val = (b, on) => { const v = b.dataset[on ? 'on' : 'off']; return v === undefined ? on : /^\d+$/.test(v) ? +v : v; };

(async () => {
  const prefs = await K.getPrefs([...boxes.map((b) => b.dataset.pref), 'network.trr.mode', 'network.trr.uri']);
  for (const b of boxes) {
    b.checked = b.dataset.on === undefined ? !!prefs[b.dataset.pref] : prefs[b.dataset.pref] === val(b, true);
    b.onchange = () => K.setPref(b.dataset.pref, val(b, b.checked));
  }
  for (const b of document.querySelectorAll('input[data-addon]')) {
    const on = await K.getAddonEnabled(b.dataset.addon);
    b.checked = !!on; b.disabled = on === null;
    b.onchange = () => K.setAddonEnabled(b.dataset.addon, b.checked);
  }
  const doh = document.getElementById('doh');
  doh.value = prefs['network.trr.mode'] === 5 || prefs['network.trr.mode'] === 0 ? 'off' : prefs['network.trr.uri'];
  if (!doh.value) doh.value = 'off';
  doh.onchange = async () => {
    if (doh.value === 'off') return K.setPref('network.trr.mode', 5);
    await K.setPref('network.trr.uri', doh.value);
    await K.setPref('network.trr.mode', 2);
  };
  const eng = document.getElementById('engine'), e = await K.getEngines();
  for (const name of e.list) eng.append(new Option(name, name, false, name === e.current));
  eng.onchange = () => K.setEngine(eng.value);
})();

for (const b of document.querySelectorAll('[data-run]')) {
  b.onclick = () => {
    if (b.dataset.run === 'reset' && !confirm('Réinitialiser Kaon ? Extensions, réglages et personnalisations seront remis à zéro. Vos favoris, historique et mots de passe sont conservés.')) return;
    K.run(b.dataset.run); window.close();
  };
}

// Tor : section propre à la fenêtre privée courante
(async () => {
  const t = await K.getTor();
  document.getElementById('torOpen').hidden = t.private;
  document.getElementById('privSec').hidden = !t.private;
  const on = document.getElementById('torOn');
  on.checked = t.on;
  document.getElementById('torNewRow').hidden = !(t.on && t.state === 'ready');
  if (t.on) document.getElementById('torState').textContent = t.state === 'ready' ? 'Connecté à Tor : les sites ne voient pas votre adresse IP.'
    : t.state === 'error' ? `Tor indisponible : ${t.message}` : `${t.message || 'Connexion à Tor…'} ${t.pct ? t.pct + ' %' : ''}`;
  on.onchange = () => { K.run('torToggle'); window.close(); };
})();