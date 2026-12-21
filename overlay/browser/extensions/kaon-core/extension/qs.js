'use strict';
// Panneau de réglages rapides : chaque interrupteur lit et écrit directement le réglage du navigateur.
const K = browser.kaon;
const boxes = [...document.querySelectorAll('input[data-pref]')];
// Valeur « activée » / « désactivée » : booléen par défaut, sinon data-on / data-off (nombre ou texte)
const val = (b, on) => { const v = b.dataset[on ? 'on' : 'off']; return v === undefined ? on : v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v; };

(async () => {
  const prefs = await K.getPrefs([...boxes.map((b) => b.dataset.pref), 'network.trr.mode', 'network.trr.uri', 'privacy.trackingprotection.enabled']);
  for (const b of boxes) {
    b.checked = b.dataset.on === undefined ? !!prefs[b.dataset.pref] : prefs[b.dataset.pref] === val(b, true);
    // Firefox passe la catégorie à « custom » dès qu'un réglage de la catégorie change (ex. anti-empreinte) : le blocage des traqueurs reste actif
    if (b.dataset.pref === 'browser.contentblocking.category' && prefs[b.dataset.pref] === 'custom') b.checked = !!prefs['privacy.trackingprotection.enabled'];
    b.onchange = () => K.setPref(b.dataset.pref, val(b, b.checked));
  }
  for (const b of document.querySelectorAll('input[data-addon]')) {
    const on = await K.getAddonEnabled(b.dataset.addon);
    b.checked = !!on; b.disabled = on === null;
    b.onchange = () => K.setAddonEnabled(b.dataset.addon, b.checked);
  }
  const doh = document.getElementById('doh');
  const uri = prefs['network.trr.uri'], dohOn = ![0, 5].includes(prefs['network.trr.mode']) && !!uri;
  if (dohOn && ![...doh.options].some((o) => o.value === uri)) doh.add(new Option(uri, uri)); // serveur choisi ailleurs : affiché tel quel, pas « Désactivé »
  doh.value = dohOn ? uri : 'off';
  doh.onchange = async () => {
    if (doh.value === 'off') return K.setPref('network.trr.mode', 5);
    await K.setPref('network.trr.uri', doh.value);
    await K.setPref('network.trr.mode', 2);
  };
  const eng = document.getElementById('engine'), e = await K.getEngines();
  for (const name of e.list) eng.append(new Option(name, name, false, name === e.current));
  eng.onchange = () => K.setEngine(eng.value);
})();

// page complète « Réglages de Kaon » (onglet) ou panneau rapide (fenêtre surgissante)
const FULL = new URLSearchParams(location.search).has('full');
document.body.classList.toggle('full', FULL);
if (FULL) document.title = 'Réglages de Kaon';
const done = () => { if (!FULL) window.close(); }; // le panneau se ferme après une action ; la page complète reste ouverte
for (const b of document.querySelectorAll('[data-run]')) b.onclick = () => { K.run(b.dataset.run); done(); };
document.getElementById('more').onclick = () => { browser.tabs.create({ url: browser.runtime.getURL('qs.html?full=1') }); done(); };
document.getElementById('resetAll').onclick = () => {
  if (!confirm('Tout réinitialiser ? Kaon va se fermer puis repartir de zéro : favoris, historique, mots de passe, cookies, extensions et réglages.')) return;
  if (!confirm('Dernière confirmation : vos données actuelles seront mises de côté et Kaon redémarrera vide. Continuer ?')) return;
  K.run('resetAll').catch((e) => alert('Réinitialisation impossible : ' + e.message));
};
// bulles ⓘ : explication des termes techniques, affichée sous le réglage
let ck = 0;
for (const lab of document.querySelectorAll('label.row')) {
  const c = lab.querySelector('input[type=checkbox]');
  if (!c) continue;
  c.id ||= 'ck' + ck++;
  const t = lab.querySelector('b[data-info]');
  if (!t) { lab.htmlFor = c.id; continue; } // clic sur le texte : bascule le réglage, pas la bulle ni le menu
  // avec bulle ⓘ : la rangée n'est plus un <label> (un bouton dans un label est mal annoncé) ; elle bascule le réglage au clic, hors bouton et explication
  c.setAttribute('aria-label', t.textContent);
  const row = document.createElement('div');
  row.className = lab.className; row.append(...lab.childNodes); lab.replaceWith(row);
  row.onclick = (e) => { if (!e.target.closest('button, p, input, select')) c.click(); };
}
for (const t of document.querySelectorAll('b[data-info]')) {
  const i = document.createElement('button');
  i.className = 'info'; i.type = 'button'; i.textContent = 'i'; i.title = "Qu'est-ce que c'est ?"; i.setAttribute('aria-label', 'Explication : ' + t.textContent);
  const p = document.createElement('p'); p.className = 'info-text'; p.hidden = true; p.textContent = t.dataset.info;
  i.onclick = (e) => { e.preventDefault(); e.stopPropagation(); p.hidden = !p.hidden; i.setAttribute('aria-expanded', String(!p.hidden)); };
  t.append(i); t.parentElement.append(p); // ⓘ collé au titre, explication sous le réglage
}

