'use strict';
// Page de premier lancement : import, navigateur par défaut, présentation des réglages rapides.
const K = browser.kaon;
(async () => {
  const c = (await K.getPrefs(['kaon.accent']))['kaon.accent'];
  if (c) document.documentElement.style.setProperty('--accent', c);
})();
for (const b of document.querySelectorAll('[data-run]')) b.onclick = () => K.run(b.dataset.run);

const defBtn = document.getElementById('defBtn'), defMsg = document.getElementById('defMsg');
(async () => { if (await K.isDefaultBrowser()) { defMsg.textContent = 'Kaon est déjà votre navigateur par défaut.'; defBtn.hidden = true; } })();
defBtn.onclick = async () => {
  defBtn.disabled = true;
  try { await K.run('default'); defMsg.textContent = 'Confirmez dans les Paramètres de Windows si une fenêtre s\'ouvre.'; } catch (e) { defMsg.textContent = e.message; }
  defBtn.disabled = false;
};

// même import que dans les réglages rapides
document.getElementById('impBtn').onclick = async (ev) => {
  const b = ev.currentTarget, msg = document.getElementById('impMsg');
  b.disabled = true; msg.textContent = 'Import en cours…';
  try {
    const r = await K.importOld();
    if (!r.found) msg.textContent = 'Ancien Kaon introuvable sur ce PC.';
    else {
      const s = await browser.storage.local.get(['ntpPins', 'apps']);
      const merge = (old, add) => { const a = Array.isArray(old) ? old : []; for (const p of add) if (!a.some((x) => x.url === p.url)) a.push(p); return a; };
      const pins = merge(s.ntpPins, r.pins), apps = r.apps.length && Array.isArray(s.apps) ? merge(s.apps, r.apps) : s.apps;
      await browser.storage.local.set(apps ? { ntpPins: pins, apps } : { ntpPins: pins });
      msg.textContent = `Importé : ${r.history} pages d'historique, ${r.bookmarks} favoris, ${r.pins.length} raccourcis, ${r.settings} réglages.`;
    }
  } catch (e) { msg.textContent = 'Échec : ' + e.message; }
  b.disabled = false;
};
document.getElementById('done').onclick = () => { location.href = browser.runtime.getURL('newtab.html'); };
