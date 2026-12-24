'use strict';
// Page Réglages de Kaon : rubriques, recherche, thèmes, raccourcis, proxy, mises à jour. Description des réglages : reglages-data.js
/* global K, buildRow, buildAccents, readPrefs, el, icon, KaonTheme, KAON_THEMES, KAON_SPACE_COLORS, KAON_SPACE_ICONS, KaonLogic */
const $ = (id) => document.getElementById(id);
const say = (t) => { $('live').textContent = t; };
const fail = (e) => 'Échec : ' + String(e.message || e).replace(/^Error: /, '');
const syncs = []; // tout ce qui se remet à jour quand une préférence change
let seq = 0; // lectures dans le désordre : seule la dernière est appliquée
async function refresh() { const n = ++seq, p = await readPrefs(); if (n === seq) { await Promise.all(syncs.map((f) => f(p))); paintShield?.(); } return p; }
let paintShield; // après toutes les lignes : l'état du bloqueur de pubs arrive plus tard que les autres
async function changed(pref, value, theme) {
  const p = await refresh();
  if (theme) { KaonTheme.applyPage(await K.getPrefs(KaonTheme.PREFS)); browser.runtime.sendMessage({ theme: 1 }).catch(() => {}); }
  return p;
}
const row = (key) => { const r = buildRow(key, changed); syncs.push(r.sync); return r; };
const rows = (...keys) => keys.map(row);
const block = (title, ...kids) => el('div', { className: 'block' }, title && el('h3', { textContent: title }), ...kids);
const group = (...kids) => el('div', { className: 'group' }, ...kids);
// ligne avec un bouton : fn(msg) peut écrire dans la description ; le bouton est bloqué pendant l'action
function action(name, desc, label, fn, cls = '') {
  const d = el('span', { className: 'desc msg', textContent: desc }), b = el('button', { type: 'button', className: 'btn ' + cls, textContent: label });
  d.setAttribute('role', 'status'); b.setAttribute('aria-label', `${label} : ${name}`);
  const msg = (t, bad) => { d.textContent = t; d.classList.toggle('bad', !!bad); };
  b.onclick = async () => { b.disabled = true; try { await fn(msg, b); } catch (e) { msg(fail(e), true); } b.disabled = false; };
  const r = el('div', { className: 'item' }, el('div', { className: 'txt' }, el('span', { className: 'name', textContent: name }), d), b);
  return Object.assign(r, { btn: b, msg });
}
const run = (cmd) => () => K.run(cmd);
function ask(title, text, ok) {
  $('dlgT').textContent = title; $('dlgP').textContent = text; $('dlgOk').textContent = ok; $('dlgOk').className = 'btn danger';
  const d = $('dlg'); d.returnValue = 'no'; d.showModal();
  return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
}

// ---------- Général ----------
function general() {
  const eng = el('select', { id: 'engine' });
  K.getEngines().then((e) => { eng.append(...e.list.map((n) => new Option(n, n, false, n === e.current))); });
  eng.onchange = () => K.setEngine(eng.value).catch((e) => say(fail(e)));
  const engRow = el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'engine', textContent: 'Moteur de recherche' })), eng);
  const def = action('Navigateur par défaut', 'Ouvrir vos liens avec Kaon.', 'Définir', async (msg) => { await K.run('default'); msg('Demande envoyée : confirmez dans les Paramètres de Windows si besoin.'); });
  K.isDefaultBrowser().then((y) => { if (y) { def.msg('Kaon ouvre déjà tous vos liens.'); def.btn.hidden = true; } });
  return [
    block('Démarrage', group(def, ...rows('session'))),
    block('Recherche', group(engRow, ...rows('suggest'))),
    block('Téléchargements et vidéos', group(...rows('dlDir', 'pipBtn', 'model3d'))),
    block('Importer', group(
      action("Depuis un autre navigateur", 'Favoris, historique et mots de passe de Chrome, Edge ou Firefox.', 'Importer', run('migrate')),
      action("Depuis l'ancien Kaon", 'Historique, favoris, raccourcis et réglages.', 'Importer', importOld))),
  ];
}
async function importOld(msg) {
  msg('Importation en cours…');
  const r = await K.importOld();
  if (!r.found) return msg('Ancien Kaon introuvable sur cet ordinateur.', true);
  const s = await browser.storage.local.get(['ntpPins', 'apps']);
  const merge = (old, add) => { const a = Array.isArray(old) ? old : []; for (const p of add) if (!a.some((x) => x.url === p.url)) a.push(p); return a; };
  const pins = merge(s.ntpPins, r.pins), apps = r.apps.length && Array.isArray(s.apps) ? merge(s.apps, r.apps) : s.apps; // liste par défaut gardée si jamais personnalisée
  await browser.storage.local.set(apps ? { ntpPins: pins, apps } : { ntpPins: pins });
  msg(`Importé : ${KaonLogic.nb(r.history, 'page')} d'historique, ${KaonLogic.nb(r.bookmarks, 'favori')}, ${KaonLogic.nb(r.pins.length, 'raccourci')}, ${KaonLogic.nb(r.settings, 'réglage')}.`);
}

