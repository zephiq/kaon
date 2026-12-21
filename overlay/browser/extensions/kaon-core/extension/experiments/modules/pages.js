/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, réinitialisation, bibliothèque et téléchargements en onglet, page de démarrage.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// Pages d'accueil de Firefox (about:home, about:privatebrowsing) remplacées par la page Kaon dès qu'elles s'affichent
// Réinitialisation complète : Kaon se ferme, un petit script Windows attend sa fermeture, déplace TOUT le contenu du profil
// dans un dossier « <profil>.ancien-<date> » à côté (rien n'est détruit), puis relance Kaon sur le profil vide.
async function resetAll() {
  const prof = PathUtils.profileDir;
  // garde-fous : un vrai profil Kaon (prefs.js présent), jamais un dossier racine ou un dossier personnel entier
  if (!(await IOUtils.exists(PathUtils.join(prof, 'prefs.js'))) || prof.split(/[\\/]/).filter(Boolean).length < 3)
    throw new Error('Profil introuvable.');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const backup = `${prof}.ancien-${stamp}`;
  const exe = Services.dirsvc.get('XREExeF', Ci.nsIFile).path;
  const script = PathUtils.join(PathUtils.tempDir, `kaon-reset-${stamp}.ps1`);
  // chemins passés en arguments (jamais insérés dans le texte du script) : aucun problème d'apostrophes ou d'espaces
  await IOUtils.writeUTF8(script, [
    'param([int]$KaonPid, [string]$Prof, [string]$Backup, [string]$Exe)',
    'try { Wait-Process -Id $KaonPid -Timeout 60 -ErrorAction SilentlyContinue } catch {}',
    'if (Get-Process -Id $KaonPid -ErrorAction SilentlyContinue) { exit 1 }', // Kaon toujours ouvert : on ne touche à rien
    'Start-Sleep -Seconds 3',
    'New-Item -ItemType Directory -Force -Path $Backup | Out-Null',
    'foreach ($f in Get-ChildItem -LiteralPath $Prof -Force) { for ($i = 0; $i -lt 10; $i++) { try { Move-Item -LiteralPath $f.FullName -Destination $Backup -Force -ErrorAction Stop; break } catch { Start-Sleep -Seconds 1 } } }',
    'Start-Process -FilePath $Exe -ArgumentList @("-new-instance", "-profile", "`"$Prof`"")',
    'Remove-Item -LiteralPath $PSCommandPath -Force',
  ].join('\r\n'));
  const ps = new FileUtils.File(PathUtils.join(Services.dirsvc.get('WinD', Ci.nsIFile).path, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  const proc = Cc['@mozilla.org/process/util;1'].createInstance(Ci.nsIProcess); // processus indépendant : il survit à la fermeture de Kaon
  proc.init(ps);
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, String(Services.appinfo.processID), prof, backup, exe];
  proc.runw(false, args, args.length);
  Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
}
// Bibliothèque (historique, téléchargements, étiquettes, marque-pages) dans un onglet plutôt qu'une fenêtre à part :
// « Afficher tous les téléchargements », Ctrl+J, « Gérer les marque-pages », Ctrl+Maj+H… Les vidéos de Kaon y figurent aussi.
const LIBRARY = 'chrome://browser/content/places/places.xhtml';
let kaonCss = '';
function libraryInTab(win, item) {
  // fenêtre privée : la page des téléchargements privés (la Bibliothèque montre l'historique normal)
  if (PrivateBrowsingUtils.isWindowPrivate(win) && item === 'Downloads') return win.switchToTabHavingURI('about:downloads', true, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  // __kaonLibrary : onglet ouvert mais pas encore chargé (about:blank) ; parti ailleurs, il n'est plus la Bibliothèque
  let tab = win.gBrowser.tabs.find((t) => [LIBRARY, ...(t.__kaonLibrary ? ['about:blank'] : [])].includes(t.linkedBrowser.currentURI.spec));
  if (!tab) (tab = win.gBrowser.addTab(LIBRARY, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() })).__kaonLibrary = true;
  win.gBrowser.selectedTab = tab;
  // la page se charge dans le processus de Kaon : thème Kaon et rubrique demandée dès qu'elle est prête
  let tries = 0;
  const ready = () => {
    const w = tab.linkedBrowser.contentWindow;
    if (!w?.PlacesOrganizer?._places) {
      if (tries++ < 50) win.setTimeout(ready, 100);
      return;
    }
    if (!w.__kaonTheme && kaonCss) {
      w.__kaonTheme = true;
      w.windowUtils.loadSheetUsingURIString(kaonCss, w.windowUtils.AUTHOR_SHEET);
      try {
        applyAccent(Cu.waiveXrays(w));
      } catch (e) {
        console.warn('[kaon] accent de la fenêtre', e);
      }
    }
    if (item) try {
      w.PlacesOrganizer.selectLeftPaneContainerByHierarchy(item);
    } catch (e) {
      Cu.reportError(e);
    }
  };
  ready();
}
function downloadsInTab(win) {
  if (!win.BrowserCommands || !win.PlacesCommandHook) return;
  win.BrowserCommands.downloadsUI = () => libraryInTab(win, 'Downloads');
  win.PlacesCommandHook.showPlacesOrganizer = (item) => libraryInTab(win, item ?? 'AllBookmarks');
  if (Array.isArray(win.gInitialPages) && !win.gInitialPages.includes(LIBRARY)) win.gInitialPages.push(LIBRARY); // barre d'adresse vide sur cet onglet
}
function kaonStartPage(win) {
  if (!win.gBrowser) return;
  // adresse de la page Kaon elle-même : au démarrage, Firefox ne sait pas encore que Kaon remplace sa page Nouvel onglet
  const kaonPage = WebExtensionPolicy.getByID('kaon-core@kaon.local')?.getURL('newtab.html') || win.AboutNewTab.newTabURL;
  if (!/^moz-extension:/.test(kaonPage)) return; // page Kaon introuvable : on ne remplace rien (sinon boucle sans fin)
  const swap = (browser) => {
    try {
      browser.loadURI(Services.io.newURI(kaonPage), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(), loadFlags: Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY });
    } catch (e) {
      Cu.reportError(e);
    }
  };
  const FIREFOX_PAGES = /^about:(privatebrowsing|home|welcome|newtab)(#|\?|$)/; // about:newtab : page Firefox affichée avant que Kaon soit prêt
  const scan = () => {
    for (const b of win.gBrowser.browsers) if (FIREFOX_PAGES.test(b.currentURI.spec)) swap(b);
  };
  scan();
  for (const ms of [500, 1500, 4000]) win.setTimeout(scan, ms); // la première page peut se charger juste après le démarrage de Kaon
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, request, location) {
      if (progress.isTopLevel && FIREFOX_PAGES.test(location.spec)) win.setTimeout(() => swap(browser), 0);
    },
  });
}
