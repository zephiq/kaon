# Batterie de tests automatiques de Kaon (Marionette). Voir tests/README.md.
# Lance kaon.exe sur un profil jetable, exécute les tests dans la fenêtre Kaon, affiche OK / ÉCHEC, code de sortie non nul en cas d'échec.
import sys, os, time, json, shutil, socket, subprocess, tempfile, threading, traceback, http.server

KAON = os.environ.get('KAON_EXE', r'C:\kaon-build\obj\dist\bin\kaon.exe')
SRC = os.environ.get('KAON_SRC', r'C:\kaon-build\src\firefox-153.9.0')
sys.path[:0] = [SRC + r'\testing\marionette\client', SRC + r'\testing\mozbase\mozlog', SRC + r'\testing\mozbase\mozversion']
from marionette_driver.marionette import Marionette  # noqa: E402

ADDON = 'kaon-core@kaon.local'
SCHEMA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'overlay', 'browser', 'extensions', 'kaon-core', 'extension', 'experiments', 'schema.json')

# ---------- outils ----------
def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

# Portée globale des modules Kaon (parent.js + modules/*.js) : retrouvée par un écouteur que Kaon a posé sur la fenêtre
FIND_G = """
if (!window.__kaonTestG) {
  const els = Cc['@mozilla.org/eventlistenerservice;1'].getService(Ci.nsIEventListenerService);
  for (const l of els.getListenerInfoFor(window)) {
    const o = l.listenerObject; if (!o) continue;
    let g; try { g = Cu.getGlobalForObject(o); } catch { continue; }
    if (g === window || String(g) !== '[object Object]') continue;
    try { if (Cu.evalInSandbox('typeof KAON_MODULES', g, null, 'resource://kaon-tests.js', 1) === 'object') { window.__kaonTestG = g; break; } } catch {}
  }
}
"""

class Kaon:
    def __init__(self, m): self.m = m
    def chrome(self, js, *args):
        self.m.set_context('chrome'); return self.m.execute_script(js, script_args=list(args))
    def kx(self, code, args=None):
        """Exécute `code` (corps d'une fonction async) dans la portée des modules Kaon. `win` = fenêtre Kaon, `A` = args."""
        self.m.set_context('chrome')
        src = ("const win = Cu.waiveXrays(Services.wm.getMostRecentWindow('navigator:browser')); const A = " + json.dumps(args) +
               "; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const ok = (c, msg) => { if (!c) throw new Error(msg); };\n" + code)
        r = self.m.execute_async_script(FIND_G + """
const resolve = arguments[arguments.length - 1];
if (!window.__kaonTestG) return resolve(JSON.stringify({ __err: 'portée Kaon introuvable' }));
try {
  Cu.evalInSandbox('(async () => {' + arguments[0] + '\\n})()', window.__kaonTestG, null, 'resource://kaon-tests.js', 1)
    .then((v) => resolve(JSON.stringify(v === undefined ? null : v)), (e) => resolve(JSON.stringify({ __err: String(e) + '\\n' + (e && e.stack || '') })));
} catch (e) { resolve(JSON.stringify({ __err: 'syntaxe : ' + e })); }
""", script_args=[src])
        v = json.loads(r)
        if isinstance(v, dict) and '__err' in v: raise AssertionError(v['__err'].strip())
        return v