// ---------- Apparence ----------
const themePrefs = () => K.getPrefs(KaonTheme.PREFS);
// carte d'un thème ; un thème vient avec son propre accent : le choix d'accent précédent est oublié
function themeCard(t) {
  const mini = el('span', { className: 'mini' }, ...[1, 2, 3, 4, 5].map(() => el('i')));
  for (const [n, v] of [['bg', t.bg], ['s1', t.s1], ['s3', t.s3], ['line', t.line], ['text', t.text], ['muted', t.muted], ['accent', t.accent], ['tb', `linear-gradient(100deg, ${t.tb1}, ${t.tb2})`]]) mini.style.setProperty('--t-' + n, v);
  const b = el('button', { type: 'button', className: 'theme', title: t.desc }, mini, el('b', { textContent: t.name }));
  b.dataset.id = t.id;
  b.onclick = async () => {
    const p = await themePrefs(), slot = KaonTheme.themeSlot(p);
    await K.setPref('kaon.accent', null); await K.setPref(slot, t.id); await changed(slot, t.id, true);
    say(`Thème ${t.name} appliqué${slot === 'kaon.theme' ? '' : slot === 'kaon.theme.dark' ? ' pour la nuit' : ' pour le jour'}.`);
  };
  return b;
}
const pressed = (g, p) => { const id = KaonTheme.tokens({ ...p, 'kaon.theme.draft': '', 'kaon.theme.space': '' }).id; for (const b of g.children) b.setAttribute('aria-pressed', String(b.dataset.id === id)); };
const themeGrid = (label) => { const g = el('div', { className: 'themes' }); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); return g; };

