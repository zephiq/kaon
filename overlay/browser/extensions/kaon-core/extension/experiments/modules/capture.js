/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, capture d'un flux lu par la page (acteur KaonCapture).
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Capture en direct (comme l'ancien Kaon) ----------
// Pour les lecteurs non détectés : pendant la capture, les morceaux que la page donne à son lecteur (MediaSource) sont
// écrits piste par piste dans des fichiers temporaires, puis réunis par ffmpeg dans Téléchargements.
// onglets en capture, lus sur place par chaque page (sharedData) : aucun message échangé tant qu'aucune capture ne tourne
function publishCapture() {
  Services.ppmm.sharedData.set('kaon:capture', [...capture.ids]);
  Services.ppmm.sharedData.flush();
}
function registerCapture(rootURI) {
  try {
    ChromeUtils.registerWindowActor('KaonCapture', {
      parent: { esModuleURI: rootURI + 'capture-parent.mjs' },
      child: { esModuleURI: rootURI + 'capture-child.mjs', events: { DOMWindowCreated: {}, beforeinput: { capture: true }, input: { capture: true } } }, // saisie : voir hasDraft (tabs.js)
      allFrames: true, // la vidéo est souvent dans un cadre intégré
    });
  } catch {} // déjà enregistré
  ChromeUtils.importESModule(rootURI + 'capture-parent.mjs').KaonCapture.handler = (browser, name, data, frame) => {
    const st = capture.byBrowser.get(browser);
    if (name === 'active') return !!st?.on;
    if (name !== 'chunk' || !st?.on || !data?.bytes?.byteLength) return;
    // valeur venue de la page : jamais dans un nom de fichier
    if (!Number.isInteger(data.id) || data.id < 1 || data.id > 64 || st.tracks.size >= 64) return;
    const tk = `${frame}:${data.win}:${data.id}`; // chaque page de chaque cadre numérote ses pistes à partir de 1
    let t = st.tracks.get(tk);
    if (!t) {
      st.lastWin.set(frame, data.win);
      st.tracks.set(tk, (t = { frame, win: data.win, file: PathUtils.join(tmpDir(), `kaon-capture-${st.stamp}-${st.tracks.size + 1}.bin`), mime: data.mime, size: 0, queue: makeTmp() }));
    }
    if (data.mime && !t.mime) t.mime = data.mime;
    t.queue = t.queue.then(async () => {
      if (st.why) return; // après un échec, plus rien n'est ajouté : pas de trou au milieu de la vidéo
      if (st.bytes > 8 * 1024 ** 3) return captureHalt(st, 'la limite de 8 Go est atteinte'); // le disque ne se remplit jamais sans fin
      await IOUtils.write(t.file, data.bytes, { mode: 'appendOrCreate' });
      t.size += data.bytes.byteLength; // compté une fois écrit
      st.bytes += data.bytes.byteLength;
    }).catch((e) => captureHalt(st, `écriture impossible, le disque est peut-être plein (${e.name || e})`));
  };
}
// Arrêt imposé (disque plein, limite) : ce qui est déjà écrit est assemblé, et une barre dit pourquoi
function captureHalt(st, why) {
  if (st.why) return;
  st.why = why;
  captureStop(st.browser).catch((e) => Cu.reportError(e)); // sans attendre : captureStop attend cette file d'écriture
  const w = st.browser.ownerDocument?.defaultView, box = w && !w.closed && Cu.waiveXrays(w).gNotificationBox;
  if (box) box.appendNotification('kaon-capture', { label: `Capture arrêtée : ${why}. Ce qui a été capturé avant est enregistré.`, priority: box.PRIORITY_WARNING_HIGH }, []);
}
function captureFrames(browser, name) {
  for (const bc of browser.browsingContext?.getAllBrowsingContextsInSubtree() || []) {
    try {
      bc.currentWindowGlobal?.getActor('KaonCapture').sendAsyncMessage(name);
    } catch {
      // onglet fermé ou page sans acteur KaonCapture
    }
  }
}
function captureStart(win, browser, title) {
  if (capture.byBrowser.get(browser)?.on) return;
  capture.byBrowser.set(
    browser,
    {
      on: true,
      browser,
      id: browser.browserId, // illisible une fois l'onglet détruit
      tracks: new Map(),
      lastWin: new Map(),
      bytes: 0,
      title,
      stamp: Date.now(),
      priv: PrivateBrowsingUtils.isWindowPrivate(win),
      tor: !!win.__kaonTor
    }
  );
  capture.ids.add(browser.browserId);
  publishCapture();
  captureFrames(browser, 'start');
}
async function captureStop(browser) {
  const st = capture.byBrowser.get(browser);
  if (!st?.on) return null;
  st.on = false;
  captureFrames(browser, 'stop');
  capture.byBrowser.delete(browser);
  capture.ids.delete(st.id);
  publishCapture();
  const job = {
    id: media.nextId++,
    kind: 'Capture',
    title: st.title || 'Capture',
    state: 'running',
    pct: 0,
    speed: 'assemblage…',
    eta: '',
    file: '',
    error: '',
    priv: st.priv,
    tor: st.tor,
    tracks: [...st.tracks.values()]
  };
  media.jobs.unshift(job);
  trimJobs();
  await Promise.all(job.tracks.map((t) => t.queue));
  if (job.state !== 'cancelled') {
    // page rechargée : seule la dernière compte
    const good = job.tracks.filter((t) => t.size > 0 && t.win === st.lastWin.get(t.frame));
    removeParts({ tracks: job.tracks.filter((t) => !good.includes(t)) });
    job.tracks = good;
    await captureJoin(job);
  }
  return job.id;
}
// Réunit les pistes capturées en une vidéo ; en échec elles sont gardées, et « Réessayer » repasse par ici
async function captureJoin(job) {
  const tracks = job.tracks;
  Object.assign(job, { state: 'running', speed: 'assemblage…', error: '' });
  let out = '', base = '';
  try {
    if (!tracks.length) throw new Error('Rien n\'a été capturé : lancez la lecture de la vidéo pendant la capture.');
    await mediaReady(job.tor);
    if (job.state === 'cancelled') return;
    const dir = await Downloads.getPreferredDownloadsDirectory();
    const ext = tracks.every((t) => /webm/i.test(t.mime)) ? '.webm' : tracks.every((t) => /mp4/i.test(t.mime) || !t.mime) ? '.mp4' : '.mkv';
    base = await uniqueBase(dir, safeName(job.title), [ext]);
    out = PathUtils.join(dir, base + ext);
    const args = [
      '-hide_banner',
      '-nostats',
      ...tracks.flatMap((t) => ['-protocol_whitelist', 'file', '-f', /webm/i.test(t.mime) ? 'webm' : 'mp4', '-i', t.file]),
      ...tracks.flatMap((_, i) => ['-map', String(i)]),
      '-c',
      'copy',
      '-y',
      out
    ];
    const proc = job.proc = await Subprocess.call({
      command: PathUtils.join(FFMPEG_DIR(), 'ffmpeg.exe'),
      arguments: args,
      workdir: mediaDir(),
      stderr: 'stdout'
    });
    if (job.state === 'cancelled') return await killTree(proc); // annulé pendant le lancement
    lowPriority(proc);
    let log = '';
    for (let c; (c = await proc.stdout.readString().catch(() => ''));) log += c;
    const { exitCode } = await proc.wait();
    if (job.state === 'cancelled') return;
    if (exitCode !== 0) throw new Error(log.trim().split(/\r?\n/).pop().slice(0, 200) || 'Assemblage impossible.');
    Object.assign(job, { state: 'done', pct: 100, speed: '', file: out });
    addToDownloadsList(job);
  } catch (e) {
    if (out) await IOUtils.remove(out, { ignoreAbsent: true }).catch(() => {}); // pas de fichier à moitié assemblé dans Téléchargements
    if (job.state !== 'cancelled') Object.assign(job, { state: 'error', speed: '', error: String(e.message || e).slice(0, 300) });
  } finally {
    job.proc = null;
    if (out && job.state === 'cancelled') await IOUtils.remove(out, { ignoreAbsent: true }).catch(() => {});
    if (base) reservedBases.delete(base.toLowerCase());
    // navigation privée déjà refermée : rien ne reste sur le disque, même en échec
    if (job.state !== 'error' || (job.priv && !privateWindows().length)) removeParts(job);
  }
}
