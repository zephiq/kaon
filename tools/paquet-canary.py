"""Fabrique Kaon Canary à partir d'une version portable de Kaon déjà contrôlée par release.ps1 (même moteur).
Usage, avec le Python de mach (il fournit mozpack) : python tools/paquet-canary.py Kaon-1.3.4-portable.zip <dossier de sortie>
Portable seulement : aucun installateur, donc rien de commun avec le Kaon installé (dossier, profil, mises à jour)."""
import os, re, shutil, subprocess, sys, zipfile
ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, 'C:/kaon-build/src/firefox-153.9.0/python/mozbuild')
from mozpack.mozjar import JarReader, JarWriter
source, sortie = map(os.path.abspath, sys.argv[1:3])
version = re.search(r'"kaon\.version", "([\d.]+)"', open(os.path.join(ICI, 'prefs', 'canary.js'), encoding='utf-8').read()).group(1)
nom = f'Kaon-Canary-{version}-portable'; racine = os.path.join(sortie, nom); app = os.path.join(racine, 'App')
shutil.rmtree(racine, ignore_errors=True); os.makedirs(racine)
with zipfile.ZipFile(source) as z:
    for i in z.infolist():
        i.filename = i.filename.replace('\\', '/')
        if i.filename.startswith('App/'): z.extract(i, racine)
os.remove(os.path.join(app, 'browser', 'defaults', 'preferences', 'kaon-portable.js'))  # la Canary ne cherche aucune mise à jour
# next.ps1 travaille sur des fichiers séparés : archives ouvertes, puis refaites dans le même ordre
archives = []
for d in (app, os.path.join(app, 'browser')):
    ja = os.path.join(d, 'omni.ja'); avant = set(os.listdir(d)); r = JarReader(ja); noms = [f.filename for f in r]; r = JarReader(ja)
    for f in r:
        p = os.path.join(d, f.filename); assert not os.path.exists(p), p
        os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(f.read())
    archives.append((d, ja, avant, noms))
def lance(*a): subprocess.run(a, check=True)
lance('powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(ICI, 'tools', 'next.ps1'), '-app', app)
lance(sys.executable, os.path.join(ICI, 'tools', 'icone.py'), os.path.join(app, 'kaon.exe'), os.path.join(ICI, 'branding', 'canary', 'icon.ico'))
for d, ja, avant, noms in reversed(archives):  # browser d'abord : ses fichiers sont aussi sous App
    dedans = set(noms); hauts = sorted({n.split('/')[0] for n in noms}); os.remove(ja)
    ajouts = []
    for h in hauts:
        for b, _, fs in os.walk(os.path.join(d, h)): ajouts += [os.path.relpath(os.path.join(b, f), d).replace('\\', '/') for f in fs]
    partage = {h for h in hauts if h in avant}  # dossier qui existait déjà à côté de l'archive : seuls les fichiers de l'archive y retournent
    liste = [n for n in noms if os.path.exists(os.path.join(d, n))] + sorted(a for a in ajouts if a not in dedans and a.split('/')[0] not in partage)
    with JarWriter(ja) as w:
        for n in liste: w.add(n, open(os.path.join(d, n), 'rb').read())
    for n in liste: os.remove(os.path.join(d, n))
    for h in hauts:
        for b, _, _ in os.walk(os.path.join(d, h), topdown=False):
            if not os.listdir(b): os.rmdir(b)
csc = os.path.join(os.environ['WINDIR'], 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
lance(csc, '/nologo', '/codepage:65001', '/target:winexe', '/optimize', '/win32icon:' + os.path.join(ICI, 'branding', 'canary', 'icon.ico'),
      '/out:' + os.path.join(racine, 'Kaon Canary.exe'), '/r:System.Windows.Forms.dll', os.path.join(ICI, 'tools', 'portable-launcher.cs'))
# même garde-fou que release.ps1 : le nom d'utilisateur Windows n'apparaît nulle part
qui = os.environ['USERNAME'].lower(); motifs = (qui.encode(), qui.encode('utf-16-le'))
def fichiers():
    for b, _, fs in os.walk(racine):
        for f in fs:
            p = os.path.join(b, f); yield p, open(p, 'rb').read()
            if f == 'omni.ja':
                for e in JarReader(p): yield p + ' > ' + e.filename, e.read()
            elif f.endswith('.xpi'):
                with zipfile.ZipFile(p) as z:
                    for n in z.namelist(): yield p + ' > ' + n, z.read(n)
trouve = [p for p, d in fichiers() if any(m in d.lower() for m in motifs)]
assert not trouve, "nom d'utilisateur trouvé : " + '\n'.join(trouve)
print(shutil.make_archive(racine, 'zip', racine), os.path.getsize(racine + '.zip') // 2**20, 'Mo')