// Créateur de thème : l'aperçu passe par kaon.theme.draft, donc toute la fenêtre suit pendant le réglage
function myThemes() {
  const grid = themeGrid('Mes thèmes');
  let list = [], editing = null, contrast = 1, drawn = '';
  const color = (id, label) => {
    const i = el('input', { type: 'color', id, className: 'color' });
    return [i, el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: id, textContent: label })), i)];
  };
  const name = el('input', { id: 'thName', className: 'field', maxLength: 30, spellcheck: false, placeholder: 'Par exemple : Soirée' });
  const [bg, bgRow] = color('thBg', 'Couleur de fond'), [accent, accRow] = color('thAccent', 'Couleur des boutons et repères');
  const seg = el('div', { className: 'seg' }, ...['Doux', 'Normal', 'Fort'].map((l, i) => el('button', { type: 'button', textContent: l, onclick: () => { contrast = i; preview(); } })));
  seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Contraste');
  const paintSeg = () => [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === contrast)));
  const msg = el('span', { className: 'desc msg' }); msg.setAttribute('role', 'status');
  const tell = (t, bad) => { msg.textContent = t; msg.classList.toggle('bad', !!bad); };
  const btn = (text, cls, onclick) => el('button', { type: 'button', className: 'btn ' + cls, textContent: text, onclick });
  const spec = () => ({ name: name.value.trim(), bg: bg.value, accent: accent.value, contrast });
  // une couleur corrigée pour rester lisible se dit : sinon les boutons ne ressemblent pas à la case, sans raison visible
  const explain = () => {
    const t = KaonTheme.build({ ...spec(), id: 'x' }), way = (a, b) => (KaonTheme.ratio('#000000', b) > KaonTheme.ratio('#000000', a) ? 'éclaircie' : 'foncée');
    tell(t.accent.toLowerCase() !== accent.value ? `Couleur des boutons ${way(accent.value, t.accent)} pour rester lisible sur ce fond.`
      : t.bg.toLowerCase() !== bg.value ? `Couleur de fond ${way(bg.value, t.bg)} pour garder un texte lisible.` : 'Toute la fenêtre montre l\'aperçu.');
  };
  const draft = async (v) => { await K.setPref('kaon.theme.draft', v); await changed('kaon.theme.draft', v, true); };
  let busy = false, again = false; // le sélecteur de couleur envoie des dizaines de valeurs : une écriture à la fois, la dernière gagne
  const preview = async () => {
    paintSeg(); explain();
    if (busy) { again = true; return; }
    busy = true;
    do { again = false; if (!editor.hidden) await draft(JSON.stringify(spec())); } while (again);
    busy = false;
  };
  bg.oninput = accent.oninput = preview;
  const close = async (e) => { editor.hidden = true; await draft(null); create.focus({ focusVisible: !e?.detail }); };
  const open = async (c) => {
    editing = c.id ? c : null;
    name.value = c.name; bg.value = c.bg; accent.value = c.accent; contrast = c.contrast;
    del.hidden = copy.hidden = !editing;
    editor.hidden = false; await preview(); name.focus();
  };
  const store = async (l) => { await K.setPref('kaon.themes.custom', JSON.stringify(l)); };
  const add = async (c) => {
    const id = c.id || 'c' + Date.now().toString(36), l = KaonTheme.customList((await themePrefs())['kaon.themes.custom']);
    const i = l.findIndex((x) => x.id === id);
    if (i < 0 && l.length >= 30) throw new Error('30 thèmes au plus : supprimez-en un.');
    l.splice(i < 0 ? l.length : i, 1, { ...c, id });
    await store(l); await K.setPref('kaon.theme.draft', null); await K.setPref('kaon.accent', null);
    const slot = KaonTheme.themeSlot(await themePrefs());
    await K.setPref(slot, id); await changed(slot, id, true);
  };
  const save = btn('Enregistrer', 'primary', async (e) => {
    const c = { ...spec(), id: editing?.id };
    if (!KaonTheme.parseCode(KaonTheme.themeCode(c))) { tell(c.name ? 'Nom : lettres, chiffres, espaces et tirets.' : 'Donnez un nom au thème.', true); return name.focus(); }
    try { await add(c); editor.hidden = true; say(`Thème ${c.name} enregistré.`); grid.querySelector('[aria-pressed="true"]')?.focus({ focusVisible: !e.detail }); } catch (err) { tell(err.message, true); }
  });
  const del = btn('Supprimer', 'danger', async () => {
    if (!editing || !await ask(`Supprimer « ${editing.name} » ?`, 'Ce thème sera effacé de Kaon.', 'Supprimer')) return;
    await store(list.filter((x) => x.id !== editing.id));
    const p = await themePrefs();
    for (const n of ['kaon.theme', 'kaon.theme.light', 'kaon.theme.dark']) if (p[n] === editing.id) await K.setPref(n, null);
    say('Thème supprimé.'); await close();
  });
  const copy = btn('Copier le code', '', async () => {
    const t = KaonTheme.themeCode({ ...editing });
    try { await navigator.clipboard.writeText(t); tell('Code copié : ' + t); } catch { tell('Code à copier : ' + t); }
  });
  const editor = el('div', { className: 'group editor', hidden: true },
    el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'thName', textContent: 'Nom du thème' })), name),
    bgRow, accRow,
    el('div', { className: 'item' }, el('div', { className: 'txt' }, el('span', { className: 'name', textContent: 'Contraste' })), seg),
    el('div', { className: 'item foot' }, el('div', { className: 'txt' }, msg), del, copy, btn('Annuler', 'ghost', close), save));
  editor.setAttribute('role', 'group'); editor.setAttribute('aria-label', 'Créateur de thème');
  editor.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'Enter' && e.target === name) save.click(); };

  const create = btn('Créer', '', async () => {
    const p = await themePrefs(), t = KaonTheme.tokens({ ...p, 'kaon.theme.draft': '' }); // on part du thème affiché
    open({ name: '', bg: t.bg, accent: t.accent, contrast: 1 });
  });
  create.setAttribute('aria-label', 'Créer un thème');
  const edit = btn('Modifier', '', () => { const c = list.find((x) => x.id === grid.querySelector('[aria-pressed="true"]')?.dataset.id); if (c) open(c); });
  edit.setAttribute('aria-label', 'Modifier le thème actif');
  const code = el('input', { id: 'thCode', className: 'field', placeholder: 'kaon1:…', spellcheck: false });
  const codeMsg = el('span', { className: 'desc msg', textContent: 'Collez le code reçu d\'une autre personne.' }); codeMsg.setAttribute('role', 'status');
  const imp = btn('Ajouter', '', async () => {
    const c = KaonTheme.parseCode(code.value);
    codeMsg.classList.toggle('bad', !c);
    if (!c) { codeMsg.textContent = 'Code non reconnu.'; return code.focus(); }
    try { await add(c); code.value = ''; codeMsg.textContent = `Thème ${c.name} ajouté.`; } catch (e) { codeMsg.textContent = e.message; codeMsg.classList.add('bad'); }
  });
  imp.setAttribute('aria-label', 'Ajouter le thème du code');
  code.onkeydown = (e) => { if (e.key === 'Enter') imp.click(); };

  syncs.push((p) => {
    list = KaonTheme.customList(p['kaon.themes.custom']);
    if (drawn !== p['kaon.themes.custom']) { drawn = p['kaon.themes.custom']; grid.replaceChildren(...list.map((c) => themeCard(KaonTheme.build(c)))); }
    grid.hidden = !list.length;
    pressed(grid, p);
    edit.hidden = !list.some((c) => c.id === grid.querySelector('[aria-pressed="true"]')?.dataset.id);
  });
  K.setPref('kaon.theme.draft', null);
  addEventListener('pagehide', () => { K.setPref('kaon.theme.draft', null); });
  const rowsBox = group(
    el('div', { className: 'item' }, el('div', { className: 'txt' }, el('span', { className: 'name', textContent: 'Créer un thème' }), el('span', { className: 'desc', textContent: 'Fond, accent et contraste, avec aperçu en direct.' })), edit, create),
    el('div', { className: 'item code' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'thCode', textContent: 'Importer un thème' }), codeMsg), code, imp));
  return block('Mes thèmes', grid, editor, rowsBox);
}

