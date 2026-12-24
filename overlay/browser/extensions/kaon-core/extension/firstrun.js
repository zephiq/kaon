'use strict';
// Page de bienvenue : quatre étapes (protections, thème, import et navigateur par défaut, gestes) devant un décor
// de colonnes hexagonales qui se réarrange à chaque étape. Le canari se pose sur la colonne utile.
/* global KaonTheme, KAON_THEMES, KaonLogic */
const K = browser.kaon, $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const calm = () => KaonTheme.motion(document.documentElement) !== 'normal'; // Windows ou réglage Animations
const PICK = ['kaon', 'ocean', 'aurore', 'bordeaux', 'aube', 'papier', 'dragee', 'sable'];
let step = 1, spot = 0, leaving = false; // spot : colonne où se pose le canari (thème choisi, geste ouvert)

// ---------- Décor ----------
const NS = 'http://www.w3.org/2000/svg';
// prisme hexagonal vu d'un peu au-dessus, 100 de large, 32 pour le dessus ; faces : gauche, milieu, droite
const FACES = [['a', 'M0 16L25 32V2000H0Z'], ['b', 'M24.700 32H75.300V2000H24.700Z'], ['c', 'M75 32L100 16V2000H75Z'], ['t', 'M0 16L25 0H75L100 16L75 32H25Z']];
function prism(node, fills = {}) {
  for (const [c, d] of FACES) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', c); if (fills[c]) p.style.fill = fills[c]; node.append(p); }
  return node;
}
const noise = (i, j) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); }; // relief stable d'un affichage à l'autre
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
// hauteur du relief (part de la fenêtre) à la position u (0 à gauche, 1 à droite)
const RELIEF = { 1: (u) => .05 + .3 * smooth((u - .34) / .4), 2: () => 0, 3: (u) => .06 + .2 * smooth((u - .4) / .3), 4: (u) => .04 + .14 * smooth((u - .4) / .3) };
const STAND = { 1: [[.74, .42]], 3: [[.72, .34]], 4: [[.56, .24], [.72, .34], [.88, .44]] }; // colonnes où le canari peut se poser
let cols = [], colKey = '';
function layout() {
  const W = document.documentElement.clientWidth, H = innerHeight, w = Math.max(96, Math.min(210, W / 8.2)), dx = w * .75, top = w * .32;
  const n = Math.ceil(W / dx) + 1, rows = 3, key = [n, w].join();
  if (key !== colKey) { // colonnes recréées seulement quand la largeur change ; de l'arrière vers l'avant
    colKey = key; cols = [];
    for (let j = 0; j < rows; j++) for (const odd of [0, 1]) for (let i = odd; i < n; i += 2) { const g = prism(document.createElementNS(NS, 'g')); g.style.setProperty('--back', rows - 1 - j); cols.push({ i, j, odd, g }); }
    $('ground').replaceChildren(...cols.map((c) => c.g));
  }
  const box = document.querySelector(`section[data-step="${step}"]`).getBoundingClientRect(), floor = box.bottom + scrollY + 28;
  const over = (x) => x < box.right + 24 && x + w > box.left - 24; // colonne sous le texte : elle ne monte jamais jusqu'à lui
  const stands = (STAND[step] || []).map(([u, h]) => ({ i: Math.round((u * W - w / 2) / dx), h }));
  const wide = W - box.right > 360;
  if (step === 4 && wide) { // trois colonnes réparties dans la place libre à droite du texte
    const a = Math.ceil((box.right + 24) / dx + 1 / 3), b = Math.max(a + 2, Math.floor((W - w * .75) / dx));
    [a, Math.round((a + b) / 2), b].forEach((i, n) => { stands[n].i = i; });
  }
  let perch = null;
  for (const c of cols) {
    const x = c.i * dx - w * .25, s = stands.findIndex((p) => p.i === c.i && c.j === 1), r = RELIEF[step]((x + w / 2) / W);
    // relief en marches d'un demi-dessus : les arêtes de colonnes voisines tombent juste
    const snap = (v) => H - Math.round((H - v) / (top / 2)) * top / 2;
    let y = s >= 0 ? snap(H * (1 - stands[s].h)) : snap(H * (1 - r) - noise(c.i, c.j) * H * (r > .1 ? .12 : .05)) + (c.j - 1) * top;
    // devant le perchoir, le relief reste plus bas pour ne pas cacher le canari
    const near = stands.find((p) => Math.abs(p.i - c.i) <= 1);
    if (s < 0 && near && c.j >= 1) y = Math.max(y, snap(H * (1 - near.h)) + top * (c.j === 1 ? .5 : 1.5));
    if (over(x)) y = Math.max(y, Math.min(floor, H - top));
    if (!wide) y = Math.max(y, Math.min(floor + 200, H - top * 2) + (s < 0 ? c.j * top : -s * top / 2)); // fenêtre étroite : le canari tient sous le texte
    c.g.style.setProperty('--x', x + w / 2);
    c.g.style.transform = `translate(${x}px, ${y}px) scale(${w / 100})`;
    c.g.classList.toggle('on', s >= 0 && s === Math.min(spot, stands.length - 1));
    if (c.g.classList.contains('on')) perch = { x: x + w / 2, y: y + top * .5, roof: over(x) || !wide ? floor - 16 : 76 };
  }
  if (step === 2) {
    const tw = W / 6.25, y = Math.round(Math.max(floor + 104, Math.min(H * .64, H - 240)));
    $('themes').style.setProperty('--pick', y + 'px');
    perch = { x: (spot * .75 + .5) * tw, y: y + tw * ((spot % 2) * .16 - .2 + .16), roof: over(spot * .75 * tw) ? floor - 20 : 76 };
  }
  const size = Math.min(step === 2 ? W / 6.25 : 1e4, { 1: H * .52, 2: H * .3, 3: H * .42, 4: H * .3 }[step], W * .4, perch.y - perch.roof);
  // la vague part du canari : chaque colonne attend un peu, selon sa distance
  for (const c of cols) c.g.style.setProperty('--wave', Math.min(120, 12 * Math.round(Math.abs(c.g.style.getPropertyValue('--x') - perch.x) / dx)) + 'ms');
  // les pattes de la mascotte sont à 53 % de sa largeur (47 % quand elle regarde à gauche) et 95 % de sa hauteur
  const left = step !== 2 || spot > 3, foot = left ? .47 : .53;
  $('bird').classList.toggle('left', left);
  $('bird').style.cssText = `width: ${size}px; transform: translate(${perch.x - size * foot}px, ${perch.y - size * .95}px); visibility: ${size < 64 ? 'hidden' : 'visible'}`;
  const sun = Math.min(H * .95, W * .8) * (step === 1 ? 1 : .8);
  const [sx, sy] = step === 2 ? [W * .72, perch.y] : [perch.x, perch.y - size * .5]; // étape 2 : il se lève derrière les thèmes
  $('sun').style.transform = `translate(${sx - sun / 2}px, ${sy - sun / 2}px) scale(${sun / 100})`;
}
const pose = (name) => { $('bird').firstElementChild.src = `mascotte${name}.svg`; };
function hop(px = 48) {
  if (!calm()) $('bird').firstElementChild.animate([{ transform: 'none' }, { transform: `translateY(-${px}px)`, easing: 'ease-in' }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.2,.8,.4,1)' });
}
let frame = 0;
const relayout = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(layout); };
addEventListener('resize', relayout);

