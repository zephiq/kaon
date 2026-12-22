'use strict';
// Thèmes de Kaon : palettes complètes (fond, surfaces, texte, accent…) et calcul des couleurs à appliquer.
// Chargé par les pages de Kaon (<script src="themes.js">) et par experiments/parent.js : une seule source pour tout le navigateur.
// Contrastes vérifiés : texte ≥ 4,5:1 sur le fond et les surfaces, texte sur l'accent ≥ 4,5:1.
var KAON_THEMES = [{"id":"kaon","name":"Kaon","dark":1,"desc":"Le thème de Kaon : ardoise bleutée et jaune canari","bg":"#161d24","s1":"#1d262f","s2":"#26313c","s3":"#32404d","line":"#394855","text":"#eef2f1","muted":"#a8b6c1","accent":"#f6c33c","accent2":"#ffdf8a","ink":"#111111","tb1":"#1f434b","tb2":"#161d24","nt":{"kind":"grad","n1":"#1f434b","n2":"#161d24","n3":"#1a242c"}},
  {"id":"violet","name":"Nuit violette","dark":1,"desc":"L'ancien thème de Kaon : presque noir, accent violet","bg":"#0d0d11","s1":"#15151b","s2":"#1d1d25","s3":"#272732","line":"#2c2c38","text":"#ececf3","muted":"#9a9ab0","accent":"#8b7bff","accent2":"#b4a9ff","ink":"#111111","tb1":"#15151b","tb2":"#0d0d11","nt":{"kind":"glow","n1":"#8b7bff","n2":"#0d0d11","n3":"#0d0d11"}},
  {"id":"aube","name":"Aube","dark":0,"desc":"Clair neutre, net et lumineux, bleu franc","bg":"#f4f5f8","s1":"#ffffff","s2":"#eceef3","s3":"#dfe2ea","line":"#cfd4df","text":"#1b1d27","muted":"#555b6d","accent":"#2358d6","accent2":"#5b8cff","ink":"#ffffff","tb1":"#e6ecfb","tb2":"#f4f5f8","nt":{"kind":"mesh","n1":"#dbe6ff","n2":"#f4f5f8","n3":"#e9f3ff"}},
  {"id":"sable","name":"Sable","dark":0,"desc":"Crème chaude, terre cuite, calme et papier","bg":"#f6efe2","s1":"#fffaf0","s2":"#ede3d0","s3":"#e0d3ba","line":"#d2c3a6","text":"#2e2619","muted":"#665940","accent":"#a8481f","accent2":"#d98a5f","ink":"#ffffff","tb1":"#efe0c4","tb2":"#f6efe2","nt":{"kind":"grad","n1":"#f9e2c0","n2":"#f6efe2","n3":"#f3d9c4"}},
  {"id":"papier","name":"Papier","dark":0,"desc":"Blanc cassé et encre, sobre, accent vert sapin","bg":"#fbfaf7","s1":"#ffffff","s2":"#f0eee8","s3":"#e4e1d8","line":"#d3cfc2","text":"#1f1f1d","muted":"#5c5c55","accent":"#1c6b50","accent2":"#4aa583","ink":"#ffffff","tb1":"#f0eee8","tb2":"#fbfaf7","nt":{"kind":"grain","n1":"#fbfaf7","n2":"#f3f1ea","n3":"#fbfaf7"}},
  {"id":"dragee","name":"Dragée","dark":0,"desc":"Pastel rose et menthe, joyeux, dégradé doux","bg":"#fdf0f5","s1":"#fff8fb","s2":"#f8e1ec","s3":"#f1cfe0","line":"#e6b5cd","text":"#3a2230","muted":"#774a61","accent":"#c2255c","accent2":"#2f9e8a","ink":"#ffffff","tb1":"#ffd3e6","tb2":"#cfe8ff","nt":{"kind":"mesh","n1":"#ffd0e4","n2":"#d3f3ea","n3":"#ffe7c9"}},
  {"id":"latte","name":"Latte","dark":0,"desc":"Catppuccin Latte : clair doux, mauve et rose","bg":"#eff1f5","s1":"#e6e9ef","s2":"#dce0e8","s3":"#ccd0da","line":"#bcc0cc","text":"#3b3e56","muted":"#4a4d66","accent":"#7c2fe0","accent2":"#c4479c","ink":"#ffffff","tb1":"#dce0e8","tb2":"#eff1f5","nt":{"kind":"mesh","n1":"#e6dcff","n2":"#f5dff0","n3":"#eff1f5"}},
  {"id":"graphite","name":"Graphite","dark":1,"desc":"Gris anthracite neutre, sans violet, accent turquoise","bg":"#17181a","s1":"#1f2124","s2":"#282b2f","s3":"#33373c","line":"#3d4248","text":"#e8eaed","muted":"#a1a7b0","accent":"#3fb6a8","accent2":"#7fd8cc","ink":"#06201c","tb1":"#1f2124","tb2":"#17181a","nt":{"kind":"solid","n1":"#17181a","n2":"#1f2124","n3":"#17181a"}},
  {"id":"ocean","name":"Océan","dark":1,"desc":"Bleu nuit profond, reflets turquoise","bg":"#0b1a26","s1":"#10212f","s2":"#162b3c","s3":"#1e3a50","line":"#2a4b63","text":"#e4f1f8","muted":"#93b4c8","accent":"#2bb3d6","accent2":"#8fe0f0","ink":"#04202a","tb1":"#12384f","tb2":"#0b1a26","nt":{"kind":"mesh","n1":"#0f3a52","n2":"#0b1a26","n3":"#0a2f3a"}},
  {"id":"bordeaux","name":"Bordeaux","dark":1,"desc":"Vin sombre, corail et abricot, chaleureux","bg":"#1c1013","s1":"#26161a","s2":"#321d22","s3":"#42272e","line":"#55343d","text":"#f5e8ea","muted":"#c9a0a9","accent":"#e0525f","accent2":"#f2a38c","ink":"#1d0709","tb1":"#3a1620","tb2":"#1c1013","nt":{"kind":"grad","n1":"#4a1a26","n2":"#1c1013","n3":"#3a1e12"}},
  {"id":"mocha","name":"Mocha","dark":1,"desc":"Catppuccin Mocha : mauve pastel sur fond sombre","bg":"#181825","s1":"#1e1e2e","s2":"#313244","s3":"#45475a","line":"#54566b","text":"#cdd6f4","muted":"#b6bdd8","accent":"#cba6f7","accent2":"#f5c2e7","ink":"#11111b","tb1":"#1e1e2e","tb2":"#181825","nt":{"kind":"mesh","n1":"#3a2f5c","n2":"#181825","n3":"#3a2a40"}},
  {"id":"nord","name":"Nord","dark":1,"desc":"Ardoise polaire, bleu glacier et sauge","bg":"#2e3440","s1":"#3b4252","s2":"#434c5e","s3":"#4c566a","line":"#5a657a","text":"#eceff4","muted":"#cdd5e3","accent":"#88c0d0","accent2":"#a3be8c","ink":"#2e3440","tb1":"#3b4252","tb2":"#2e3440","nt":{"kind":"grad","n1":"#3b4a5e","n2":"#2e3440","n3":"#34493f"}},
  {"id":"rose","name":"Rosé Pine","dark":1,"desc":"Rosé Pine : fond brun-nuit, rose poudré et écume","bg":"#191724","s1":"#1f1d2e","s2":"#26233a","s3":"#403d52","line":"#4b4864","text":"#e0def4","muted":"#b4b1d0","accent":"#ebbcba","accent2":"#9ccfd8","ink":"#191724","tb1":"#26233a","tb2":"#191724","nt":{"kind":"mesh","n1":"#2c2740","n2":"#191724","n3":"#3a2a36"}},
  {"id":"gruvbox","name":"Gruvbox","dark":1,"desc":"Gruvbox : café et ambre, rétro, très lisible","bg":"#282828","s1":"#32302f","s2":"#3c3836","s3":"#504945","line":"#665c54","text":"#ebdbb2","muted":"#cfc2a7","accent":"#d79921","accent2":"#8ec07c","ink":"#1d1d1d","tb1":"#3c3836","tb2":"#282828","nt":{"kind":"grain","n1":"#3c3836","n2":"#282828","n3":"#32302f"}},
  {"id":"tokyo","name":"Tokyo nuit","dark":1,"desc":"Tokyo Night : bleu néon sur nuit urbaine","bg":"#1a1b26","s1":"#1f2335","s2":"#24283b","s3":"#2f3549","line":"#3b4261","text":"#c0caf5","muted":"#9aa5ce","accent":"#7aa2f7","accent2":"#73daca","ink":"#16161e","tb1":"#24283b","tb2":"#1a1b26","nt":{"kind":"mesh","n1":"#22305a","n2":"#1a1b26","n3":"#173a3a"}},
  {"id":"sousbois","name":"Sous-bois","dark":1,"desc":"Everforest : vert mousse, feuilles et bois","bg":"#2d353b","s1":"#343f44","s2":"#3d484d","s3":"#475258","line":"#56635f","text":"#d3c6aa","muted":"#c0c9b8","accent":"#a7c080","accent2":"#e69875","ink":"#232a2e","tb1":"#3d484d","tb2":"#2d353b","nt":{"kind":"grad","n1":"#3a4a3c","n2":"#2d353b","n3":"#4a3d33"}},
  {"id":"solarized","name":"Solarized","dark":1,"desc":"Solarized sombre : sarcelle profonde, signature des devs","bg":"#002b36","s1":"#073642","s2":"#0b4250","s3":"#15586a","line":"#1f6a7c","text":"#eee8d5","muted":"#bccaca","accent":"#2fb5aa","accent2":"#d6a21a","ink":"#002b36","tb1":"#073642","tb2":"#002b36","nt":{"kind":"solid","n1":"#002b36","n2":"#073642","n3":"#002b36"}},
  {"id":"prisme","name":"Prisme","dark":1,"desc":"Chrome en dégradé bleu→turquoise façon Arc, accent corail","bg":"#101828","s1":"#172033","s2":"#1f2a42","s3":"#2a3856","line":"#3a4a70","text":"#f1f5ff","muted":"#aebcdc","accent":"#ff7a59","accent2":"#ffd166","ink":"#2a0b03","tb1":"#1e40af","tb2":"#0e7490","nt":{"kind":"mesh","n1":"#1b3a7a","n2":"#101828","n3":"#0e5a6e"}},
  {"id":"crepuscule","name":"Crépuscule","dark":1,"desc":"Coucher de soleil : chrome rouge→magenta, ambre","bg":"#1f1411","s1":"#2b1a16","s2":"#38221c","s3":"#4a2d25","line":"#5f392e","text":"#fff1e8","muted":"#d9b6a6","accent":"#ffb347","accent2":"#ff7a9a","ink":"#2b1200","tb1":"#b8321f","tb2":"#8a1f4a","nt":{"kind":"mesh","n1":"#7a2a1c","n2":"#1f1411","n3":"#5a1f3a"}},
  {"id":"aurore","name":"Aurore","dark":1,"desc":"Aurore boréale : chrome émeraude→azur, menthe vive","bg":"#0a1714","s1":"#10241f","s2":"#163029","s3":"#1f4238","line":"#2b5748","text":"#e8fff6","muted":"#99c9b9","accent":"#5ef2b5","accent2":"#5cc8ff","ink":"#03241a","tb1":"#0b6b5c","tb2":"#1d4f91","nt":{"kind":"mesh","n1":"#0f5a4a","n2":"#0a1714","n3":"#134a7a"}}];