// clair et sombre automatiques : activer ou couper ne change pas le thème affiché pour le mode en cours
function autoRows() {
  const auto = row('themeAuto'), box = auto.querySelector('input'), write = box.onchange;
  box.onchange = async () => {
    const t = KaonTheme.tokens(await themePrefs());
    await K.setPref(!box.checked ? 'kaon.theme' : t.dark ? 'kaon.theme.dark' : 'kaon.theme.light', t.id);
    await write();
  };
  const pick = (key, label) => {
    const s = el('select', { id: 'th' + key }), pref = 'kaon.theme.' + key;
    s.onchange = async () => { await K.setPref('kaon.accent', null); await K.setPref(pref, s.value); await changed(pref, s.value, true); };
    const r = el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'th' + key, textContent: label })), s);
    syncs.push((p) => {
      s.replaceChildren(...KaonTheme.all(p).map((t) => new Option(t.name, t.id, false, t.id === p[pref])));
      s.disabled = !p['kaon.theme.auto'];
    });
    return r;
  };
  return [auto, pick('light', 'Thème de jour'), pick('dark', 'Thème de nuit')];
}

function messageRow() {
  const i = el('input', { id: 'ntpMsg', className: 'field', maxLength: 60, placeholder: 'Bonjour Sam' });
  i.onchange = async () => { const v = i.value.trim(); await K.setPref('kaon.ntp.message', v); await changed('kaon.ntp.message', v, true); };
  syncs.push((p) => { if (document.activeElement !== i) i.value = p['kaon.ntp.message'] || ''; });
  return el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'ntpMsg', textContent: 'Message' }), el('span', { className: 'desc', textContent: 'Un prénom ou un mot, en haut à gauche. Il ne quitte pas votre ordinateur.' })), i);
}
function apparence() {
  const grid = (dark) => {
    const g = themeGrid(dark ? 'Thèmes sombres' : 'Thèmes clairs');
    g.append(...KAON_THEMES.filter((x) => !!x.dark === dark).map(themeCard));
    syncs.push((p) => pressed(g, p));
    return g;
  };
  const acc = buildAccents(changed), free = el('input', { type: 'color', className: 'color', title: 'Choisir une couleur libre' });
  free.setAttribute('aria-label', 'Choisir une couleur libre');
  free.onchange = async () => { await K.setPref('kaon.accent', free.value); await changed('kaon.accent', free.value, true); };
  syncs.push(acc.sync, (p) => {
    free.value = KaonTheme.tokens(p).accent;
    free.classList.toggle('on', !acc.querySelector('.swatch[aria-pressed="true"]')); // sinon : un contour et un « + », pas une pastille de plus
  });
  acc.append(free);
  const accRow = el('div', { className: 'item' }, el('div', { className: 'txt' }, el('span', { className: 'name', textContent: "Couleur d'accent" }), el('span', { className: 'desc', textContent: 'Les pastilles, ou une couleur libre.' })), acc);
  return [block('Thèmes sombres', grid(true)), block('Thèmes clairs', grid(false)), myThemes(), block('Jour et nuit', group(...autoRows())),
    block('Détails', group(accRow, ...rows('toolbar', 'radius', 'density', 'textSize', 'motion'))), block("Page d'accueil", group(...rows('newtab', 'ntpTiles', 'ntpToplinks', 'ntpClock'), messageRow())), block('Sites', group(...rows('darkSites')))];
}

