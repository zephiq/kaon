# Batterie de tests automatiques de Kaon (Marionette). Voir tests/README.md.
# Lance kaon.exe sur un profil jetable, exécute les tests dans la fenêtre Kaon, affiche OK / ÉCHEC, code de sortie non nul en cas d'échec.
import sys, os, time, json, base64, shutil, socket, subprocess, tempfile, threading, traceback, http.server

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
for (const bad of ['} body { color: red', 'a { b', '@import url(x);', '@namespace x;', '@-moz-document url(x) { a{} }', '/* x', 'a{}\\\\7d', 'a { b: "x" } }', 'a::after{content:"/*"}} body{background:red} p::after{content:"*/"}', 'a{content:"x', 1, null, 'a{}'.repeat(20000)])
  ok(!L.okCss(bad), 'CSS dangereux accepté : ' + String(bad).slice(0, 40));
ok(L.okCss('body { color: red }') && L.okCss('a::after { content: "}" }'), 'CSS sain refusé');
ok(L.okCss('a::after { content: "\\\\201C" }') && L.okCss('a::after{content:"/*"} p::after{content:"*/"}'), 'CSS sain refusé (échappement ou commentaire dans une chaîne)');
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
  // « Nettoyer la page » : même feuille ; un sélecteur dangereux est écarté
  P.setStringPref('kaon.zaps', JSON.stringify({ 'kaon.test': [{ s: 'div.pub', l: 'Pub' }, { s: 'a { } *', l: 'x' }] }));
  await sleep(100);
  const z = boostURI ? decodeURIComponent(boostURI.spec) : '';
  ok(z.includes('div.pub { display: none !important }') && !z.includes('a { } *'), 'éléments masqués : feuille inattendue');
} finally { P.clearUserPref('kaon.boosts'); P.clearUserPref('kaon.zaps'); await sleep(50); }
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
win.focus(); await sleep(200); // un panneau se ferme si la fenêtre perd le focus : on réessaie une fois
await openShield(win);
let panel = d.getElementById('kaon-shield-panel');
ok(panel, 'panneau du bouclier absent');
try { await until(() => panel.state === 'open', 2500, 'x'); } catch { win.focus(); await openShield(win); panel = d.getElementById('kaon-shield-panel'); }
await until(() => panel.state === 'open', 3000, 'panneau du bouclier non ouvert (état ' + panel.state + ')');
ok(panel.querySelector('.ksh .ksh-head b')?.textContent, 'panneau du bouclier vide');
// « Réglages » du bouclier : la page de Kaon, à la bonne rubrique
const tab0 = win.gBrowser.selectedTab;
[...panel.querySelectorAll('.ksh-link')].find((b) => b.textContent === 'Réglages').click();
await until(() => win.gBrowser.currentURI.spec.endsWith('/reglages.html#confidentialite'), 5000, 'bouclier, Réglages : ' + win.gBrowser.currentURI.spec);
await until(() => win.gBrowser.selectedTab.label.includes('Confidentialité'), 5000, 'rubrique : ' + win.gBrowser.selectedTab.label);
if (win.gBrowser.selectedTab !== tab0) win.gBrowser.removeTab(win.gBrowser.selectedTab);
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
    for p in ['qs.html', 'reglages.html', 'media.html', 'newtab.html', 'downloads.html']:
        since = now_ms(k)
        k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", base + p)
        wait_loaded(k, base + p)
        if p == 'qs.html':
            # sonde : une vraie erreur de page (rapportée avec le fichier de l'extension) doit être vue par le détecteur, sinon ce test ne prouve rien
            k.m.set_context('content')
            k.m.execute_script("window.wrappedJSObject.reportError(new window.wrappedJSObject.Error('kaon-sonde', arguments[0] + 'qs.js', 7));", script_args=[base])
            k.m.set_context('chrome')
            time.sleep(0.5)
            sonde = [e for e in console_errors(k, since, base) if 'kaon-sonde' in e]
            assert sonde, 'détecteur aveugle : une erreur de page injectée dans qs.html n\'a pas été vue'
        time.sleep(1.5)
        k.m.set_context('content')
        vide = not k.m.execute_script("return document.body && document.body.children.length > 0 && document.body.innerText.trim().length > 0;")
        k.m.set_context('chrome')
        errs = [e for e in console_errors(k, since, base) if 'kaon-sonde' not in e]
        if vide: errs.append('page vide')
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")
        if errs: bad.append(p + ' : ' + ' | '.join(errs[:5]))
    assert not bad, '\n  '.join(bad)

