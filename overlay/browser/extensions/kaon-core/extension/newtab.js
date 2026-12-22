'use strict';
// Page Nouvel onglet de Kaon : recherche, liens Proton Mail / Images, grille d'applications (9 points), raccourcis épinglés.
// Simples liens vers les sites : rien n'est intégré au navigateur. Données dans browser.storage.local (profil).
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const isPrivate = () => document.body.classList.contains('private');
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

const APP_DEFAULTS = [
  ['Proton Mail', 'https://mail.proton.me/'], ['Agenda', 'https://calendar.proton.me/'], ['Drive', 'https://drive.proton.me/'],
  ['Docs', 'https://docs.proton.me/'], ['Pass', 'https://pass.proton.me/'], ['Lumo', 'https://lumo.proton.me/'],
  ['SimpleLogin', 'https://app.simplelogin.io/'], ['Notes', 'https://app.standardnotes.com/'], ['DuckDuckGo', 'https://duckduckgo.com/'],
];
// Suites de services proposées (menu déroulant) : les plus respectueuses de la vie privée en premier
const SUITES = {
  'Infomaniak': [['Mail', 'https://mail.infomaniak.com/'], ['kDrive', 'https://kdrive.infomaniak.com/'], ['Agenda', 'https://calendar.infomaniak.com/'],
    ['Contacts', 'https://contacts.infomaniak.com/'], ['kChat', 'https://kchat.infomaniak.com/'], ['kMeet', 'https://kmeet.infomaniak.com/'], ['SwissTransfer', 'https://www.swisstransfer.com/']],
  'Proton': [['Proton Mail', 'https://mail.proton.me/'], ['Agenda', 'https://calendar.proton.me/'], ['Drive', 'https://drive.proton.me/'],
    ['Docs', 'https://docs.proton.me/'], ['Pass', 'https://pass.proton.me/'], ['Lumo', 'https://lumo.proton.me/'], ['Wallet', 'https://wallet.proton.me/']],
  'Libres et chiffrés': [['CryptPad', 'https://cryptpad.fr/'], ['Element', 'https://app.element.io/'], ['Jitsi Meet', 'https://meet.jit.si/'],
    ['Ente Photos', 'https://web.ente.io/'], ['OpenStreetMap', 'https://www.openstreetmap.org/'], ['SimpleLogin', 'https://app.simplelogin.io/'], ['Notes', 'https://app.standardnotes.com/']],
  'Mailbox.org': [['Mailbox.org', 'https://login.mailbox.org/'], ['Posteo', 'https://posteo.de/']],
  'Google': [['Gmail', 'https://mail.google.com/'], ['Drive', 'https://drive.google.com/'], ['Docs', 'https://docs.google.com/'],
    ['Agenda', 'https://calendar.google.com/'], ['Photos', 'https://photos.google.com/'], ['Maps', 'https://maps.google.com/'], ['YouTube', 'https://www.youtube.com/']],
  'Microsoft': [['Outlook', 'https://outlook.live.com/'], ['OneDrive', 'https://onedrive.live.com/'], ['Office', 'https://www.office.com/'], ['Teams', 'https://teams.live.com/']],
  'Autres': [['DuckDuckGo', 'https://duckduckgo.com/'], ['Startpage', 'https://www.startpage.com/'], ['DeepL', 'https://www.deepl.com/translator'], ['Tuta', 'https://app.tuta.com/']],
};
let suite = ''; // '' = vos favoris (modifiables) ; sinon une suite de services
// suggestions générales, en bas du panneau (Tuta en dernier)
const APP_SUGGEST = [
  ['CryptPad', 'https://cryptpad.fr/'], ['Jitsi Meet', 'https://meet.jit.si/'], ['OpenStreetMap', 'https://www.openstreetmap.org/'],
  ['DeepL', 'https://www.deepl.com/translator'], ['Ente Photos', 'https://web.ente.io/'], ['Element', 'https://app.element.io/'],
  ['YouTube', 'https://www.youtube.com/'], ['Startpage', 'https://www.startpage.com/'], ['Tuta', 'https://app.tuta.com/'],
];