// ---------- Barre et onglets ----------
const TOOLS = {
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
// apparence de chaque espace (kaon.spaces) ; la couleur et l'icône existent aussi au clic droit sur la pastille
function spacesBlock() {
  const box = el('div', { className: 'spaces' }), msg = el('p', { className: 'hint' }); msg.setAttribute('role', 'status');
  const HINT = 'Un espace avec son propre thème le garde tant que vous y êtes.';
  const read = (v) => { try { const l = JSON.parse(v); if (Array.isArray(l) && l.length) return l; } catch {} return [{ id: 1, name: 'Perso' }]; };
  let drawn = null;
  const write = async (id, key, value) => {
    const l = read((await K.getPrefs(['kaon.spaces']))['kaon.spaces']), s = l.find((x) => x.id === id);
    if (!s) return;
    if (value) s[key] = value; else delete s[key];
    try { await K.setPref('kaon.spaces', JSON.stringify(l)); msg.textContent = HINT; msg.classList.remove('bad'); } catch (e) { msg.textContent = fail(e); msg.classList.add('bad'); }
    drawn = null; await changed('kaon.spaces', null, true);
  };
  syncs.push((p) => {
    const state = p['kaon.spaces'] + p['kaon.themes.custom'];
    if (state === drawn) return;
    drawn = state;
    const focus = box.contains(document.activeElement) && document.activeElement.id;
    box.replaceChildren(...read(p['kaon.spaces']).map((s, i) => {
      const line = (key, label, ctl, ...more) => {
        ctl.id = `sp${s.id}-${key}`; ctl.onchange = () => write(s.id, key, ctl.value.trim()); ctl.setAttribute('aria-label', full(label));
        return el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: ctl.id, textContent: label })), ...more, ctl);
      };
      const full = (label) => `${s.name} : ${label.toLowerCase()}`; // nom complet pour les lecteurs d'écran, le titre le dit à l'œil
      const color = (key, label, shown) => {
        return line(key, label, el('input', { type: 'color', className: 'color', value: s[key] || shown }), reset(key, label));
      };
      const reset = (key, label) => {
        const b = el('button', { id: `sp${s.id}-${key}-reset`, type: 'button', className: 'btn ghost', textContent: 'Par défaut', hidden: !s[key], onclick: () => write(s.id, key, '') });
        b.setAttribute('aria-label', full(label) + ' par défaut');
        return b;
      };
      const icon = el('input', { className: 'field', maxLength: 8, value: s.icon || '', placeholder: '…', title: 'Un autre emoji', spellcheck: false });
      const iconRow = line('icon', 'Icône', icon);
      iconRow.append(el('div', { className: 'icons' }, reset('icon', 'Icône'), ...KAON_SPACE_ICONS.map((e, n) => {
        const b = el('button', { id: `sp${s.id}-icon-${n}`, type: 'button', textContent: e, onclick: () => write(s.id, 'icon', e) });
        b.setAttribute('aria-pressed', String(s.icon === e)); return b;
      }), icon));
      const theme = el('select', {}, new Option('Thème habituel', ''), ...KaonTheme.all(p).map((t) => new Option(t.name, t.id)));
      theme.value = s.theme || '';
      const own = KaonTheme.all(p).find((t) => t.id === s.theme) || KaonTheme.tokens(p);
      const shown = s.color || KAON_SPACE_COLORS[i % KAON_SPACE_COLORS.length], dot = el('span', s.icon ? { textContent: s.icon } : { className: 'dot' });
      if (!s.icon) dot.style.background = shown;
      dot.setAttribute('aria-hidden', 'true');
      // une icône remplace le point : sa couleur ne se verrait pas
      return el('div', {}, el('h4', {}, dot, s.name), group(iconRow, ...(s.icon ? [] : [color('color', 'Couleur de la pastille', shown)]), line('theme', 'Thème', theme), color('accent', "Couleur d'accent", own.accent)));
    }));
    if (focus) (document.getElementById(focus)?.checkVisibility() ? document.getElementById(focus) : document.getElementById(focus.replace(/-reset$/, '')))?.focus();
  });
  msg.textContent = HINT;
  return block('Espaces', msg, box);
}
function barre() {
  const box = el('div', { className: 'group tools' }); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Icônes de la barre');
  let n = 0; // deux clics rapprochés : seule la dernière réponse est dessinée
  const paint = async () => {
    const i = ++n, items = await K.getToolbarItems(); if (i !== n) return;
    const focus = box.contains(document.activeElement) && document.activeElement.dataset.id;
    box.replaceChildren(...items.filter((it) => TOOLS[it.id]).map((it) => {
      const b = el('button', { type: 'button', onclick: async () => { await K.setToolbarItem(it.id, !it.on); paint(); } }, icon(TOOLS[it.id]), it.label);
      b.dataset.id = it.id; b.setAttribute('aria-pressed', String(it.on)); return b;
    }));
    if (focus) box.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
  };
  syncs.push(paint);
  return [block("Icônes affichées", box), spacesBlock(), block('Disposition', group(...rows('bookmarks', 'barBottom', 'vtabs', 'sideRight', 'tabShape'))), block('Mémoire', group(...rows('sleep', 'sleepMin', 'archive'))), neverBlock()];
}

// sites ajoutés par clic droit sur un onglet ; le bloc n'apparaît que s'il y en a
function neverBlock() {
  const list = group(), box = block('Sites toujours éveillés', el('p', { className: 'hint', textContent: 'Jamais mis en veille ni fermés automatiquement.' }), list);
  syncs.push(async () => {
    let sites = [];
    try { sites = JSON.parse((await K.getPrefs(['kaon.sleep.never']))['kaon.sleep.never'] || '[]'); } catch {}
    if (!Array.isArray(sites)) sites = [];
    box.hidden = !sites.length;
    list.replaceChildren(...sites.map((s) => action(s, '', 'Retirer', async () => { await K.setPref('kaon.sleep.never', JSON.stringify(sites.filter((x) => x !== s))); await refresh(); $('main').focus({ preventScroll: true }); })));
  });
  return box;
}