# Erreurs Kaon dans la console : messages [kaon], erreurs dont la source est kaon-core (ou l'extension), depuis `since` (ms)
CONSOLE = """
const [since, base] = arguments, out = [];
const bad = (txt, src) => /\\[kaon\\]/.test(txt) || /kaon-core/.test(src) || (base && src.startsWith(base));
for (const m of Services.console.getMessageArray() || []) {
  if ((m.timeStamp || 0) < since) continue;
  if (m instanceof Ci.nsIScriptError) {
    const err = !(m.flags & Ci.nsIScriptError.warningFlag) && !(m.flags & Ci.nsIScriptError.infoFlag);
    if ((err && bad(m.errorMessage, m.sourceName || '')) || /\\[kaon\\]/.test(m.errorMessage)) out.push(m.errorMessage + ' @ ' + m.sourceName + ':' + m.lineNumber);
  } else if (/\\[kaon\\]/.test(m.message)) out.push(m.message);
}
const st = Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage);
for (const e of st.getEvents()) {
  if ((e.timeStamp || 0) < since || !['error', 'warn', 'assert'].includes(e.level)) continue;
  const txt = (e.arguments || []).map((a) => { try { return String(a); } catch { return '?'; } }).join(' ');
  if (bad(txt, e.filename || '')) out.push('console.' + e.level + ': ' + txt + ' @ ' + e.filename);
}
return out;
"""

def console_errors(k, since=0, base=''):
    return k.chrome(CONSOLE, since, base)

def now_ms(k): return k.chrome('return Date.now()')

# ---------- serveur http local (127.0.0.1) pour l'aperçu Glance ----------
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def start_server(root):
    h = lambda *a, **kw: Quiet(*a, directory=root, **kw)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

# ---------- tests ----------
def t01_demarrage(k, ctx):
    errs = console_errors(k)
    assert not errs, 'erreurs au démarrage :\n  ' + '\n  '.join(errs[:10])
    assert k.kx("return typeof logic === 'function' && !!win.__kaon"), 'Kaon non initialisé dans la fenêtre'

def t02_api(k, ctx):
    names = [f['name'] for f in json.load(open(SCHEMA, encoding='utf-8'))[0]['functions']]
    base = ctx['base']
    k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", base + 'qs.html')
    wait_loaded(k, base + 'qs.html')
    k.m.set_context('content')
    missing = k.m.execute_script("const K = window.wrappedJSObject.browser?.kaon; return arguments[0].filter((n) => !K || typeof K[n] !== 'function');", script_args=[names])
    k.m.set_context('chrome')
    k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")
    assert not missing, 'fonctions absentes de browser.kaon : ' + ', '.join(missing)

def t03_espaces(k, ctx):
    k.kx("""
const P = Services.prefs, g = win.gBrowser, keep = P.prefHasUserValue('kaon.spaces') ? P.getStringPref('kaon.spaces') : null;
const first = spacesList()[0].id, n0 = spacesList().length, tab0 = g.selectedTab;
// Services.prompt remplacé le temps du test : renommer et confirmer sans boîte modale
const desc = Object.getOwnPropertyDescriptor(Services, 'prompt');
Object.defineProperty(Services, 'prompt', { configurable: true, value: { prompt: (w, t, m, v) => { v.value = '  Test Kaon  '; return true; }, confirm: () => true } });
let pin;
try {
  addSpace(win);
  const id = spacesList().at(-1).id;
  ok(spacesList().length === n0 + 1 && curSpace(win) === id, 'création : nouvel espace absent ou non actif');
  ok(tab0.hidden, "changement : l'onglet de l'espace 1 devrait être caché");
  const t2 = g.tabs.find((t) => t.__kaonSpace === id && !t.hidden);
  ok(t2 && g.selectedTab === t2, "l'espace neuf devrait avoir son onglet sélectionné");
  pin = g.addTrustedTab('about:blank'); g.pinTab(pin);
  ok(tabSpace(pin, 0) === id, "l'onglet ouvert devrait appartenir à l'espace actif");
  switchSpace(win, first);
  ok(!tab0.hidden && t2.hidden, 'changement vers espace 1 : visibilités fausses');
  ok(!pin.hidden, "l'onglet épinglé doit rester visible dans tous les espaces");
  switchSpace(win, id);
  renameSpace(win, id);
  ok(spacesList().find((s) => s.id === id).name === 'Test Kaon', 'renommage : ' + JSON.stringify(spacesList()));
  ok([...win.document.querySelectorAll('#kaon-spaces .kaon-space')].some((b) => b.getAttribute('label') === 'Test Kaon'), 'pastille non renommée');
  deleteSpace(win, id);
  await sleep(300);
  ok(spacesList().length === n0 && !spacesList().some((s) => s.id === id), 'suppression : espace toujours là');
  ok(!t2.isConnected || t2.closing, "suppression : l'onglet de l'espace devrait être fermé");
  ok(pin.isConnected && !pin.closing && !pin.hidden, "suppression : l'onglet épinglé doit être préservé");
  ok(curSpace(win) === first && !tab0.hidden, "après suppression, retour à l'espace 1");
} finally {
  if (desc) Object.defineProperty(Services, 'prompt', desc); else delete Services.prompt;
  if (pin?.isConnected) g.removeTab(pin, { animate: false });
  if (keep === null) P.clearUserPref('kaon.spaces'); else P.setStringPref('kaon.spaces', keep);
  switchSpace(win, spacesList()[0].id);
}
""")

