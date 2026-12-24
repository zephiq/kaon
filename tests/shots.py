# Captures sans fenêtre de toutes les surfaces de Kaon, sur un profil jetable.
# Usage : python tests/shots.py <dossier> [motif…]   (variables : KAON_THEME, KAON_W, KAON_H)
import sys, os, time, base64, shutil, subprocess, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ['MOZ_HEADLESS'] = '1'
os.environ.setdefault('KAON_EXE', r'C:\kaon-build\next\app\kaon.exe')
W, H = int(os.environ.get('KAON_W', 1440)), int(os.environ.get('KAON_H', 900))
os.environ['MOZ_HEADLESS_WIDTH'], os.environ['MOZ_HEADLESS_HEIGHT'] = str(W), str(H)
import run as R

def main():
    out, only = sys.argv[1], sys.argv[2:]
    os.makedirs(out, exist_ok=True)
    want = lambda n: not only or any(o in n for o in only)
    prof, port = tempfile.mkdtemp(prefix='kaon-shots-'), R.free_port()
    theme = os.environ.get('KAON_THEME')
    with open(os.path.join(prof, 'user.js'), 'w', encoding='utf-8') as f:
        f.write('user_pref("marionette.port", %d);\nuser_pref("kaon.update.lastAuto", 2000000000);\nuser_pref("kaon.firstrun.done", true);\nuser_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);\n' % port)
        if theme: f.write('user_pref("kaon.theme", "%s");\n' % theme)
    p = subprocess.Popen([R.KAON, '-no-remote', '-marionette', '-remote-allow-system-access', '-profile', prof], env=R.own_temp(prof))
    try:
        for _ in range(60):
            try: m = R.Marionette(host='127.0.0.1', port=port, startup_timeout=2); m.start_session(); break
            except Exception: time.sleep(1)
        m.timeout.script = 60; k = R.Kaon(m)
        for _ in range(60):
            if k.chrome(R.FIND_G + 'return !!window.__kaonTestG && !!window.__kaon;'): break
            time.sleep(.5)
        time.sleep(2)
        k.chrome("document.documentElement.removeAttribute('remotecontrol');")
        k.chrome('window.resizeTo(arguments[0], arguments[1]);', W, H); time.sleep(1)
        base = k.chrome("return WebExtensionPolicy.getByID(arguments[0]).getURL('');", R.ADDON)
        def save(name, full=False, ctx='content'):
            m.set_context(ctx); open(os.path.join(out, name + '.png'), 'wb').write(base64.b64decode(m.screenshot(full=full)))
            m.set_context('chrome'); print(name, flush=True)
        def tab(url):
            k.chrome("gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);", url); time.sleep(2.5)
        def close(): k.chrome("gBrowser.removeTab(gBrowser.selectedTab);")
        PAGES = [*[('reglages-' + h, base + 'reglages.html#' + h, True) for h in ('general', 'apparence', 'barre', 'confidentialite', 'tor', 'raccourcis', 'systeme', 'a-propos')], ('panneau', base + 'qs.html', True), ('accueil', 'about:newtab', False), ('telechargeur', base + 'media.html', True),
                 ('lecteur', base + 'player.html', False), ('telechargements', base + 'downloads.html', True), ('premiers-pas', base + 'firstrun.html', True),
                 ('preferences', 'about:preferences', False), ('extensions', 'about:addons', False)]
        for n, u, full in PAGES:
            if not want(n): continue
            tab(u)
            # poignée de l'onglet affiché, sans changer d'onglet
            m.switch_to_window(k.chrome("return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);"), focus=False)
            save(n, full); save('fenetre-' + n, ctx='chrome'); close()
        STATES = [('palette', 'openPalette(win)', "win.document.activeElement.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"),
                  ('onglets-verticaux', "Services.prefs.setBoolPref('sidebar.verticalTabs', true)", "Services.prefs.clearUserPref('sidebar.verticalTabs')")]
        for n, js, undo in STATES:
            if not want(n): continue
            try: k.kx(js); time.sleep(2); save(n, ctx='chrome')
            except Exception as e: print(n, 'échec', str(e)[:200])
            try: k.kx(undo)
            except Exception: pass
        errs = R.console_errors(k); print('erreurs console :', errs)
    finally:
        subprocess.run(['taskkill', '/F', '/T', '/PID', str(p.pid)], capture_output=True); time.sleep(1); shutil.rmtree(prof, ignore_errors=True)
main()