// couleurs d'accent proposées partout (Réglages, panneau rapide, accueil)
var KAON_ACCENTS = [['#f6c33c', 'Canari'], ['#8b7bff', 'Violet'], ['#4ade80', 'Vert'], ['#f472b6', 'Rose'], ['#38bdf8', 'Bleu'], ['#fb7185', 'Corail'], ['#a3a3a3', 'Gris']];
// mots montrés à plusieurs endroits (Réglages, panneau rapide, Personnaliser, bouclier) : un réglage garde partout le même nom
var KAON_LABELS = {
  toolbar: { name: "Barre d'outils", options: [['plain', 'Unie'], ['tinted', 'Teintée'], ['gradient', 'Dégradée']] },
  newtab: { name: "Fond de l'accueil" },
  radius: { name: 'Arrondis', options: [[3, 'Nets'], [8, 'Doux'], [12, 'Ronds'], [18, 'Bulle']] },
  density: { name: 'Densité', options: [[1, 'Compacte'], [0, 'Normale'], [2, 'Aérée']] },
  ntpTiles: { name: 'Taille des raccourcis', options: [['small', 'Petite'], ['normal', 'Normale'], ['large', 'Grande']] },
  ntpToplinks: { name: 'Liens du haut' },
  ntpClock: { name: 'Horloge' },
  ads: { name: 'Bloqueur de pubs' },
  popups: { name: 'Bloquer les pop-ups' },
  cookies: { name: 'Refuser les bandeaux cookies' },
  finger: { name: 'Anti-empreinte' },
  https: { name: 'HTTPS uniquement' },
};
// espaces : couleurs données d'office (dans l'ordre) et icônes proposées, pour la barre et les Réglages
var KAON_SPACE_COLORS = ['#f6c33c', '#4ade80', '#f472b6', '#38bdf8', '#a78bfa', '#fb7185'], KAON_SPACE_ICONS = ['🏠', '💼', '🎓', '🎮', '🎵', '🛒', '📚', '✈️'];
var KaonTheme = (() => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (a) => '#' + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, p) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v * (1 - p) + y[i] * p)); };
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // texte lisible posé sur une couleur ; noir pur pour les rares teintes moyennes où ni blanc ni #111 n'atteignent 4,5:1
  const ink = (h) => { const i = ratio('#ffffff', h) >= ratio('#111111', h) ? '#ffffff' : '#111111'; return ratio(i, h) >= 4.5 ? i : '#000000'; };
  // c éclairci (fonds sombres) ou assombri (fonds clairs) juste assez pour atteindre min:1 sur chacun des fonds
  const legible = (c, bgs, min) => {
    const to = lum(bgs[0]) < 0.2 ? '#ffffff' : '#000000';
    for (let p = 0; p < 1; p += 0.02) { const x = mix(c, to, p); if (bgs.every((b) => ratio(x, b) >= min)) return x; }
    return to;
  };
  // fenêtres privées : fonds violets sombres (chrome.css) ; l'accent d'un thème clair y serait illisible
  const PRIVATE = ['#120c1c', '#1a1226', '#2f2142'];
  // fenêtre privée : violet fixe, le même que la page d'accueil privée (newtab.css) ; elle se reconnaît quel que soit le thème
  function privateAccent() { return { accent: '#a78bfa', accent2: '#c4b5fd', ink: '#16101f' }; }
  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  // ---- thèmes créés par l'utilisateur : { id, name, bg, accent, contrast } dans kaon.themes.custom ; tout le reste est calculé ----
  const NAME = /^[\p{L}\p{N}][\p{L}\p{N} '’_-]{0,29}$/u;
  const valid = (c) => !!c && typeof c.name === 'string' && NAME.test(c.name) && isHex(c.bg) && isHex(c.accent) && [0, 1, 2].includes(c.contrast);
  // liste lue d'une préférence (donc peut-être importée) : seules les entrées exactes restent, et seuls les champs connus
  function customList(json) {
    let l; try { l = JSON.parse(json || '[]'); } catch { return []; }
    return Array.isArray(l) ? l.filter((c) => valid(c) && /^c[a-z0-9]{1,12}$/.test(c.id)).slice(0, 30).map(({ id, name, bg, accent, contrast }) => ({ id, name, bg, accent, contrast })) : [];
  }
  // code à partager : « kaon1:fond:accent:contraste:nom », rien d'autre n'est accepté
  const themeCode = (c) => `kaon1:${c.bg.slice(1).toLowerCase()}:${c.accent.slice(1).toLowerCase()}:${c.contrast}:${c.name}`;
  function parseCode(s) {
    const m = /^kaon1:([0-9a-f]{6}):([0-9a-f]{6}):([012]):(.+)$/i.exec(String(s || '').trim());
    const c = m && { name: m[4].trim(), bg: '#' + m[1].toLowerCase(), accent: '#' + m[2].toLowerCase(), contrast: +m[3] };
    return c && valid(c) ? c : null;
  }
  // palette complète à partir de deux couleurs : un fond trop gris est foncé ou éclairci, le texte reste toujours lisible
  function build(c) {
    const dark = ratio('#ffffff', c.bg) >= ratio('#000000', c.bg), far = dark ? '#ffffff' : '#000000';
    let bg = c.bg;
    for (let p = 0.05; p <= 1 && (dark ? lum(bg) > 0.045 : lum(bg) < 0.72); p += 0.05) bg = mix(c.bg, dark ? '#000000' : '#ffffff', p);
    const k = [0.7, 1, 1.5][c.contrast], step = (p) => mix(bg, far, p * k);
    const [s1, s2, s3, line] = dark ? [step(0.04), step(0.08), step(0.13), step(0.19)] : [mix(bg, '#ffffff', 0.6), step(0.04), step(0.09), step(0.16)];
    const tb1 = mix(bg, c.accent, dark ? 0.2 : 0.14), on = [bg, s1, s2, s3, tb1];
    const text = legible(mix(bg, far, 0.9), on, [7, 9, 12][c.contrast]), muted = legible(mix(bg, far, 0.5), on, [4.5, 5.2, 7][c.contrast]);
    return { id: c.id, name: c.name, dark: dark ? 1 : 0, desc: 'Votre thème', bg, s1, s2, s3, line, text, muted, accent: legible(c.accent, [bg, s1], 3),
      accent2: legible(mix(c.accent, far, 0.25), on, 4.5), ink: ink(c.accent), tb1, tb2: bg, nt: { kind: 'grad', n1: tb1, n2: bg, n3: s1 } };
  }
  const all = (p) => [...KAON_THEMES, ...customList(p['kaon.themes.custom']).map(build)];
  // préférence qui porte le thème affiché : avec « clair et sombre automatiques », celle du jour ou de la nuit
  const themeSlot = (p) => (!p['kaon.theme.auto'] ? 'kaon.theme' : p['kaon.theme.systemDark'] ? 'kaon.theme.dark' : 'kaon.theme.light');
  // thème en cours de création : aperçu direct, pas encore enregistré
  const draftOf = (p) => { try { const c = JSON.parse(p['kaon.theme.draft'] || 'null'); return c && valid({ ...c, name: 'x' }) ? build({ ...c, id: 'draft' }) : null; } catch { return null; } };
  // réglages lus : voir PREFS ; kaon.accent vide = accent du thème
  function tokens(p) {
    let space = null;
    try { space = JSON.parse(p['kaon.theme.space'] || 'null'); } catch {}
    const draft = draftOf(p), themed = !draft && space?.theme && all(p).find((x) => x.id === space.theme);
    const t = draft || themed || all(p).find((x) => x.id === p[themeSlot(p)]) || KAON_THEMES[0];
    // accent : celui de l'espace, sinon celui choisi (sauf si l'espace a son propre thème), sinon celui du thème
    const chosen = draft ? null : space?.accent || (themed ? null : p['kaon.accent']), own = isHex(chosen) ? chosen : t.accent;
    const acc = own === t.accent ? own : legible(own, [t.bg, t.s1], 3); // accent choisi : assez visible sur ce fond (3:1)
    const k = { ...t, accent: acc, accent2: own === t.accent ? t.accent2 : legible(mix(acc, '#ffffff', t.dark ? 0.38 : 0.3), [t.bg, t.s1, t.s2], 4.5), ink: ink(acc) };
    k.textScale = { small: 0.92, large: 1.12 }[p['kaon.ui.textSize']] || 1;
    k.motion = ['less', 'none'].includes(p['kaon.ui.motion']) ? p['kaon.ui.motion'] : 'normal';
    k.s4 = mix(t.s3, t.text, 0.08);
    const tb = p['kaon.theme.tb'] || 'plain';
    k.tbFlat = tb === 'tinted' ? mix(t.bg, acc, 0.14) : t.bg; // couleur unie de la barre (unie ou teintée)
    k.tbImage = tb === 'gradient' ? `linear-gradient(100deg, ${t.tb1}, ${t.tb2})` : 'none';
    // texte atténué de la fenêtre : lisible aussi sur les deux couleurs du dégradé
    k.tbMuted = tb === 'gradient' ? legible(t.muted, [t.tb1, t.tb2], 4.5) : t.muted;
    k.ntKind = p['kaon.theme.nt'] && p['kaon.theme.nt'] !== 'theme' ? p['kaon.theme.nt'] : t.nt.kind;
    k.radius = Number.isInteger(p['kaon.theme.radius']) ? Math.max(0, Math.min(20, p['kaon.theme.radius'])) : 8;
    k.rgb = rgb(acc).join(' ');
    // accent employé comme texte ou icône : lisible sur toutes les surfaces ; dans la fenêtre, aussi sur la barre en dégradé
    k.accentText = legible(acc, [t.s1, t.s3, t.bg, t.s2], 4.5);
    k.tbAccent = tb === 'gradient' ? legible(k.accentText, [t.tb1, t.tb2], 3) : k.accentText;
    return k;
  }
  // Mouvement coupé par Windows ou par le réglage Animations : 'none' ; 'less' : fondus seulement
  const motion = (el) => { const d = el.ownerDocument, r = d.documentElement; return d.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : r.dataset.motion || r.getAttribute('kaon-motion') || 'normal'; };
  // place visible du fond de l'élément choisi, glissement en cours compris : à lire avant de changer le choix
  function place(el, pseudo = '::before') {
    if (!el) return null;
    const r = el.getBoundingClientRect(), v = el.ownerDocument.defaultView, t = v.getComputedStyle(el, pseudo).transform;
    const m = new v.DOMMatrix(!t || t === 'none' ? '' : t);
    return { x: r.left + r.width / 2 + m.e, y: r.top + m.f, w: r.width * m.a }; // x : milieu, car l'échelle part du centre
  }
  // fond de l'élément choisi (un pseudo-élément) : il glisse depuis « from », rendu par place()
  function slide(from, el, pseudoElement = '::before') {
    const r = el?.getBoundingClientRect();
    if (!from?.w || !r?.width || motion(el) !== 'normal') return;
    el.animate([{ transform: `translate(${from.x - r.left - r.width / 2}px, ${from.y - r.top}px) scaleX(${from.w / r.width})` }, { transform: 'none' }],
      { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)', pseudoElement });
  }
  // couleurs d'une page de Kaon (nouvel onglet, réglages, téléchargements…)
  function applyPage(p, root = document.documentElement) {
    const k = tokens(p), s = root.style;
    const vars = [['bg', k.bg], ['s1', k.s1], ['s2', k.s2], ['s3', k.s3], ['s4', k.s4], ['line', k.line], ['line-soft', mix(k.line, k.bg, 0.4)], ['text', k.text], ['muted', k.muted],
      ['accent', k.accent], ['accent2', k.accent2], ['accent-text', k.accentText], ['accent-ink', k.ink], ['accent-bg', k.accent], ['accent-rgb', k.rgb], ['n1', k.nt.n1], ['n2', k.nt.n2], ['n3', k.nt.n3],
      ['red', k.dark ? '#f87171' : '#b91c1c'], ['ok', k.dark ? '#4ade80' : '#15803d'], ['r-sm', k.radius + 'px'], ['r-md', Math.round(k.radius * 1.5) + 'px'], ['r-lg', k.radius * 2 + 'px']];
    for (const [n, v] of [['xs', 11], ['sm', 12], ['md', 13], ['lg', 15], ['xl', 20], ['2xl', 28]]) { // normale : les tailles de ui.css
      s.removeProperty('--fs-' + n);
      if (k.textScale !== 1) vars.push(['fs-' + n, Math.round(v * k.textScale * 10) / 10 + 'px']);
    }
    for (const [n, v] of vars) s.setProperty('--' + n, v);
    s.colorScheme = k.dark ? 'dark' : 'light';
    root.dataset.nt = k.ntKind;
    root.dataset.motion = k.motion;
    // gardé pour boot.js : la prochaine page de Kaon s'affiche directement aux bonnes couleurs
    try { if (typeof localStorage !== 'undefined' && root === document.documentElement) localStorage.setItem('kaon.theme.vars', JSON.stringify({ vars, cs: s.colorScheme, nt: k.ntKind, motion: k.motion })); } catch {}
    return k;
  }
  const PREFS = ['kaon.theme', 'kaon.accent', 'kaon.theme.tb', 'kaon.theme.nt', 'kaon.theme.radius', 'kaon.theme.auto', 'kaon.theme.light', 'kaon.theme.dark',
    'kaon.theme.systemDark', 'kaon.theme.draft', 'kaon.themes.custom', 'kaon.ui.motion', 'kaon.ui.textSize', 'kaon.theme.space'];
  // pages de Kaon : applique le thème, puis à nouveau à chaque changement fait dans les réglages
  async function live(K, root) {
    let n = 0; // réponses dans le désordre : seule la dernière lecture est appliquée
    const run = async () => { const i = ++n, p = await K.getPrefs(PREFS); if (i === n) return applyPage(p, root); };
    browser.runtime.onMessage.addListener((m) => { if (m?.theme) run(); });
    // jour et nuit : la page déjà affichée suit la fenêtre
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', run);
    // shortcut: pas d'événement avec « Sites en sombre » ou deux thèmes de même famille ; la page suit alors quand on y revient
    document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
    return run();
  }
  return { tokens, applyPage, live, motion, place, slide, mix, ink, ratio, legible, privateAccent, PRIVATE, PREFS, all, build, customList, themeCode, parseCode, themeSlot };
})();
// self-check (node themes.js) : chaque thème garde un texte lisible
if (typeof module !== 'undefined' && require.main === module) {
  let bad = 0;
  const K = KaonTheme, low = (a, b, min, ...why) => { if (K.ratio(a, b) < min) { bad++; console.log('contraste faible', ...why, a, b, K.ratio(a, b).toFixed(2)); } };
  for (const t of KAON_THEMES) {
    for (const s of ['bg', 's1', 's2', 's3']) { low(t.text, t[s], 4.5, t.id, 'texte', s); low(t.muted, t[s], 4.5, t.id, 'atténué', s); }
    const k = K.tokens({ 'kaon.theme': t.id, 'kaon.theme.tb': 'gradient' }), pa = K.privateAccent();
    for (const s of ['bg', 's1', 's2', 's3']) low(k.accentText, t[s], 4.5, t.id, 'accent en texte', s);
    for (const g of [t.tb1, t.tb2]) { low(k.tbAccent, g, 3, t.id, 'icône/dégradé'); low(t.text, g, 4.5, t.id, 'texte/dégradé'); low(k.tbMuted, g, 4.5, t.id, 'atténué/dégradé'); low(k.tbMuted, t.s1, 4.5, t.id, 'atténué dégradé/s1'); }
    for (const b of K.PRIVATE) { low(pa.accent, b, 3, t.id, 'accent privé'); low(pa.accent2, b, 4.5, t.id, 'lien privé'); }
    low(pa.ink, pa.accent, 4.5, t.id, 'texte sur accent privé');
  }
  // accent d'un thème de Kaon : jamais retouché par la règle des 3:1
  for (const t of KAON_THEMES) if (K.tokens({ 'kaon.theme': t.id }).accent !== t.accent) { bad++; console.log('accent retouché', t.id); }
  // thèmes créés : lisibles quelles que soient les deux couleurs choisies
  const cols = ['#000000', '#ffffff', '#777777', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#161d24', '#f6efe2', '#7f3fbf'];
  for (const bg of cols) for (const accent of cols) for (const contrast of [0, 1, 2]) {
    const t = K.build({ id: 'c1', name: 'x', bg, accent, contrast });
    for (const s of ['bg', 's1', 's2', 's3', 'tb1']) { low(t.text, t[s], 4.5, bg, accent, 'texte', s); low(t.muted, t[s], 4.5, bg, accent, 'atténué', s); }
    low(t.accent, t.bg, 3, bg, accent, 'accent'); low(t.ink, t.accent, 3, bg, accent, 'texte sur accent');
  }
  const sp = (s) => K.tokens({ 'kaon.accent': '#38bdf8', 'kaon.theme.space': JSON.stringify(s) });
  if (sp({ theme: 'ocean' }).accent !== K.tokens({ 'kaon.theme': 'ocean' }).accent || sp({ accent: '#f472b6' }).accent !== '#f472b6' || sp({ theme: 'absent' }).id !== 'kaon' || sp(null).accent !== '#38bdf8') { bad++; console.log("apparence d'espace"); }
  const c = { id: 'c1', name: 'Mon thème', bg: '#101010', accent: '#ff8800', contrast: 2 };
  const back = K.parseCode(K.themeCode(c));
  if (!back || back.name !== c.name || back.bg !== c.bg || back.accent !== c.accent || back.contrast !== 2) { bad++; console.log('code de thème', K.themeCode(c)); }
  for (const s of ['kaon1:101010:ff8800:3:x', 'kaon1:10101:ff8800:1:x', 'kaon1:101010:ff8800:1:<img>', 'kaon1:101010:ff8800:1:' + 'x'.repeat(31), 'kaon1:url(a):ff8800:1:x', '']) if (K.parseCode(s)) { bad++; console.log('code accepté à tort', s); }
  if (K.customList('[{"id":"c1","name":"a","bg":"red","accent":"#000000","contrast":1}]').length || K.customList('{').length) { bad++; console.log('liste piégée acceptée'); }
  console.log(KAON_THEMES.length, 'thèmes,', bad, 'problème(s)'); process.exit(bad ? 1 : 0);
}