def t04_raccourcis(k, ctx):
    k.kx("""
const L = logic(), P = Services.prefs, d = win.document;
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' : ' + JSON.stringify(a));
eq(L.parseCombo('accel,shift+S'), { mods: 'accel,shift', key: 'S' }, 'parseCombo accel,shift+S');
eq(L.parseCombo('shift,accel+S'), { mods: 'accel,shift', key: 'S' }, 'modificateurs triés');
eq(L.parseCombo('+VK_F9'), { mods: '', keycode: 'VK_F9' }, 'touche F seule');
for (const bad of ['', 'S', '+S', 'shift+S', 'accel,accel+S', 'ctrl+S', 'accel+VK_F99', 'accel+SS', null]) ok(L.parseCombo(bad) === null, 'combinaison acceptée à tort : ' + bad);
ok(L.label('accel,shift+S') === 'Ctrl+Maj+S', 'label');
const keyOf = (id) => effectiveShortcuts().find((s) => s.id === id);
const kaonKey = (k, m) => [...d.querySelectorAll('#kaon-keyset key')].find((e) => e.getAttribute('key') === k && (e.getAttribute('modifiers') || '') === m);
ok(kaonKey('K', 'accel'), 'Ctrl+K absent du keyset Kaon');
const ffJ = [...d.querySelectorAll('key')].filter((e) => e.closest('#kaon-keyset') === null && (e.getAttribute('key') || '').toUpperCase() === 'J' && normMods(e.getAttribute('modifiers')) === 'accel');
ok(ffJ.length, 'touche Firefox Ctrl+J introuvable (test à revoir)');
ok(ffJ.every((e) => e.getAttribute('disabled') !== 'true'), 'Ctrl+J Firefox déjà désactivée');
try {
  // application : la palette passe sur Ctrl+J -> la touche Firefox en conflit est désactivée, Ctrl+K libérée
  P.setStringPref('kaon.shortcuts', JSON.stringify({ palette: 'accel+J' }));
  await sleep(100);
  ok(keyOf('palette').key === 'J', 'kaon.shortcuts non pris en compte');
  ok(kaonKey('J', 'accel') && !kaonKey('K', 'accel'), 'keyset non reconstruit');
  ok(ffJ.every((e) => e.getAttribute('disabled') === 'true' && e.hasAttribute('kaon-off')), 'conflit : Ctrl+J de Firefox non désactivée');
  // combinaison invalide : ignorée, valeur par défaut
  P.setStringPref('kaon.shortcuts', JSON.stringify({ palette: 'shift+K' }));
  await sleep(100);
  ok(keyOf('palette').key === 'K' && kaonKey('K', 'accel'), 'combinaison invalide non ignorée');
  ok(ffJ.every((e) => e.getAttribute('disabled') !== 'true' && !e.hasAttribute('kaon-off')), 'conflit levé : Ctrl+J Firefox non rendue');
  P.setStringPref('kaon.shortcuts', '{pas du json');
  await sleep(100);
  ok(keyOf('palette').key === 'K', 'kaon.shortcuts illisible : défauts attendus');
} finally { P.clearUserPref('kaon.shortcuts'); }
""")

