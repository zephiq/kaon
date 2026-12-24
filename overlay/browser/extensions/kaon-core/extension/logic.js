'use strict';
// Logique pure de Kaon, partagée par les réglages (qs.js) et experiments/parent.js (loadSubScript) ; vérifiable par « node logic.js ».
var KaonLogic = (() => {
  // ---- Raccourcis : combinaison écrite « accel,shift+S », « alt+P », « +VK_F9 » (modificateurs triés, puis la touche) ----
  // touche tapée (KeyboardEvent) -> combinaison, ou null (touche seule, modificateur seul, touche non prise en charge)
  function comboFromEvent(e) {
    let key = null;
    // lettre lue dans e.key (le caractère, comme <key key="…">) : juste en AZERTY ; chiffres par leur position (AZERTY : Maj)
    if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase();
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^[,.\/;=-]$/.test(e.key)) key = e.key;
    else if (/^F([1-9]|1\d|2[0-4])$/.test(e.key)) key = 'VK_' + e.key;
    if (!key) return null;
    const mods = [];
    if (e.altKey) mods.push('alt');
    if (e.ctrlKey || e.metaKey) mods.push('accel');
    if (e.shiftKey) mods.push('shift');
    // sans Ctrl ni Alt, une lettre gênerait la saisie dans les pages : seules les touches F peuvent être seules
    if (!key.startsWith('VK_') && !mods.some((m) => m === 'accel' || m === 'alt')) return null;
    return mods.sort().join(',') + '+' + key;
  }
  // combinaison -> { mods, key } ou { mods, keycode } pour un élément <key>, ou null si invalide
  function parseCombo(s) {
    const m = /^((?:accel|alt|shift)(?:,(?:accel|alt|shift))*)?\+(VK_F(?:[1-9]|1\d|2[0-4])|[A-Z0-9,.\/;=-])$/.exec(String(s || ''));
    if (!m) return null;
    const mods = (m[1] || '').split(',').filter(Boolean);
    if (new Set(mods).size !== mods.length) return null;
    const k = m[2];
    if (!k.startsWith('VK_') && !mods.some((x) => x === 'accel' || x === 'alt')) return null;
    return k.startsWith('VK_') ? { mods: mods.sort().join(','), keycode: k } : { mods: mods.sort().join(','), key: k };
  }
  const comboOf = (s) => (s.mods ? s.mods.split(',').sort().join(',') : '') + '+' + (s.key || s.keycode); // entrée de SHORTCUTS -> combinaison
  const NAMES = { accel: 'Ctrl', alt: 'Alt', shift: 'Maj' };
  const label = (c) => { const p = parseCombo(c); return p ? [...['accel', 'alt', 'shift'].filter((m) => p.mods.split(',').includes(m)).map((m) => NAMES[m]), (p.key || p.keycode.slice(3))].join('+') : ''; };

  // ---- Archivage : onglets à fermer. Champs lus : pinned, selected, soundPlaying, lastAccessed, busy, keep (formulaire modifié, etc.) ----
  function tabsToArchive(tabs, now, ms) {
    if (!(ms > 0)) return [];
    return tabs.filter((t) => !t.pinned && !t.selected && !t.soundPlaying && !t.busy && !t.keep && t.lastAccessed > 0 && now - t.lastAccessed >= ms);
  }

  // ---- Personnalisation par site : domaine et CSS acceptés, puis feuille unique ----
  // « localhost » et les IPv4 sont acceptés : domain() de @-moz-document compare le nom d'hôte complet (CSSMozDocumentRule.cpp)
  const okDomain = (d) => /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z0-9-]{2,63}$/.test(d || '') || d === 'localhost' || /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(d || '');
  // accolades équilibrées, pas d'@-règle globale ni d'antislash hors chaîne : le CSS d'un site ne peut pas sortir de son bloc.
  // Un seul passage qui lit comme le navigateur (commentaires, chaînes avec échappements, url(…) nu) : deux passes se laissaient tromper
  // par un « /* » ou un « */ » caché dans deux chaînes différentes.
  function okCss(css) {
    if (typeof css !== 'string' || css.length > 50000) return false;
    let depth = 0;
    for (let i = 0; i < css.length; i++) {
      const c = css[i];
      if (c === '/' && css[i + 1] === '*') { const e = css.indexOf('*/', i + 2); if (e < 0) return false; i = e + 1; }
      else if (c === '"' || c === "'") {
        for (i++; css[i] !== c; i++) { // « \201C » : échappement permis dans une chaîne ; saut de ligne nu ou chaîne ouverte : refus
          if (i >= css.length || /[\n\r\f]/.test(css[i])) return false;
          if (css[i] === '\\') i++;
        }
      } else if ((c === 'u' || c === 'U') && !/[\w-]/.test(css[i - 1] || '') && /^url\(\s*[^\s"']/i.test(css.slice(i, i + 300))) { // url(…) sans guillemets : ses accolades ne comptent pas
        const e = css.indexOf(')', i);
        if (e < 0 || css.slice(i, e).includes('\\')) return false;
        i = e;
      } else if (c === '\\') return false;
      else if (c === '@' && /^@(import|namespace|charset|-moz-document|document)\b/i.test(css.slice(i, i + 15))) return false;
      else if (c === '{') depth++;
      else if (c === '}' && --depth < 0) return false;
    }
    return depth === 0;
  }
  // ---- Adresse saisie (page d'accueil, palette) : adresse complète, ou null si c'est une recherche ----
  // localhost et les IPv4 en http (serveurs locaux, routeurs) ; un nom de domaine en https, avec un domaine final fait de lettres (« 3.14 » est une recherche)
  function webUrl(v) {
    v = String(v || '').trim();
    if (!v || /\s/.test(v) || /^javascript:/i.test(v)) return null;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^about:/i.test(v)) return v;
    if (/^(?:localhost|(?:\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(v)) return 'http://' + v;
    if (/^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*\.(?:\p{L}{2,}|xn--[a-z0-9-]+)(:\d+)?(\/.*)?$/iu.test(v)) return 'https://' + v;
    return null;
  }
  function boostSheet(boosts) {
    return Object.entries(boosts || {}).filter(([d, b]) => okDomain(d) && b && b.on !== false && b.css && okCss(b.css))
      .map(([d, b]) => `@-moz-document domain("${d}") {\n${b.css}\n}`).join('\n');
  }
  // « Nettoyer la page » : une règle par élément ; jamais d'accolade, de virgule ni de barre oblique dans un sélecteur
  const okSelector = (s) => typeof s === 'string' && s.length <= 500 && /^[\w\-#.:()> *]+$/.test(s) && !/^(html|body|\*)$/.test(s.trim());
  function zapSheet(zaps) {
    return Object.entries(zaps || {}).filter(([d, l]) => okDomain(d) && Array.isArray(l))
      .map(([d, l]) => [d, l.filter((x) => okSelector(x?.s))]).filter(([, l]) => l.length)
      .map(([d, l]) => `@-moz-document domain("${d}") {\n${l.map((x) => `${x.s} { display: none !important }`).join('\n')}\n}`).join('\n');
  }
  // « 1 réglage », « 3 réglages »
  const nb = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  return { nb, comboFromEvent, parseCombo, comboOf, label, tabsToArchive, okDomain, okCss, webUrl, boostSheet, okSelector, zapSheet };
})();

// self-check : node logic.js
if (typeof module !== 'undefined' && require.main === module) {
  const L = KaonLogic, assert = require('assert');
  const ev = (o) => ({ code: '', key: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });
  assert.strictEqual(L.comboFromEvent(ev({ code: 'KeyS', key: 'S', ctrlKey: true, shiftKey: true })), 'accel,shift+S');
  assert.strictEqual(L.comboFromEvent(ev({ code: 'KeyQ', key: 'a', ctrlKey: true })), 'accel+A'); // AZERTY
  assert.strictEqual(L.comboFromEvent(ev({ code: 'KeyM', key: ',', ctrlKey: true })), 'accel+,');
  assert.strictEqual(L.comboFromEvent(ev({ code: 'Digit1', key: '1', altKey: true, shiftKey: true })), 'alt,shift+1');
  assert.strictEqual(L.comboFromEvent(ev({ code: 'F9', key: 'F9' })), '+VK_F9');
  assert.strictEqual(L.comboFromEvent(ev({ code: 'KeyS', key: 's' })), null);             // lettre seule
  assert.strictEqual(L.comboFromEvent(ev({ code: 'KeyS', key: 'S', shiftKey: true })), null);
  assert.strictEqual(L.comboFromEvent(ev({ code: 'ShiftLeft', key: 'Shift', shiftKey: true })), null);
  assert.deepStrictEqual(L.parseCombo('accel,shift+S'), { mods: 'accel,shift', key: 'S' });
  assert.deepStrictEqual(L.parseCombo('shift,accel+S'), { mods: 'accel,shift', key: 'S' });
  assert.deepStrictEqual(L.parseCombo('+VK_F9'), { mods: '', keycode: 'VK_F9' });
  for (const bad of ['', 'S', '+S', 'shift+S', 'accel,accel+S', 'ctrl+S', 'accel+VK_F99', 'accel+SS']) assert.strictEqual(L.parseCombo(bad), null, bad);
  assert.strictEqual(L.comboOf({ key: 'S', mods: 'shift,accel' }), 'accel,shift+S');
  assert.strictEqual(L.comboOf({ keycode: 'VK_F9', mods: '' }), '+VK_F9');
  assert.strictEqual(L.label('accel,shift+S'), 'Ctrl+Maj+S');
  assert.strictEqual(L.label('+VK_F9'), 'F9');
  const H = 3600e3, now = 100 * H;
  const tabs = [
    { id: 'old', lastAccessed: now - 25 * H },
    { id: 'recent', lastAccessed: now - 2 * H },
    { id: 'pinned', pinned: true, lastAccessed: 1 },
    { id: 'sound', soundPlaying: true, lastAccessed: 1 },
    { id: 'form', keep: true, lastAccessed: 1 },
    { id: 'sel', selected: true, lastAccessed: 1 },
    { id: 'noDate', lastAccessed: 0 },
  ];
  assert.deepStrictEqual(L.tabsToArchive(tabs, now, 24 * H).map((t) => t.id), ['old']);
  assert.deepStrictEqual(L.tabsToArchive(tabs, now, 0), []);
  assert.ok(L.okCss('body { color: red }') && L.okCss('a::after { content: "}" }'));
  for (const bad of ['} body { color: red', 'a { b', '@import url(x);', '/* x', 'a{}\\7d', 'p{color:red} q{b:url({)} } body{background:red} r{s:url({)} }',
    'a::after{content:"/*"}} body{background:red} p::after{content:"*/"}', 'a{content:"x', 'a{b:\\7d}']) assert.ok(!L.okCss(bad), bad);
  assert.ok(L.okCss('a::after { content: "\\201C" }') && L.okCss('a::after{content:"/*"} p::after{content:"*/"}') && L.okCss("a{b:url(x.png)}"));
  assert.ok(L.okDomain('youtube.com') && !L.okDomain('a") {') && L.okDomain('localhost') && L.okDomain('192.168.1.5') && !L.okDomain('256.1.1.1') && !L.okDomain('intranet'));
  assert.ok(L.okCss('a { color: red } /* } { */'));
  const U = L.webUrl;
  assert.strictEqual(U('localhost:3000'), 'http://localhost:3000');
  assert.strictEqual(U('192.168.1.1/admin'), 'http://192.168.1.1/admin');
  assert.strictEqual(U('café.fr'), 'https://café.fr');
  assert.strictEqual(U('exemple.com/page'), 'https://exemple.com/page');
  assert.strictEqual(U('http://x.test'), 'http://x.test');
  for (const q of ['3.14', 'bonjour', 'deux mots.fr', 'javascript:alert(1)', '']) assert.strictEqual(U(q), null, q);
  assert.strictEqual(L.boostSheet({ 'a.fr': { css: 'p{x:y}' }, 'b.fr': { css: 'p{}', on: false }, 'bad"': { css: 'p{}' } }), '@-moz-document domain("a.fr") {\np{x:y}\n}');
  assert.ok(L.okSelector('#pub > div.a-b:nth-of-type(2)'));
  for (const bad of ['a{}', 'a, b', 'a\\{', 'body', '*', '', null, 'a"b']) assert.ok(!L.okSelector(bad), String(bad));
  assert.strictEqual(L.zapSheet({ 'a.fr': [{ s: '#x' }, { s: '} *{' }], 'b.fr': [{ s: 'a{' }], 'mal"': [{ s: '#x' }] }), '@-moz-document domain("a.fr") {\n#x { display: none !important }\n}');
  assert.deepStrictEqual([0, 1, 2].map((n) => L.nb(n, 'favori')), ['0 favori', '1 favori', '2 favoris']);
  console.log('logic.js : tout est bon');
}