// ---------- Confidentialité ----------
function confidentialite() {
  const web = rows('ads', 'tracking', 'finger', 'links', 'popups'), net = rows('https', 'dns', 'webrtc');
  return [
    block('', shield([...web.slice(0, 4), net[0], net[2]])), // pop-ups : coupé d'origine, un choix et non un manque
    block('Publicités et pistage', group(...web)),
    block('Connexion', proxy(net)),
    block('Mots de passe', group(...rows('passwords'), action('Mots de passe enregistrés', 'Voir, modifier ou exporter. Windows vous demande votre code.', 'Ouvrir', run('passwords')))),
    block('Vos traces', group(...rows('clearExit'), action('Effacer les données de navigation', "Choisissez la période et ce qui doit disparaître.", 'Effacer…', run('clear')))),
  ];
}
// état des protections en un regard ; le bouton remet celles qui sont coupées
function shield(lines) {
  const inputs = lines.map((r) => r.querySelector('input')), off = () => inputs.filter((i) => !i.checked);
  const box = el('div', { className: 'group shield' }, icon(TOOLS['kaon-shield']));
  const t = el('h3'), d = el('p', { className: 'desc' }), b = el('button', { type: 'button', className: 'btn', textContent: 'Tout activer', onclick: () => { for (const i of off()) i.click(); $('main').focus({ preventScroll: true }); } });
  box.append(el('div', { className: 'txt' }, t, d), b); d.setAttribute('role', 'status');
  paintShield = () => {
    const o = off().map((i) => i.closest('.item').querySelector('.name').textContent);
    box.classList.toggle('full', !o.length); b.hidden = !o.length;
    t.textContent = o.length ? `${inputs.length - o.length} protections actives sur ${inputs.length}` : 'Toutes les protections sont actives';
    d.textContent = o.length ? `Coupé : ${o.join(', ')}.` : "Si un site fonctionne mal, coupez l'anti-pistage pour lui seul avec le bouclier de la barre.";
  };
  return box;
}
function proxy(before) {
  const mode = el('select', { id: 'pxMode' }, new Option('Celui de Windows', 'system'), new Option('Aucun', 'none'), new Option('Personnalisé', 'manual'));
  const kind = el('select', { id: 'pxKind' }, new Option('SOCKS5', 'socks'), new Option('HTTP', 'http'));
  const f = (id, ph, label) => { const i = el('input', { id, className: 'field', placeholder: ph, spellcheck: false }); i.setAttribute('aria-label', label); return i; };
  const host = f('pxHost', 'Adresse', 'Adresse du proxy'), port = f('pxPort', 'Port', 'Port du proxy'), bypass = f('pxBypass', 'Sans proxy pour : localhost, 192.168.0.0/16, .intranet', 'Adresses sans proxy');
  kind.setAttribute('aria-label', 'Type de proxy'); port.inputMode = 'numeric';
  const msg = el('span', { className: 'msg' }); msg.setAttribute('role', 'status');
  const save = el('button', { type: 'submit', className: 'btn', textContent: 'Appliquer' });
  const form = el('form', { className: 'proxy', hidden: true }, kind, host, port, bypass, el('div', { className: 'end' }, msg, save));
  const set = async (p, done) => { msg.classList.remove('bad'); try { await K.setProxy(p); msg.textContent = done; } catch (e) { msg.textContent = fail(e); msg.classList.add('bad'); } };
  form.onsubmit = (e) => { e.preventDefault(); set({ mode: 'manual', kind: kind.value, host: host.value, port: port.value, bypass: bypass.value }, 'Proxy appliqué.'); };
  mode.onchange = () => { form.hidden = mode.value !== 'manual'; if (form.hidden) set({ mode: mode.value }, ''); else host.focus(); };
  K.getProxy().then((p) => { mode.value = p.mode; kind.value = p.kind; host.value = p.host; port.value = p.port || ''; bypass.value = p.bypass || ''; form.hidden = p.mode !== 'manual'; });
  const r = el('div', { className: 'item' }, el('div', { className: 'txt' }, el('label', { className: 'name', htmlFor: 'pxMode', textContent: 'Proxy' }), el('span', { className: 'desc', textContent: 'Intermédiaire par lequel passe votre connexion, souvent fourni par un VPN ou une entreprise.' })), mode);
  return group(...before, r, form);
}

// ---------- Tor ----------
const torPage = () => [
  block('', group(action('Fenêtre privée avec Tor', "Votre connexion passe par trois relais : les sites ne voient pas votre adresse IP. C'est plus lent.", 'Ouvrir', run('tor'), 'primary'))),
  block('Sécurité', group(...rows('torSafest', 'torRtc'))),
  block('Passer inaperçu', group(...rows('torUtc', 'torLang', 'torBox'))),
];