def t05_archivage(k, ctx):
    k.kx("""
const L = logic(), H = 3600e3, now = 100 * H;
const tabs = [
  { id: 'vieux', lastAccessed: now - 25 * H }, { id: 'pile', lastAccessed: now - 24 * H }, { id: 'recent', lastAccessed: now - 2 * H },
  { id: 'epingle', pinned: true, lastAccessed: 1 }, { id: 'son', soundPlaying: true, lastAccessed: 1 }, { id: 'garde', keep: true, lastAccessed: 1 },
  { id: 'actif', selected: true, lastAccessed: 1 }, { id: 'charge', busy: true, lastAccessed: 1 }, { id: 'sansDate', lastAccessed: 0 },
];
const ids = (ms) => JSON.stringify(L.tabsToArchive(tabs, now, ms).map((t) => t.id));
ok(ids(24 * H) === '["vieux","pile"]', '24 h : ' + ids(24 * H));
ok(ids(0) === '[]' && ids(-1) === '[]' && ids(NaN) === '[]', 'archivage désactivé : rien à fermer');
ok(ids(200 * H) === '[]', 'délai plus long que tout : rien');
""")

def t06_boosts(k, ctx):
    k.kx("""
const L = logic(), P = Services.prefs, sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
for (const bad of ['} body { color: red', 'a { b', '@import url(x);', '@namespace x;', '@-moz-document url(x) { a{} }', '/* x', 'a{}\\\\7d', 'a { b: "x" } }', 1, null, 'a{}'.repeat(20000)])
  ok(!L.okCss(bad), 'CSS dangereux accepté : ' + String(bad).slice(0, 40));
ok(L.okCss('body { color: red }') && L.okCss('a::after { content: "}" }'), 'CSS sain refusé');
ok(!L.okDomain('a") {') && L.okDomain('kaon.test'), 'okDomain');
try {
  P.setStringPref('kaon.boosts', JSON.stringify({ 'kaon.test': { css: 'body { color: rgb(1, 2, 3) }' }, 'mal.test': { css: '} * { display: none' } }));
  await sleep(100);
  ok(boostURI && sss.sheetRegistered(boostURI, sss.USER_SHEET), 'feuille Boosts non appliquée');
  const css = decodeURIComponent(boostURI.spec.split(',').slice(1).join(','));
  ok(css.includes('domain("kaon.test")') && css.includes('rgb(1, 2, 3)'), 'feuille : contenu inattendu');
  ok(!css.includes('mal.test'), 'CSS dangereux présent dans la feuille');
  const u = boostURI;
  P.setStringPref('kaon.boosts', JSON.stringify({ 'kaon.test': { css: 'body{}', on: false } }));
  await sleep(100);
  ok(!boostURI && !sss.sheetRegistered(u, sss.USER_SHEET), 'Boost désactivé : feuille non retirée');
} finally { P.clearUserPref('kaon.boosts'); }
ok(!boostURI, 'feuille restante après nettoyage');
""")