let pins = [], apps = [], appsEdit = false, pinEditing = false;
// icônes au trait ; chemins constants, jamais de donnée
const ICONS = { x: 'M7 7l10 10M17 7 7 17', plus: 'M12 5v14M5 12h14', check: 'm5 12.5 4.5 4.5L19 7.5', edit: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z' };
function svgIcon(n) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[n]); s.append(p);
  return s;
}
const save = () => browser.storage.local.set({ ntpPins: pins, apps });
// une autre page Nouvel onglet (ou un import de réglages) a changé les données : ne pas les écraser avec une copie périmée
browser.storage.onChanged.addListener((c, area) => {
  if (area !== 'local' || !(c.ntpPins || c.apps)) return;
  if (c.ntpPins) pins = Array.isArray(c.ntpPins.newValue) ? c.ntpPins.newValue : [];
  if (c.apps) apps = Array.isArray(c.apps.newValue) ? c.apps.newValue : APP_DEFAULTS.map(([name, url]) => ({ name, url }));
  renderTiles();
  if (!$('apps').classList.contains('hidden')) renderApps();
});

// Adresse saisie → URL, sinon null (c'est alors une recherche)
const toUrl = (v) => KaonLogic.webUrl(v); // règle partagée avec la palette (logic.js)
// pages internes : une page web ne peut pas y naviguer (location.href refusé), l'extension non plus ; c'est le navigateur qui les ouvre
const ABOUT_RUN = { 'about:preferences': 'settings', 'about:settings': 'settings', 'about:logins': 'passwords', 'about:addons': 'addons' };
function go(v, newTab) {
  const url = toUrl(v);
  if (/^about:/i.test(url || '')) {
    if (/^about:blank$/i.test(url)) return newTab ? browser.tabs.create({ url, active: false }) : browser.tabs.update({ url });
    // 'open:<adresse>' : commande de run() pour les autres pages about: (about:config…) ; ignorée par un parent.js qui ne la connaît pas
    return browser.kaon.run(ABOUT_RUN[url.toLowerCase().replace(/[#?].*/, '')] || 'open:' + url).catch(() => toast('Cette page interne ne peut pas être ouverte d\'ici.'));
  }
  if (url) return newTab ? browser.tabs.create({ url, active: false }) : (location.href = url);
  browser.search.search({ query: v.trim(), disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' }); // moteur choisi dans les paramètres
}

// Icône du site lui-même (aucun service tiers) : adresse mémorisée, sinon /favicon.ico, sinon l'icône déclarée
// dans la page d'accueil du site (<link rel="icon">) ; l'initiale en dernier recours.
const ICONS_KEY = 'siteIcons';
let iconCache = null;
const iconStore = async () => (iconCache ??= (await browser.storage.local.get(ICONS_KEY))[ICONS_KEY] || {});
function icon(url, name) {
  const host = hostOf(url), box = el('div', { className: 'ti' }), img = el('img', { alt: '' });
  // teinte propre à chaque site, tirée de son adresse : on le retrouve à la couleur
  box.style.setProperty('--h', [...host].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7));
  const letter = () => { img.remove(); box.textContent = [...(name || host)][0]?.toUpperCase() || '?'; };
  let queue = null;
  img.onload = async () => { const s = await iconStore(); if (s[host] !== img.src) { s[host] = img.src; browser.storage.local.set({ [ICONS_KEY]: s }); } };
  img.onerror = async () => {
    queue ??= await browser.kaon.siteIcons(host);
    const next = queue.shift();
    if (next) img.src = next; else letter();
  };
  iconStore().then((s) => { img.src = s[host] || `https://${host}/favicon.ico`; });
  box.append(img);
  return box;
}

let undo = null, toastTimer = 0;
function toast(text, onUndo) {
  const t = $('toast');
  t.querySelector('span').textContent = text;
  undo = onUndo;
  t.querySelector('button').hidden = !onUndo; // message d'erreur : rien à annuler
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 5000);
}
$('toast').querySelector('button').onclick = () => { undo?.(); $('toast').classList.add('hidden'); };

function addPin(name, url) {
  if (!/^https?:/.test(url || '') || pins.some((p) => p.url === url)) return renderTiles();
  pins.push({ name: name || hostOf(url).replace(/^www\./, ''), url });
  save(); renderTiles();
}

// colonnes : autant que le champ de recherche (640 px) en contient, selon la taille choisie
const tileCols = () => $('tiles').style.setProperty('--n', Math.min({ small: 7, large: 5 }[document.body.dataset.tiles] || 6, pins.length + 1));
function renderTiles() {
  const box = $('tiles');
  box.replaceChildren();
  if (isPrivate()) return; // fenêtre privée : jamais vos sites habituels à l'écran
  box.classList.toggle('none', !pins.length && !pinEditing);
  tileCols();
  if (!pins.length && !pinEditing) {
    const plus = el('button', { className: 'btn primary tile-plus', type: 'button' }, svgIcon('plus'), 'Ajouter un raccourci');
    plus.onclick = () => { pinEditing = true; renderTiles(); };
    const more = el('button', { className: 'btn ghost', type: 'button', textContent: 'Voir les applications' });
    more.onclick = () => $('appsBtn').click();
    box.append(el('div', { className: 'txt' }, el('strong', { textContent: 'Vos sites à portée de clic' }), el('span', { textContent: 'Ajoutez une adresse, ou glissez une application sur la page.' })), el('div', { className: 'acts' }, plus, more));
    return;
  }
  for (const p of pins) {
    const a = el('a', { className: 'tile', href: p.url, title: p.url }, icon(p.url, p.name), el('span', { textContent: p.name }));
    // le bouton est à côté du lien, pas dedans : un contrôle dans un <a> est mal annoncé et mal activé au clavier
    const x = el('button', { className: 'tile-x', type: 'button', title: 'Retirer ce raccourci' });
    x.append(svgIcon('x'));
    x.setAttribute('aria-label', 'Retirer le raccourci : ' + p.name);
    x.onclick = () => {
      const i = pins.indexOf(p);
      pins.splice(i, 1); save(); renderTiles();
      toast(`Raccourci retiré : ${p.name}`, () => { pins.splice(i, 0, p); save(); renderTiles(); });
    };
    box.append(el('div', { className: 'tile-box' }, a, x));
  }
  if (pinEditing) {
    const u = el('input', { className: 'field', placeholder: 'Adresse du site', spellcheck: false, ariaLabel: 'Adresse du site' });
    const n = el('input', { className: 'field', placeholder: 'Nom (facultatif)', spellcheck: false, ariaLabel: 'Nom du raccourci' });
    const no = el('button', { className: 'btn ghost', type: 'button', textContent: 'Annuler' });
    const ok = el('button', { className: 'btn primary', type: 'button', textContent: 'Ajouter' });
    const done = () => {
      const url = toUrl(u.value);
      if (!/^https?:/.test(url || '')) { u.setAttribute('aria-invalid', 'true'); return u.focus(); } // adresse invalide : le formulaire reste ouvert
      pinEditing = false; addPin(n.value.trim(), url);
    };
    const cancel = () => { pinEditing = false; renderTiles(); };
    ok.onclick = done; no.onclick = cancel;
    for (const i of [u, n]) i.onkeydown = (e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') cancel(); };
    box.append(el('div', { className: 'tile-form group' }, u, n, el('div', {}, no, ok)));
    u.focus();
  } else {
    const plus = el('button', { className: 'tile tile-plus', type: 'button', title: 'Ajouter un raccourci' }, el('div', { className: 'ti' }, svgIcon('plus')), el('span', { textContent: 'Ajouter' }));
    plus.onclick = () => { pinEditing = true; renderTiles(); };
    box.append(plus);
  }
}

function appTile(app, mode) {
  const b = el('button', { className: 'app', title: app.url }, icon(app.url, app.name), el('span', { className: 'app-name', textContent: app.name }));
  if (mode) { b.append(el('span', { className: 'app-badge ' + mode }, svgIcon(mode === 'remove' ? 'x' : 'plus'))); b.setAttribute('aria-label', (mode === 'remove' ? 'Retirer ' : 'Ajouter ') + app.name); }
  b.onclick = () => {
    if (mode === 'remove') { apps = apps.filter((a) => a !== app); save(); return renderApps(); }
    if (mode === 'add') { if (!apps.some((a) => a.url === app.url)) apps.push({ ...app }); save(); return renderApps(); }
    location.href = app.url;
  };
  b.onauxclick = (e) => { if (e.button === 1 && !mode) browser.tabs.create({ url: app.url, active: false }); };
  b.draggable = !mode;
  b.ondragstart = (e) => { e.dataTransfer.setData('application/x-kaon-app', JSON.stringify(app)); e.dataTransfer.effectAllowed = 'copy'; };
  return b;
}

function renderApps() {
  const mine = el('div', { className: 'apps-grid' }), more = el('div', { className: 'apps-grid' });
  // fenêtre privée : jamais la liste de l'utilisateur (comme les raccourcis) ; les applications par défaut, sans modification possible
  const shown = isPrivate() ? APP_DEFAULTS.map(([name, url]) => ({ name, url })) : apps;
  // en-tête : menu pour choisir ce qui s'affiche en haut (vos favoris, Infomaniak, Proton, Google…)
  const pick = el('select', { className: 'apps-suite', title: 'Choisir les services affichés', ariaLabel: 'Services affichés' });
  pick.append(el('option', { value: '', textContent: 'Vos applications', selected: !suite }));
  for (const k of Object.keys(SUITES)) pick.append(el('option', { value: k, textContent: k, selected: k === suite }));
  pick.onchange = () => { suite = pick.value; appsEdit = false; if (!isPrivate()) browser.storage.local.set({ appsSuite: suite }); renderApps(); };
  const head = el('div', { className: 'apps-head' }, pick);
  if (!suite && !isPrivate()) {
    const edit = el('button', { className: 'btn ghost icon' + (appsEdit ? ' on' : ''), type: 'button', title: appsEdit ? 'Terminer' : 'Modifier vos applications' }, svgIcon(appsEdit ? 'check' : 'edit'));
    edit.setAttribute('aria-label', appsEdit ? 'Terminer la modification des applications' : 'Modifier vos applications');
    edit.onclick = () => { appsEdit = !appsEdit; renderApps(); };
    head.append(edit);
  }
  const fav = el('div', { className: 'apps-fav' }, head, mine);
  if (suite) for (const [name, url] of SUITES[suite] || []) mine.append(appTile({ name, url }, ''));
  else for (const a of shown) mine.append(appTile(a, appsEdit ? 'remove' : ''));
  if (!suite && appsEdit && !isPrivate()) {
    const inp = el('input', { className: 'field', placeholder: 'Adresse du site', spellcheck: false, ariaLabel: 'Adresse du site' });
    const add = () => {
      const u = toUrl(inp.value);
      if (!u || !/^https?:/.test(u)) return inp.setAttribute('aria-invalid', 'true');
      if (apps.some((a) => a.url === u)) return renderApps();
      const name = hostOf(u).replace(/^www\./, '').split('.')[0];
      apps.push({ name: name.charAt(0).toUpperCase() + name.slice(1), url: u }); save(); renderApps();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    const btn = el('button', { className: 'btn primary', type: 'button', textContent: 'Ajouter' });
    btn.onclick = add;
    fav.append(el('div', { className: 'apps-add' }, inp, btn));
  }
  for (const [name, url] of APP_SUGGEST) if (!shown.some((m) => m.url === url)) more.append(appTile({ name, url }, !suite && appsEdit ? 'add' : ''));
  if (!more.children.length) more.append(el('small', { className: 'apps-empty', textContent: 'Toutes les suggestions sont dans vos applications.' }));
  $('apps').replaceChildren(fav, el('div', { className: 'apps-sub', textContent: 'Autres suggestions' }), more);
}

$('appsBtn').onclick = () => { const p = $('apps'); if (p.classList.toggle('hidden')) return; appsEdit = false; renderApps(); };
addEventListener('mousedown', (e) => { if (!$('apps').contains(e.target) && !$('appsBtn').contains(e.target)) $('apps').classList.add('hidden'); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('apps').classList.add('hidden'); });

// Glisser une icône de la grille et la déposer sur la page : elle devient un raccourci
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('application/x-kaon-app')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('drop', (e) => {
  const raw = e.dataTransfer?.getData('application/x-kaon-app');
  if (!raw) return;
  e.preventDefault();
  try { const a = JSON.parse(raw); if (typeof a?.name === 'string' && typeof a.url === 'string') addPin(a.name.slice(0, 100), a.url); } catch {}
});

$('search').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && $('search').value.trim()) go($('search').value, e.altKey); };

(async () => {
  await KaonTheme.live(browser.kaon); // thème choisi (couleurs, fond), mis à jour en direct depuis les réglages
  const tab = await browser.tabs.getCurrent();
  if (tab?.incognito) {
    document.body.classList.add('private'); $('private').classList.remove('hidden'); document.title = 'Navigation privée';
    loadNtp();
    const t = await browser.kaon.getTor();
    document.body.classList.toggle('tor', t.on);
    if (t.on) {
      $('pvTitle').textContent = 'Navigation privée avec Tor';
      $('pvT1').textContent = 'Protégé'; $('pvD1').textContent = 'Votre trafic passe par le réseau Tor : les sites ne voient pas votre adresse IP.';
      $('pvT2').textContent = 'Pour aller plus loin'; $('pvD2').textContent = 'Pour un anonymat maximal, utilisez le Tor Browser.';
    } else $('pvD2').textContent += " Le bouton Tor, dans la barre d'onglets, fait passer cette fenêtre par le réseau Tor.";
  }
  { const st = await browser.kaon.takeImported().catch(() => null); if (st) await browser.storage.local.set(st); } // réglages importés en attente
  const s = await browser.storage.local.get(['ntpPins', 'apps', 'appsSuite']);
  if (SUITES[s.appsSuite]) suite = s.appsSuite; // vide ou inconnu : vos favoris
  pins = Array.isArray(s.ntpPins) ? s.ntpPins : [];
  apps = Array.isArray(s.apps) ? s.apps : APP_DEFAULTS.map(([name, url]) => ({ name, url }));
  renderTiles();
  $('search').focus();
})();

// ---------- Pinceau : thèmes, couleurs et fond de la page d'accueil (mêmes réglages que les réglages rapides) ----------
let tp = null, ntImage = '';
const tpEl = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// image de fond choisie (gardée sur cet ordinateur, jamais envoyée) : affichée seulement avec le fond « Image »
function applyImage() {
  const on = document.documentElement.dataset.nt === 'image' && /^data:image\//.test(ntImage) && !document.body.classList.contains('private');
  document.body.style.backgroundImage = on ? `linear-gradient(color-mix(in srgb, var(--bg) 35%, transparent), color-mix(in srgb, var(--bg) 35%, transparent)), url("${ntImage}")` : '';
  document.body.classList.toggle('has-image', !!on);
}
async function themeChanged(name, value) {
  await browser.kaon.setPref(name, value);
  if (value === null) delete tp[name]; else tp[name] = value;
  KaonTheme.applyPage(tp); applyImage(); applyNtp(tp); renderThemePanel();
  browser.runtime.sendMessage({ theme: 1 }).catch(() => {}); // autres pages et fenêtres
}
// réduit l'image (1920 px au plus) pour garder une page d'accueil rapide
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.width || !img.height) return reject(new Error('Image illisible'));
      const s = Math.min(1, 1920 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => reject(new Error('Image illisible'));
    // lecture en data: (la page n'autorise pas les adresses blob:)
    const r = new FileReader();
    r.onload = () => { img.src = r.result; };
    r.onerror = () => reject(new Error('Image illisible'));
    r.readAsDataURL(file);
  });
}
// réglages de la page : taille des raccourcis, liens du haut, horloge et message (jamais envoyés)
const NTP = ['kaon.ntp.tiles', 'kaon.ntp.toplinks', 'kaon.ntp.clock', 'kaon.ntp.message'];
let clockTimer = 0;
function applyNtp(p) {
  document.body.dataset.tiles = p['kaon.ntp.tiles'] || 'normal';
  tileCols();
  for (const a of document.querySelectorAll('#top a')) a.hidden = p['kaon.ntp.toplinks'] === false;
  const clock = !!p['kaon.ntp.clock'], hello = document.body.classList.contains('private') ? '' : p['kaon.ntp.message'] || '';
  $('hello').textContent = hello;
  $('clock').hidden = !clock;
  $('greet').classList.toggle('hidden', !clock && !hello);
  clearInterval(clockTimer);
  if (!clock) return;
  const tick = () => { $('clock').textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  tick(); clockTimer = setInterval(tick, 5000);
}
const loadNtp = () => browser.kaon.getPrefs(NTP).then(applyNtp);
// Panneau construit une fois : un choix ne change que l'état des contrôles (focus et animations gardés).
// Seules les pastilles de thème sont refaites, quand la liste des thèmes a changé.
let panelSyncs = null;
function renderThemePanel() {
  panelSyncs ??= buildThemePanel();
  const k = KaonTheme.tokens(tp);
  for (const f of panelSyncs) f(k);
}
function buildThemePanel() {
  const syncs = [], box = $('themePanel');
  const head = (t) => tpEl('div', { className: 'tp-h', textContent: t });
  const press = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
  const chips = tpEl('div', { className: 'tp-themes', role: 'group', ariaLabel: 'Thème' });
  let drawn = null;
  syncs.push((k) => {
    const all = KaonTheme.all(tp), list = JSON.stringify(all.map((t) => [t.id, t.name, t.bg, t.accent]));
    if (drawn !== list) {
      drawn = list;
      chips.replaceChildren(...all.map((t) => {
        const b = tpEl('button', { className: 'tp-theme', type: 'button', title: t.desc }, tpEl('i'), t.name);
        b.dataset.id = t.id;
        b.firstChild.style.background = `linear-gradient(135deg, ${t.bg} 0 45%, ${t.accent} 45% 75%, ${t.accent2} 75%)`;
        b.onclick = async () => { await browser.kaon.setPref('kaon.accent', null); delete tp['kaon.accent']; themeChanged(KaonTheme.themeSlot(tp), t.id); };
        return b;
      }));
    }
    for (const b of chips.children) press(b, b.dataset.id === k.id);
  });
  const acc = tpEl('div', { className: 'tp-acc', role: 'group', ariaLabel: 'Couleur d\'accent' });
  for (const [c, name] of KAON_ACCENTS) {
    const b = tpEl('button', { className: 'tp-sw', type: 'button', title: name });
    b.setAttribute('aria-label', 'Accent ' + name); b.style.background = c;
    b.onclick = () => themeChanged('kaon.accent', c);
    syncs.push((k) => press(b, c === k.accent));
    acc.append(b);
  }
  // choix groupés : cur(k) rend la valeur en cours, conv la forme à enregistrer
  const seg = (label, items, name, cur, conv = (v) => v) => {
    const box = tpEl('div', { className: 'seg', role: 'group', ariaLabel: label }, ...items.map(([v, l]) => {
      const b = tpEl('button', { type: 'button', textContent: l });
      b.dataset.v = v; b.onclick = () => themeChanged(name, conv(v));
      return b;
    }));
    syncs.push((k) => {
      const on = () => box.querySelector('[aria-pressed="true"]'), old = on(), from = KaonTheme.place(old), v = String(cur(k));
      for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === v));
      if (on() !== old) KaonTheme.slide(from, on());
    });
    return box;
  };
  const bgs = seg('Fond de la page d\'accueil', [['theme', 'Thème'], ['glow', 'Halo'], ['solid', 'Uni'], ['grad', 'Dégradé'], ['mesh', 'Maillage'], ['grain', 'Grain'], ['image', 'Image']], 'kaon.theme.nt', () => tp['kaon.theme.nt'] || 'theme');
  bgs.classList.add('grid');
  const file = tpEl('input', { type: 'file', accept: 'image/*', hidden: true });
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    try { ntImage = await loadImage(f); await browser.storage.local.set({ ntImage }); themeChanged('kaon.theme.nt', 'image'); }
    catch (e) { toast(e.message); }
    file.value = ''; // la même image peut être reprise après « Retirer »
  };
  const pick = tpEl('button', { className: 'btn', type: 'button' }), del = tpEl('button', { className: 'btn', type: 'button', textContent: 'Retirer' });
  pick.onclick = () => file.click();
  del.onclick = async () => { ntImage = ''; await browser.storage.local.remove('ntImage'); pick.focus(); themeChanged('kaon.theme.nt', 'theme'); };
  syncs.push(() => { pick.textContent = ntImage ? 'Changer l\'image' : 'Choisir une image'; del.hidden = !ntImage; });
  const check = (name, label, def) => {
    const c = tpEl('input', { type: 'checkbox' });
    c.onchange = () => themeChanged(name, c.checked);
    syncs.push(() => { c.checked = tp[name] ?? def; });
    return tpEl('label', { className: 'tp-check' }, tpEl('span', { textContent: label }), c);
  };
  const MSG = 'kaon.ntp.message', hello = tpEl('input', { className: 'field', maxLength: 60, placeholder: 'Par exemple : Bonjour Sam' });
  hello.oninput = () => applyNtp({ ...tp, [MSG]: hello.value.trim() }); // visible à chaque frappe, enregistré en quittant le champ
  hello.onchange = () => themeChanged(MSG, hello.value.trim());
  syncs.push(() => { if (document.activeElement !== hello) hello.value = tp[MSG] || ''; });
  box.replaceChildren(
    head('Thème'), chips,
    head('Couleur d\'accent'), acc,
    head('Fond de la page d\'accueil'), bgs, tpEl('div', { className: 'tp-img' }, pick, del, file),
    head('Barre d\'outils'), seg('Barre d\'outils', [['plain', 'Unie'], ['tinted', 'Teintée'], ['gradient', 'Dégradé']], 'kaon.theme.tb', () => tp['kaon.theme.tb'] || 'plain'),
    head('Arrondis'), seg('Arrondis', [['3', 'Net'], ['8', 'Doux'], ['12', 'Rond'], ['18', 'Bulle']], 'kaon.theme.radius', (k) => k.radius, Number),
    head('Densité'), seg('Densité', [['1', 'Compacte'], ['0', 'Normale'], ['2', 'Aérée']], 'browser.uidensity', () => tp['browser.uidensity'] ?? 0, Number),
    head('Raccourcis'), seg('Taille des raccourcis', [['small', 'Petite'], ['normal', 'Normale'], ['large', 'Grande']], 'kaon.ntp.tiles', () => tp['kaon.ntp.tiles'] || 'normal'),
    head('Sur la page'), check('kaon.ntp.toplinks', 'Liens du haut', true), check('kaon.ntp.clock', 'Horloge', false),
    tpEl('label', { className: 'tp-field' }, tpEl('span', { textContent: 'Message' }), hello),
  );
  return syncs;
}
// fermer rend d'abord le focus au bouton : le message en cours de frappe est alors enregistré
function closeThemePanel() {
  const p = $('themePanel');
  if (p.contains(document.activeElement)) $('themeBtn').focus({ preventScroll: true });
  p.classList.add('hidden');
}
$('themeBtn').onclick = async () => {
  const p = $('themePanel');
  if (!p.classList.contains('hidden')) return closeThemePanel();
  p.classList.remove('hidden');
  $('apps').classList.add('hidden');
  tp = await browser.kaon.getPrefs([...KaonTheme.PREFS, ...NTP, 'browser.uidensity']);
  renderThemePanel();
};
addEventListener('mousedown', (e) => { if (!$('themePanel').contains(e.target) && !$('themeBtn').contains(e.target)) closeThemePanel(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeThemePanel(); });
browser.storage.local.get('ntImage').then((s) => { ntImage = s.ntImage || ''; applyImage(); });
browser.runtime.onMessage.addListener((m) => { if (m?.theme) { setTimeout(applyImage, 50); loadNtp(); } });
loadNtp(); // après le nouveau thème