// ---------- Raccourcis : clic, puis la nouvelle combinaison ; enregistrés dans kaon.shortcuts ----------
function raccourcis() {
  const L = KaonLogic, HINT = 'Cliquez sur une combinaison pour la changer.';
  const hint = el('p', { className: 'hint', textContent: HINT }), box = group(); hint.setAttribute('role', 'status');
  const tell = (t, bad) => { hint.textContent = t; hint.classList.toggle('bad', !!bad); };
  let list = [], user = {};
  const load = async () => {
    list = await K.getShortcuts(); user = {};
    try { user = JSON.parse((await K.getPrefs(['kaon.shortcuts']))['kaon.shortcuts'] || '{}'); } catch {}
    if (!user || typeof user !== 'object' || Array.isArray(user)) user = {};
  };
  const save = async (id, combo) => {
    if (combo) user[id] = combo; else delete user[id];
    await K.setPref('kaon.shortcuts', JSON.stringify(user)); await load(); paint();
    box.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
  };
  const caps = (c) => L.label(c).split('+').map((k) => el('kbd', { textContent: k || '+' }));
  const paint = () => box.replaceChildren(...list.map((s) => {
    const k = el('button', { type: 'button', className: 'keys' }, ...caps(s.cur));
    k.dataset.id = s.id; k.setAttribute('aria-pressed', 'false'); k.setAttribute('aria-label', `${s.label} : ${L.label(s.cur)}. Modifier`);
    let on = false;
    const stop = () => { on = false; k.setAttribute('aria-pressed', 'false'); k.replaceChildren(...caps(s.cur)); K.run('keysResume'); };
    k.onclick = () => { if (on) { stop(); return tell(HINT); } on = true; k.setAttribute('aria-pressed', 'true'); k.textContent = 'Tapez les touches…'; K.run('keysPause'); tell(`Nouvelle combinaison pour « ${s.label} ». Échap pour annuler.`); };
    k.onblur = () => { if (on) stop(); };
    k.onkeydown = async (e) => {
      if (!on || (e.key === 'Tab' && !e.ctrlKey && !e.altKey)) return; // Tab garde la navigation au clavier
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stop(); return tell('Rien n\'a changé.'); }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; // modificateur seul : on attend la touche
      const c = L.comboFromEvent(e);
      if (!c) return tell('Utilisez Ctrl ou Alt avec une lettre, un chiffre ou un signe, ou une touche F1 à F24.', true);
      const other = list.find((o) => o.id !== s.id && o.cur === c);
      if (other) return tell(`${L.label(c)} sert déjà à « ${other.label} ».`, true);
      const clash = await K.shortcutClash(c);
      stop();
      if (clash && !await ask(`Remplacer ${L.label(c)} ?`, `Firefox utilise déjà cette combinaison (${clash.replace(/^key_/, '')}). Elle ne fera plus que « ${s.label} ».`, 'Remplacer')) return tell("Rien n'a changé.");
      await save(s.id, c === s.def ? null : c); tell(`${s.label} : ${L.label(c)}.`);
    };
    const undo = el('button', { type: 'button', className: 'btn ghost', textContent: 'Rétablir', hidden: s.cur === s.def, onclick: async () => {
      const other = list.find((o) => o.id !== s.id && o.cur === s.def);
      if (other) return tell(`${L.label(s.def)} sert déjà à « ${other.label} ».`, true);
      await save(s.id, null); tell(`${s.label} : ${L.label(s.def)}.`);
    } });
    undo.setAttribute('aria-label', `${s.label} : rétablir ${L.label(s.def)}`);
    return el('div', { className: 'item' }, el('div', { className: 'txt' }, el('span', { className: 'name', textContent: s.label })), undo, k);
  }));
  load().then(paint);
  return [block('', hint, box)];
}

// ---------- Système et À propos ----------
function systeme() {
  return [
    block('Affichage', group(...rows('gpu', 'overlay'))),
    block('Sauvegarde', group(
      action('Exporter mes réglages', "Réglages, espaces et page d'accueil dans un fichier. Sans le moteur de recherche, les boutons de la barre, le proxy ni l'image de fond.", 'Exporter', async (msg) => { if (await K.exportSettings(await browser.storage.local.get(['ntpPins', 'apps', 'appsSuite']))) msg('Réglages exportés.'); }),
      action('Importer des réglages', 'Depuis un fichier exporté par Kaon.', 'Importer', async (msg) => {
        const r = await K.importSettings(); if (!r) return;
        await applyImported(); await changed('', null, true);
        msg(`Importé : ${KaonLogic.nb(r.prefs, 'réglage')}${r.storage ? " et la page d'accueil" : ''}.` + (r.ignored ? ` ${r.ignored} protection${r.ignored > 1 ? 's' : ''} à régler à la main.` : ''));
      }))),
    block('Firefox', group(action('Extensions', 'Ajouter, couper ou retirer une extension.', 'Ouvrir', run('addons')), action('Paramètres avancés', 'Tous les paramètres hérités de Firefox : langues, autorisations, certificats…', 'Ouvrir', run('settings')))),
    block('Repartir de zéro', group(action('Réinitialiser Kaon', 'Favoris, historique, mots de passe, extensions et réglages. Vos données actuelles sont mises de côté dans un dossier à côté du profil.', 'Réinitialiser…', async () => {
      if (await ask('Réinitialiser Kaon ?', 'Kaon va se fermer puis redémarrer vide. Vos données actuelles restent dans un dossier de secours, mais Kaon ne les utilisera plus.', 'Tout réinitialiser')) await K.run('resetAll');
    }, 'danger'))),
  ];
}
function apropos() {
  const ver = el('span', { className: 'desc', textContent: 'Version …' }); syncs.push((p) => { ver.textContent = `Version ${p['kaon.version'] || '1.0.0'}`; });
  const upd = action('Mises à jour', 'Voir si une version plus récente existe.', 'Rechercher', async (msg, b) => {
    if (b.dataset.install) { msg('Téléchargement de la mise à jour…'); return K.installUpdate(); }
    msg('Recherche…');
    const u = await K.checkUpdate();
    msg(u.state === 'available' ? `La version ${u.version} est disponible.` : u.state === 'nourl' ? "Version d'essai : elle ne se met pas à jour toute seule." : u.state === 'portable' ? (u.next ? `La version ${u.next} est disponible : remplacez le dossier App.` : 'Version portable : remplacez le dossier App pour la mettre à jour.') : 'Kaon est à jour.');
    if (u.state === 'available') { b.textContent = 'Installer'; b.className = 'btn primary'; b.dataset.install = '1'; }
  });
  return [block('', group(el('div', { className: 'about' }, el('img', { src: 'mascotte.svg', alt: '' }), el('div', { className: 'txt' }, el('h3', { textContent: 'Kaon Canary' }), ver)), upd,
    action('Premiers pas', 'Revoir la page de bienvenue.', 'Ouvrir', () => browser.tabs.create({ url: 'firstrun.html' })))),
  block('Licence', el('p', { className: 'hint', textContent: "Kaon est un logiciel libre construit sur Firefox ESR (MPL 2.0). Ce n'est pas un produit de Mozilla." }))];
}