def t07_glance(k, ctx):
    url = ctx['http'] + 'glance.html'
    k.kx("""
const g = win.gBrowser, d = win.document, n0 = g.tabs.length;
const open = () => win.openLinkIn(A.url, 'window', { openerBrowser: g.selectedBrowser, triggeringPrincipal: Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(A.url), {}) });
const until = async (f, ms, m) => { for (let t = 0; t < ms; t += 100) { if (f()) return; await sleep(100); } throw new Error(m); };
const nWin = [...Services.wm.getEnumerator('navigator:browser')].length;
open();
const back = d.getElementById('kaon-glance');
ok(back, "l'aperçu ne s'est pas ouvert");
const urlbarBottom = d.getElementById('urlbar').getBoundingClientRect().bottom;
ok(back.getBoundingClientRect().top >= urlbarBottom - 1, "l'aperçu passe sous la barre d'adresse");
const b = back.querySelector('browser');
await until(() => b.currentURI?.spec === A.url && b.contentTitle === 'Glance Kaon', 8000, 'page non chargée dans l\\'aperçu : ' + b.currentURI?.spec);
win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
ok(!d.getElementById('kaon-glance'), "Échap n'a pas fermé l'aperçu");
open();
const b2 = d.getElementById('kaon-glance').querySelector('browser');
await until(() => b2.currentURI?.spec === A.url, 8000, 'deuxième ouverture : page non chargée');
[...d.querySelectorAll('#kaon-glance .kgl-btn')].find((x) => x.textContent === 'Ouvrir dans un onglet').click();
ok(!d.getElementById('kaon-glance'), "l'aperçu devrait se fermer après « Ouvrir dans un onglet »");
ok(g.tabs.length === n0 + 1, "« Ouvrir dans un onglet » : pas de nouvel onglet");
await until(() => g.selectedTab.linkedBrowser.currentURI.spec === A.url, 8000, "« Ouvrir dans un onglet » : mauvaise adresse " + g.selectedTab.linkedBrowser.currentURI.spec);
g.removeTab(g.selectedTab, { animate: false });
ok([...Services.wm.getEnumerator('navigator:browser')].length === nWin, 'une fenêtre a été ouverte à la place de l\\'aperçu');
""", {'url': url})

def t08_themes(k, ctx):
    r = k.kx("""
const P = Services.prefs, root = win.document.documentElement, keep = P.prefHasUserValue('kaon.theme') ? P.getStringPref('kaon.theme') : null;
themeTokens();
const ids = kaonThemeLib.KAON_THEMES.map((t) => t.id), bad = [];
try {
  for (const id of ids) {
    try {
      P.setStringPref('kaon.theme', id); // l'observateur applique le thème à chaque fenêtre
      const k = themeTokens(), v = (n) => root.style.getPropertyValue(n).trim();
      ok(k.bg === kaonThemeLib.KAON_THEMES.find((t) => t.id === id).bg, 'jetons du mauvais thème');
      for (const [n, x] of [['--k-bg', k.bg], ['--k-text', k.text], ['--k-accent', k.accent], ['--k-s1', k.s1], ['--k-toolbox-bg', k.tbFlat], ['--k-r-sm', k.radius + 'px']])
        ok(v(n) === String(x), n + ' = ' + v(n) + ' au lieu de ' + x);
      ok(root.style.colorScheme === (k.dark ? 'dark' : 'light'), 'color-scheme');
      ok(root.hasAttribute('kaon-light') === !k.dark, 'attribut kaon-light');
    } catch (e) { bad.push(id + ' : ' + e.message); }
  }
} finally { if (keep === null) P.clearUserPref('kaon.theme'); else P.setStringPref('kaon.theme', keep); }
return { n: ids.length, bad };
""")
    assert r['n'] > 0, 'aucun thème'
    assert not r['bad'], '\n  '.join(r['bad'])
    return '%d thèmes' % r['n']