// ---------- Étapes ----------
const POSES = { 1: '-salut', 2: '', 3: '-colis', 4: '' };
function show(n) {
  const old = document.querySelector('main > section:not([hidden], .out)');
  document.body.style.setProperty('--dir', n < step ? -1 : 1); // « Retour » : le contenu arrive de l'autre côté
  step = n; document.body.dataset.step = n;
  for (const s of document.querySelectorAll('main > section')) { s.classList.remove('out'); s.inert = false; s.hidden = Number(s.dataset.step) !== n; }
  // l'étape quittée s'efface dessous, déjà hors d'atteinte ; la nouvelle répond tout de suite
  if (old && Number(old.dataset.step) !== n && KaonTheme.motion(document.documentElement) !== 'none') {
    old.hidden = false; old.inert = true; old.classList.add('out');
    old.onanimationend = (e) => { if (e.target === old && old.classList.contains('out')) { old.classList.remove('out'); old.inert = false; old.hidden = true; } };
  }
  [...$('progress').children].forEach((c, i) => c.classList.toggle('on', i < n));
  $('progress').setAttribute('aria-label', `Étape ${n} sur 4`);
  spot = n === 2 ? Math.max(0, [...$('themes').querySelectorAll('input')].findIndex((r) => r.checked)) : n === 4 ? openTip() : 0;
  pose(POSES[n]); scrollTo(0, 0); layout(); hop();
}
function go(n) { show(n); document.querySelector(`section[data-step="${n}"] h1`).focus(); } // le lecteur d'écran lit le nouveau titre
for (const b of document.querySelectorAll('.next')) b.onclick = () => go(step + 1);
for (const b of document.querySelectorAll('.back')) b.onclick = () => go(step - 1);
const leave = () => { location.href = browser.runtime.getURL('newtab.html'); };
$('skip').onclick = leave;
$('done').onclick = () => {
  if (leaving) return;
  if (calm() || $('bird').style.visibility === 'hidden') return leave();
  leaving = true; pose('-envol'); $('bird').classList.remove('left');
  $('bird').firstElementChild.animate([{ transform: 'none' }, { transform: 'translate(12vw, -110vh)' }], { duration: 620, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' });
  setTimeout(leave, 560);
};

// ---------- 1 : protections réellement actives ----------
async function shield() {
  const p = await K.getPrefs(['browser.contentblocking.category', 'privacy.trackingprotection.enabled', 'dom.security.https_only_mode']);
  const ads = await K.getAddonEnabled('uBlock0@raymondhill.net');
  const rows = [[ads, 'Publicités bloquées', ads === null ? 'Bloqueur de publicités en cours d\'installation' : 'Bloqueur de publicités désactivé'],
    [p['browser.contentblocking.category'] === 'strict' || p['privacy.trackingprotection.enabled'], 'Pistage entre les sites bloqué', 'Protection contre le pistage réduite'],
    [p['dom.security.https_only_mode'], 'Connexions chiffrées en priorité', 'Connexions non chiffrées acceptées']];
  $('shield').replaceChildren(...rows.map(([on, yes, no]) => el('li', { className: on ? '' : 'wait', textContent: on ? yes : no })));
  relayout();
}

// ---------- 2 : thème ----------
let queue = Promise.resolve();
function choose(t, i) {
  spot = i; layout(); hop(40);
  // un thème vient avec son propre accent ; file d'attente : les flèches du clavier peuvent aller vite
  queue = queue.then(async () => {
    await K.setPref('kaon.theme.auto', null); await K.setPref('kaon.accent', null); await K.setPref('kaon.theme', t.id);
    KaonTheme.applyPage(await K.getPrefs(KaonTheme.PREFS)); browser.runtime.sendMessage({ theme: 1 }).catch(() => {});
    $('themeMsg').textContent = `${t.name}. Il y a ${KAON_THEMES.length} thèmes dans les réglages.`;
  }).catch((e) => { $('themeMsg').textContent = 'Échec : ' + e.message; });
}
async function themes() {
  const cur = (await K.getPrefs(['kaon.theme']))['kaon.theme'] || 'kaon';
  const ids = PICK.includes(cur) || !KAON_THEMES.some((t) => t.id === cur) ? PICK : [cur, ...PICK.slice(1)];
  $('themes').append(...ids.map((id, i) => {
    const t = KAON_THEMES.find((x) => x.id === id), svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true');
    prism(svg, { a: t.s2, b: t.s1, c: t.s3, t: t.accent });
    const ring = document.createElementNS(NS, 'path'); ring.setAttribute('class', 'ring'); ring.setAttribute('d', 'M4 16L27 2H73L96 16L73 30H27Z'); svg.append(ring);
    const name = el('span', { textContent: t.name }); name.style.color = t.text;
    const l = el('label', { title: t.desc }, el('input', { type: 'radio', name: 'theme', value: id, className: 'sr', checked: id === cur, onchange: () => choose(t, i) }), svg, name);
    l.style.setProperty('--i', i); l.style.setProperty('--odd', i % 2);
    return l;
  }));
}

// ---------- 3 : import et navigateur par défaut ----------
async function busy(b, msg, wait, fn) {
  b.disabled = true; if (wait) msg.textContent = wait;
  try { msg.textContent = await fn(); hop(); } catch (e) { msg.textContent = 'Échec : ' + e.message; }
  b.disabled = false; relayout();
}
$('migBtn').onclick = (ev) => busy(ev.currentTarget, $('migMsg'), '', async () => { await K.run('migrate'); return 'Choisissez votre navigateur dans la fenêtre qui s\'ouvre.'; });
$('defBtn').onclick = (ev) => busy(ev.currentTarget, $('defMsg'), '', async () => { await K.run('default'); return 'Confirmez dans les Paramètres de Windows si une fenêtre s\'ouvre.'; });
// même import que dans les réglages
$('impBtn').onclick = (ev) => busy(ev.currentTarget, $('impMsg'), 'Import en cours…', async () => {
  const r = await K.importOld();
  if (!r.found) return 'Ancien Kaon introuvable sur cet ordinateur.';
  const s = await browser.storage.local.get(['ntpPins', 'apps']);
  const merge = (old, add) => { const a = Array.isArray(old) ? old : []; for (const p of add) if (!a.some((x) => x.url === p.url)) a.push(p); return a; };
  const pins = merge(s.ntpPins, r.pins), apps = r.apps.length && Array.isArray(s.apps) ? merge(s.apps, r.apps) : s.apps;
  await browser.storage.local.set(apps ? { ntpPins: pins, apps } : { ntpPins: pins });
  return `Importé : ${KaonLogic.nb(r.history, 'page')} d'historique, ${KaonLogic.nb(r.bookmarks, 'favori')}, ${KaonLogic.nb(r.pins.length, 'raccourci')}, ${KaonLogic.nb(r.settings, 'réglage')}.`;
});

// ---------- 4 : gestes ----------
const tips = [...document.querySelectorAll('.tip h2 button')];
const openTip = () => Math.max(0, tips.findIndex((b) => b.getAttribute('aria-expanded') === 'true'));
tips.forEach((b, i) => { b.onclick = () => {
  tips.forEach((x) => { x.setAttribute('aria-expanded', String(x === b)); $(x.getAttribute('aria-controls')).hidden = x !== b; });
  spot = i; layout(); hop();
}; });
$('tips').ontransitionend = (e) => { if (e.propertyName === 'grid-template-rows') relayout(); }; // la réponse a fini de s'ouvrir : le décor suit la nouvelle hauteur
let combo = 'accel+K';
async function shortcut() {
  combo = (await K.getShortcuts()).find((s) => s.id === 'palette')?.cur || combo; // raccourci peut-être changé dans les réglages
  $('keys').replaceChildren(...KaonLogic.label(combo).split('+').map((k) => el('kbd', { textContent: k || '+' })));
}
// la touche n'est pas retenue : la vraie palette de Kaon s'ouvre par-dessus
addEventListener('keydown', (e) => {
  if (step !== 4 || KaonLogic.comboFromEvent(e) !== combo) return;
  tips[0].click(); $('keys').classList.add('ok'); $('keyMsg').textContent = 'C\'est ça. Échap referme la palette.';
});
const demo = [...document.querySelectorAll('.pills button')];
const fillTabs = (b) => { demo.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); $('demoTabs').replaceChildren(...b.dataset.tabs.split(',').map((t) => el('span', { textContent: t }))); };
for (const b of demo) b.onclick = () => { fillTabs(b); hop(24); };
fillTabs(demo[0]);
$('torBtn').onclick = async () => { try { await K.run('tor'); } catch (e) { $('torMsg').textContent = 'Échec : ' + e.message; } };

// ---------- Démarrage ----------
document.body.classList.add('still'); show(1); // premier dessin sans animation
requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('still')));
KaonTheme.live(K);
themes(); shortcut(); shield();
(async () => { if (await K.isDefaultBrowser()) { $('defMsg').textContent = 'Kaon est déjà votre navigateur par défaut.'; $('defBtn').hidden = true; } })();