const PAGES = [
  ['general', 'Général', 'Démarrage, recherche et téléchargements.', general, '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h10M18 18h2"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>'],
  ['apparence', 'Apparence', 'Choisissez un thème, puis ajustez les détails.', apparence, '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1-1.5-1-2.5s1-1.5 2-1.5h2.5A3.5 3.5 0 0 0 21 11.5C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11.5" r=".5"/><circle cx="10.5" cy="7.5" r=".5"/><circle cx="15.5" cy="8" r=".5"/>'],
  ['barre', 'Barre et onglets', 'Ce que Kaon affiche autour des pages, et ce qu\'il fait des onglets inactifs.', barre, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 4v5"/>'],
  ['confidentialite', 'Confidentialité', 'Kaon bloque les publicités et le pistage dès l\'installation.', confidentialite, TOOLS['kaon-shield']],
  ['tor', 'Tor', "Naviguer sans montrer votre adresse IP. Ces réglages s'appliquent aux fenêtres privées avec Tor.", torPage, '<path d="M12 3c0 3-7 6-7 11a7 7 0 0 0 14 0c0-5-7-8-7-11z"/><path d="M12 9c0 2-3 3.5-3 6a3 3 0 0 0 6 0c0-2.5-3-4-3-6z"/>'],
  ['raccourcis', 'Raccourcis clavier', 'Les combinaisons propres à Kaon.', raccourcis, '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'],
  ['systeme', 'Système', 'Affichage, sauvegarde et paramètres avancés.', systeme, '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'],
  ['a-propos', 'À propos', '', apropos, '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'],
];
const sections = new Map(), links = new Map();
for (const [id, title, lead, make, ic] of PAGES) {
  const s = el('section', { id: 's-' + id }, el('header', {}, el('h2', { textContent: title }), lead && el('p', { textContent: lead })), ...make());
  sections.set(id, s); $('main').append(s);
  const a = el('a', { href: '#' + id }, icon(ic), title); links.set(id, a); $('nav').append(a);
}
const none = el('div', { className: 'empty', hidden: true }, el('img', { src: 'mascotte-vide.svg', alt: '' }), el('strong', { textContent: 'Aucun réglage trouvé' }), 'Essayez un autre mot, comme « onglet » ou « thème ».');
$('main').append(none);

// ---------- Navigation et recherche ----------
const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const LINES = '.item, .themes, .tools';
function show(focus) {
  const words = plain($('q').value.trim()).split(/\s+/).filter(Boolean), id = sections.has(location.hash.slice(1)) ? location.hash.slice(1) : 'general';
  $('main').classList.toggle('found', words.length > 0);
  let any = false;
  for (const [k, s] of sections) {
    let seen = false;
    for (const l of s.querySelectorAll(LINES)) {
      // rubrique, bloc et ligne comptent ; attributs inclus pour les thèmes et les icônes
      const hay = plain([s.querySelector('h2').textContent, l.closest('.block').querySelector('h3')?.textContent, l.closest('.spaces > div')?.firstChild.textContent, l.textContent, l.getAttribute('aria-label')].join(' '));
      l.hidden = words.length > 0 && !words.every((w) => hay.includes(w));
      seen ||= !l.hidden;
    }
    for (const b of s.querySelectorAll('.block')) b.hidden = words.length > 0 && !b.querySelector('.item:not([hidden]), .themes:not([hidden]), .tools:not([hidden])');
    s.hidden = words.length ? !seen : k !== id;
    any ||= !s.hidden;
    if (!words.length && k === id) links.get(k).setAttribute('aria-current', 'page'); else links.get(k).removeAttribute('aria-current');
  }
  none.hidden = any;
  document.title = words.length ? 'Réglages' : `${sections.get(id).querySelector('h2').textContent} · Réglages`;
  if (focus) { scrollTo(0, 0); $('main').focus({ preventScroll: true }); }
}
$('q').oninput = () => show();
$('q').onkeydown = (e) => { if (e.key === 'Escape' && $('q').value) { e.preventDefault(); $('q').value = ''; show(); } };
$('nav').onclick = () => { if ($('q').value) { $('q').value = ''; show(); } };
addEventListener('hashchange', () => show(true));
addEventListener('keydown', (e) => { if ((e.key === 'f' && e.ctrlKey && !e.shiftKey && !e.altKey) || (e.key === '/' && !e.target.closest('input, select, dialog, .keys'))) { e.preventDefault(); $('q').select(); } });

// réglages importés pendant que la page était fermée
const applyImported = async () => { const st = await K.takeImported(); if (st) await browser.storage.local.set(st); };
applyImported();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }); // changé dans le panneau ou une autre fenêtre
browser.runtime.onMessage.addListener((m) => { if (m?.theme) refresh(); });
KaonTheme.live(K);
show(); refresh();