def t09_bouclier_palette(k, ctx):
    k.kx("""
const d = win.document, until = async (f, ms, m) => { for (let t = 0; t < ms; t += 100) { if (f()) return; await sleep(100); } throw new Error(m); };
// bouclier
await openShield(win);
const panel = d.getElementById('kaon-shield-panel');
ok(panel, 'panneau du bouclier absent');
await until(() => panel.state === 'open', 3000, 'panneau du bouclier non ouvert (état ' + panel.state + ')');
ok(panel.querySelector('.ksh .ksh-head b')?.textContent, 'panneau du bouclier vide');
panel.hidePopup();
// palette Ctrl+K : par la touche du keyset de Kaon
const key = [...d.querySelectorAll('#kaon-keyset key')].find((e) => e.getAttribute('key') === 'K' && e.getAttribute('modifiers') === 'accel');
ok(key, 'raccourci Ctrl+K absent');
key.doCommand();
await until(() => d.getElementById('kaon-cmdk'), 2000, 'Ctrl+K : palette non ouverte');
await until(() => d.querySelectorAll('#kaon-cmdk .kcmd-row').length > 0, 3000, 'palette sans résultat');
const input = d.getElementById('kaon-cmdk-in');
input.value = 'compact'; input.dispatchEvent(new win.Event('input'));
await until(() => [...d.querySelectorAll('#kaon-cmdk .kcmd-row b')].some((b) => /compact/i.test(b.textContent)), 3000, 'recherche « compact » sans résultat');
d.getElementById('kaon-cmdk').remove();
""")

def t10_pages(k, ctx):
    base, bad = ctx['base'], []
    for p in ['qs.html', 'media.html', 'newtab.html', 'downloads.html']:
        since = now_ms(k)
        k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", base + p)
        wait_loaded(k, base + p)
        time.sleep(1.5)
        errs = console_errors(k, since, base)
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")
        if errs: bad.append(p + ' : ' + ' | '.join(errs[:5]))
    assert not bad, '\n  '.join(bad)

def t11_prefs(k, ctx):
    r = k.chrome("""const P = Services.prefs; return {
      dns: P.getBoolPref('network.proxy.socks_remote_dns', false), failover: P.getBoolPref('network.proxy.failover_direct', true),
      https: P.getBoolPref('dom.security.https_only_mode', false), url: P.getStringPref('kaon.update.url', '') };""")
    bad = [n for n, ok in [('socks_remote_dns', r['dns']), ('failover_direct=false', not r['failover']), ('https_only_mode', r['https']),
                           ('kaon.update.url en https', r['url'].startswith('https://'))] if not ok]
    assert not bad, 'préférences : ' + ', '.join(bad) + ' ' + json.dumps(r)

def t12_mises_a_jour(k, ctx):
    k.kx("""
// newer()
ok(newer('1.10.0', '1.9.9') && newer('2', '1.99.99') && !newer('1.0', '1.0.0') && !newer('1.2.3', '1.2.4') && newer('1.2.4', '1.2.3'), 'newer()');
const P = Services.prefs, saved = {};
for (const n of ['kaon.update.url', 'kaon.version']) saved[n] = P.prefHasUserValue(n) ? P.getStringPref(n) : null;
const realFetch = globalThis.fetch, H = 'a'.repeat(64);
let body, finalUrl = null;
// interception : aucune requête réseau, update.json fourni par le test
globalThis.fetch = async (u) => ({ ok: true, status: 200, url: finalUrl || u, json: async () => body });
try {
  P.setStringPref('kaon.update.url', 'https://kaon.test/update.json');
  P.setStringPref('kaon.version', '1.25.0');
  const chk = async (b) => { body = b; return checkUpdate(); };
  let r = await chk({ version: '1.25.0', url: 'https://kaon.test/setup.exe', sha256: H });
  ok(r.state === 'uptodate', 'même version : ' + r.state);
  r = await chk({ version: '1.26.0', url: 'https://kaon.test/setup.exe', sha256: H, notes: 'x' });
  ok(r.state === 'available' && r.version === '1.26.0' && r.sha256 === H, 'nouvelle version : ' + JSON.stringify(r));
  for (const [why, b] of [['empreinte courte', { version: '9.0.0', url: 'https://kaon.test/s.exe', sha256: 'abc' }],
                          ['empreinte non hexa', { version: '9.0.0', url: 'https://kaon.test/s.exe', sha256: 'z'.repeat(64) }],
                          ['installateur en http', { version: '9.0.0', url: 'http://kaon.test/s.exe', sha256: H }]]) {
    r = await chk(b);
    ok(r.state === 'uptodate', why + ' acceptée : ' + r.state);
  }
  finalUrl = 'http://kaon.test/update.json';
  let thrown = false;
  try { await chk({ version: '9.0.0', url: 'https://kaon.test/s.exe', sha256: H }); } catch { thrown = true; }
  ok(thrown, 'redirection vers http acceptée');
  finalUrl = null;
  P.setStringPref('kaon.update.url', 'http://kaon.test/update.json');
  ok((await checkUpdate()).state === 'nourl', 'adresse http acceptée');
} finally {
  globalThis.fetch = realFetch; update = null;
  for (const [n, v] of Object.entries(saved)) if (v === null) P.clearUserPref(n); else P.setStringPref(n, v);
}
""")