// Tor : section propre à la fenêtre privée courante
(async () => {
  const t = await K.getTor();
  document.getElementById('torOpen').hidden = t.private;
  document.getElementById('privSec').hidden = !t.private || FULL; // actions sur la fenêtre privée : seulement dans son panneau
  document.getElementById('torSettings').hidden = !t.private && !FULL; // réglages Tor : panneau d'une fenêtre privée, ou page complète
  const on = document.getElementById('torOn');
  on.checked = t.on;
  document.getElementById('torNewRow').hidden = !(t.on && t.state === 'ready');
  if (t.on) document.getElementById('torState').textContent = t.state === 'ready' ? 'Connecté à Tor : les sites ne voient pas votre adresse IP.'
    : t.state === 'error' ? `Tor indisponible : ${t.message}` : `${t.message || 'Connexion à Tor…'} ${t.pct ? t.pct + ' %' : ''}`;
  on.onchange = () => { K.run('torToggle'); done(); };
})();
// Couleur d'accent (couleurs de l'ancien Kaon), mise en veille, proxy
const ACCENTS = ['#8b7bff', '#4ade80', '#f472b6', '#38bdf8', '#fbbf24', '#fb7185', '#a3a3a3'];
const ACCENT_NAMES = ['Violet', 'Vert', 'Rose', 'Bleu', 'Jaune', 'Corail', 'Gris'];
(async () => {
  const p = await K.getPrefs(['kaon.sleep.minutes', 'browser.uidensity', ...KaonTheme.PREFS]);
  // thème : ce panneau, les pages ouvertes et les fenêtres changent tout de suite
  const changed = async (name, value) => { await K.setPref(name, value); p[name] = value; KaonTheme.applyPage(p); paintThemeUI(); browser.runtime.sendMessage({ theme: 1 }).catch(() => {}); };
  const box = document.getElementById('accents');
  for (const [i, c] of ACCENTS.entries()) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sw-c'; b.dataset.c = c; b.style.background = c; b.title = ACCENT_NAMES[i]; b.setAttribute('aria-label', 'Accent ' + ACCENT_NAMES[i]);
    b.onclick = () => changed('kaon.accent', c);
    box.append(b);
  }
  const grid = document.getElementById('themeGrid');
  for (const t of KAON_THEMES) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'theme-chip'; b.dataset.id = t.id; b.title = t.desc; b.setAttribute('aria-pressed', 'false');
    const dot = document.createElement('i'); dot.style.background = `linear-gradient(135deg, ${t.bg} 0 45%, ${t.accent} 45% 75%, ${t.accent2} 75%)`;
    b.append(dot, Object.assign(document.createElement('span'), { textContent: t.name }));
    // nouveau thème : son propre accent (le choix d'accent précédent est oublié)
    b.onclick = async () => { await K.setPref('kaon.accent', null); delete p['kaon.accent']; changed('kaon.theme', t.id); };
    grid.append(b);
  }
  const seg = (id, items, name, conv = (v) => v) => {
    const el = document.getElementById(id);
    for (const [v, label] of items) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = label; b.setAttribute('aria-pressed', 'false'); b.onclick = () => changed(name, conv(v)); el.append(b); }
  };
  seg('segTb', [['plain', 'Unie'], ['tinted', 'Teintée'], ['gradient', 'Dégradé']], 'kaon.theme.tb');
  seg('segR', [['3', 'Net'], ['8', 'Doux'], ['12', 'Rond'], ['18', 'Bulle']], 'kaon.theme.radius', Number);
  seg('segD', [['1', 'Compacte'], ['0', 'Normale'], ['2', 'Aérée']], 'browser.uidensity', Number);
  const nt = document.getElementById('selNt');
  nt.onchange = () => changed('kaon.theme.nt', nt.value);
  function paintThemeUI() {
    const k = KaonTheme.tokens(p);
    const mark = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
    for (const b of box.children) mark(b, b.dataset.c === k.accent);
    for (const b of grid.children) mark(b, b.dataset.id === k.id);
    const pick = (id, v) => { for (const b of document.getElementById(id).children) mark(b, b.dataset.v === String(v)); };
    pick('segTb', p['kaon.theme.tb'] || 'plain'); pick('segR', k.radius); pick('segD', p['browser.uidensity'] ?? 0);
    nt.value = p['kaon.theme.nt'] || 'theme';
  }
  KaonTheme.applyPage(p); paintThemeUI();
  const sm = document.getElementById('sleepMin');
  sm.value = String(p['kaon.sleep.minutes'] || 30);
  sm.onchange = () => K.setPref('kaon.sleep.minutes', +sm.value);
  const px = await K.getProxy(), $ = (id) => document.getElementById(id);
  $('pxMode').value = px.mode; $('pxKind').value = px.kind; $('pxHost').value = px.host; $('pxPort').value = px.port || ''; $('pxBypass').value = px.bypass || '';
  $('pxManual').hidden = px.mode !== 'manual';
  $('pxMode').onchange = async () => {
    $('pxManual').hidden = $('pxMode').value !== 'manual';
    if ($('pxMode').value !== 'manual') { await K.setProxy({ mode: $('pxMode').value }); }
  };
  $('pxSave').onclick = async () => {
    try { await K.setProxy({ mode: 'manual', kind: $('pxKind').value, host: $('pxHost').value, port: $('pxPort').value, bypass: $('pxBypass').value }); $('pxMsg').textContent = 'Proxy appliqué.'; }
    catch (e) { $('pxMsg').textContent = e.message.replace(/^Error: /, ''); }
  };
})();
// Icônes de la barre : les mêmes icônes que dans la barre ; un clic affiche ou retire, le nom apparaît au survol
const TB_ICONS = {
  'kaon-shield': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  'unified-extensions-button': '<path d="M15.4 4.4a1 1 0 0 0 1.7-.5 2.5 2.5 0 1 1 3 3 1 1 0 0 0-.5 1.7l1.7 1.7a2.4 2.4 0 0 1 0 3.4l-1.7 1.7a1 1 0 0 1-1.7-.5 2.5 2.5 0 1 0-3 3 1 1 0 0 1 .5 1.7l-1.7 1.7a2.4 2.4 0 0 1-3.4 0l-1.7-1.7a1 1 0 0 0-1.7.5 2.5 2.5 0 1 1-3-3 1 1 0 0 0 .5-1.7l-1.7-1.7a2.4 2.4 0 0 1 0-3.4l1.7-1.7a1 1 0 0 1 1.7.5 2.5 2.5 0 1 0 3-3 1 1 0 0 1-.5-1.7l1.7-1.7a2.4 2.4 0 0 1 3.4 0z"/>',
  'kaon-split': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  'kaon-vtabs': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  'kaon-ontop': '<path d="M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  'kaon-compact': '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  'kaon-zone': '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  'downloads-button': '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  'history-panelmenu': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  'bookmarks-menu-button': '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  'print-button': '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/>',
};
(async () => {
  const box = document.getElementById('tbItems');
  let seq = 0; // deux clics rapprochés : seule la dernière réponse est dessinée
  const paintItems = async () => {
    const n = ++seq, items = await K.getToolbarItems();
    if (n !== seq) return;
    // élément sans icône connue (ajouté côté parent.js sans dessin ici) : écarté plutôt que d'afficher une case vide
    box.replaceChildren(...items.filter((it) => TB_ICONS[it.id]).map((it) => {
      const b = document.createElement('button');
      b.className = 'tbi' + (it.on ? ' on' : ''); b.title = it.label + (it.on ? ' : affiché' : ' : masqué');
      b.setAttribute('aria-pressed', String(!!it.on)); b.setAttribute('aria-label', it.label);
      b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TB_ICONS[it.id]}</svg>`;
      b.dataset.id = it.id;
      b.onclick = async () => { await K.setToolbarItem(it.id, !it.on); await paintItems(); box.querySelector(`[data-id="${it.id}"]`)?.focus(); }; // le bouton est redessiné : le focus clavier y revient
      return b;
    }));
  };
  paintItems();
})();

// Mises à jour et import de l'ancien Kaon
(async () => {
  const msg = document.getElementById('updMsg'), b = document.getElementById('updBtn');
  msg.textContent = 'Version ' + ((await K.getPrefs(['kaon.version']))['kaon.version'] || '1.0.0');
  b.onclick = async () => {
    if (b.dataset.install) { b.disabled = true; msg.textContent = 'Téléchargement de la mise à jour…'; return K.installUpdate().catch((e) => { msg.textContent = e.message; b.disabled = false; }); }
    b.disabled = true; msg.textContent = 'Recherche…';
    try {
      const u = await K.checkUpdate();
      msg.textContent = u.state === 'available' ? `Mise à jour disponible : version ${u.version}` : u.state === 'nourl' ? `Version ${u.version} · aucune source de mises à jour configurée` : u.state === 'portable' ? `Version ${u.version} · version portable : ` + (u.next ? `la ${u.next} est disponible, remplacez le dossier App` : 'remplacez le dossier App pour la mettre à jour') : `Version ${u.version} · Kaon est à jour`;
      if (u.state === 'available') { b.textContent = 'Installer'; b.dataset.install = '1'; }
    } catch (e) { msg.textContent = e.message; }
    b.disabled = false;
  };
})();
document.getElementById('impBtn').onclick = async (ev) => {
  const b = ev.currentTarget, msg = document.getElementById('impMsg');
  b.disabled = true; msg.textContent = 'Import en cours…';
  try {
    const r = await K.importOld();
    if (!r.found) msg.textContent = 'Ancien Kaon introuvable sur cet ordinateur.';
    else {
      const s = await browser.storage.local.get(['ntpPins', 'apps']);
      const merge = (old, add) => { const a = Array.isArray(old) ? old : []; for (const p of add) if (!a.some((x) => x.url === p.url)) a.push(p); return a; };
      const pins = merge(s.ntpPins, r.pins), apps = r.apps.length && Array.isArray(s.apps) ? merge(s.apps, r.apps) : s.apps; // liste par défaut gardée si jamais personnalisée
      await browser.storage.local.set(apps ? { ntpPins: pins, apps } : { ntpPins: pins });
      msg.textContent = `Importé : ${r.history} pages d'historique, ${r.bookmarks} favoris, ${r.pins.length} raccourcis, ${r.settings} réglages.`;
    }
  } catch (e) { msg.textContent = 'Échec : ' + e.message; }
  b.disabled = false;
};

// Navigateur par défaut
(async () => {
  const b = document.getElementById('defBtn'), msg = document.getElementById('defMsg');
  if (await K.isDefaultBrowser()) { msg.textContent = 'Kaon est déjà votre navigateur par défaut.'; b.hidden = true; }
  b.onclick = async () => { b.disabled = true; try { await K.run('default'); msg.textContent = 'Demande envoyée : confirmez dans les Paramètres de Windows si besoin.'; } catch (e) { msg.textContent = e.message; } b.disabled = false; };
})();
// Export / import des réglages. Le panneau peut se fermer pendant le choix du fichier : les données de la page
// d'accueil importées sont alors appliquées à la prochaine ouverture (ici ou page Nouvel onglet).
const applyImported = async () => { const st = await K.takeImported(); if (st) await browser.storage.local.set(st); return st; };
applyImported();
document.getElementById('expBtn').onclick = async () => {
  const msg = document.getElementById('expMsg');
  try { if (await K.exportSettings(await browser.storage.local.get(['ntpPins', 'apps', 'appsSuite']))) msg.textContent = 'Réglages exportés.'; }
  catch (e) { msg.textContent = 'Échec : ' + e.message; }
};
document.getElementById('setImpBtn').onclick = async () => {
  const msg = document.getElementById('setImpMsg');
  try {
    const r = await K.importSettings();
    if (!r) return;
    await applyImported();
    msg.textContent = `Importé : ${r.prefs} réglages${r.storage ? " et la page d'accueil" : ''}.` // les protections du fichier qui diffèrent des vôtres ne sont jamais reprises
      + (r.ignored ? ` ${r.ignored} protection${r.ignored > 1 ? 's' : ''} à régler à la main.` : '');
  } catch (e) { msg.textContent = 'Échec : ' + e.message; }
};

// Fermeture des onglets inutilisés (kaon.archive.hours, 0 = jamais)
(async () => {
  const sel = document.getElementById('archiveH');
  sel.value = String((await K.getPrefs(['kaon.archive.hours']))['kaon.archive.hours'] || 0);
  sel.onchange = () => K.setPref('kaon.archive.hours', +sel.value);
})();

// Raccourcis : clic sur la combinaison, puis la nouvelle touche ; enregistrés dans kaon.shortcuts, appliqués aussitôt
(async () => {
  const box = document.getElementById('keys'), msg = document.getElementById('keysMsg'), L = KaonLogic;
  const say = (t, err) => { msg.textContent = t; msg.classList.toggle('err', !!err); };
  let list = await K.getShortcuts(), user = {};
  try { user = JSON.parse((await K.getPrefs(['kaon.shortcuts']))['kaon.shortcuts'] || '{}'); } catch {}
  if (!user || typeof user !== 'object' || Array.isArray(user)) user = {};
  const save = async (id, combo) => {
    if (combo) user[id] = combo; else delete user[id];
    await K.setPref('kaon.shortcuts', JSON.stringify(user));
    list = await K.getShortcuts(); paint();
  };
  const paint = () => box.replaceChildren(...list.map((s) => {
    const row = document.createElement('div'); row.className = 'row';
    const name = document.createElement('div'); name.innerHTML = '<b></b>'; name.firstChild.textContent = s.label;
    const k = document.createElement('button'); k.type = 'button'; k.className = 'act key-btn'; k.textContent = L.label(s.cur);
    k.setAttribute('aria-label', `${s.label} : ${L.label(s.cur)}. Modifier le raccourci`); k.setAttribute('aria-pressed', 'false');
    const def = document.createElement('button'); def.type = 'button'; def.className = 'act key-btn'; def.textContent = 'Par défaut';
    def.disabled = s.cur === s.def; def.setAttribute('aria-label', `${s.label} : remettre ${L.label(s.def)}`);
    def.onclick = async () => {
      const other = list.find((o) => o.id !== s.id && o.cur === s.def);
      if (other) return say(`${L.label(s.def)} est déjà utilisé par « ${other.label} ».`, true);
      await save(s.id, null); say(`${s.label} : ${L.label(s.def)}.`); box.querySelector(`[data-id="${s.id}"]`)?.focus();
    };
    let listening = false;
    const stop = () => { listening = false; k.setAttribute('aria-pressed', 'false'); k.textContent = L.label(s.cur); K.run('keysResume'); };
    k.onclick = () => { if (listening) return stop(); listening = true; k.setAttribute('aria-pressed', 'true'); k.textContent = 'Tapez…'; K.run('keysPause'); say(`Nouvelle combinaison pour « ${s.label} » (Échap : annuler).`); };
    k.onblur = () => { if (listening) stop(); };
    k.onkeydown = async (e) => {
      if (!listening) return;
      if (['Tab'].includes(e.key) && !e.ctrlKey && !e.altKey) return stop(); // Tab garde la navigation au clavier
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stop(); return say('Modification annulée.'); }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; // modificateur seul : on attend la touche
      const c = L.comboFromEvent(e);
      if (!c) return say('Combinaison non prise en charge : Ctrl ou Alt avec une lettre, un chiffre ou , . / ; = - ; ou une touche F1 à F24.', true);
      const other = list.find((o) => o.id !== s.id && o.cur === c);
      if (other) return say(`${L.label(c)} est déjà utilisé par « ${other.label} ». Choisissez une autre combinaison.`, true);
      const clash = await K.shortcutClash(c);
      listening = false; K.run('keysResume');
      // touche de Firefox remplacée : confirmation (pas de blocage)
      if (clash && !confirm(`${L.label(c)} est déjà une touche de Firefox (${clash.replace(/^key_/, '')}) : elle ne fonctionnera plus. Continuer ?`)) { stop(); return say('Modification annulée.'); }
      await save(s.id, c === s.def ? null : c); say(`${s.label} : ${L.label(c)}.`);
      box.querySelector(`[data-id="${s.id}"]`)?.focus();
    };
    k.dataset.id = s.id;
    row.append(name, k, def);
    return row;
  }));
  paint();
})();