def t11_prefs(k, ctx):
    r = k.chrome("""const P = Services.prefs; return {
      dns: P.getBoolPref('network.proxy.socks_remote_dns', false), failover: P.getBoolPref('network.proxy.failover_direct', true),
      https: P.getBoolPref('dom.security.https_only_mode', false), url: P.getStringPref('kaon.update.url', ''), canary: document.title.includes('Canary'),
      etp: P.getStringPref('browser.contentblocking.category', '') !== 'standard' && P.getBoolPref('kaon.etp.set', false) && P.prefHasUserValue('browser.contentblocking.category') && P.getBoolPref('privacy.trackingprotection.socialtracking.enabled', false),
      dbg: !P.getDefaultBranch('').getBoolPref('devtools.chrome.enabled') && !P.getDefaultBranch('').getBoolPref('devtools.debugger.remote-enabled'),
      os: P.getBoolPref('signon.management.page.os-auth.locked.enabled', false), breach: P.getDefaultBranch('').getBoolPref('signon.management.page.breach-alerts.enabled', false),
      hevc: !P.getBoolPref('media.mp4.frame-ends-across-fragments.enabled', true) };""")
    bad = [n for n, ok in [('socks_remote_dns', r['dns']), ('failover_direct=false', not r['failover']), ('https_only_mode', r['https']),
                           ('kaon.update.url en https', r['url'].startswith('https://') or (r['canary'] and not r['url'])), ('anti-pistage strict appliqué', r['etp']),
                           ('débogage coupé', r['dbg']), ('mots de passe protégés par Windows', r['os']), ('alerte de fuite de mots de passe', r['breach']),
                           ('gel des vidéos HEVC (bug 2102050)', r['hevc'])] if not ok]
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
  const GH = 'https://raw.githubusercontent.com/zephiq/kaon/main/update.json', DLS = 'https://github.com/zephiq/kaon/releases/download/';
  ok(sameSource(GH, DLS + 'v1/K.exe') && !sameSource(GH, 'https://github.com/autre/kaon/releases/download/v1/K.exe') && !sameSource(GH, DLS + '../../../../x/K.exe') && !sameSource(GH, 'https://pirate.test/K.exe'), 'sameSource()');
  for (const [why, b] of [['autre serveur', { version: '9.0.0', url: 'https://pirate.test/s.exe', sha256: H }],
                          ['empreinte courte', { version: '9.0.0', url: 'https://kaon.test/s.exe', sha256: 'abc' }],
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
  // téléchargement de l'installateur (la 1.3.2 plantait ici avant même la requête) : empreinte fausse, donc rien n'est lancé
  P.setStringPref('kaon.update.url', 'https://kaon.test/update.json');
  await chk({ version: '1.26.0', url: 'https://kaon.test/setup.exe', sha256: H });
  let sig = null;
  globalThis.fetch = async (u, o) => { sig = o?.signal; return { ok: true, status: 200, url: u, headers: { get: () => '3' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; };
  let err = '';
  try { await installUpdate(); } catch (e) { err = String(e.message || e); }
  ok(/corrompu/.test(err), 'téléchargement de l’installateur : ' + err);
  ok(sig && typeof sig.aborted === 'boolean', 'téléchargement sans délai maximal');
} finally {
  globalThis.fetch = realFetch; update = null;
  for (const [n, v] of Object.entries(saved)) if (v === null) P.clearUserPref(n); else P.setStringPref(n, v);
}
// version portable : annonce avec la page des versions, rien d'installé, une seule série de requêtes par jour
const portable = P.getBoolPref('kaon.portable', false), last = P.getIntPref('kaon.update.lastAuto', 0), box = win.gNotificationBox, asked = [];
globalThis.fetch = async (u) => { asked.push(u); return { ok: true, status: 200, url: u, json: async () => ({ version: '99.0.0', url: 'https://kaon.test/setup.exe', sha256: H }) }; };
try {
  P.setBoolPref('kaon.portable', true);
  P.setStringPref('kaon.update.url', 'https://kaon.test/update.json');
  P.setIntPref('kaon.update.lastAuto', 0);
  await autoUpdateCheck();
  const bar = box.getNotificationWithValue('kaon-update');
  ok(bar, 'portable : nouvelle version non annoncée');
  ok(asked.length === 2, 'portable : requêtes inattendues ' + asked);
  ok(update === null, 'portable : mise à jour installable');
  let refused = false;
  try { await installUpdate(); } catch { refused = true; }
  ok(refused && asked.length === 2, 'portable : installation acceptée');
  await autoUpdateCheck();
  ok(asked.length === 2, 'nouvelle requête avant 24 h');
  box.removeNotification(bar);
} finally {
  globalThis.fetch = realFetch; update = null;
  P.setBoolPref('kaon.portable', portable); P.setIntPref('kaon.update.lastAuto', last);
  if (saved['kaon.update.url'] === null) P.clearUserPref('kaon.update.url'); else P.setStringPref('kaon.update.url', saved['kaon.update.url']);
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
  // téléchargement relancé : canal du système marqué privé par setPrivate
  const re = ChromeUtils.importESModule('resource://gre/modules/NetUtil.sys.mjs').NetUtil.newChannel({ uri: 'https://exemple.test/f.bin', loadUsingSystemPrincipal: true }); re.QueryInterface(Ci.nsIPrivateBrowsingChannel).setPrivate(true);
  let px = null; torFilter.applyFilter(re, null, { onProxyFilterResult: (p) => { px = p; } });
  ok(px?.type === 'socks', 'téléchargement relancé hors de Tor');
  // ressource d'un pisteur : circuit du site visité, pas du pisteur (sinon il relie les visites)
  const P = Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI('https://site-b.test/'), { privateBrowsingId: 1 });
  const tr = ChromeUtils.importESModule('resource://gre/modules/NetUtil.sys.mjs').NetUtil.newChannel({ uri: 'https://pisteur.test/x.png', loadingPrincipal: P, securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL, contentPolicyType: Ci.nsIContentPolicy.TYPE_IMAGE });
  px = null; torFilter.applyFilter(tr, null, { onProxyFilterResult: (p) => { px = p; } });
  ok(px?.username === 'site-b.test', 'circuit Tor du pisteur : ' + px?.username);
} finally { delete win.__kaonTor; }
ok(TOR_PREFS['network.proxy.allow_hijacking_localhost'] === true, 'adresses locales joignables hors de Tor');
ok(safeName('~$HOME $x') === '＄HOME ＄x', 'safeName : ' + safeName('~$HOME $x'));
ok(!Cc['@mozilla.org/network/protocol;1?name=http'].getService(Ci.nsIHttpProtocolHandler).userAgent.includes('Kaon'), 'Kaon annoncé aux sites');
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
// lecture bornée d'une page (AbortController et TextDecoder présents dans la portée de Kaon)
ok(/Glance Kaon/.test(await siteText(A.http + 'glance.html')), 'siteText : page non lue');
ok((await siteText(A.http + 'glance.html', {}, 10)).length === 10, 'siteText : taille non bornée');
// proxy de Kaon donné à yt-dlp et ffmpeg
const P = Services.prefs, keep = new Map();
const set = (n, v) => { if (!keep.has(n)) keep.set(n, P.prefHasUserValue(n) ? (typeof v === 'string' ? P.getStringPref(n) : typeof v === 'number' ? P.getIntPref(n) : P.getBoolPref(n)) : null); typeof v === 'string' ? P.setStringPref(n, v) : typeof v === 'number' ? P.setIntPref(n, v) : P.setBoolPref(n, v); };
try {
  set('network.proxy.type', 0);
  ok((await toolNet('https://exemple.test/')).args.join(' ') === '--proxy=', 'sans proxy : connexion directe attendue');
  set('network.proxy.type', 1); set('network.proxy.socks', '127.0.0.1'); set('network.proxy.socks_port', 9);
  const s = await toolNet('https://exemple.test/');
  ok(s.offline && s.env.HTTPS_PROXY === 'socks5h://127.0.0.1:9', 'proxy SOCKS : ' + JSON.stringify(s));
  set('network.proxy.type', 2); set('network.proxy.autoconfig_url', 'data:,function FindProxyForURL(){return "PROXY 127.0.0.1:9"}');
  await sleep(1000);
  const a = await toolNet('https://exemple.test/');
  ok(!a.offline && a.env.HTTPS_PROXY === 'http://127.0.0.1:9', 'configuration automatique : ' + JSON.stringify(a));
  // réglages changés par une session Tor : ceux de l'utilisateur reviennent, même si torGlobals est rappelé entre-temps
  set('network.dns.disablePrefetch', true); set('privacy.globalprivacycontrol.functionality.enabled', true); set('browser.safebrowsing.downloads.remote.enabled', false);
  torGlobals(true); torGlobals(true);
  ok(P.getBoolPref('privacy.globalprivacycontrol.functionality.enabled') === false, 'Tor : GPC non coupé');
  torGlobals(false);
  ok(P.getBoolPref('network.dns.disablePrefetch') && P.getBoolPref('privacy.globalprivacycontrol.functionality.enabled') && !P.getBoolPref('browser.safebrowsing.downloads.remote.enabled'), "réglages de l'utilisateur perdus après Tor");
  ok(!P.prefHasUserValue('media.peerconnection.ice.proxy_only') && !P.prefHasUserValue('kaon.tor.saved'), 'réglages de Tor restés après la session');
} finally {
  if (torHooks) torGlobals(false);
  for (const [n, v] of keep) if (v === null) P.clearUserPref(n); else typeof v === 'string' ? P.setStringPref(n, v) : typeof v === 'number' ? P.setIntPref(n, v) : P.setBoolPref(n, v);
}
""", {'http': ctx['http']})

UNTIL = "const until = async (f, ms, m) => { for (let t = 0; t < ms; t += 100) { if (f()) return; await sleep(100); } throw new Error(m); };\n"

def t14_compact_fleches(k, ctx):
    k.kx(UNTIL + """
const d = win.document, root = d.documentElement, P = Services.prefs, mm = Object.getOwnPropertyDescriptor(win, 'matchMedia');
const keep = { tb: P.prefHasUserValue('kaon.ui.toolbarBottom') ? P.getBoolPref('kaon.ui.toolbarBottom') : null, side: P.prefHasUserValue('sidebar.position_start') ? P.getBoolPref('sidebar.position_start') : null };
ok(!root.hasAttribute('kaon-compact'), 'mode compact déjà actif');
try {
  // mode compact : la bande apparaît avec ses 4 boutons, le bouton de la barre est coché, la sortie remet tout
  toggleCompact(win);
  ok(root.hasAttribute('kaon-compact'), 'mode compact non activé');
  const bar = d.getElementById('kaon-compactbar');
  ok(bar && ['kaon-cb-exit', 'kaon-cb-top', 'kaon-cb-zone', 'kaon-cb-close'].every((id) => bar.querySelector('#' + id)), 'bande compacte incomplète');
  ok(win.getComputedStyle(d.getElementById('navigator-toolbox')).visibility === 'collapse', 'barres non masquées en mode compact');
  ok(win.getComputedStyle(bar).display === 'flex', 'bande compacte invisible');
  const w = d.getElementById('kaon-compact'); // bouton de la barre d'outils (absent si l'utilisateur l'a retiré)
  if (w) ok(w.hasAttribute('checked'), 'bouton Mode compact non coché');
  d.getElementById('kaon-cb-exit').dispatchEvent(new win.Event('command'));
  ok(!root.hasAttribute('kaon-compact') && win.getComputedStyle(d.getElementById('navigator-toolbox')).visibility !== 'collapse', 'sortie du mode compact : barres non rendues');
  ok(win.getComputedStyle(bar).display === 'none', 'bande compacte encore visible hors mode compact');
  if (w) ok(!w.hasAttribute('checked'), 'bouton Mode compact resté coché');
  // flèches : deux boutons ; un clic bascule la préférence (animation coupée par prefers-reduced-motion) et l'attribut de la fenêtre
  const arr = (c) => d.querySelector('.kaon-arrows .' + c);
  ok(arr('kaon-arr-tb') && arr('kaon-arr-side'), 'flèches de disposition absentes');
  Object.defineProperty(win, 'matchMedia', { configurable: true, value: () => ({ matches: true }) });
  const tb0 = P.getBoolPref('kaon.ui.toolbarBottom', false), side0 = P.getBoolPref('sidebar.position_start', true);
  arr('kaon-arr-tb').dispatchEvent(new win.Event('command'));
  ok(P.getBoolPref('kaon.ui.toolbarBottom', false) === !tb0 && root.hasAttribute('kaon-tb-bottom') === !tb0, 'flèche barre d\\'outils sans effet');
  arr('kaon-arr-side').dispatchEvent(new win.Event('command'));
  ok(P.getBoolPref('sidebar.position_start', true) === !side0 && root.hasAttribute('kaon-side-right') === side0, 'flèche barre latérale sans effet');
} finally {
  if (mm) Object.defineProperty(win, 'matchMedia', mm); else delete win.matchMedia;
  if (root.hasAttribute('kaon-compact')) toggleCompact(win);
  for (const [n, v] of [['kaon.ui.toolbarBottom', keep.tb], ['sidebar.position_start', keep.side]]) if (v === null) P.clearUserPref(n); else P.setBoolPref(n, v);
  await sleep(200);
}
""")

def t15_onglets_verticaux(k, ctx):
    k.kx(UNTIL + """
const d = win.document, root = d.documentElement, P = Services.prefs, keep = P.prefHasUserValue('sidebar.verticalTabs') ? P.getBoolPref('sidebar.verticalTabs') : null;
const vt0 = P.getBoolPref('sidebar.verticalTabs', false);
try {
  for (const on of [!vt0, vt0]) {
    P.setBoolPref('sidebar.verticalTabs', on);
    await until(() => root.hasAttribute('kaon-vt') === on, 3000, 'attribut kaon-vt : ' + root.hasAttribute('kaon-vt') + ' au lieu de ' + on);
    // les pastilles d'espaces vont dans la barre de navigation en vertical, dans la barre d'onglets en horizontal
    await until(() => root.hasAttribute('kaon-vtabs') === on && d.getElementById('kaon-spaces')?.closest(on ? '#nav-bar' : '#TabsToolbar'), 3000, 'pastilles mal placées en ' + (on ? 'vertical' : 'horizontal'));
  }
  // le bouton de la barre inverse la préférence
  ACTIONS['kaon-vtabs'](win);
  ok(P.getBoolPref('sidebar.verticalTabs', false) === !vt0, 'bouton Onglets verticaux sans effet');
} finally {
  if (keep === null) P.clearUserPref('sidebar.verticalTabs'); else P.setBoolPref('sidebar.verticalTabs', keep);
  await sleep(300);
}
ok(P.getBoolPref('sidebar.verticalTabs', false) === vt0, 'préférence non remise');
""")

def t16_notes_onglet(k, ctx):
    k.kx(UNTIL + """
const d = win.document, g = win.gBrowser, ctxm = d.getElementById('tabContextMenu');
const { TabNotes } = ChromeUtils.importESModule('moz-src:///browser/components/tabnotes/TabNotes.sys.mjs');
ok(Services.prefs.getBoolPref('browser.tabs.notes.enabled', false), 'notes d\\'onglet désactivées');
const del = d.getElementById('kaon-del-note');
ok(del && del.hidden, '« Supprimer la note » absent ou visible sans note');
const tab = g.addTrustedTab(A.url); g.selectedTab = tab;
try {
  await until(() => tab.linkedBrowser.currentURI.spec === A.url && tab.canonicalUrl, 8000, 'page non chargée');
  ok(TabNotes.isEligible(tab), 'onglet http local non éligible');
  const show = async () => { win.TabContextMenu.contextTab = tab; ctxm.dispatchEvent(new win.Event('popupshowing')); await sleep(300); };
  await show();
  ok(del.hidden, 'entrée visible alors que l\\'onglet n\\'a pas de note');
  await TabNotes.set(tab, 'note de test Kaon');
  await show();
  ok(!del.hidden, 'entrée cachée alors que l\\'onglet a une note');
  del.dispatchEvent(new win.Event('command'));
  for (let i = 0; i < 30 && await TabNotes.has(tab); i++) await sleep(100);
  ok(!(await TabNotes.has(tab)), 'la note n\\'a pas été supprimée');
  await show();
  ok(del.hidden, 'entrée visible après suppression');
} finally { try { await TabNotes.delete(tab); } catch {} g.removeTab(tab, { animate: false }); }
""", {'url': ctx['http'] + 'glance.html'})

def t17_export_import(k, ctx):
    path = os.path.join(ctx['tmp'], 'reglages.json')
    # 1. logique pure de readSettings : ce qu'un fichier piégé ne doit pas obtenir
    k.kx("""
const names = (d) => readSettings(d).prefs.map((p) => p[0]);
const ok1 = names({ prefs: { 'kaon.forceDark': true, 'kaon.archive.hours': 12, 'kaon.accent': '#112233' } });
ok(ok1.length === 3, 'préférences saines refusées : ' + ok1);
const bad = { 'dom.security.https_only_mode': false, 'network.trr.mode': 0, 'privacy.query_stripping.enabled': false, 'kaon.tor.safest': false, 'kaon.version': '0.0.1',
  'app.update.auto': false, 'browser.startup.homepage': 'https://evil.test', 'network.trr.uri': 'https://evil.test/dns', 'kaon.forceDark': 'oui', 'kaon.archive.hours': 'beaucoup', 'kaon.spaces': '{pas du json', 'kaon.accent': 5 };
ok(names({ prefs: bad }).length === 0, 'import dangereux accepté : ' + names({ prefs: bad }));
ok(names({ prefs: { 'network.trr.uri': 'https://dns.quad9.net/dns-query' } }).length === 1, 'DNS proposé refusé');
ok(names({ prefs: { 'kaon.spaces': JSON.stringify([{ id: 1, name: 'A' }]) } }).length === 1 && names({ prefs: { 'kaon.spaces': JSON.stringify([{ id: 'x', name: 'A' }]) } }).length === 0, 'validation de kaon.spaces');
ok(names({ prefs: { 'kaon.theme.tb': 'tinted', 'kaon.theme.nt': 'mesh', 'browser.toolbars.bookmarks.visibility': 'never' } }).length === 3, 'choix proposés refusés');
ok(names({ prefs: { 'kaon.theme.tb': 'x', 'kaon.theme.nt': 'x', 'browser.toolbars.bookmarks.visibility': 'x' } }).length === 0, 'choix inconnus acceptés');
Services.prefs.setStringPref('network.trr.uri', 'https://dns.mullvad.net/dns-query');
try { ok(!absentPrefs({ prefs: {} }).includes('network.trr.uri'), 'fournisseur DNS remis à zéro par un import qui n\\'en parle pas'); } finally { Services.prefs.clearUserPref('network.trr.uri'); }
for (const d of [null, undefined, 5, 'x', [], { prefs: 5 }, { prefs: null }, { storage: 5 }]) readSettings(d);
const st = readSettings({ storage: { ntpPins: [{ name: 'ok', url: 'https://a.test/' }, { name: 'js', url: 'javascript:alert(1)' }, { name: 'file', url: 'file:///C:/x' }, null, { url: 5 }], apps: 'non', appsSuite: 'x'.repeat(60) } }).storage;
ok(st.ntpPins.length === 1 && st.ntpPins[0].url === 'https://a.test/' && !st.apps && !st.appsSuite, 'storage : ' + JSON.stringify(st));
""")
    # proxy : une exception invalide ne change rien au proxy en service
    proxy = """const done = arguments[arguments.length - 1], K = window.wrappedJSObject.browser.kaon, set = (o) => K.setProxy(Object.assign(new window.wrappedJSObject.Object(), o)).then(() => 'ok', (e) => String(e.message));
      (async () => { const a = await set({ mode: 'manual', kind: 'http', host: '127.0.0.1', port: 9, bypass: 'localhost' }), b = await set({ mode: 'manual', kind: 'socks', host: '127.0.0.2', port: 10, bypass: 'a_b!' });
        const p = await K.getProxy(); done(JSON.stringify([a, b, p.kind, p.host, p.port, p.bypass])); })().catch((e) => done(JSON.stringify([String(e)])));"""
    # 2. aller-retour par l'API de l'extension (sélecteur de fichier remplacé par un chemin fixe)
    base = ctx['base']
    k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", base + 'qs.html')
    wait_loaded(k, base + 'qs.html')
    k.m.set_context('content'); r = json.loads(k.m.execute_async_script(proxy)); k.m.set_context('chrome')
    k.chrome("for (const n of Services.prefs.getChildList('network.proxy.')) if (Services.prefs.prefHasUserValue(n)) Services.prefs.clearUserPref(n);")
    assert r[0] == 'ok' and 'exceptions' in r[1] and r[2:] == ['http', '127.0.0.1', 9, 'localhost'], 'proxy changé à moitié : ' + json.dumps(r)
    P = ["kaon.forceDark", "kaon.archive.hours", "kaon.accent"]
    saved = k.chrome("const P = Services.prefs; return arguments[0].map((n) => [n, P.prefHasUserValue(n) ? [P.getPrefType(n), n === 'kaon.archive.hours' ? P.getIntPref(n) : n === 'kaon.forceDark' ? P.getBoolPref(n) : P.getStringPref(n)] : null]);", P)
    call = """const done = arguments[arguments.length - 1], K = window.wrappedJSObject.browser.kaon;
      const f = arguments[0]; Promise.resolve(f === 'export' ? K.exportSettings({ ntpPins: [{ name: 'Test', url: 'https://kaon.test/' }], apps: [] }) : K.importSettings())
        .then((v) => done(JSON.stringify(v === undefined ? null : v)), (e) => done(JSON.stringify({ err: String(e.message || e) })));"""
    def api(what):
        k.m.set_context('content'); r = k.m.execute_async_script(call, script_args=[what]); k.m.set_context('chrome'); return json.loads(r)
    try:
        k.kx("globalThis.__pf = pickFile; pickFile = async () => A.p; const P = Services.prefs; P.setBoolPref('kaon.forceDark', true); P.setIntPref('kaon.archive.hours', 12); P.setStringPref('kaon.accent', '#112233');", {'p': path})
        assert api('export') is True, "exportSettings n'a pas renvoyé true"
        data = json.load(open(path, encoding='utf-8'))
        assert data['kaon'] == 'reglages' and data['prefs'].get('kaon.forceDark') is True and data['prefs'].get('kaon.archive.hours') == 12, 'export incomplet : ' + json.dumps(data['prefs'])[:300]
        assert data['storage'].get('ntpPins') == [{'name': 'Test', 'url': 'https://kaon.test/'}], 'export : raccourcis absents'
        k.kx("const P = Services.prefs; P.setBoolPref('kaon.forceDark', false); P.setIntPref('kaon.archive.hours', 0); P.setStringPref('kaon.accent', '#ffffff');")
        r = api('import')
        assert r and r.get('prefs', 0) >= 3 and r.get('storage', 0) >= 1, "import : " + json.dumps(r)
        v = k.chrome("const P = Services.prefs; return [P.getBoolPref('kaon.forceDark'), P.getIntPref('kaon.archive.hours'), P.getStringPref('kaon.accent'), P.getStringPref('kaon.import.pending', '')];")
        assert v[:3] == [True, 12, '#112233'] and 'kaon.test' in v[3], 'import : réglages non rétablis ' + json.dumps(v)
        # fichiers refusés : pas du JSON, mauvais type de fichier, réglages dangereux
        k.chrome("Services.prefs.clearUserPref('kaon.import.pending');")
        for body, attendu in [('{pas du json', 'illisible'), ('{"kaon": "autre"}', "pas un fichier de réglages")]:
            open(path, 'w', encoding='utf-8').write(body)
            r = api('import'); assert isinstance(r, dict) and attendu in r.get('err', ''), 'fichier refusé attendu (%s) : %s' % (body, json.dumps(r))
        open(path, 'w', encoding='utf-8').write(json.dumps({'kaon': 'reglages', 'prefs': {'dom.security.https_only_mode': False, 'network.trr.uri': 'https://evil.test/', 'kaon.archive.hours': 'x'}}))
        r = api('import'); assert r and r.get('prefs') == 0, 'import piégé accepté : ' + json.dumps(r)
        assert k.chrome("return Services.prefs.getBoolPref('dom.security.https_only_mode');") is True, 'HTTPS seulement coupé par un import'
        assert r.get('ignored', 0) >= 1, 'protection affaiblie non signalée : ' + json.dumps(r)
    finally:
        k.kx("pickFile = globalThis.__pf; delete globalThis.__pf;")
        for n, s in saved:
            k.chrome("const [n, s] = arguments; const P = Services.prefs; if (!s) P.clearUserPref(n); else if (s[0] === P.PREF_BOOL) P.setBoolPref(n, s[1]); else if (s[0] === P.PREF_INT) P.setIntPref(n, s[1]); else P.setStringPref(n, s[1]); P.clearUserPref('kaon.import.pending');", n, s)
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")

def t18_sombre_force(k, ctx):
    k.kx("""
const P = Services.prefs, CO = 'layout.css.prefers-color-scheme.content-override', root = win.document.documentElement;
const keep = { theme: P.prefHasUserValue('kaon.theme') ? P.getStringPref('kaon.theme') : null, fd: P.prefHasUserValue('kaon.forceDark') ? P.getBoolPref('kaon.forceDark') : null, co: P.prefHasUserValue(CO) ? P.getIntPref(CO) : null };
const light = kaonThemeLib.KAON_THEMES.find((t) => !t.dark), dark = kaonThemeLib.KAON_THEMES.find((t) => t.dark);
ok(light && dark, 'il faut un thème clair et un thème sombre');
try {
  P.setStringPref('kaon.theme', light.id); P.setBoolPref('kaon.forceDark', false);
  ok(P.getIntPref(CO) === 1 && root.hasAttribute('kaon-light'), 'thème clair sans « sombre forcé » : sites en clair attendus (' + P.getIntPref(CO) + ')');
  P.setBoolPref('kaon.forceDark', true);   // l'observateur repeint
  ok(P.getIntPref(CO) === 0, 'sombre forcé : les sites devraient être en sombre (' + P.getIntPref(CO) + ')');
  ok(root.hasAttribute('kaon-light'), "sombre forcé : l'interface Kaon doit rester claire");
  P.setBoolPref('kaon.forceDark', false);
  ok(P.getIntPref(CO) === 1, 'sombre forcé retiré : sites de nouveau en clair');
  P.setStringPref('kaon.theme', dark.id);
  ok(P.getIntPref(CO) === 0 && !root.hasAttribute('kaon-light'), 'thème sombre : sites en sombre attendus');
} finally {
  for (const [n, v] of [['kaon.theme', keep.theme], ['kaon.forceDark', keep.fd]]) if (v === null) P.clearUserPref(n); else if (typeof v === 'boolean') P.setBoolPref(n, v); else P.setStringPref(n, v);
  if (keep.co === null) P.clearUserPref(CO); else P.setIntPref(CO, keep.co);
  themeTokens();
}
""")

def t19_fenetre_privee(k, ctx):
    k.kx(UNTIL + """
const nWin = [...Services.wm.getEnumerator('navigator:browser')].length;
ok(torWindows().length === 0, 'fenêtre Tor inattendue');
ok(win.document.getElementById('kaon-tab-private'), "« Ouvrir dans une fenêtre privée » absent du menu d'une fenêtre normale");
const o = win.OpenBrowserWindow({ private: true }), w = Cu.waiveXrays(o);
try {
  await until(() => w.__kaon === true && w.gBrowser, 10000, 'Kaon non préparé dans la fenêtre privée');
  await w.delayedStartupPromise; await sleep(500);
  ok(PrivateBrowsingUtils.isWindowPrivate(w), 'la fenêtre n\\'est pas privée');
  ok(w.__kaonTor === false, 'fenêtre privée ordinaire marquée Tor : ' + w.__kaonTor);
  ok(torWindows().length === 0, 'fenêtre privée comptée comme fenêtre Tor');
  ok(!w.document.getElementById('kaon-tab-private'), "pas d'« Ouvrir dans une fenêtre privée » dans une fenêtre privée");
  ok(!w.document.getElementById('kaon-tab-awake') && w.gBrowser._tabNotesEnabled === false && win.document.getElementById('kaon-tab-awake'), "fenêtre privée : un menu d'onglet écrirait l'adresse du site sur le disque");
  ok(w.gBrowser.visibleTabs.length >= 1 && !w.gBrowser.selectedTab.hidden, 'aucun onglet visible (espaces appliqués à tort ?)');
  ok(w.document.documentElement.hasAttribute('kaon-extbtn') === Services.prefs.getBoolPref('kaon.ui.extensionsButton', false), 'fenêtre privée non préparée comme les autres');
  const chan = { loadInfo: { originAttributes: { privateBrowsingId: 1 }, browsingContext: w.gBrowser.selectedBrowser.browsingContext, isTopLevelLoad: true }, URI: Services.io.newURI('https://exemple.test/') };
  let res = 'rien'; torFilter.applyFilter(chan, null, { onProxyFilterResult: (p) => { res = p; } });
  ok(res === null, 'fenêtre privée hors Tor : requête déviée vers un proxy');
  // passage à Tor (sans lancer Tor) : aperçu fermé, téléchargements privés arrêtés avec la raison, liens en onglet
  const realStart = globalThis.torStart, g = w.gBrowser, job = (o) => ({ id: media.nextId++, title: 'essai', url: 'https://exemple.test/', state: 'running', error: '', priv: true, proc: null, ...o });
  const open = () => w.openLinkIn(A.url, 'window', { openerBrowser: g.selectedBrowser, triggeringPrincipal: Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(A.url), { privateBrowsingId: 1 }) });
  const priv = job(), normal = job({ priv: false }), capture = job({ url: undefined }), tmpDir = PathUtils.join(PathUtils.tempDir, 'kaon-dl-essai-' + Date.now());
  await IOUtils.makeDirectory(tmpDir);
  const failed = job({ state: 'error', tmp: tmpDir });
  globalThis.torStart = async () => {};
  media.jobs.push(priv, normal, capture, failed);
  try {
    open();
    ok(w.document.getElementById('kaon-glance'), 'aperçu non ouvert en fenêtre privée');
    await setTor(w, true);
    ok(!w.document.getElementById('kaon-glance'), "aperçu resté ouvert au passage à Tor");
    ok(priv.state === 'cancelled' && /Tor vient/.test(priv.error) && media.jobs.includes(priv), 'téléchargement privé non arrêté : ' + priv.state);
    ok(normal.state === 'running' && capture.state === 'running', 'téléchargement normal ou enregistrement arrêté à tort');
    for (let t = 0; t < 50 && await IOUtils.exists(tmpDir); t++) await sleep(100);
    ok(!await IOUtils.exists(tmpDir), "dossier temporaire d'un échec privé resté sur le disque");
    const n = g.tabs.length;
    open();
    ok(!w.document.getElementById('kaon-glance') && g.tabs.length === n + 1, 'fenêtre Tor : lien ouvert en aperçu');
  } finally {
    media.jobs = media.jobs.filter((j) => ![priv, normal, capture, failed].includes(j));
    await setTor(w, false);
    globalThis.torStart = realStart;
    await IOUtils.remove(tmpDir, { recursive: true, ignoreAbsent: true });
  }
} finally {
  w.close();
  await until(() => w.closed, 5000, 'fenêtre privée non fermée');
  win.focus();
}
await sleep(300);
ok([...Services.wm.getEnumerator('navigator:browser')].length === nWin, 'une fenêtre est restée ouverte');
""", {'url': ctx['http'] + 'glance.html'})

def t20_restauration_session(k, ctx):
    k.kx(UNTIL + """
const g = win.gBrowser, P = Services.prefs, keep = P.prefHasUserValue('kaon.spaces') ? P.getStringPref('kaon.spaces') : null, keepCur = P.prefHasUserValue('kaon.spaces.current') ? P.getIntPref('kaon.spaces.current') : null;
const first = spacesList()[0].id, second = first + 1000;
const tabs = [];
try {
  saveSpaces([...spacesList(), { id: second, name: 'Session' }]);
  // 1. fermer puis rouvrir un onglet : il retrouve son espace
  const t = g.addTrustedTab(A.url); tabs.push(t);
  await until(() => t.linkedBrowser.currentURI.spec === A.url, 8000, 'page non chargée');
  setTabSpace(t, second);
  ok(tabSpace(t, 0) === second, 'espace non enregistré dans la session');
  ok(JSON.stringify(JSON.parse(SessionStore.getTabState(t)).extData || {}).includes('kaonSpace'), 'kaonSpace absent de l\\'état de session');
  const pre = JSON.stringify(JSON.parse(SessionStore.getTabState(t)).extData);
  const { TabStateFlusher } = ChromeUtils.importESModule('resource:///modules/sessionstore/TabStateFlusher.sys.mjs');
  await TabStateFlusher.flush(t.linkedBrowser); // l'historique de l'onglet est enregistré par la session
  g.removeTab(t, { animate: false });
  await sleep(100);
  const closed = SessionStore.getClosedTabDataForWindow(win);
  ok(closed.length, 'onglet fermé non gardé par la session');
  const back = SessionStore.undoCloseTab(win, 0); tabs.push(back);
  await until(() => tabSpace(back, 0) === second, 5000, 'onglet rouvert : espace perdu (' + tabSpace(back, 0) + ')'); // la session rend l\\'espace après l\\'ouverture
  // 2. restauration d'un état complet (duplication) : même espace
  const dup = SessionStore.duplicateTab(win, back); tabs.push(dup);
  await until(() => tabSpace(dup, 0) === second, 5000, 'onglet dupliqué : espace perdu (' + tabSpace(dup, 0) + ')');
  // 3. espace supprimé depuis (id inconnu) : l'onglet revient dans le premier espace, il n'est pas perdu
  setTabSpace(back, 424242);
  applySpace(win);
  ok(tabSpace(back, 0) === first && back.__kaonSpace === first, 'onglet d\\'un espace disparu : premier espace attendu (' + tabSpace(back, 0) + ')');
} finally {
  for (const t of tabs) if (t?.isConnected) g.removeTab(t, { animate: false });
  if (keep === null) P.clearUserPref('kaon.spaces'); else P.setStringPref('kaon.spaces', keep);
  if (keepCur === null) P.clearUserPref('kaon.spaces.current'); else P.setIntPref('kaon.spaces.current', keepCur);
  win.__kaonSpace = null; applySpace(win);
}
""", {'url': ctx['http'] + 'glance.html'})

def t21_reglages_liste_blanche(k, ctx):
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'overlay', 'browser', 'extensions', 'kaon-core', 'extension')
    js = ''.join(open(os.path.join(d, f), encoding='utf-8').read() for f in ('reglages-data.js', 'reglages.js', 'qs.js'))
    import re
    names = set(re.findall(r"\bpref: '([^']+)'", js))
    for call in re.findall(r'K\.(?:getPrefs|setPref)\(([^)]*)', js): names.update(re.findall(r"'([a-z][\w.-]*\.[\w.-]+)'", call))
    assert len(names) > 15, 'trop peu de réglages trouvés (%d) : test à revoir' % len(names)
    r = k.kx("""
const miss = A.filter((n) => !PREFS.has(n));
const none = A.filter((n) => Services.prefs.getPrefType(n) === Services.prefs.PREF_INVALID);
return { miss, none };""", sorted(names))
    assert not r['miss'], 'réglages de la page absents de la liste blanche PREFS : ' + ', '.join(r['miss'])
    assert not r['none'], 'réglages sans valeur par défaut (bouton toujours décoché) : ' + ', '.join(r['none'])
    return '%d réglages' % len(names)

def t23_page_reglages(k, ctx):
    url = ctx['base'] + 'reglages.html#confidentialite'
    k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", url); wait_loaded(k, url); time.sleep(1)
    k.m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
    names = ['kaon.forceDark', 'network.trr.mode', 'network.trr.uri', 'kaon.shortcuts', 'kaon.accent', 'kaon.theme', 'kaon.sleep.enabled']
    get = "const P = Services.prefs; const o = {}; for (const n of arguments[0]) { const t = P.getPrefType(n); o[n] = t === P.PREF_BOOL ? P.getBoolPref(n) : t === P.PREF_INT ? P.getIntPref(n) : P.getStringPref(n, ''); } return o;"
    def page(js):
        k.m.set_context('content')
        try: return k.m.execute_async_script("const done = arguments[arguments.length - 1], D = document, wait = (ms = 250) => new Promise((r) => setTimeout(r, ms)), it = (key) => D.querySelector(`[data-key=\"${key}\"]`);\n(async () => {" + js + "})().then((v) => done(v ?? null), (e) => done('ERR ' + e));")
        finally: k.m.set_context('chrome')
    try:
        vis = page("return [...D.querySelectorAll('section')].filter((s) => !s.hidden).map((s) => s.id)")
        assert vis == ['s-confidentialite'], 'rubrique affichée : %s' % vis
        r = page("await wait(500); const t = () => D.querySelector('.shield h3').textContent, a = t(); it('links').querySelector('input').click(); await wait(500); const b = t(); D.querySelector('.shield .btn').click(); await wait(700); return [a, b, t()];")
        assert r[0] == r[2] and 'Toutes' in r[0] and '5 protections actives sur 6' in r[1], 'état des protections : %s' % r
        # bouton, menu et liste : la préférence suit
        page("it('darkSites').querySelector('input').click(); await wait(); const s = it('dns').querySelector('select'); s.value = 'https://dns.quad9.net/dns-query'; s.dispatchEvent(new Event('change')); await wait();")
        v = k.chrome(get, names); assert v['kaon.forceDark'] is True and v['network.trr.mode'] == 2 and 'quad9' in v['network.trr.uri'], str(v)
        page("const s = it('dns').querySelector('select'); s.value = 'off'; s.dispatchEvent(new Event('change')); it('sleep').querySelector('input').click(); await wait();")
        assert k.chrome(get, names)['network.trr.mode'] == 5, 'DNS non coupé'
        assert page("return it('sleepMin').querySelector('select').disabled") is True, 'délai de veille encore actif sans la veille'
        # thème puis accent
        page("[...D.querySelectorAll('.theme')].find((b) => b.textContent === 'Océan').click(); await wait(400); D.querySelector('.swatch[data-c=\"#4ade80\"]').click(); await wait(400);")
        v = k.chrome(get, names); assert v['kaon.theme'] == 'ocean' and v['kaon.accent'] == '#4ade80', str(v)
        # recherche sans accent, dans toutes les rubriques ; puis rien
        r = page("const q = D.getElementById('q'); q.value = 'veille onglets'; q.dispatchEvent(new Event('input')); const a = [...D.querySelectorAll('.item')].filter((e) => e.checkVisibility()).map((e) => e.dataset.key); q.value = 'zzzz'; q.dispatchEvent(new Event('input')); const n = D.querySelector('.empty').hidden; q.value = ''; q.dispatchEvent(new Event('input')); return [a, n];")
        assert 'sleep' in r[0] and 'dns' not in r[0] and r[1] is False, 'recherche : %s' % r
        # raccourci : doublon refusé, nouveau accepté, rétabli
        r = page("""const press = async (id, key, code) => { D.querySelector(`.keys[data-id="${id}"]`).dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); await wait(400); };
          D.querySelector('.keys[data-id="split"]').click(); await press('split', 'K', 'KeyK'); const dup = D.querySelector('#s-raccourcis .hint').className; await press('split', '9', 'Digit9'); if (D.getElementById('dlg').open) { D.getElementById('dlgOk').click(); await wait(500); }
          return [dup, D.querySelector('.keys[data-id="split"]').textContent, D.querySelector('#s-raccourcis .hint').textContent];""")
        assert 'bad' in r[0], 'doublon de raccourci accepté : %s' % r
        assert '9' in k.chrome(get, names)['kaon.shortcuts'], 'raccourci non enregistré : %s' % r
        # changement fait ailleurs : la page suit au retour
        k.chrome("Services.prefs.setBoolPref('kaon.forceDark', false);"); page("D.dispatchEvent(new Event('visibilitychange')); await wait();")
        assert page("return it('darkSites').querySelector('input').checked") is False, 'page non remise à jour'
        # réinitialiser : la boîte s'ouvre et Annuler ne fait rien
        r = page("D.querySelector('#s-systeme .btn.danger').click(); await wait(); const o = D.getElementById('dlg').open; D.querySelector('#dlg [value=no]').click(); await wait(); return [o, D.getElementById('dlg').open];")
        assert r == [True, False], 'confirmation : %s' % r
    finally:
        k.chrome("for (const n of arguments[0]) Services.prefs.clearUserPref(n); gBrowser.removeTab(gBrowser.selectedTab);", names)
        k.m.switch_to_window(k.m.window_handles[0])

def t30_tor_fenetre_naissante(k, ctx):
    # une fenêtre née pendant Tor reste Tor, même si la dernière fenêtre Tor se ferme avant qu'elle soit prête : jamais de requête directe.
    # Faux Tor : un port local qui compte les connexions puis raccroche ; le site : un serveur local qui ne doit rien recevoir.
    direct, socks = [], []
    class Site(http.server.BaseHTTPRequestHandler):
        def do_GET(self): direct.append(self.path); self.send_response(200); self.send_header('Content-Length', '0'); self.end_headers()
        def log_message(self, *a): pass
    site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start()
    ls = socket.socket(); ls.bind(('127.0.0.1', 0)); ls.listen(50)
    def accept():
        try:
            while True: c, _ = ls.accept(); socks.append(1); c.close()
        except OSError: pass
    threading.Thread(target=accept, daemon=True).start()
    try:
        for how in ('fenêtre', 'onglet détaché'):
            socks.clear()
            r = k.kx(UNTIL + """
const ready = (x) => until(() => x.__kaon && x.gBrowserInit?.delayedStartupFinished, 10000, 'fenêtre privée non prête');
const load = (x) => x.gBrowser.selectedBrowser.loadURI(Services.io.newURI(A.url), { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({ privateBrowsingId: 1 }) });
const realStart = globalThis.torStart, w = Cu.waiveXrays(win.OpenBrowserWindow({ private: true }));
globalThis.torStart = async () => {};
let w2 = null;
const seen = (x, topic) => { if (topic === 'domwindowopened' && !w2) { w2 = Cu.waiveXrays(x); if (A.how === 'fenêtre') setTimeout(() => w.close(), 0); } };
try {
  await ready(w);
  await setTor(w, true);
  Object.assign(tor, { socks: A.socks, state: 'ready' });
  let res = null; // canal en erreur : bloqué, jamais en direct
  torFilter.applyFilter({ loadInfo: { originAttributes: { privateBrowsingId: 1 }, get browsingContext() { throw new Error('[test] canal en erreur'); } } }, null, { onProxyFilterResult: (p) => { res = p; } });
  ok(res?.port === 1, 'canal en erreur non bloqué');
  Services.ww.registerNotification(seen);
  if (A.how === 'fenêtre') w.OpenBrowserWindow({ private: true });
  else { const t = w.gBrowser.addTrustedTab('about:blank'); w.gBrowser.replaceTabWithWindow(t); setTimeout(() => w.close(), 60); }
  await until(() => w.closed && w2, 10000, 'la fenêtre Tor ne s\\'est pas fermée');
  await ready(w2); await sleep(300);
  load(w2); await sleep(700);
  return { tor: w2.__kaonTor === true, filtre: torHooks, attente: tor.born.size };
} finally {
  Services.ww.unregisterNotification(seen);
  if (w2 && !w2.closed) { if (w2.__kaonTor) await setTor(w2, false); w2.close(); }
  if (!w.closed) w.close();
  await sleep(300);
  tor.draining = false; if (!torWindows().length) { torStop(); torGlobals(false); }
  globalThis.torStart = realStart; win.focus();
}
""", {'url': 'http://127.0.0.1:%d/' % site.server_address[1], 'socks': ls.getsockname()[1], 'how': how})
            assert not direct, '%s : %d requête(s) en direct, hors de Tor' % (how, len(direct))
            assert r == {'tor': True, 'filtre': True, 'attente': 0} and socks, '%s : %s, connexions au faux Tor : %d' % (how, r, len(socks))
    finally:
        site.shutdown(); site.server_close(); ls.close()

def t40_barre_laterale(k, ctx):
    # user.js du profil : « toujours affichée », comme un choix fait dans Firefox ; le démarrage ne doit pas l'effacer
    v = k.kx("const v = Services.prefs.getStringPref('sidebar.visibility'); for (const n of ['sidebar.verticalTabs', 'sidebar.visibility']) Services.prefs.clearUserPref(n); await sleep(500); return v;")
    assert v == 'always-show', 'choix de la barre latérale écrasé au démarrage : ' + v

def t41_veille_saisie(k, ctx):
    r = k.kx(UNTIL + """
const g = win.gBrowser, url = A.http + 'saisie.html', keep = g.selectedTab, out = {};
const cases = {
  rien: '', saisie: 'type("t", "brouillon")', videe: 'type("t", "x"); type("t", "")', initiale: 'type("v", "Lyon"); type("v", "Paris")',
  recherche: 'type("s", "chats")', editable: 'type("d", "long message")', cadre: 'd = d.querySelector("iframe").contentDocument; type("d", "dans le cadre")',
};
for (const [name, js] of Object.entries(cases)) {
  const t = g.addTrustedTab(url), b = t.linkedBrowser;
  try {
    g.selectedTab = t;
    await until(() => b.currentURI.spec === url && !t.hasAttribute('busy'), 8000, 'page non chargée');
    await new Promise((r) => {
      b.messageManager.addMessageListener('kaon-test', () => r());
      b.messageManager.loadFrameScript('data:,' + encodeURIComponent(`{ let d = content.document; const type = (id, x) => { const e = d.getElementById(id); e.focus();
        if (e.isContentEditable) d.execCommand('insertText', false, x); else e.setUserInput(x); }; ${js}; sendAsyncMessage('kaon-test'); }`), false);
    });
    g.selectedTab = keep;
    t.updateLastAccessed(Date.now() - 24 * 3600e3);
    await sleepTabs();
    out[name] = !t.linkedPanel;
  } finally { g.removeTab(t, { animate: false }); }
}
return out;""", {'http': ctx['http']})
    assert r == {'rien': True, 'saisie': False, 'videe': True, 'initiale': True, 'recherche': True, 'editable': False, 'cadre': False}, 'onglets mis en veille : %s' % r

def t42_capture_gardee(k, ctx):
    k.kx(UNTIL + """
const g = win.gBrowser, url = A.http + 'glance.html', keep = g.selectedTab, jobs = media.jobs, ready = mediaReady;
const t = g.addTrustedTab(url), b = t.linkedBrowser;
const chunk = () => ChromeUtils.importESModule('resource://builtin-addons/kaon-core/capture-parent.mjs').KaonCapture.handler(b, 'chunk', { id: 1, win: 5, mime: 'video/mp4', bytes: new Uint8Array(1000) }, 7);
mediaReady = async () => { throw new Error('outils absents'); };
try {
  await until(() => b.currentURI.spec === url && !t.hasAttribute('busy'), 8000, 'page non chargée');
  captureStart(win, b, 'essai'); chunk();
  t.updateLastAccessed(Date.now() - 24 * 3600e3);
  await sleepTabs();
  ok(t.linkedPanel, 'onglet en capture mis en veille');
  g.removeTab(t, { animate: false }); // onglet fermé : la capture est assemblée, pas jetée
  await until(() => media.jobs[0]?.state === 'error', 5000, 'capture jetée avec son onglet');
  const [job] = media.jobs, file = job.tracks[0].file;
  ok(job.error === 'outils absents' && await IOUtils.exists(file), 'assemblage impossible : capture effacée (' + job.error + ')');
  await removeParts(job); await sleep(200);
  ok(!(await IOUtils.exists(file)) && !capture.ids.size, 'fichiers de la capture oubliés sur le disque');
} finally { mediaReady = ready; media.jobs = jobs; if (t.isConnected && !t.closing) g.removeTab(t, { animate: false }); g.selectedTab = keep; }
""", {'http': ctx['http']})

def t43_capture_sans_doublon(k, ctx):
    # le lecteur refuse un morceau (tampon plein, piste en erreur) : le site le redonnera, il ne doit pas être gardé deux fois
    k.kx(UNTIL + """
const url = A.http + 'capture.html', g = win.gBrowser, tab0 = g.selectedTab, t = g.addTrustedTab(url), b = t.linkedBrowser;
const H = ChromeUtils.importESModule('resource://builtin-addons/kaon-core/capture-parent.mjs').KaonCapture, handler = H.handler;
let chunks = 0; H.handler = (br, name, ...x) => (br === b && name === 'chunk' ? chunks++ : handler(br, name, ...x));
try {
  g.selectedTab = t; await until(() => b.currentURI.spec === url && b.contentTitle === '0/0' && !t.hasAttribute('busy'), 8000, 'page non chargée');
  ok((await modelGet(A.http + 'vide.html', { principal: b.contentPrincipal, referrer: url, base: url })).bytes.length > 0, 'page locale : son propre fichier refusé');
  await b.browsingContext.currentWindowGlobal.getActor('KaonCapture').sendQuery('start');
  b.fixupAndLoadURIString(url + '#5', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  await until(() => /^[1-4].5$/.test(b.contentTitle), 5000, 'morceaux non donnés au lecteur : ' + b.contentTitle);
  await sleep(300);
  ok(chunks === +b.contentTitle[0], chunks + ' morceaux gardés, acceptés : ' + b.contentTitle);
  ok(/^kaon-[a-z0-9]+$/.test(PathUtils.filename(workDir())) && await IOUtils.exists(PathUtils.join(PathUtils.tempDir, 'kaon-dl-1-2')), "téléchargement d'un autre Kaon effacé au démarrage");
  ok(!await IOUtils.exists(PathUtils.join(PathUtils.tempDir, 'kaon-dl-1-1')), "reste d'un ancien téléchargement gardé pour toujours");
} finally { H.handler = handler; g.selectedTab = tab0; g.removeTab(t, { animate: false }); }
""", {'http': ctx['http']})

# ---------- modèles 3D (60 à 63), calcul, lien, veille (64 et 65) ----------
def cube_glb():
    import struct
    pts = [(x, y, z) for x in (0, 1) for y in (0, 1) for z in (0, 1)]
    idx = [0,1,3, 0,3,2, 4,6,7, 4,7,5, 0,4,5, 0,5,1, 2,3,7, 2,7,6, 0,2,6, 0,6,4, 1,5,7, 1,7,3]
    b = b''.join(struct.pack('<3f', *p) for p in pts) + struct.pack('<36H', *idx)
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}], 'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
         'buffers': [{'byteLength': len(b)}], 'bufferViews': [{'buffer': 0, 'byteLength': 96}, {'buffer': 0, 'byteOffset': 96, 'byteLength': 72}],
         'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 8, 'type': 'VEC3', 'min': [0,0,0], 'max': [1,1,1]}, {'bufferView': 1, 'componentType': 5123, 'count': 36, 'type': 'SCALAR'}]}
    t = json.dumps(j).encode(); t += b' ' * (-len(t) % 4)
    return struct.pack('<5I', 0x46546C67, 2, 28 + len(t) + len(b), len(t), 0x4E4F534A) + t + struct.pack('<2I', len(b), 0x004E4942) + b, j, b

def models_site(root):
    glb, j, bin_ = cube_glb()
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpvCwAAAABJRU5ErkJggg==')
    def w(name, data):
        p = os.path.join(root, name); os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f: f.write(data if isinstance(data, bytes) else data.encode())
    g = dict(j, buffers=[{'uri': 'scene.bin', 'byteLength': len(bin_)}], images=[{'uri': 'tex/t.png'}], textures=[{'source': 0}])
    w('cube.glb', glb); w('faux.glb', os.urandom(3000)); w('secret.binz', os.urandom(3000)); w('donnees', glb + b'\0' * 2000)
    w('scene.gltf', json.dumps(g)); w('scene.bin', bin_); w('tex/t.png', png)
    w('obj/cube.obj', 'mtllib cube.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'); w('obj/cube.mtl', 'newmtl a\nmap_Kd ../tex/t.png\n')
    w('piece.stl', 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a\n')
    w('page.html', '<!doctype html><meta charset=utf-8><title>Modèles</title><a href="scene.gltf">scène</a> <a href="obj/cube.obj">obj</a> <a href="piece.stl" download>stl</a>'
      '<model-viewer alt="Cube en mémoire"></model-viewer><button>Télécharger le modèle 3D</button><script>'
      'const b = Uint8Array.from(atob("%s"), (c) => c.charCodeAt(0)); document.querySelector("model-viewer").setAttribute("src", URL.createObjectURL(new Blob([b])));'
      'for (const u of ["cube.glb", "faux.glb", "secret.binz", "donnees"]) fetch(u);</script>' % base64.b64encode(glb).decode())

M3D_WAIT = UNTIL_M3D = """
const until = async (f, ms, m) => { for (let t = 0; t < ms; t += 100) { if (await f()) return; await sleep(100); } throw new Error(m); };
const st = () => model3d.found.get(win.gBrowser.selectedBrowser), items = () => [...(st()?.items.values() || [])];
const load = async (url) => { win.gBrowser.selectedTab = win.gBrowser.addTrustedTab(url); await until(() => win.gBrowser.selectedBrowser.currentURI.spec === url && !win.gBrowser.selectedBrowser.webProgress.isLoadingDocument, 8000, 'page non chargée'); };
"""

def t60_modeles_coupes(k, ctx):
    root = os.path.join(ctx['tmp'], 'm3d'); models_site(root)
    ctx['m3d'] = start_server(root); ctx['m3dUrl'] = 'http://127.0.0.1:%d/page.html' % ctx['m3d'].server_address[1]
    k.kx(M3D_WAIT + """
ok(!Services.prefs.getBoolPref('kaon.model3d.enabled', false) && !model3d.on, 'le téléchargeur 3D doit être coupé d\\'origine');
await load(A.url);
await sleep(1500);
ok(!model3d.found.get(win.gBrowser.selectedBrowser) && !win.document.getElementById('kaon-model3d'), 'coupé : rien ne doit être repéré');
let actor = true;
try { win.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('KaonModel'); } catch { actor = false; }
ok(!actor && !win.__kaon3d, 'coupé : ni acteur ni écouteur');
win.gBrowser.removeTab(win.gBrowser.selectedTab, { animate: false });
""", {'url': ctx['m3dUrl']})

def t61_modeles_reperage(k, ctx):
    k.kx(M3D_WAIT + """
Services.prefs.setBoolPref('kaon.model3d.enabled', true);
await load(A.url);
await until(() => items().length >= 8, 10000, 'modèles repérés : ' + items().map((i) => i.url.slice(-24)).join(' '));
ok(items().length === 8, 'liste : ' + items().map((i) => i.url.slice(-24)).join(' '));
await openModels(win);
const locked = items().filter((i) => i.locked).map((i) => i.url.split('/').pop()).sort();
ok(JSON.stringify(locked) === '["faux.glb","secret.binz"]', 'protégés : ' + locked);
const panel = win.document.getElementById('kaon-model3d-panel');
ok(panel.querySelectorAll('.k3d-item').length === 6, 'lignes du panneau : ' + panel.querySelectorAll('.k3d-item').length);
ok(panel.textContent.includes('Ce site protège son modèle') && panel.textContent.includes('Voir le bouton de téléchargement du site') && panel.textContent.includes('licence'), 'panneau : ' + panel.textContent);
await until(() => win.document.getElementById('kaon-model3d')?.querySelector('label').getAttribute('value') === '6', 3000, 'nombre sur le bouton');
// aperçu ouvert : la dernière ligne visible reste entière
const list = panel.querySelector('.k3d-list'), see = list.querySelector('.k3d-link'); see.click();
await until(() => list.querySelector('canvas'), 5000, 'aperçu');
const end = list.getBoundingClientRect().bottom, cut = [...list.children].filter((r) => { const b = r.getBoundingClientRect(); return b.top < end - 1 && b.bottom > end + 1; });
ok(list.scrollHeight > list.clientHeight && !cut.length, 'ligne coupée : ' + cut.map((r) => r.textContent) + ' ' + [list.scrollHeight, list.clientHeight]);
see.click(); ok(!list.querySelector('canvas') && see.textContent === 'Aperçu', 'aperçu non refermé');
panel.hidePopup();
""", {'url': ctx['m3dUrl']})

def t62_modeles_telechargement(k, ctx):
    dl = os.path.join(ctx['tmp'], 'dl'); os.makedirs(dl, exist_ok=True)
    files = k.kx(M3D_WAIT + """
const P = Services.prefs;
P.setIntPref('browser.download.folderList', 2); P.setStringPref('browser.download.dir', A.dl);
const out = {};
try {
  for (const it of items().filter((i) => !i.locked)) out[it.url.startsWith('blob:') ? 'blob' : it.url.split('/').pop()] = (await modelDownload(win, win.gBrowser.selectedBrowser, it)).file;
  const glb = items().find((i) => i.url.endsWith('cube.glb'));
  const tris = modelTriangles('glb', await modelBytes(win.gBrowser.selectedBrowser, glb));
  ok(tris.length === 12, 'aperçu : ' + tris.length + ' triangles');
  let refused = false;
  try { await modelDownload(win, win.gBrowser.selectedBrowser, items().find((i) => i.url.endsWith('.binz'))); } catch { refused = true; }
  ok(refused, 'un fichier protégé ne doit pas être téléchargé');
  const zr = Cc['@mozilla.org/libjar/zip-reader;1'].createInstance(Ci.nsIZipReader);
  zr.open(new FileUtils.File(out['cube.obj']));
  out.zip = [...zr.findEntries(null)].filter((n) => !n.endsWith('/')).sort();
  zr.close();
} finally { P.clearUserPref('browser.download.folderList'); P.clearUserPref('browser.download.dir'); }
win.gBrowser.removeTab(win.gBrowser.selectedTab, { animate: false });
return out;
""", {'dl': dl})
    assert files['zip'] == ['obj/cube.mtl', 'obj/cube.obj', 'tex/t.png'], files['zip']
    root = os.path.join(ctx['tmp'], 'm3d')
    for name, src in [('cube.glb', 'cube.glb'), ('piece.stl', 'piece.stl'), ('donnees', 'donnees')]:
        assert open(files[name], 'rb').read() == open(os.path.join(root, src), 'rb').read(), name + ' différent'
    assert open(files['blob'], 'rb').read() == cube_glb()[0], 'blob différent'
    import struct
    b = open(files['scene.gltf'], 'rb').read()
    assert files['scene.gltf'].endswith('.glb') and b[:4] == b'glTF' and struct.unpack('<I', b[8:12])[0] == len(b), 'GLB réuni invalide'
    n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); binary = b[28 + n:]
    v = j['bufferViews'][j['images'][0]['bufferView']]
    assert len(j['buffers']) == 1 and 'uri' not in j['buffers'][0] and 'uri' not in j['images'][0], j
    assert binary[v['byteOffset']:v['byteOffset'] + v['byteLength']] == open(os.path.join(root, 'tex', 't.png'), 'rb').read(), 'texture abîmée'
    assert not [f for f in os.listdir(dl) if f.endswith('.part')], 'fichier partiel laissé'

# modèle piégé : 32 nœuds qui citent chacun deux fois le suivant (4 milliards de passages)
BOMBE = """{
const j = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: Array.from({ length: 33 }, (_, i) => ({ children: i < 32 ? [i + 1, i + 1] : [] })) }).padEnd(4096));
const f = new Uint8Array(28 + j.length), v = new DataView(f.buffer); v.setUint32(12, j.length, true); f.set(j, 20);
const t0 = Date.now(); modelTriangles('glb', f); ok(Date.now() - t0 < 2000, 'modèle piégé : ' + (Date.now() - t0) + ' ms');
const t1 = Date.now(); await modelCompanions({ ext: 'obj', url: 'https://exemple.fr/a.obj' }, new TextEncoder().encode('mtllib a' + ' '.repeat(40000) + 'b'), async () => new Uint8Array(1));
ok(Date.now() - t1 < 1000, 'ligne piégée : ' + (Date.now() - t1) + ' ms'); }
"""
def t63_modeles_securite(k, ctx):
    # fenêtre privée : la requête de Kaon reste privée (donc aiguillée par Tor comme la page), et rien ne part sans Tor prêt
    dl = os.path.join(ctx['tmp'], 'dlp'); os.makedirs(dl, exist_ok=True)
    k.kx(M3D_WAIT + """
const P = Services.prefs, w = Cu.waiveXrays(win.OpenBrowserWindow({ private: true })), seen = [];
const spy = { observe(s) { const ch = s.QueryInterface(Ci.nsIHttpChannel); if (ch.URI.spec.endsWith('/cube.glb') && !ch.loadInfo.browsingContext) seen.push(ch.loadInfo.originAttributes.privateBrowsingId); } };
try {
  await until(() => w.__kaon3d && w.gBrowserInit?.delayedStartupFinished, 10000, 'fenêtre privée non prête');
  w.gBrowser.selectedTab = w.gBrowser.addTab(A.url, { // onglet à part : le premier peut encore être remplacé par la page d'accueil de Kaon
     triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({ privateBrowsingId: 1 }) });
  const found = () => [...(model3d.found.get(w.gBrowser.selectedBrowser)?.items.values() || [])].find((i) => i.url.endsWith('/cube.glb'));
  await until(found, 8000, 'modèle non repéré en privé');
  P.setIntPref('browser.download.folderList', 2); P.setStringPref('browser.download.dir', A.dl);
  Services.obs.addObserver(spy, 'http-on-modify-request');
  await modelDownload(w, w.gBrowser.selectedBrowser, found());
  Services.obs.removeObserver(spy, 'http-on-modify-request');
  ok(seen.length === 1 && seen[0] === 1, 'requête privée : ' + JSON.stringify(seen));
  w.__kaonTor = true;
  let refused = false;
  try { await modelDownload(w, w.gBrowser.selectedBrowser, found()); } catch { refused = true; }
  w.__kaonTor = false;
  ok(refused, 'fenêtre Tor sans Tor prêt : le téléchargement devait être refusé');
} finally { P.clearUserPref('browser.download.folderList'); P.clearUserPref('browser.download.dir'); w.close(); }
""", {'url': ctx['m3dUrl'], 'dl': dl})
    k.kx(M3D_WAIT + """
const site = 'https://exemple.fr/m/a.gltf';
for (const u of ['http://127.0.0.1/x.glb', 'http://localhost/x.glb', 'http://192.168.1.1/x.glb', 'http://[::1]/x.glb', 'http://10.1.2.3/x', 'http://routeur/x.glb', 'http://2130706433/x.glb', 'file:///c:/x.glb', 'data:text/plain,x'])
  ok(!modelAllowed(u, site), 'adresse acceptée à tort : ' + u);
ok(modelAllowed('https://cdn.exemple.com/x.glb', site) && modelAllowed('http://127.0.0.1:80/b.bin', 'http://127.0.0.1/a.gltf'), 'adresse saine refusée');
ok(modelRef('tex/a%20b.png', site) === 'https://exemple.fr/m/tex/a%20b.png' && modelRef('../../../a.bin', site) === 'https://exemple.fr/a.bin', 'chemin relatif');
for (const bad of ['https://autre.fr/a.bin', '//127.0.0.1/a.bin', 'file:///c:/a.bin', 'http://exemple.fr/a.bin']) {
  let refused = false;
  try { await packGltf({ asset: {}, buffers: [{ uri: bad, byteLength: 1 }] }, (u) => { modelRef(u, site); return new Uint8Array(1); }); } catch { refused = true; }
  ok(refused, 'glTF : référence acceptée à tort : ' + bad);
}
let big = '';
try { await packGltf({ asset: {}, buffers: [{ byteLength: 2147483647, extensions: { x: { fallback: true } } }] }, () => null); } catch (e) { big = e.message; }
ok(/trop gros/.test(big), 'tampon géant annoncé : ' + big);
""" + BOMBE + """const n = modelName('https://exemple.fr/..%2F..%2Fcon.glb');
ok(!/[\\\\/]/.test(n) && n !== '..', 'nom : ' + n);
ok(!modelLooksRight('glb', new TextEncoder().encode('<!DOCTYPE html>')), 'page d\\'erreur prise pour un modèle');
Services.prefs.setBoolPref('kaon.model3d.enabled', false);
ok(!model3d.on && !win.__kaon3d && !win.document.getElementById('kaon-model3d') && !win.document.getElementById('kaon-model3d-panel'), 'coupure incomplète');
Services.prefs.clearUserPref('kaon.model3d.enabled');
""")
    ctx['m3d'].shutdown()

# Kaon ne va pas chercher sur le réseau local ce qu'une page publique lui désigne : adresse directe, nom public qui y mène, redirection
def t67_reseau_local(k, ctx):
    hits = []
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            here = self.server is lan
            if here: hits.append(self.path)
            to, body = self.path.partition('?')[2] if self.path.startswith('/vers') else '', b'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360\nx.m3u8\n'
            if self.path == '/page': body = '<!doctype html><title>Film</title><meta property="og:image" content="http://127.0.0.1:{0}/og.png"><video width=400 height=300 src="http://127.0.0.1:{0}/box.mp4"></video>'.format(lan.server_address[1]).encode()
            self.send_response(302 if to else 200)
            if to: self.send_header('Location', to)
            self.send_header('Content-Type', 'text/html' if self.path == '/page' else 'application/vnd.apple.mpegurl'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
        def log_message(self, *a): pass
    lan, pub = (http.server.ThreadingHTTPServer(('127.0.0.1', 0), H) for _ in range(2))
    for s in (lan, pub): threading.Thread(target=s.serve_forever, daemon=True).start()
    site, box = 'http://site.exemple.test:%d' % pub.server_address[1], 'http://box.exemple.test:%d' % lan.server_address[1]
    try:
        k.kx(M3D_WAIT + """
const P = Services.prefs, dns = Cc['@mozilla.org/network/native-dns-override;1'].getService(Ci.nsINativeDNSResolverOverride);
const L = 'network.lna.address_space.', set = { [L + 'public.override']: '127.0.0.1:' + A.pub, [L + 'private.override']: '127.0.0.1:' + A.lan };
for (const [n, v] of Object.entries(set)) P.setStringPref(n, v);
for (const n of ['https_only_mode', 'https_first']) P.setBoolPref('dom.security.' + n, false); // site d'essai sans https
const ready = mediaReady, analyse = analyzeUrl; mediaReady = async () => {}; analyzeUrl = async () => ({ error: 'essai' }); // panneau vidéo : ni installation ni lancement d'outils
const trr = P.getIntPref('network.trr.mode', 0); P.setIntPref('network.trr.mode', 5); // noms d'essai résolus ici
for (const h of ['site.exemple.test', 'box.exemple.test']) dns.addIPOverride(h, '127.0.0.1');
const tab0 = win.gBrowser.selectedTab;
try {
  win.gBrowser.selectedTab = win.gBrowser.addTrustedTab(A.site + '/page'); // la vidéo locale attend une autorisation : la page reste « en chargement »
  await until(() => win.gBrowser.selectedBrowser.contentTitle === 'Film', 8000, 'page non chargée : ' + win.gBrowser.currentURI.spec);
  const b = win.gBrowser.selectedBrowser, principal = b.contentPrincipal, from = { principal, referrer: A.site + '/', base: A.site + '/' };
  const get = (u) => modelGet(u, from).then((r) => r.bytes.length, () => 'refusé');
  ok(await get(A.site + '/liste.m3u8') > 0, 'adresse publique refusée');
  ok(await get(A.site + '/vers?' + A.site + '/liste.m3u8') > 0, 'redirection publique refusée');
  ok(await get(A.box + '/direct') === 'refusé', 'nom public vers une adresse privée : accepté');
  ok(await get(A.site + '/vers?' + A.box + '/redirige') === 'refusé', 'redirection vers une adresse privée : acceptée');
  const s = { type: 'HLS', url: A.site + '/liste.m3u8', headers: { Referer: A.site + '/' } }, bad = { ...s, url: A.site + '/vers?' + A.box + '/hls' };
  await hlsHeights(s, win, principal); await hlsHeights(bad, win, principal);
  ok(String(s.heights) === '360' && !bad.heights.length, 'qualités : ' + s.heights + ' ; ' + bad.heights);
  // panneau de téléchargement : ni la vidéo ni l'image locales citées par la page
  const id = WebExtensionPolicy.getByID('kaon-core@kaon.local').extension.tabManager.getWrapper(win.gBrowser.selectedTab).id, page = win.gBrowser.selectedTab;
  win.gBrowser.selectedTab = win.gBrowser.addTrustedTab(A.base + 'media.html?tab=' + id);
  await until(() => win.gBrowser.selectedBrowser.currentURI.spec.includes('media.html') && !win.gBrowser.selectedTab.hasAttribute('busy'), 8000, 'panneau non chargé');
  await sleep(2000);
  ok(![...(media.found.get(page.linkedBrowser)?.keys() || [])].some((u) => u.includes('127.0.0.1')), 'vidéo locale proposée par une page publique');
  win.gBrowser.removeTab(win.gBrowser.selectedTab, { animate: false }); win.gBrowser.selectedTab = page;
  const api = lanFromWeb('http://127.0.0.1/x', A.site) && lanFromWeb('http://192.168.1.1/x', A.site) && !lanFromWeb('http://127.0.0.1/x', 'http://localhost/') && !lanFromWeb('https://cdn.test.fr/x', A.site);
  ok(api, 'tri des adresses locales');
} finally {
  if (win.gBrowser.selectedTab !== tab0) win.gBrowser.removeTab(win.gBrowser.selectedTab, { animate: false });
  mediaReady = ready; analyzeUrl = analyse; dns.clearOverrides(); for (const n of ['https_only_mode', 'https_first']) P.clearUserPref('dom.security.' + n); P.setIntPref('network.trr.mode', trr); for (const n of Object.keys(set)) P.clearUserPref(n);
}
""", {'base': ctx['base'], 'site': site, 'box': box, 'pub': pub.server_address[1], 'lan': lan.server_address[1]})
        asked = [h for h in hits if h not in ('/box.mp4',)] # box.mp4 : demandée par la page elle-même (Firefox décide)
        assert not asked, 'requêtes de Kaon vers le réseau local : %s' % asked
    finally:
        for s in (lan, pub): s.shutdown(); s.server_close()

def t64_calcul_lien(k, ctx):
    k.kx(M3D_WAIT + """
const eq = (s, v, u = '') => { const r = calculate(s); ok(r && r.value === v && r.unit === u, s + ' : ' + JSON.stringify(r)); };
eq('12*(3+4)', '84'); eq('2 + 2,5', '4,5'); eq('15% de 80', '12'); eq('3 x 4', '12'); eq('2^10', '1024'); eq('1 000 / 8', '125');
eq('123456*123456', '15241383936'); eq('2^40', '1099511627776'); eq('0,1+0,2', '0,3'); eq('100 - 20%', '80'); eq('50 + 10% * 2', '50,2'); eq('1234567 m en cm', '123456700', 'cm');
ok(readable('15241383936') === '15\\u202f241\\u202f383\\u202f936' && readable('-1234,5678') === '-1\\u202f234,5678' && readable('999') === '999', 'milliers : ' + readable('15241383936') + ' ' + readable('-1234,5678'));
eq('10 km en miles', '6,21371', 'miles'); eq('100 f en c', '37,78', '°C'); eq('2 go en mo', '2000', 'mo');
for (const s of ['bonjour', '2026', '12/05/2026', '06-12-34-56', '1.1.1.1', '10 km en kg', 'alert(1)', '1/0', '2+', 'windows 11']) ok(calculate(s) === null, 'pris pour un calcul : ' + s);
openPalette(win);
const d = win.document, input = d.getElementById('kaon-cmdk-in');
input.value = '6*7'; input.dispatchEvent(new win.Event('input'));
await until(() => d.querySelector('#kaon-cmdk .kcmd-row b')?.textContent === '42', 4000, 'résultat absent de la palette');
d.querySelector('#kaon-cmdk .kcmd-row').click();
const trans = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
trans.init(null); trans.addDataFlavor('text/plain');
Services.clipboard.getData(trans, Services.clipboard.kGlobalClipboard);
const v = {}; trans.getTransferData('text/plain', v);
ok(v.value.QueryInterface(Ci.nsISupportsString).data === '42', 'résultat non copié');
const clean = cleanAddress(Services.io.newURI('https://exemple.fr/a?id=3&utm_source=x&fbclid=abc'));
ok(clean === 'https://exemple.fr/a?id=3', 'lien nettoyé : ' + clean);
const key = effectiveShortcuts().find((s) => s.id === 'copylink');
const clash = [...d.querySelectorAll('key')].filter((e) => !e.closest('#kaon-keyset') && (e.getAttribute('key') || '').toUpperCase() === 'C' && normMods(e.getAttribute('modifiers')) === normMods(key.mods));
ok(!clash.length, 'Ctrl+Alt+C déjà pris par Firefox');
""")

def t65_site_eveille(k, ctx):
    url = ctx['http'] + 'glance.html'
    k.kx(M3D_WAIT + """
const P = Services.prefs, g = win.gBrowser, keep = g.selectedTab;
await load(A.url);
const t = g.selectedTab;
g.selectedTab = keep;
try {
  ok(siteOf(t) === '127.0.0.1' && !neverSleep(t), 'site : ' + siteOf(t));
  const menu = win.document.getElementById('kaon-tab-awake');
  ok(menu, 'entrée du menu absente');
  win.TabContextMenu.contextTab = t;
  menu.dispatchEvent(new win.Event('command'));
  ok(neverSleep(t) && inUse(t), 'site non retenu : ' + P.getStringPref('kaon.sleep.never'));
  menu.dispatchEvent(new win.Event('command'));
  ok(!neverSleep(t), 'second clic : site non retiré');
  P.setStringPref('kaon.sleep.never', '{illisible');
  ok(!neverSleep(t), 'liste illisible');
} finally { P.clearUserPref('kaon.sleep.never'); g.removeTab(t, { animate: false }); }
""", {'url': url})

def t66_page_en_texte(k, ctx):
    k.kx(M3D_WAIT + """
const g = win.gBrowser, keep = g.selectedTab, d = win.document, hint = () => d.getElementById('confirmation-hint-message').textContent;
const clip = () => {
  const t = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable), v = {};
  t.init(null); t.addDataFlavor('text/plain');
  Services.clipboard.getData(t, Services.clipboard.kGlobalClipboard); t.getTransferData('text/plain', v);
  return v.value.QueryInterface(Ci.nsISupportsString).data;
};
try {
  await load(A.http + 'article.html?id=3&utm_source=x');
  ok(paletteActions(win).some((a) => a[0] === 'Copier la page en texte'), 'action absente de la palette');
  await copyPageText(win);
  const s = clip();
  ok(s.startsWith('Titre de la page\\n' + A.http + 'article.html?id=3\\n\\n'), 'en-tête : ' + JSON.stringify(s.slice(0, 120)));
  ok(/Sous-titre/.test(s) && /Paragraphe 1 /.test(s) && /Paragraphe 8 /.test(s) && /Paragraphe 2[^\\n]*\\n+[^\\n]*Paragraphe 3/.test(s), 'article incomplet ou collé : ' + JSON.stringify(s.slice(0, 900)));
  ok(s.includes('  * trois œufs\\n') && s.includes('Farine\\t2 €') && s.includes('{\\n  y();\\n}') && s.includes('Une ligne\\ncoupée'), 'mise en forme perdue : ' + JSON.stringify(s.slice(-300)));
  ok(!/Texte caché|\\n\\n\\n/.test(s), 'texte caché ou lignes vides gardés');
  ok(!/Menu du site|Publicité|alert\\(/.test(s), 'menus ou publicité gardés');
  await sleep(300);
  ok(hint() === 'Texte de la page copié', 'bulle : ' + hint());
  copyCleanLink(win); await sleep(300);
  ok(hint() === 'Lien copié' && clip() === A.http + 'article.html?id=3', 'lien : ' + hint() + ' ' + clip());
  await load('about:reader?url=' + encodeURIComponent(A.http + 'article.html?id=3&fbclid=x'));
  await until(async () => { await copyPageText(win); return /Paragraphe 8 /.test(clip()); }, 10000, 'mode lecture : ' + clip().slice(0, 200));
  ok(clip().includes('\\n' + A.http + 'article.html?id=3\\n\\n'), 'mode lecture, adresse : ' + clip().slice(0, 200));
  await load(A.http + 'glance.html'); await copyPageText(win);
  ok(/ok$/.test(clip()), 'page courte : ' + clip());
  await load(A.http + 'page.pdf');
  await until(async () => { await copyPageText(win); return /Bonjour PDF/.test(clip()); }, 10000, 'PDF : ' + clip());
  const before = clip();
  await load(A.http + 'vide.html'); await copyPageText(win); await sleep(300);
  ok(clip() === before && /Pas de texte/.test(hint()), 'page vide : presse-papiers écrasé');
  g.selectedTab = keep;
  ok(!canCopyPage(g.selectedBrowser) && !paletteActions(win).some((a) => a[0] === 'Copier la page en texte'), 'proposé sur une page de Kaon');
} finally { g.selectedTab = keep; for (const t of [...g.tabs]) if (/(article|glance|vide)\\.html|page\\.pdf/.test(t.linkedBrowser.currentURI.spec)) g.removeTab(t, { animate: false }); }
""", {'http': ctx['http']})

def t56_onglets_audit(k, ctx):
    k.kx(M3D_WAIT + """
const P = Services.prefs, g = win.gBrowser, d = win.document, keep = P.prefHasUserValue('kaon.spaces') ? P.getStringPref('kaon.spaces') : null;
const first = curSpace(win), tab0 = g.selectedTab, mine = [], url = A.http + 'glance.html';
const add = (u = 'about:blank') => { const t = g.addTrustedTab(u); mine.push(t); return t; };
try {
  addSpace(win); const id = curSpace(win), home = g.selectedTab; mine.push(home);
  // doubles : ceux des autres espaces ne comptent pas
  const far = add(url); switchSpace(win, first); const here = add(url), twin = add(url);
  await until(() => [far, here, twin].every((t) => t.linkedBrowser.currentURI.spec === url), 8000, 'pages non chargées');
  let l = [...g.getDuplicateTabsToClose(here), ...g.getAllDuplicateTabsToClose()];
  ok(l.length && !l.includes(far), "doubles : l'onglet d'un autre espace serait fermé (" + l.length + ')');
  // groupe : un onglet envoyé ailleurs en sort, un groupe entier reste un groupe
  const group = g.addTabGroup([here, twin], { label: 'essai' });
  moveTabToSpace(win, twin, id);
  ok(!twin.group && here.group && twin.hidden, 'groupe à cheval sur deux espaces');
  moveTabToSpace(win, [here], id);
  ok(here.group, 'groupe entier déplacé : défait');
  g.ungroupTab(here);
  // désépinglé ailleurs : reste dans l'espace affiché
  const pin = add(); g.pinTab(pin); switchSpace(win, id); g.unpinTab(pin); applySpace(win);
  ok(tabSpace(pin, 0) === id && !pin.hidden, 'onglet désépinglé disparu');
  // écran partagé d'un autre espace : aucune place gardée dans la barre
  const a = add(), b = add(); const sv = g.addTabSplitView([a, b]);
  switchSpace(win, first);
  if (sv) ok(sv.getBoundingClientRect().width === 0, 'écran partagé caché : trou de ' + sv.getBoundingClientRect().width + ' px');
  // F8 sans barre d'outils : rien
  const tb = win.toolbar; win.toolbar = { visible: false };
  try { stepSpace(win, 1); } finally { win.toolbar = tb; }
  ok(curSpace(win) === first, 'F8 agit dans une fenêtre surgissante');
  // palette : 45 onglets ne chassent ni les actions ni la recherche web
  for (let i = 0; i < 45; i++) g.setTabTitle && (add('data:text/html,<title>Page ' + i + '</title>'));
  await until(() => mine.filter((t) => /^Page /.test(t.label)).length === 45, 15000, 'titres');
  openPalette(win); const kinds = () => new Set([...d.querySelectorAll('#kaon-cmdk [role=group]')].map((x) => x.getAttribute('aria-label')));
  await until(() => kinds().has('Actions'), 3000, "beaucoup d'onglets : actions absentes");
  const input = d.getElementById('kaon-cmdk-in'), type = (v) => { input.value = v; input.dispatchEvent(new win.Event('input')); };
  type('page'); await until(() => kinds().has('Web'), 3000, "beaucoup d'onglets : recherche web absente");
  type('8 / 1'); await until(() => d.querySelector('#kaon-cmdk [role=group]')?.getAttribute('aria-label') === 'Calcul', 3000, 'calcul pas en tête');
  // focus parti dans la barre d'adresse : la palette s'efface sans le reprendre
  win.gURLBar.focus(); await until(() => !d.getElementById('kaon-cmdk'), 2000, 'palette restée après Ctrl+L');
  ok(win.gURLBar.focused, "la palette a repris le focus à la barre d'adresse");
  // CSS personnel : un clic à côté ne jette pas le texte tapé
  await load(url); mine.push(g.selectedTab);
  openBoost(win); const back = d.getElementById('kaon-boost'), out = () => back.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true }));
  if (back) { back.querySelector('textarea').value = 'p { color: red }'; out(); ok(back.id, 'CSS tapé perdu au clic à côté'); back.querySelector('textarea').value = ''; out(); ok(!back.id, 'fenêtre CSS inchangée : non fermée'); }
  // compact : la colonne d'onglets disparaît aussi, et un nouvel onglet reçoit la frappe
  toggleCompact(win);
  try {
    ok(d.getElementById('sidebar-container').getBoundingClientRect().width === 0, 'compact : colonne visible');
    win.BrowserCommands.openTab(); mine.push(g.selectedTab);
    await until(() => d.activeElement === g.selectedBrowser, 8000, 'compact, nouvel onglet : focus dans ' + (d.activeElement?.id || d.activeElement?.localName));
  } finally { toggleCompact(win); }
  // dernier onglet d'un espace, page qui retient sa fermeture : pas d'onglet vide en trop
  addSpace(win); const only = g.selectedTab, n = g.tabs.length; mine.push(only);
  const br = only.linkedBrowser; let asked = 0;
  g._hasBeforeUnload = () => true; br.permitUnload = () => (asked++, { permitUnload: false }); // la page retient, « Rester »
  try { g.removeTab(only, { animate: false }); } finally { delete g._hasBeforeUnload; delete br.permitUnload; }
  ok(asked === 1, "la question de fermeture n'a pas été posée : " + asked);
  ok(only.isConnected && !only.closing && g.tabs.length === n && g.selectedTab === only, '« Rester » : onglet vide en trop (' + (g.tabs.length - n) + ')');
} finally {
  d.getElementById('kaon-cmdk')?.remove(); d.getElementById('kaon-boost')?.remove();
  switchSpace(win, first); g.selectedTab = tab0;
  if (keep === null) P.clearUserPref('kaon.spaces'); else P.setStringPref('kaon.spaces', keep);
  for (const t of mine) if (t.isConnected && !t.closing && t !== tab0) g.removeTab(t, { animate: false, skipPermitUnload: true });
  applySpace(win);
}
""", {'http': ctx['http']})

def t32_tor_coherence(k, ctx):
    # une fenêtre Tor donne la même identité partout : page, cadre d'un autre site, workers, service worker, fenêtres ouvertes par la page,
    # en-têtes reçus par le serveur. Faux Tor : un relais SOCKS5 local ; tout ce qui arrive au site sans passer par lui est une fuite.
    import re, urllib.parse
    seen, reports, via = [], {}, set()
    INFO = """
const info = () => { const r = new Intl.DateTimeFormat().resolvedOptions(), n = navigator, w = self.window === self; return {
  fuseau: r.timeZone, decalage: String([0, 6].map((m) => new Date(2026, m, 15).getTimezoneOffset())), locale: r.locale, texte: new Date(2026, 0, 15).toLocaleDateString(undefined, { month: 'long' }) + ' ' + (1234.5).toLocaleString(),
  langue: n.language, langues: String(n.languages), ua: n.userAgent, plateforme: n.platform, coeurs: String(n.hardwareConcurrency), gpc: String(n.globalPrivacyControl),
  ...(w ? { ecran: [screen.width, screen.height, screen.availWidth, screen.availHeight].join(), densite: String(devicePixelRatio) } : {}) }; };
const send = (nom, v = info()) => fetch('/rapport?' + encodeURIComponent(nom), { method: 'POST', body: JSON.stringify(v) });
"""
    def pages(port):
        frame = 'http://b.localhost:%d/cadre' % port
        return {
            '/page': '<!doctype html><title>Tor</title><iframe src="%s"></iframe><script>' % frame + INFO + """
(async () => {
  await send('page');
  new Worker('/worker.js'); new SharedWorker('/partage.js');
  const reg = await navigator.serviceWorker?.register('/sw.js').catch((e) => { send('service worker', { refus: String(e) }); });
  if (!reg) send('service worker', { refus: 'absent' });
  // sans attendre le navigateur : ce que la page lit dans une fenêtre qu'elle vient d'ouvrir
  const p = open('about:blank'), r = p && new p.Intl.DateTimeFormat().resolvedOptions();
  await send('fenêtre vide ouverte par la page', p ? { fuseau: r.timeZone, locale: r.locale, langue: p.navigator.language, langues: String(p.navigator.languages) } : { refus: 'bloquée' });
  p?.close();
  open('/popup?onglet'); open('/popup?fenêtre', '_blank', 'width=640,height=480');
})();</script>""",
            '/cadre': '<!doctype html><script>' + INFO + "send('cadre'); new Worker('/worker.js?cadre'); new SharedWorker('/partage.js?cadre');</script>",
            '/popup': '<!doctype html><title>popup</title><script>' + INFO + "send('popup ' + decodeURIComponent(location.search.slice(1)));</script>",
            '/worker.js': INFO + "send('worker' + (location.search && ' du cadre'));",
            '/partage.js': INFO + "send('worker partagé' + (location.search && ' du cadre'));",
            '/sw.js': INFO + "oninstall = (e) => e.waitUntil(send('service worker'));",
        }
    class Site(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.0'
        def reply(self, body=b'', kind='text/html'):
            path, _, q = self.path.partition('?')
            seen.append((self.path, self.client_address[1] in via, {h: self.headers.get(h) for h in ('Accept-Language', 'User-Agent', 'Sec-GPC', 'DNT')}))
            self.send_response(200); self.send_header('Content-Type', kind + '; charset=utf-8'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
        def do_GET(self):
            path = self.path.partition('?')[0]
            self.reply(pages(self.server.server_address[1]).get(path, '').encode(), 'text/javascript' if path.endswith('.js') else 'text/html')
        def do_POST(self):
            reports[urllib.parse.unquote(self.path.partition('?')[2])] = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            self.reply()
        def log_message(self, *a): pass
    site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start()
    ls = socket.socket(); ls.bind(('127.0.0.1', 0)); ls.listen(50)
    def pump(a, b):
        try:
            while d := a.recv(65536): b.sendall(d)
        except OSError: pass
        try: b.shutdown(socket.SHUT_WR)
        except OSError: pass
    def socks(c):
        # SOCKS5 avec identifiant (un par site) ; toute adresse demandée mène au site local
        try:
            f = c.makefile('rb'); f.read(f.read(2)[1]); c.sendall(b'\x05\x02')
            f.read(1); f.read(f.read(1)[0]); f.read(f.read(1)[0]); c.sendall(b'\x01\x00')
            t = f.read(4)[3]; f.read({1: 4, 4: 16}.get(t) or f.read(1)[0]); f.read(2)
            s = socket.socket(); s.bind(('127.0.0.1', 0)); via.add(s.getsockname()[1]); s.connect(site.server_address)
            c.sendall(b'\x05\x00\x00\x01\x7f\x00\x00\x01\x00\x00')
            threading.Thread(target=pump, args=(s, c), daemon=True).start()
            while d := f.read1(65536): s.sendall(d)
            s.shutdown(socket.SHUT_WR)
        except (OSError, IndexError): c.close()
    def accept():
        try:
            while True: threading.Thread(target=socks, args=(ls.accept()[0],), daemon=True).start()
        except OSError: pass
    threading.Thread(target=accept, daemon=True).start()
    try:
        k.kx(UNTIL + """
const P = Services.prefs, realStart = globalThis.torStart, w = Cu.waiveXrays(win.OpenBrowserWindow({ private: true }));
globalThis.torStart = async () => {};
P.setBoolPref('dom.disable_open_during_load', false); // la page ouvre ses fenêtres sans clic
try {
  await until(() => w.__kaon && w.gBrowserInit?.delayedStartupFinished, 10000, 'fenêtre privée non prête');
  await setTor(w, true);
  Object.assign(tor, { socks: A.socks, state: 'ready' });
  // onglet à part : le premier peut encore être remplacé par la page d'accueil de Kaon (kaonStartPage)
  w.gBrowser.selectedTab = w.gBrowser.addTab(A.url, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({ privateBrowsingId: 1 }) });
  await sleep(9000);
} finally {
  P.clearUserPref('dom.disable_open_during_load');
  for (const x of privateWindows()) if (x !== w) x.close();
  await setTor(w, false); w.close();
  await sleep(300);
  tor.draining = false; if (!torWindows().length) { torStop(); torGlobals(false); }
  globalThis.torStart = realStart; win.focus();
}
""", {'url': 'http://a.localhost:%d/page' % site.server_address[1], 'socks': ls.getsockname()[1]})
    finally:
        site.shutdown(); site.server_close(); ls.close()
    page = reports.get('page')
    assert page, 'la page de test ne s\'est pas chargée par le faux Tor : %s' % seen
    bad = ['requête en direct, hors de Tor : ' + p for p, tor, _ in seen if not tor]
    # valeurs attendues d'une fenêtre Tor, puis tout le reste comparé à la page
    want = {'fuseau': 'UTC', 'decalage': '0,0', 'locale': 'en-US', 'langue': 'en-US', 'gpc': 'undefined'}
    bad += ['page : %s = %s (attendu %s)' % (n, page[n], v) for n, v in want.items() if page[n] != v]
    for name in ('cadre', 'worker', 'worker partagé', 'worker du cadre', 'worker partagé du cadre', 'service worker', 'fenêtre vide ouverte par la page', 'popup onglet', 'popup fenêtre'):
        r = reports.get(name)
        if r is None: bad.append(name + ' : aucune réponse')
        # « refus » (service worker interdit) : rien à comparer ; l'écran est celui de la fenêtre, donc propre à chaque popup
        elif 'refus' not in r: bad += ['%s : %s = %s (page : %s)' % (name, n, v, page[n]) for n, v in r.items() if v != page[n] and n != 'ecran']
    # taille d'écran = taille de la page, arrondie à 100 px
    for name in ('page', 'popup onglet', 'popup fenêtre'):
        e = reports.get(name, {}).get('ecran', '')
        if any(int(x) % 100 for x in e.split(',') if x): bad.append('%s : ecran = %s, non arrondi' % (name, e))
    heads = {} # même défaut sur toutes les requêtes : une seule ligne
    for path, _, h in seen:
        path = urllib.parse.unquote(path)
        langs = ','.join(re.sub(r';.*', '', x).strip() for x in (h['Accept-Language'] or '').split(','))
        if langs != page['langues']: heads.setdefault('Accept-Language = %s (navigator.languages : %s)' % (h['Accept-Language'], page['langues']), []).append(path)
        if h['User-Agent'] != page['ua']: heads.setdefault('User-Agent = %s' % h['User-Agent'], []).append(path)
        if h['Sec-GPC'] or h['DNT']: heads.setdefault('Sec-GPC = %s, DNT = %s' % (h['Sec-GPC'], h['DNT']), []).append(path)
    bad += ['en-tête %s : %d requête(s), dont %s' % (v, len(l), l[0]) for v, l in heads.items()]
    assert not bad, '%d contradiction(s) dans une fenêtre Tor :\n  ' % len(bad) + '\n  '.join(bad)

def t22_aucune_erreur(k, ctx):
    # dernier test : rien n'a été signalé dans la console de Kaon pendant toute la suite (la sonde du test 10 mise à part)
    # « after context unloaded » : Firefox le note quand une page se ferme pendant son chargement (test 30, une fois sur huit) ; ce n'est pas une erreur de Kaon
    errs = [e for e in console_errors(k, 0, ctx['base']) if 'kaon-sonde' not in e and 'after context unloaded' not in e]
    assert not errs, 'erreurs pendant la suite :\n  ' + '\n  '.join(errs[:10])

def t31_bienvenue(k, ctx):
    from marionette_driver.keys import Keys
    url, home = ctx['base'] + 'firstrun.html', ctx['base'] + 'newtab.html'
    keep = k.chrome("return Services.prefs.getStringPref('kaon.theme', '');")
    def ouvrir():
        k.chrome("window.focus(); gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", url); wait_loaded(k, url); time.sleep(1)
        k.m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
        k.m.set_context('content')
    def js(code): return k.m.execute_script(code)
    def touche(*keys):
        for x in keys: k.m.execute_script("return document.activeElement;").send_keys(x); time.sleep(0.15)
    def jusqua(sel): # Tab jusqu'à l'élément voulu : il doit être atteignable et montrer son focus
        for _ in range(12):
            touche(Keys.TAB)
            if js("return document.activeElement.matches('%s') && document.activeElement.matches(':focus-visible');" % sel): return
        raise AssertionError('inaccessible au clavier : ' + sel)
    etape = lambda n: js("return document.body.dataset.step === '%d' && document.activeElement === document.querySelector('section[data-step=\"%d\"] h1') && document.getElementById('skip').checkVisibility();" % (n, n))
    try:
        ouvrir()
        jusqua('.next'); touche(Keys.ENTER); assert etape(2), 'étape 2 absente'
        jusqua('[name=theme]'); touche(Keys.ARROW_RIGHT); time.sleep(1)
        r = js("return [document.querySelector('[name=theme]:checked').value, getComputedStyle(document.body).getPropertyValue('--bg').trim()];")
        k.m.set_context('chrome'); assert r == ['ocean', '#0b1a26'] and k.chrome("return Services.prefs.getStringPref('kaon.theme');") == 'ocean', 'thème non appliqué : %s' % r
        k.m.set_context('content')
        jusqua('.next'); touche(Keys.ENTER); assert etape(3), 'étape 3 absente'
        jusqua('.back'); touche(Keys.ENTER); assert etape(2), 'retour impossible'
        jusqua('.next'); touche(Keys.ENTER); jusqua('.next'); touche(Keys.ENTER); assert etape(4), 'étape 4 absente'
        jusqua('[aria-controls=tip2]'); touche(Keys.ENTER); assert js("return document.getElementById('tip2').checkVisibility() && document.getElementById('tip1').hidden;"), 'geste non déplié'
        jusqua('#done'); touche(Keys.ENTER); k.m.set_context('chrome'); wait_loaded(k, home)
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")
        ouvrir(); jusqua('#skip'); touche(Keys.ENTER); k.m.set_context('chrome'); wait_loaded(k, home)
    finally:
        k.m.set_context('chrome')
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab); if (arguments[0]) Services.prefs.setStringPref('kaon.theme', arguments[0]); else Services.prefs.clearUserPref('kaon.theme');", keep)
        k.m.switch_to_window(k.m.window_handles[0], focus=False)

def t54_mouvement(k, ctx):
    k.kx("""
const P = Services.prefs, d = win.document, g = win.gBrowser, keep = P.getStringPref('kaon.spaces', '');
const wait = async (f, ms) => { for (const t = Date.now(); !f() && Date.now() - t < ms;) await sleep(10); return f(); };
try {
  // les pastilles survivent au changement d'espace ; au clavier, le focus reste dessus
  P.setStringPref('kaon.spaces', JSON.stringify([{ id: 1, name: 'Un' }, { id: 2, name: 'Deux' }])); switchSpace(win, 1); paintSpaces(win);
  const [a, b] = d.querySelectorAll('.kaon-space');
  win.ToolbarKeyboardNavigator._focusButton(b); b.doCommand(); await sleep(100);
  ok(b.isConnected && b.getAttribute('aria-pressed') === 'true' && a.getAttribute('aria-pressed') === 'false', 'pastilles redessinées');
  ok(d.activeElement === b, 'focus perdu en changeant de pastille');
  switchSpace(win, 1);
  for (const m of ['normal', 'less', 'none']) {
    P.setStringPref('kaon.ui.motion', m); await sleep(100);
    // onglet fermé : Firefox attend une fin de transition, jamais son délai de secours de 3 s
    const t = g.addTrustedTab('about:blank', { skipAnimation: true }); await sleep(200);
    g.removeTab(t, { animate: true }); ok(await wait(() => !t.isConnected, 1000), 'onglet fermé resté là, animations : ' + m);
    // voile fermé : introuvable tout de suite, retiré ensuite
    openPalette(win); const v = d.getElementById('kaon-cmdk'); closeLayer(win, v);
    ok(!d.getElementById('kaon-cmdk') && await wait(() => !v.isConnected, 500), 'voile resté, animations : ' + m);
  }
} finally {
  P.clearUserPref('kaon.ui.motion'); switchSpace(win, 1);
  if (keep) P.setStringPref('kaon.spaces', keep); else P.clearUserPref('kaon.spaces');
  paintSpaces(win);
}""")

def t55_focus_clavier(k, ctx):
    # espaces qui ont déjà leur onglet : Firefox redonne le focus à la page plus tard, la pastille doit le garder
    k.kx("""
const P = Services.prefs, d = win.document, g = win.gBrowser, tabs0 = new Set(g.tabs), keep = P.getStringPref('kaon.spaces', '');
try {
  P.setStringPref('kaon.spaces', JSON.stringify([{ id: 1, name: 'Un' }, { id: 2, name: 'Deux' }])); paintSpaces(win);
  for (const id of [1, 2, 1]) { switchSpace(win, id); await sleep(700); }
  const tip = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor); tip.beginInputTransactionForTests(win);
  const key = (key, keyCode) => { const e = new win.KeyboardEvent('', { key, code: key, keyCode }); tip.keydown(e); tip.keyup(e); };
  for (const n of [1, 0, 1, 0]) {
    const b = d.querySelectorAll('.kaon-space')[n];
    win.ToolbarKeyboardNavigator._focusButton(b); key('Enter', 13); await sleep(700);
    ok(curSpace(win) === n + 1 && d.activeElement === b, 'espace ' + (n + 1) + ' : focus parti vers ' + d.activeElement?.localName);
  }
  // un geste de l'utilisateur pendant le changement : la pastille ne lui reprend pas le focus
  const b = d.querySelectorAll('.kaon-space')[1]; win.ToolbarKeyboardNavigator._focusButton(b); key('Enter', 13);
  key('F6', 117); win.gURLBar.focus(); await sleep(700);
  ok(d.activeElement !== b, 'la pastille reprend le focus après un geste');
} finally {
  switchSpace(win, 1);
  if (keep) P.setStringPref('kaon.spaces', keep); else P.clearUserPref('kaon.spaces');
  paintSpaces(win); await sleep(500); // les pages d'accueil finissent de lire leurs réglages avant d'être fermées
  g.removeTabs(g.tabs.filter((t) => !tabs0.has(t)));
}""")
    # panneau Personnaliser : un choix garde le contrôle utilisé et son focus
    k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", ctx['base'] + 'newtab.html'); wait_loaded(k, ctx['base'] + 'newtab.html'); time.sleep(1)
    k.m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
    k.m.set_context('content')
    try:
        r = k.m.execute_async_script("""const done = arguments[0], D = document, P = D.getElementById('themePanel'), w = (t) => new Promise((r) => setTimeout(r, t)), out = [];
          (async () => {
            D.getElementById('themeBtn').click(); await w(500);
            for (const q of ['[aria-label="Taille des raccourcis"] button', '[aria-label="Densité"] button', '.tp-check input', '.tp-sw:nth-child(3)', '.tp-theme:nth-child(4)', '.tp-theme']) {
              const e = P.querySelector(q); e.focus(); e.click(); await w(350);
              if (!e.isConnected || D.activeElement !== e) out.push(q);
            }
            const m = P.querySelector('.field'); m.focus(); m.value = 'Salut'; m.dispatchEvent(new Event('input'));
            if (D.getElementById('hello').textContent !== 'Salut') out.push('message pas montré à la frappe');
            m.blur(); await w(400);
          })().then(() => done(out), (e) => done(['ERR ' + e]));""")
        assert r == [], 'panneau Personnaliser : %s' % r
        # jour et nuit : la page d'accueil déjà affichée change avec la fenêtre
        k.m.set_context('chrome')
        k.kx("const P = Services.prefs; P.setStringPref('kaon.theme.light', 'sable'); P.setStringPref('kaon.theme.dark', 'ocean'); P.setBoolPref('kaon.theme.auto', true);")
        for dark, bg in ((0, '#f6efe2'), (1, '#0b1a26'), (0, '#f6efe2')):
            k.kx("Services.prefs.setIntPref('ui.systemUsesDarkTheme', A); await sleep(600);", dark)
            k.m.set_context('content'); got = k.m.execute_script("return document.documentElement.style.getPropertyValue('--bg').trim();"); k.m.set_context('chrome')
            assert got == bg, 'accueil ouvert, mode Windows %s : %s' % (dark, got)
    finally:
        k.m.set_context('chrome')
        k.chrome("gBrowser.removeTab(gBrowser.selectedTab); for (const p of arguments[0]) Services.prefs.clearUserPref(p);", ['kaon.theme', 'kaon.accent', 'kaon.ntp.tiles', 'kaon.ntp.toplinks', 'kaon.ntp.message', 'browser.uidensity', 'kaon.theme.auto', 'kaon.theme.light', 'kaon.theme.dark', 'ui.systemUsesDarkTheme'])
        k.m.switch_to_window(k.m.window_handles[0], focus=False)

def t50_personnalisation(k, ctx):
    k.kx("""
const P = Services.prefs, root = win.document.documentElement, v = (n) => root.style.getPropertyValue(n).trim();
const names = ['kaon.theme', 'kaon.theme.auto', 'kaon.theme.light', 'kaon.theme.dark', 'kaon.themes.custom', 'kaon.theme.draft', 'kaon.accent', 'kaon.ui.motion', 'kaon.ui.tabShape', 'ui.systemUsesDarkTheme'];
const c = { id: 'cabc', name: 'Essai', bg: '#777777', accent: '#ff0000', contrast: 1 };
themeTokens(); const T = kaonThemeLib.KaonTheme;
try {
  // thème créé : appliqué à la fenêtre, fond trop gris ramené, texte lisible
  P.setStringPref('kaon.themes.custom', JSON.stringify([c])); P.setStringPref('kaon.theme', 'cabc');
  const b = T.build(c);
  ok(v('--k-bg') === b.bg && b.bg !== '#777777' && T.ratio(b.text, b.bg) >= 4.5, 'thème créé non appliqué : ' + v('--k-bg'));
  // aperçu : prend la place du thème, puis la rend
  P.setStringPref('kaon.theme.draft', JSON.stringify({ name: '', bg: '#000000', accent: '#00ff00', contrast: 0 }));
  ok(v('--k-bg') === '#000000' && v('--k-accent') === '#00ff00', 'aperçu non appliqué');
  P.clearUserPref('kaon.theme.draft'); ok(v('--k-bg') === b.bg, 'aperçu non retiré');
  // accent libre illisible sur ce fond : corrigé
  P.setStringPref('kaon.theme', 'aube'); P.setStringPref('kaon.accent', '#ffff00');
  ok(T.ratio(v('--k-accent'), '#f4f5f8') >= 3, 'accent libre illisible : ' + v('--k-accent'));
  P.clearUserPref('kaon.accent');
  // jour et nuit suivent Windows
  P.setStringPref('kaon.theme.light', 'sable'); P.setStringPref('kaon.theme.dark', 'ocean'); P.setBoolPref('kaon.theme.auto', true);
  for (const [dark, bg] of [[0, '#f6efe2'], [1, '#0b1a26'], [0, '#f6efe2']]) {
    P.setIntPref('ui.systemUsesDarkTheme', dark); await sleep(400);
    ok(v('--k-bg') === bg, 'mode Windows ' + dark + ' : fond ' + v('--k-bg'));
  }
  // onglets et animations
  P.setStringPref('kaon.ui.tabShape', 'pill'); P.setStringPref('kaon.ui.motion', 'none');
  const tab = win.gBrowser.selectedTab.querySelector('.tab-background');
  ok(root.getAttribute('kaon-tabs') === 'pill' && win.getComputedStyle(tab).borderTopLeftRadius === '999px', 'onglets en pilule');
  ok(root.getAttribute('kaon-motion') === 'none' && win.getComputedStyle(tab).transitionDuration === '0s', 'animations non coupées');
  // import : une liste piégée est refusée en entier
  const got = (x) => readSettings({ prefs: { 'kaon.themes.custom': JSON.stringify(x) } }).prefs.length;
  ok(got([c]) === 1, 'thème sain refusé');
  ok(got([c, { ...c, bg: 'url(x)' }]) === 0 && got([{ ...c, name: '<b>' }]) === 0 && got({}) === 0, 'thème piégé accepté');
  ok(readSettings({ prefs: { 'kaon.theme.draft': '{}', 'kaon.ui.motion': 'x' } }).prefs.length === 0, 'aperçu ou valeur inconnue importés');
} finally { for (const n of names) P.clearUserPref(n); }
""")

def t51_createur_theme(k, ctx):
    url = ctx['base'] + 'reglages.html#apparence'
    k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", url); wait_loaded(k, url); time.sleep(1)
    k.m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
    def page(js):
        k.m.set_context('content')
        try: return k.m.execute_async_script("const done = arguments[arguments.length - 1], D = document, wait = (ms = 400) => new Promise((r) => setTimeout(r, ms)), $ = (s) => D.querySelector(s), btn = (t) => [...D.querySelectorAll('#s-apparence .btn')].find((b) => b.textContent === t && b.checkVisibility());\n(async () => {" + js + "})().then((v) => done(v ?? null), (e) => done('ERR ' + e));")
        finally: k.m.set_context('chrome')
    bar = "return document.documentElement.style.getPropertyValue('--k-bg').trim();"
    pref = lambda n: k.chrome("return Services.prefs.getStringPref(arguments[0], '');", n)
    try:
        page("btn('Créer').click(); await wait(); const set = (s, v) => { $(s).value = v; $(s).dispatchEvent(new Event('input', { bubbles: true })); }; set('#thBg', '#101828'); set('#thAccent', '#ff8800'); $('#thName').value = 'Mon essai'; await wait(700);")
        assert k.chrome(bar) == '#101828', 'aperçu absent de la fenêtre : ' + k.chrome(bar)
        page("btn('Annuler').click(); await wait();")
        assert k.chrome(bar) == '#161d24' and not pref('kaon.theme.draft'), 'annulation : ' + k.chrome(bar)
        page("btn('Créer').click(); await wait(); $('#thBg').value = '#101828'; $('#thName').value = 'Mon essai'; $('#thBg').dispatchEvent(new Event('input')); await wait(500); btn('Enregistrer').click(); await wait(900);")
        l = json.loads(pref('kaon.themes.custom'))
        assert len(l) == 1 and l[0]['name'] == 'Mon essai' and pref('kaon.theme') == l[0]['id'] and k.chrome(bar) == '#101828', 'enregistrement : %s' % l
        r = page("btn('Modifier').click(); await wait(); btn('Copier le code').click(); await wait(); const t = $('.editor .msg').textContent; btn('Supprimer').click(); await wait(); D.getElementById('dlgOk').click(); await wait(900); return t;")
        code = 'kaon1:101828:' + l[0]['accent'][1:] + ':1:Mon essai'
        assert code in r and json.loads(pref('kaon.themes.custom')) == [] and k.chrome(bar) == '#161d24', 'code ou suppression : %s' % r
        r = page("const c = $('#thCode'); c.value = 'kaon1:zzz'; btn('Ajouter').click(); await wait(); const bad = c.closest('.item').querySelector('.msg').textContent; c.value = " + json.dumps(code) + "; btn('Ajouter').click(); await wait(900); return bad;")
        assert 'non reconnu' in r and json.loads(pref('kaon.themes.custom'))[0]['name'] == 'Mon essai', 'import de code : %s' % r
        r = page("const q = D.getElementById('q'), out = []; for (const w of ['creer theme', 'importer theme', 'jour nuit', 'couleur libre', 'animations', 'forme onglets']) { q.value = w; q.dispatchEvent(new Event('input')); out.push([w, [...D.querySelectorAll('.item')].filter((e) => e.checkVisibility()).length]); } q.value = ''; q.dispatchEvent(new Event('input')); return out;")
        assert all(n for _, n in r), 'recherche : %s' % r
        # suivre Windows : l'activer garde le thème affiché
        page("$('[data-key=themeAuto] input').click(); await wait(700);")
        assert k.chrome(bar) == '#101828' and k.chrome("return Services.prefs.getBoolPref('kaon.theme.auto');"), 'activation : ' + k.chrome(bar)
    finally:
        k.chrome("for (const n of ['kaon.theme', 'kaon.theme.auto', 'kaon.theme.light', 'kaon.theme.dark', 'kaon.themes.custom', 'kaon.theme.draft', 'kaon.accent']) Services.prefs.clearUserPref(n); gBrowser.removeTab(gBrowser.selectedTab);")
        k.m.switch_to_window(k.m.window_handles[0])

def t52_espaces_texte_accueil(k, ctx):
    k.kx("""
const P = Services.prefs, root = win.document.documentElement, v = (n) => root.style.getPropertyValue(n).trim();
const names = ['kaon.spaces', 'kaon.spaces.current', 'kaon.ui.textSize'];
const keep = P.prefHasUserValue('kaon.spaces') ? P.getStringPref('kaon.spaces') : null, first = spacesList()[0].id;
const tabs0 = new Set(win.gBrowser.tabs);
themeTokens(); const T = kaonThemeLib.KaonTheme, bgOf = (id) => T.tokens({ 'kaon.theme': id }).bg;
try {
  addSpace(win); const id = spacesList().at(-1).id; await sleep(200);
  setSpaceLook(id, 'theme', 'ocean'); setSpaceLook(id, 'icon', '🎓'); setSpaceLook(id, 'color', '#112233');
  ok(v('--k-bg') === bgOf('ocean'), "thème de l'espace non appliqué : " + v('--k-bg'));
  const pill = win.document.querySelector('#kaon-spaces .kaon-space.active');
  ok(pill.querySelector('.kaon-space-icon')?.getAttribute('value') === '🎓' && pill.style.getPropertyValue('--dot') === '#112233', 'pastille : icône ou couleur');
  switchSpace(win, first); ok(v('--k-bg') === bgOf('kaon'), 'retour : thème global attendu, ' + v('--k-bg'));
  switchSpace(win, id); ok(v('--k-bg') === bgOf('ocean'), 'second passage : thème non appliqué');
  setSpaceLook(id, 'theme', ''); setSpaceLook(id, 'accent', '#f472b6');
  ok(v('--k-bg') === bgOf('kaon') && v('--k-accent') === '#f472b6', 'accent seul');
  // liste refusée : champ inconnu, couleur, icône ou thème douteux
  const good = { id: 1, name: 'A' };
  ok(validSpaces(JSON.stringify([{ ...good, icon: '✈️', accent: '#000000' }])), 'liste saine refusée');
  for (const x of [{ color: 'red' }, { icon: '<b>' }, { icon: 'x'.repeat(9) }, { theme: 'url(a)' }, { autre: 1 }]) ok(!validSpaces(JSON.stringify([{ ...good, ...x }])), 'accepté : ' + JSON.stringify(x));
  // taille du texte : fenêtre et onglets, puis retour aux valeurs d'origine
  const tab = () => win.getComputedStyle(win.gBrowser.selectedTab.querySelector('.tab-label')).fontSize;
  const vt = P.getBoolPref('sidebar.verticalTabs', false);
  for (const side of [!vt, vt]) { // onglets en haut et sur le côté
    P.setBoolPref('sidebar.verticalTabs', side); for (let i = 0; i < 40 && !!win.gBrowser.selectedTab.closest('#sidebar-container') !== side; i++) await sleep(100);
    ok(!!win.gBrowser.selectedTab.closest('#sidebar-container') === side, 'disposition des onglets : ' + side);
    const before = tab();
    P.setStringPref('kaon.ui.textSize', 'large'); ok(tab() === '13.4px' && v('--k-fs-md') === '14.6px', `grand texte (côté : ${side}) : ` + tab() + ' ' + v('--k-fs-md'));
    P.clearUserPref('kaon.ui.textSize'); ok(tab() === before && !v('--k-fs-md'), 'retour à la taille normale : ' + tab());
  }
} finally {
  for (const n of names) P.clearUserPref(n);
  if (keep !== null) P.setStringPref('kaon.spaces', keep);
  switchSpace(win, spacesList()[0].id);
  win.gBrowser.removeTabs(win.gBrowser.tabs.filter((t) => !tabs0.has(t)));
}
""")

def t53_accueil_et_espaces_reglages(k, ctx):
    handle = lambda: k.m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
    def page(js):
        k.m.set_context('content')
        try: return k.m.execute_async_script("const done = arguments[arguments.length - 1], D = document, wait = (ms = 500) => new Promise((r) => setTimeout(r, ms)), $ = (s) => D.querySelector(s);\n(async () => {" + js + "})().then((v) => done(v ?? null), (e) => done('ERR ' + e));")
        finally: k.m.set_context('chrome')
    def tab(url):
        k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", url); wait_loaded(k, url); time.sleep(1.5); handle()
    names = ['kaon.spaces', 'kaon.ntp.tiles', 'kaon.ntp.toplinks', 'kaon.ntp.clock', 'kaon.ntp.message']
    n = 0
    try:
        tab(ctx['base'] + 'newtab.html'); n += 1
        assert page("return [D.body.dataset.tiles, $('#top a').hidden, $('#greet').classList.contains('hidden')];") == ['normal', False, True], 'page par défaut changée'
        r = page("""$('#themeBtn').click(); await wait(); const panel = $('#themePanel'), box = (t) => [...panel.querySelectorAll('.tp-check')].find((l) => l.textContent === t).querySelector('input');
          box('Horloge').click(); await wait(); box('Liens du haut').click(); await wait();
          const m = panel.querySelector('.field'); m.value = '<b>Sam</b>'; m.dispatchEvent(new Event('change')); await wait();
          [...panel.querySelectorAll('[aria-label="Taille des raccourcis"] button')][2].click(); await wait();
          return [D.body.dataset.tiles, $('#top a').hidden, $('#clock').textContent, $('#hello').textContent, $('#hello').children.length];""")
        assert r[0] == 'large' and r[1] is True and len(r[2]) == 5 and r[3] == '<b>Sam</b>' and r[4] == 0, 'panneau Personnaliser : %s' % r
        tab(ctx['base'] + 'reglages.html#barre'); n += 1
        r = page("""await wait(); const set = async (id, v) => { const c = D.getElementById(id); c.value = v; c.dispatchEvent(new Event('change')); await wait(); };
          await set('sp1-icon', '🏠'); await set('sp1-theme', 'sable'); const bad = $('.spaces').previousElementSibling.textContent;
          await set('sp1-icon', 'a b'); return [bad, $('.spaces').previousElementSibling.textContent, D.documentElement.style.getPropertyValue('--bg')];""")
        v = json.loads(k.chrome("return Services.prefs.getStringPref('kaon.spaces');"))
        assert v == [{'id': 1, 'name': 'Perso', 'icon': '🏠', 'theme': 'sable'}], 'espace enregistré : %s' % v
        assert 'Échec' in r[1] and r[2] == '#f6efe2', 'refus affiché et page aux couleurs de son espace : %s' % r
        r = page("const q = D.getElementById('q'), out = []; for (const w of ['espaces theme', 'taille du texte', 'horloge', 'taille des raccourcis']) { q.value = w; q.dispatchEvent(new Event('input')); out.push([w, [...D.querySelectorAll('.item')].filter((e) => e.checkVisibility()).length]); } return out;")
        assert all(x for _, x in r), 'recherche : %s' % r
    finally:
        k.chrome("for (const p of arguments[0]) Services.prefs.clearUserPref(p); for (let i = 0; i < arguments[1]; i++) gBrowser.removeTab(gBrowser.selectedTab);", names, n)
        k.m.switch_to_window(k.m.window_handles[0])

TESTS = [
    ('01 démarrage sans erreur Kaon', t01_demarrage),
    ('40 barre latérale : choix gardé au démarrage', t40_barre_laterale), # avant le 15, qui change ce réglage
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
    ('14 mode compact et flèches', t14_compact_fleches),
    ('15 onglets verticaux', t15_onglets_verticaux),
    ('16 notes d\'onglet', t16_notes_onglet),
    ('17 export et import des réglages', t17_export_import),
    ('18 sombre forcé', t18_sombre_force),
    ('19 fenêtre privée (sans Tor)', t19_fenetre_privee),
    ('20 restauration de session', t20_restauration_session),
    ('21 réglages : liste blanche', t21_reglages_liste_blanche),
    ('23 page Réglages', t23_page_reglages),
    ('30 Tor : fenêtre naissante', t30_tor_fenetre_naissante),
    ('41 veille : texte tapé jamais perdu', t41_veille_saisie),
    ('42 capture jamais jetée', t42_capture_gardee),
    ('43 capture sans doublon, fichiers temporaires à part', t43_capture_sans_doublon),
    ('31 écran de bienvenue', t31_bienvenue),
    ('50 personnalisation : thèmes créés, jour et nuit, onglets', t50_personnalisation),
    ('51 créateur de thème dans les Réglages', t51_createur_theme),
    ('52 espaces, taille du texte', t52_espaces_texte_accueil),
    ('53 page d\'accueil et espaces dans les Réglages', t53_accueil_et_espaces_reglages),
    ('54 mouvement : pastilles gardées, onglets et voiles fermés à temps', t54_mouvement),
    ('55 clavier : focus gardé sur les espaces et dans Personnaliser', t55_focus_clavier),
    ('32 Tor : même identité partout', t32_tor_coherence),
    ('56 onglets : doubles, groupes, palette chargée, compact', t56_onglets_audit),
    ('60 modèles 3D : coupé d\'origine, ne coûte rien', t60_modeles_coupes),
    ('61 modèles 3D : repérage et panneau', t61_modeles_reperage),
    ('62 modèles 3D : téléchargements', t62_modeles_telechargement),
    ('63 modèles 3D : sécurité et coupure', t63_modeles_securite),
    ('64 calcul et lien sans pistage', t64_calcul_lien),
    ('65 site toujours éveillé', t65_site_eveille),
    ('67 réseau local protégé', t67_reseau_local),
    ('66 page copiée en texte', t66_page_en_texte),
    ('22 aucune erreur Kaon pendant la suite', t22_aucune_erreur),
]

def wait_loaded(k, url, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        if k.chrome("const b = gBrowser.selectedBrowser; return b.currentURI.spec === arguments[0] && !b.webProgress.isLoadingDocument;", url): return
        time.sleep(0.2)
    raise AssertionError('page non chargée : ' + url)

# %TEMP% à part : au démarrage, Kaon y efface des fichiers ; ceux du Kaon de l'utilisateur, ouvert à côté, n'y sont pour rien
def own_temp(folder):
    t = os.path.join(folder, 'temp'); os.makedirs(os.path.join(t, 'kaon-dl-1-2')); os.makedirs(os.path.join(t, 'kaon-dl-1-1')); os.utime(os.path.join(t, 'kaon-dl-1-1'), (1e9, 1e9)) # récent et ancien : voir test 43
    return dict(os.environ, TEMP=t, TMP=t)

def main():
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    only = sys.argv[1:]
    prof = tempfile.mkdtemp(prefix='kaon-tests-')
    www = tempfile.mkdtemp(prefix='kaon-tests-www-')
    tmp = tempfile.mkdtemp(prefix='kaon-tests-tmp-')
    open(os.path.join(www, 'glance.html'), 'w', encoding='utf-8').write('<!doctype html><title>Glance Kaon</title><p>ok</p>')
    open(os.path.join(www, 'capture.html'), 'w', encoding='utf-8').write('<!doctype html><title>0/0</title><video id=v></video><script>let ok = 0, n = 0, sb; const ms = new MediaSource(); v.src = URL.createObjectURL(ms);'
        'ms.onsourceopen = () => { sb = ms.addSourceBuffer(\'video/webm; codecs="vp8"\'); };'
        'onhashchange = () => { for (let i = 0; i < 5; i++) { n++; try { sb.appendBuffer(new Uint8Array(1000)); ok++; } catch {} } document.title = ok + "/" + n; };</script>')
    open(os.path.join(www, 'vide.html'), 'w', encoding='utf-8').write('<!doctype html><title>Vide</title>')
    open(os.path.join(www, 'article.html'), 'w', encoding='utf-8').write('<!doctype html><html lang=fr><meta charset=utf-8><title>Titre de la page</title><nav><ul><li><a href=/a>Menu du site</a></ul></nav><article><h1>Grand titre</h1><h2>Sous-titre</h2>'
        + ''.join('<p>Paragraphe %d : une phrase assez longue pour ressembler à un vrai article, avec des virgules, des idées, et un <a href=/lien%d>lien</a> au milieu du texte pour vérifier.</p>' % (i, i) for i in range(1, 9))
        + '<ul><li>trois œufs</ul><table><tr><td>Farine<td>2 €</table><pre>si (x) {\n  y();\n}</pre><p>Une ligne<br>coupée</p><p style=display:none>Texte caché</p></article><aside class=advertisement>Publicité</aside><footer class=footer>Menu du site</footer><script>/* alert(1) */</script></html>')
    open(os.path.join(www, 'page.pdf'), 'wb').write(b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
        b'3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 24 Tf 40 100 Td (Bonjour PDF) Tj ET   \nendstream endobj\n'
        b'5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
    champs = '<input id=s type=search><input id=v value=Paris><textarea id=t></textarea><div id=d contenteditable></div>'
    open(os.path.join(www, 'champs.html'), 'w', encoding='utf-8').write('<!doctype html><title>Champs</title>' + champs)
    open(os.path.join(www, 'saisie.html'), 'w', encoding='utf-8').write('<!doctype html><title>Saisie</title>' + champs + '<iframe src=champs.html></iframe>')
    port = free_port()
    with open(os.path.join(prof, 'user.js'), 'w', encoding='utf-8') as f:
        for n, v in [('marionette.port', port), ('media.volume_scale', '"0.0"'), ('media.autoplay.default', 5),
                     ('kaon.update.lastAuto', 2000000000), ('kaon.firstrun.done', 'true'), ('kaon.tor.updateChecked', 2000000000), ('browser.shell.checkDefaultBrowser', 'false'),
                     ('sidebar.verticalTabs', 'true'), ('sidebar.visibility', '"always-show"')]: # test 40, qui les retire
            f.write('user_pref("%s", %s);\n' % (n, v))
    srv = start_server(www)
    proc = subprocess.Popen([KAON, '-no-remote', '-marionette', '-remote-allow-system-access', '-profile', prof], env=own_temp(prof))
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
        ctx = {'base': k.chrome("return WebExtensionPolicy.getByID(arguments[0]).getURL('');", ADDON), 'http': 'http://127.0.0.1:%d/' % srv.server_address[1], 'tmp': tmp}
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
        shutil.rmtree(prof, ignore_errors=True); shutil.rmtree(www, ignore_errors=True); shutil.rmtree(tmp, ignore_errors=True)
    bad = [r for r in results if not r[1]]
    print('\n=== Résumé : %d OK, %d ÉCHEC, %.0f s ===' % (len(results) - len(bad), len(bad), time.time() - t0))
    for n, okk, info in results: print('  %-6s %s%s' % ('OK' if okk else 'ÉCHEC', n, ('  (' + info + ')') if okk and info else ''))
    sys.exit(1 if bad or not results else 0)

if __name__ == '__main__':
    main()