def t13_tor_telechargeur(k, ctx):
    k.kx("""
// torFilter : sans fenêtre Tor, la requête privée garde son proxy ; avec une fenêtre Tor, SOCKS local (port 1 tant que Tor n'est pas prêt)
const chan = { loadInfo: { originAttributes: { privateBrowsingId: 1 }, browsingContext: null, isTopLevelLoad: true }, URI: Services.io.newURI('https://exemple.test/') };
const filt = () => { let res = 'rien'; torFilter.applyFilter(chan, null, { onProxyFilterResult: (p) => { res = p; } }); return res; };
ok(torWindows().length === 0, 'fenêtre Tor inattendue');
ok(filt() === null, 'torFilter inactif : la requête ne doit pas changer de proxy');
win.__kaonTor = true;
try {
  const p = filt();
  ok(p && p.type === 'socks' && p.host === '127.0.0.1', 'torFilter actif : pas de SOCKS local');
  ok(tor.state === 'ready' || p.port === 1, 'Tor non prêt : port 1 attendu, reçu ' + p.port);
  ok(p.username === 'exemple.test', 'isolation par site : ' + p.username);
  chan.loadInfo.originAttributes.privateBrowsingId = 0;
  ok(filt() === null, 'requête non privée envoyée à Tor');
} finally { delete win.__kaonTor; }
// mediaStart : seules les adresses http(s)
const n = media.jobs.length;
for (const u of ['data:video/mp4;base64,AAAA', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ftp://exemple.test/x', '', 'C:\\\\x.mp4']) {
  let err = '';
  try { await mediaStart(win, win.gBrowser.selectedBrowser, { url: u }); } catch (e) { err = e.message; }
  ok(/non prise en charge/.test(err), 'mediaStart a accepté ' + u);
}
ok(media.jobs.length === n, 'une tâche a été ajoutée');
// killTree : arrête un processus et ses enfants
const cmd = PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'cmd.exe');
const proc = await Subprocess.call({ command: cmd, arguments: ['/c', 'ping -n 60 127.0.0.1 >nul'], stderr: 'stdout' });
await sleep(300);
await killTree(proc);
const end = await Promise.race([proc.wait().then(() => 'fini'), sleep(5000).then(() => 'vivant')]);
if (end !== 'fini') try { proc.kill(); } catch {}
ok(end === 'fini', 'killTree : processus toujours en vie');
await killTree(null);
""")

TESTS = [
    ('01 démarrage sans erreur Kaon', t01_demarrage),
    ("02 API de schema.json présente", t02_api),
    ('03 espaces', t03_espaces),
    ('04 raccourcis', t04_raccourcis),
    ('05 archivage (tabsToArchive)', t05_archivage),
    ('06 Boosts', t06_boosts),
    ('07 aperçu Glance', t07_glance),
    ('08 thèmes', t08_themes),
    ('09 bouclier et palette Ctrl+K', t09_bouclier_palette),
    ('10 pages internes', t10_pages),
    ('11 préférences de sécurité', t11_prefs),
    ('12 mises à jour', t12_mises_a_jour),
    ('13 Tor et téléchargeur (local)', t13_tor_telechargeur),
]

def wait_loaded(k, url, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        if k.chrome("const b = gBrowser.selectedBrowser; return b.currentURI.spec === arguments[0] && !b.webProgress.isLoadingDocument;", url): return
        time.sleep(0.2)
    raise AssertionError('page non chargée : ' + url)

def main():
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    only = sys.argv[1:]
    prof = tempfile.mkdtemp(prefix='kaon-tests-')
    www = tempfile.mkdtemp(prefix='kaon-tests-www-')
    open(os.path.join(www, 'glance.html'), 'w', encoding='utf-8').write('<!doctype html><title>Glance Kaon</title><p>ok</p>')
    port = free_port()
    with open(os.path.join(prof, 'user.js'), 'w', encoding='utf-8') as f:
        for n, v in [('marionette.port', port), ('media.volume_scale', '"0.0"'), ('media.autoplay.default', 5),
                     ('kaon.update.lastAuto', 2000000000), ('kaon.tor.updateChecked', 2000000000), ('browser.shell.checkDefaultBrowser', 'false')]:
            f.write('user_pref("%s", %s);\n' % (n, v))
    srv = start_server(www)
    proc = subprocess.Popen([KAON, '-no-remote', '-marionette', '-remote-allow-system-access', '-profile', prof])
    results, t0 = [], time.time()
    try:
        m = None
        for _ in range(60):
            try:
                m = Marionette(host='127.0.0.1', port=port, startup_timeout=2); m.start_session(); break
            except Exception:
                m = None; time.sleep(1)
        if not m: raise RuntimeError('Marionette injoignable')
        m.timeout.script = 60
        k = Kaon(m)
        k.chrome('window.focus();')
        # Kaon prêt : modules chargés et fenêtre préparée
        for _ in range(60):
            if k.chrome(FIND_G + 'return !!window.__kaonTestG && !!window.__kaon && !!document.getElementById("kaon-keyset");'): break
            time.sleep(0.5)
        time.sleep(2)
        ctx = {'base': k.chrome("return WebExtensionPolicy.getByID(arguments[0]).getURL('');", ADDON), 'http': 'http://127.0.0.1:%d/' % srv.server_address[1]}
        for name, fn in TESTS:
            if only and not any(name.startswith(o) for o in only): continue
            s = time.time()
            try:
                info = fn(k, ctx)
                results.append((name, True, info or ''))
            except Exception as e:
                msg = str(e) if isinstance(e, AssertionError) else traceback.format_exc(limit=3)
                results.append((name, False, msg.strip()))
            print('%-6s %s (%.1f s)' % ('OK' if results[-1][1] else 'ÉCHEC', name, time.time() - s), flush=True)
            if not results[-1][1]: print('       ' + results[-1][2].replace('\n', '\n       '), flush=True)
        try: m.delete_session()
        except Exception: pass
    except Exception:
        traceback.print_exc()
        results.append(('lancement', False, 'erreur du lanceur'))
    finally:
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(proc.pid)], capture_output=True)
        try: proc.wait(10)
        except Exception: pass
        srv.shutdown()
        time.sleep(1)
        shutil.rmtree(prof, ignore_errors=True); shutil.rmtree(www, ignore_errors=True)
    bad = [r for r in results if not r[1]]
    print('\n=== Résumé : %d OK, %d ÉCHEC, %.0f s ===' % (len(results) - len(bad), len(bad), time.time() - t0))
    for n, okk, info in results: print('  %-6s %s%s' % ('OK' if okk else 'ÉCHEC', n, ('  (' + info + ')') if okk and info else ''))
    sys.exit(1 if bad or not results else 0)

if __name__ == '__main__':
    main()
