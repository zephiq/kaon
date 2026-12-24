/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc */
'use strict';
// Kaon, téléchargeur de modèles 3D (coupé d'origine : kaon.model3d.enabled). Coupé : aucun acteur, écouteur ni bouton.
// Ne prend que les fichiers servis tels quels par le site : jamais de déchiffrement, de reconstitution ni de contournement.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
const MODEL_EXT = /\.(glb|gltf|obj|stl|ply|fbx|dae|3mf|usdz|step|stp)$/i;
const MODEL_LOCKED = /\.(binz|mview)$/i; // formats protégés connus : signalés, jamais lus
const MODEL_MIME = { 'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf', 'model/obj': 'obj', 'model/stl': 'stl', 'model/x.stl-binary': 'stl', 'model/x.stl-ascii': 'stl',
  'application/sla': 'stl', 'application/vnd.ms-pki.stl': 'stl', 'model/vnd.collada+xml': 'dae', 'model/3mf': '3mf', 'model/vnd.usdz+zip': 'usdz', 'model/step': 'step', 'application/step': 'step' };
// shortcut: tout passe en mémoire ; au-delà de cette taille, il faudrait écrire au fil de l'eau
const MODEL_MAX = 500 * 1024 * 1024;
const model3d = { on: false, found: new WeakMap(), root: '' };
const modelError = (m) => Object.assign(new Error(m), { kaon: true });
const modelSize = (n) => (!n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n > 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(n / 1e3)) + ' Ko').replace('.', ',');

// ---------- adresses ----------
const localHost = (h) => {
  h = h.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h.includes(':')) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(h);
  return /^(localhost|.+\.(localhost|local|internal|lan|home\.arpa))$/.test(h) || !h.includes('.') || /^(127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h);
};
// url suggérée par le document base : web seulement, et une adresse locale seulement si base est cette même machine
// (un nom public qui répond par une adresse privée est refusé par modelGet)
function modelAllowed(url, base) {
  try {
    const u = new URL(url), b = new URL(base);
    return /^https?:$/.test(u.protocol) && (!localHost(u.hostname) || u.hostname === b.hostname);
  } catch {
    return false;
  }
}
// adresse locale citée par une page qui ne l'est pas : Kaon ne va pas la chercher à sa place
function lanFromWeb(url, page) {
  try {
    return localHost(new URL(url).hostname) && !localHost(new URL(page).hostname);
  } catch {
    return false;
  }
}
const modelPath = (url) => {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
};
const extOf = (path) => (MODEL_EXT.exec(path)?.[1] || '').toLowerCase().replace('stp', 'step');
function modelName(url, given) {
  let last = modelPath(url).split('/').pop() || '';
  try {
    last = decodeURIComponent(last);
  } catch {
    // nom mal encodé : gardé tel quel
  }
  if (/^blob:/i.test(url)) last = '';
  return safeName((given || last).replace(MODEL_EXT, '')).replace(/^video$/, 'modele');
}
// Le contenu correspond-il au format annoncé ? Sinon le fichier est chiffré, propre au site, ou n'est pas un modèle.
function modelLooksRight(ext, b) {
  const head = String.fromCharCode(...b.subarray(0, 512)), t = head.replace(/^(﻿|ï»¿)?\s*/, '');
  if (/^<(!doctype html|html)/i.test(t)) return false; // page d'erreur
  switch (ext) {
    case 'glb': return head.startsWith('glTF');
    case 'gltf': return t.startsWith('{');
    case 'usdz': case '3mf': return head.startsWith('PK');
    case 'ply': return head.startsWith('ply');
    case 'step': return t.startsWith('ISO-10303');
    case 'dae': return t.startsWith('<');
    case 'fbx': return head.startsWith('Kaydara') || (!head.includes('\0') && /FBX/.test(head));
    case 'obj': return !head.includes('\0') && /^[\t\n\r -ÿ]*$/.test(head);
    // binaire : au moins la taille annoncée par le nombre de triangles
    case 'stl': return t.startsWith('solid') || (b.length >= 84 && b.length >= 84 + 50 * new DataView(b.buffer, b.byteOffset).getUint32(80, true));
    default: return false;
  }
}

// ---------- réseau : même identité que la page (cookies, conteneur, privé, donc Tor), jamais le principal système ----------
// headers : requête sans cookies ni cache, avec ces en-têtes (listes de lecture, media-pages.js)
function modelGet(url, { principal, referrer, base, max = MODEL_MAX, head = 0, headers }) {
  const { NetUtil } = ChromeUtils.importESModule('resource://gre/modules/NetUtil.sys.mjs');
  return new Promise((done, fail) => {
    const ch = NetUtil.newChannel({
      uri: url, loadingPrincipal: principal, triggeringPrincipal: principal,
      securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL | (headers ? Ci.nsILoadInfo.SEC_COOKIES_OMIT : Ci.nsILoadInfo.SEC_COOKIES_SAME_ORIGIN),
      contentPolicyType: Ci.nsIContentPolicy.TYPE_OTHER,
    }).QueryInterface(Ci.nsIHttpChannel);
    // page publique : Firefox refuse alors toute adresse du réseau local, même derrière un nom public ou une redirection (sans cela, une
    // requête faite par Kaon n'a pas de page d'origine et passerait). Proxy et Tor : rien n'est résolu ici, donc rien n'est refusé.
    // shortcut: un site local servi sous un nom public est refusé aussi ; à revoir si Firefox expose l'espace d'adresses d'une page
    if (!localHost(new URL([referrer, base, url].find((u) => /^https?:/i.test(u || ''))).hostname)) ch.loadInfo.parentIpAddressSpace = Ci.nsILoadInfo.Public;
    if (/^https?:/.test(referrer || '')) {
      const info = Cc['@mozilla.org/referrer-info;1'].createInstance(Ci.nsIReferrerInfo);
      info.init(Ci.nsIReferrerInfo.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, true, Services.io.newURI(referrer));
      ch.referrerInfo = info;
    }
    if (headers) {
      ch.loadFlags |= Ci.nsIRequest.LOAD_BYPASS_CACHE | Ci.nsIRequest.INHIBIT_CACHING;
      if (ch.URI.schemeIs('http')) ch.loadInfo.httpsOnlyStatus |= Ci.nsILoadInfo.HTTPS_ONLY_EXEMPT; // la page l'a déjà chargée ainsi
      for (const [k, v] of Object.entries(headers)) ch.setRequestHeader(k, v, false);
    } else if (head) ch.setRequestHeader('Range', `bytes=0-${head - 1}`, false);
    ch.notificationCallbacks = {
      QueryInterface: ChromeUtils.generateQI(['nsIInterfaceRequestor', 'nsIChannelEventSink']),
      getInterface(iid) { return this.QueryInterface(iid); },
      // redirection vers une adresse locale : refusée avant la requête
      asyncOnChannelRedirect(a, b, flags, cb) {
        // autorisation du lecteur : jamais transmise à un autre site
        if (headers?.Authorization && a.URI.prePath !== b.URI.prePath) b.QueryInterface(Ci.nsIHttpChannel).setRequestHeader('Authorization', '', false);
        cb.onRedirectVerifyCallback(modelAllowed(b.URI.spec, base || url) ? Components.results.NS_OK : Components.results.NS_ERROR_ABORT);
      },
    };
    const chunks = [];
    let n = 0, total = 0, why = '', enough = false;
    const timer = setTimeout(() => {
      why = 'Le site ne répond pas.';
      ch.cancel(Components.results.NS_ERROR_NET_TIMEOUT);
    }, head ? 15000 : 300000);
    ch.asyncOpen({
      QueryInterface: ChromeUtils.generateQI(['nsIStreamListener', 'nsIRequestObserver']),
      onStartRequest() {
        if (!Components.isSuccessCode(ch.status)) return;
        const code = ch.responseStatus;
        if (code >= 400) why = code === 401 || code === 403 ? 'Le site refuse ce fichier.' : `Fichier indisponible (erreur ${code}).`;
        try {
          total = +(/\/(\d+)$/.exec(ch.getResponseHeader('Content-Range'))?.[1] || 0);
        } catch {
          // pas d'en-tête Content-Range
        }
        total ||= ch.contentLength > 0 ? ch.contentLength : 0;
        if (!head && total > max) why = 'Fichier trop gros pour être téléchargé ici.';
        if (why) ch.cancel(Components.results.NS_BINDING_ABORTED);
      },
      onDataAvailable(req, stream, off, count) {
        const bin = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
        bin.setInputStream(stream);
        const buf = new ArrayBuffer(count);
        bin.readArrayBuffer(count, buf);
        chunks.push(new Uint8Array(buf));
        n += count;
        if (head && n >= head) {
          enough = true;
          ch.cancel(Components.results.NS_BINDING_ABORTED);
        } else if (n > max) {
          why = 'Fichier trop gros pour être téléchargé ici.';
          ch.cancel(Components.results.NS_BINDING_ABORTED);
        }
      },
      onStopRequest(req, status) {
        clearTimeout(timer);
        if (why) return fail(modelError(why));
        if (!Components.isSuccessCode(status) && !enough) return fail(modelError('Fichier injoignable.'));
        done({ bytes: modelConcat(chunks, n), size: total || (head ? 0 : n) });
      },
    });
  });
}
function modelConcat(parts, n = parts.reduce((s, p) => s + p.length, 0)) {
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---------- glTF et ses fichiers réunis en un seul .glb ----------
const imageMime = (b) => (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b[8] === 0x57 ? 'image/webp' : b[0] === 0xab ? 'image/ktx2' : 'image/png');
// load(uri) rend les octets d'un fichier cité par le glTF
async function packGltf(json, load) {
  if (!json?.asset) throw modelError('Ce fichier glTF est illisible.');
  const parts = [], starts = [];
  let length = 0;
  const push = (b) => {
    const at = length, pad = (4 - (b.length % 4)) % 4;
    parts.push(b, new Uint8Array(pad));
    length += b.length + pad;
    if (length > MODEL_MAX) throw modelError('Modèle trop gros pour être réuni.');
    return at;
  };
  for (const b of json.buffers || []) {
    const n = b.byteLength >>> 0;
    if (n > MODEL_MAX) throw modelError('Modèle trop gros pour être réuni.'); // avant toute réservation de mémoire
    // tampon sans adresse : seulement le remplaçant vide d'une compression meshopt
    const data = b.uri != null ? await load(b.uri) : Object.values(b.extensions || {}).some((e) => e.fallback) ? new Uint8Array(n) : null;
    if (!data || data.length < n) throw modelError('Il manque une partie de ce modèle.');
    starts.push(push(data.subarray(0, n)));
  }
  for (const v of json.bufferViews || []) {
    for (const x of [v, ...Object.entries(v.extensions || {}).filter(([k]) => /meshopt_compression$/.test(k)).map(([, e]) => e)]) {
      x.byteOffset = (x.byteOffset || 0) + (starts[x.buffer] || 0);
      x.buffer = 0;
    }
  }
  for (const img of json.images || []) {
    if (img.uri == null) continue;
    const data = await load(img.uri);
    img.mimeType ||= imageMime(data);
    img.bufferView = (json.bufferViews ||= []).push({ buffer: 0, byteOffset: push(data), byteLength: data.length }) - 1;
    delete img.uri;
  }
  if (length) json.buffers = [{ byteLength: length }];
  let text = new TextEncoder().encode(JSON.stringify(json));
  text = modelConcat([text, new Uint8Array((4 - (text.length % 4)) % 4).fill(32)]);
  const word = (...n) => new Uint8Array(new Uint32Array(n).buffer);
  const bin = length ? [word(length, 0x004e4942), ...parts] : [];
  return modelConcat([word(0x46546c67, 2, 20 + text.length + (length ? 8 + length : 0), text.length, 0x4e4f534a), text, ...bin]);
}
const dataUri = (uri) => {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  const s = m[1] ? atob(m[2]) : decodeURIComponent(m[2]);
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
// Fichier cité par un modèle : relatif à lui et sur le même site, jamais ailleurs
function modelRef(ref, base) {
  const u = new URL(ref.trim().replace(/\\/g, '/'), base);
  if (!/^https?:$/.test(u.protocol) || u.origin !== new URL(base).origin) throw modelError('Ce modèle cite un fichier d\'un autre site : il n\'est pas pris.');
  return u.href;
}

// ---------- OBJ (MTL, textures) et DAE (textures) dans un .zip qui garde l'arborescence ----------
async function modelCompanions(item, bytes, get) {
  const files = new Map([[item.url, bytes]]), missing = [];
  let total = bytes.length;
  const add = async (ref, base) => {
    if (files.size > 200) return null;
    try {
      const url = modelRef(ref, base);
      if (!files.has(url)) {
        const data = await get(url);
        total += data.length;
        if (total > MODEL_MAX) throw modelError('Modèle trop gros pour être réuni.');
        files.set(url, data);
      }
      return url;
    } catch (e) {
      console.warn('[kaon] modèle 3D, fichier lié', e.message);
      missing.push(ref);
      return null;
    }
  };
  const text = (b) => new TextDecoder().decode(b);
  if (item.ext === 'obj') {
    for (const [, lib] of text(bytes).matchAll(/^[ \t]*mtllib[ \t]+(.+)$/gm)) {
      const mtl = await add(lib.trim(), item.url);
      if (!mtl) continue;
      for (const [, v] of text(files.get(mtl)).matchAll(/^[ \t]*(?:map_\w+|bump|disp|decal|refl|norm)[ \t]+(.+)$/gim)) await add(v.startsWith('-') ? v.trim().split(/\s+/).pop() : v.trim(), mtl);
    }
  } else if (item.ext === 'dae') {
    for (const [, v] of text(bytes).matchAll(/<init_from>\s*([^<>]+?\.(?:png|jpe?g|tga|bmp|webp|tiff?))\s*<\/init_from>/gi)) await add(v, item.url);
  }
  return { files, missing };
}
async function modelZip(files) {
  const paths = [...files.keys()].map((u) => new URL(u).pathname.split('/').slice(1));
  let common = 0;
  while (paths.every((p) => p.length > common + 1 && p[common] === paths[0][common])) common++;
  const decode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  await makeTmp();
  const tmp = PathUtils.join(tmpDir(), `kaon-3d-${Date.now()}.zip`);
  const zip = Cc['@mozilla.org/zipwriter;1'].createInstance(Ci.nsIZipWriter);
  zip.open(new FileUtils.File(tmp), 0x02 | 0x08 | 0x20);
  let i = 0;
  const seen = new Set();
  for (const data of files.values()) {
    let name = paths[i++].slice(common).map((s) => safeName(decode(s))).join('/');
    while (seen.has(name.toLowerCase())) name = '_' + name;
    seen.add(name.toLowerCase());
    const stream = Cc['@mozilla.org/io/arraybuffer-input-stream;1'].createInstance(Ci.nsIArrayBufferInputStream);
    stream.setData(data.buffer, data.byteOffset, data.byteLength);
    zip.addEntryStream(name, Date.now() * 1000, Ci.nsIZipWriter.COMPRESSION_DEFAULT, stream, false);
  }
  zip.close();
  return tmp;
}

// ---------- repérage ----------
const modelState = (browser) => {
  let st = model3d.found.get(browser);
  if (!st) model3d.found.set(browser, (st = { items: new Map(), sniffed: 0, embed: '', next: 1 }));
  return st;
};
function modelAdd(browser, url, info) {
  url = url.split('#')[0];
  const st = modelState(browser), path = modelPath(url);
  const locked = MODEL_LOCKED.test(path), ext = locked ? path.split('.').pop().toLowerCase() : info.ext || extOf(info.given || '') || extOf(path);
  if (!ext) return;
  let it = st.items.get(url);
  if (!it) {
    if (st.items.size >= 200) return;
    st.items.set(url, (it = { id: st.next++, url, ext, locked, size: 0, name: modelName(url, info.given) }));
  }
  Object.assign(it, { size: info.size || it.size, principal: it.principal || info.principal, referrer: it.referrer || info.referrer, frame: info.frame || it.frame });
  modelRepaint(browser);
}
const modelObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel);
      if (ch.responseStatus >= 400) return;
      const li = ch.loadInfo, browser = li?.browsingContext?.top?.embedderElement;
      if (!browser || !Cu.waiveXrays(browser.ownerDocument.defaultView).gBrowser) return;
      const url = ch.URI.spec, path = ch.URI.filePath;
      let ct = '';
      try {
        ct = ch.getResponseHeader('Content-Type').split(';')[0].trim().toLowerCase();
      } catch {
        // pas d'en-tête Content-Type
      }
      if (ct === 'text/html') return;
      const ext = MODEL_MIME[ct] || extOf(path);
      // fichier sans extension parlante chargé par le code de la page : ses premiers octets diront si c'est un GLB
      const sniff = !ext && !MODEL_LOCKED.test(path) && /^($|(application|binary)\/octet-stream)/.test(ct) && !/\.(?!bin$)\w{1,5}$/i.test(path) &&
        [Ci.nsIContentPolicy.TYPE_FETCH, Ci.nsIContentPolicy.TYPE_XMLHTTPREQUEST].includes(li.externalContentPolicyType) && (ch.contentLength < 0 || ch.contentLength > 1024);
      if (!ext && !MODEL_LOCKED.test(path) && !sniff) return;
      let size = 0;
      try {
        size = +(/\/(\d+)$/.exec(ch.getResponseHeader('Content-Range'))?.[1] || 0);
      } catch {
        // pas d'en-tête Content-Range
      }
      size ||= ch.contentLength > 0 ? ch.contentLength : 0;
      const principal = li.loadingPrincipal?.isContentPrincipal ? li.loadingPrincipal : browser.contentPrincipal;
      const info = { ext, size, principal, referrer: li.loadingPrincipal?.isContentPrincipal ? li.loadingPrincipal.spec : browser.currentURI.spec };
      if (!sniff) return modelAdd(browser, url, info);
      const st = modelState(browser);
      if (st.sniffed >= 20) return;
      st.sniffed++;
      // une seconde plus tard : la réponse est alors le plus souvent en cache
      setTimeout(() => {
        if (!model3d.on || model3d.found.get(browser) !== st) return;
        modelGet(url, { ...info, head: 4 }).then(({ bytes }) => {
          if (model3d.found.get(browser) === st && modelLooksRight('glb', bytes)) modelAdd(browser, url, { ...info, ext: 'glb' });
        }, () => { /* illisible : pas un modèle */ });
      }, 1000);
    } catch (e) {
      console.warn('[kaon] repérage des modèles 3D', e);
    }
  },
};
// liens, <model-viewer> et lecteurs intégrés signalés par la page (model3d-child.mjs)
function modelFromPage(browser, data, bc) {
  if (!model3d.on || !data) return;
  const wg = bc.currentWindowGlobal, page = wg?.documentURI?.spec || '';
  if (data.embed && /^https:\/\/sketchfab\.com\/3d-models\/[0-9a-f]{32}$/.test(data.embed)) {
    modelState(browser).embed = data.embed;
    modelRepaint(browser);
  }
  for (const l of (data.links || []).slice(0, 100)) {
    const blob = /^blob:/i.test(l.url);
    // adresse écrite par la page : jamais une adresse locale depuis un site distant
    if (!blob && !modelAllowed(l.url, page)) continue;
    modelAdd(browser, l.url, { given: l.name, principal: wg.documentPrincipal, referrer: page, frame: blob ? bc.id : 0 });
  }
}
function modelScan(browser) {
  for (const bc of browser.browsingContext?.getAllBrowsingContextsInSubtree() || []) {
    try {
      bc.currentWindowGlobal?.getActor('KaonModel').sendQuery('scan').then((d) => modelFromPage(browser, d, bc), () => { /* cadre fermé */ });
    } catch {
      // cadre sans acteur (page interne)
    }
  }
}

// ---------- contenu et téléchargement ----------
async function modelBytes(browser, it, url = it.url, max = MODEL_MAX) {
  if (/^blob:/i.test(url)) {
    const wg = browser.browsingContext.getAllBrowsingContextsInSubtree().find((c) => c.id === it.frame)?.currentWindowGlobal;
    const data = await wg?.getActor('KaonModel').sendQuery('blob', { url, max });
    if (!data) throw modelError('Ce modèle n\'est plus dans la page. Rechargez-la.');
    return new Uint8Array(await data.arrayBuffer());
  }
  return (await modelGet(url, { principal: it.principal, referrer: it.referrer, base: it.url, max })).bytes;
}
const modelLockedMsg = 'Ce fichier est chiffré ou propre au site : Kaon ne le télécharge pas.';
async function modelDownload(win, browser, it) {
  if (it.locked) throw modelError(modelLockedMsg);
  // même règle que les vidéos : fenêtre Tor sans Tor connecté, aucune requête
  if (win.__kaonTor && tor.state !== 'ready') throw modelError('Tor n\'est pas connecté : téléchargement bloqué.');
  const bytes = await modelBytes(browser, it);
  if (!modelLooksRight(it.ext, bytes)) {
    it.locked = true;
    modelRepaint(browser);
    throw modelError(modelLockedMsg);
  }
  let out = bytes, ext = it.ext, tmp = '', note = '';
  if (ext === 'gltf') {
    out = await packGltf(JSON.parse(new TextDecoder().decode(bytes)), (uri) => dataUri(uri) || modelBytes(browser, it, modelRef(uri, it.url)));
    ext = 'glb';
  } else if ((ext === 'obj' || ext === 'dae') && !/^blob:/i.test(it.url)) {
    const { files, missing } = await modelCompanions(it, bytes, (url) => modelBytes(browser, it, url));
    if (missing.length) note = `${missing.length > 1 ? missing.length + ' fichiers liés manquent' : 'Un fichier lié manque'} sur le site.`;
    if (files.size > 1) {
      tmp = await modelZip(files);
      ext = 'zip';
    }
  }
  const dir = await Downloads.getPreferredDownloadsDirectory();
  const base = await uniqueBase(dir, it.name), file = PathUtils.join(dir, `${base}.${ext}`);
  try {
    if (tmp) await IOUtils.move(tmp, file, { noOverwrite: true });
    else await IOUtils.write(file, out, { tmpPath: file + '.part' });
  } finally {
    reservedBases.delete(base.toLowerCase());
    await IOUtils.remove(tmp || file + '.part', { ignoreAbsent: true }); // disque plein : rien ne reste à moitié écrit
  }
  await addToDownloadsList({ file, url: it.url, priv: PrivateBrowsingUtils.isWindowPrivate(win), mime: ext === 'glb' ? 'model/gltf-binary' : 'application/octet-stream' });
  return { file, note };
}
// taille et premiers octets des modèles pas encore connus, à l'ouverture du panneau
function modelProbe(browser, it) {
  if (it.probed || it.locked || /^blob:/i.test(it.url)) return Promise.resolve();
  return (it.probed = modelGet(it.url, { principal: it.principal, referrer: it.referrer, head: 512 }).then(({ bytes, size }) => {
    it.size ||= size;
    // STL binaire : sa taille se vérifie au téléchargement seulement
    if (bytes.length && it.ext !== 'stl' && !modelLooksRight(it.ext, bytes)) it.locked = true;
  }, (e) => {
    it.error = e.message;
  }));
}

// ---------- aperçu : GLB non compressé et STL, dessinés sans dépendance (faces triées, un éclairage) ----------
function modelTriangles(ext, b) {
  const tris = [], MAX = 60000, view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (ext === 'stl') {
    if (b.length < 84 || String.fromCharCode(...b.subarray(0, 5)) === 'solid' && b.length !== 84 + 50 * view.getUint32(80, true)) {
      const v = [...new TextDecoder().decode(b).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].slice(0, MAX * 3).map((m) => [+m[1], +m[2], +m[3]]);
      for (let i = 0; i + 2 < v.length; i += 3) tris.push([v[i], v[i + 1], v[i + 2]]);
    } else {
      for (let i = 0, n = Math.min(view.getUint32(80, true), MAX); i < n; i++) {
        tris.push([0, 1, 2].map((k) => [0, 1, 2].map((a) => view.getFloat32(84 + i * 50 + 12 + k * 12 + a * 4, true))));
      }
    }
    return tris.map((t) => t.map(([x, y, z]) => [x, z, -y])); // Z en haut, usage des STL
  }
  const len = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + len))), bin = 28 + len;
  if (json.extensionsRequired?.some((e) => /draco|meshopt|quantization/i.test(e))) return [];
  const read = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], size = a.type === 'VEC3' ? 3 : 1;
    const [bytes, get] = { 5121: [1, 'getUint8'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] }[a.componentType];
    const at = bin + (v.byteOffset || 0) + (a.byteOffset || 0), step = v.byteStride || bytes * size;
    return Array.from({ length: Math.min(a.count, MAX * 3) }, (_, n) => Array.from({ length: size }, (__, k) => view[get](at + n * step + k * bytes, true)));
  };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
  };
  const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  let work = 0; // modèle piégé (nœuds cités en cascade) : on dessine ce qui a été lu, sans figer Kaon
  const walk = (i, chain, depth) => {
    if ((work += 20) > 4e6 || tris.length >= MAX) return;
    const node = json.nodes[i], m = [local(node), ...chain];
    for (const p of json.meshes?.[node.mesh]?.primitives || []) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION == null) continue;
      if ((work += Math.min(json.accessors[p.attributes.POSITION].count, MAX * 3) * m.length) > 4e6 || tris.length >= MAX) return;
      const pos = read(p.attributes.POSITION).map((v) => m.reduce((q, mat) => apply(mat, q), v));
      const idx = p.indices == null ? pos.map((_, n) => n) : read(p.indices).map((v) => v[0]);
      for (let n = 0; n + 2 < idx.length && tris.length < MAX; n += 3) tris.push([pos[idx[n]], pos[idx[n + 1]], pos[idx[n + 2]]]);
    }
    if (depth < 32) for (const c of node.children || []) walk(c, m, depth + 1);
  };
  for (const n of json.scenes?.[json.scene || 0]?.nodes || []) walk(n, [], 0);
  return tris;
}
function modelDraw(canvas, tris, color) {
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  const turn = ([x, y, z]) => {
    const a = 0.7, p = 0.45, rx = x * Math.cos(a) - z * Math.sin(a), rz = x * Math.sin(a) + z * Math.cos(a);
    return [rx, y * Math.cos(p) - rz * Math.sin(p), y * Math.sin(p) + rz * Math.cos(p)];
  };
  const faces = tris.map((t) => t.map(turn)).filter((t) => t.every((v) => v.every(Number.isFinite)));
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const t of faces) for (const v of t) for (const i of [0, 1]) [lo[i], hi[i]] = [Math.min(lo[i], v[i]), Math.max(hi[i], v[i])];
  const k = Math.min((W - 16) / (hi[0] - lo[0] || 1), (H - 16) / (hi[1] - lo[1] || 1));
  const at = (v) => [W / 2 + (v[0] - (lo[0] + hi[0]) / 2) * k, H / 2 - (v[1] - (lo[1] + hi[1]) / 2) * k];
  ctx.clearRect(0, 0, W, H);
  faces.sort((a, b) => a[0][2] + a[1][2] + a[2][2] - b[0][2] - b[1][2] - b[2][2]);
  for (const [a, b, c] of faces) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const light = 0.35 + 0.65 * Math.abs(n[0] * 0.3 + n[1] * 0.5 + n[2] * 0.8) / (Math.hypot(...n) || 1);
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.lineTo(...at(c));
    ctx.closePath();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1 - light;
    ctx.fillStyle = '#000';
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------- bouton dans la barre d'adresse et panneau ----------
function modelRepaint(browser) {
  const win = browser.ownerDocument?.defaultView;
  if (win && Cu.waiveXrays(win).gBrowser?.selectedBrowser === browser) paintModels(Cu.waiveXrays(win));
}
function paintModels(win) {
  const d = win.document, box = d.getElementById('page-action-buttons');
  const st = model3d.found.get(win.gBrowser.selectedBrowser), items = [...(st?.items.values() || [])];
  const n = items.filter((i) => !i.locked).length;
  let btn = d.getElementById('kaon-model3d');
  if (!model3d.on || !box || (!items.length && !st?.embed)) return btn?.remove();
  if (!btn) {
    btn = d.createXULElement('hbox');
    btn.id = 'kaon-model3d';
    btn.className = 'urlbar-page-action';
    btn.setAttribute('role', 'button');
    const img = d.createXULElement('image');
    img.className = 'urlbar-icon';
    btn.append(img, d.createXULElement('label'));
    const open = (e) => {
      if (e.type === 'keypress' ? e.key !== 'Enter' && e.key !== ' ' : e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      openModels(win).catch((err) => Cu.reportError(err));
    };
    btn.addEventListener('click', open);
    btn.addEventListener('keypress', open);
    box.prepend(btn);
  }
  btn.querySelector('label').setAttribute('value', n ? String(n) : '');
  const tip = n ? `${n} modèle${n > 1 ? 's' : ''} 3D sur cette page` : 'Modèle 3D protégé';
  btn.setAttribute('tooltiptext', tip);
  btn.setAttribute('aria-label', tip);
}
async function openModels(win) {
  const d = win.document, browser = win.gBrowser.selectedBrowser, st = modelState(browser);
  const H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  const button = (label, cls, onclick) => Object.assign(H('button', cls, label), { type: 'button', onclick });
  let panel = d.getElementById('kaon-model3d-panel');
  if (!panel) {
    panel = d.createXULElement('panel');
    panel.id = 'kaon-model3d-panel';
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Modèles 3D de la page');
    d.getElementById('mainPopupSet').append(panel);
  }
  const box = H('div', 'k3d'), status = H('div', 'k3d-status');
  status.setAttribute('role', 'status');
  const run = async (btn, it) => {
    if (it.busy) return false; // panneau redessiné ou rouvert pendant le téléchargement
    it.busy = btn.disabled = true;
    status.textContent = `Téléchargement de « ${it.name} »…`;
    let done = false;
    try {
      const { note } = await modelDownload(win, browser, it);
      status.textContent = [`« ${it.name} » est dans vos téléchargements.`, note].join(' ');
      done = true;
    } catch (e) {
      if (!e.kaon) Cu.reportError(e);
      status.textContent = `${it.name} : ${e.kaon ? e.message : 'téléchargement impossible.'}`;
      if (it.locked) draw();
    }
    it.busy = btn.disabled = false;
    if (!btn.isConnected && box.isConnected) draw();
    return done;
  };
  // hauteur de liste arrêtée après une ligne entière : la dernière visible n'est jamais coupée
  const fit = () => {
    const list = box.querySelector('.k3d-list');
    list.style.maxHeight = '';
    const top = list.getBoundingClientRect().top - list.scrollTop, room = list.clientHeight;
    if (list.scrollHeight <= room) return;
    const ends = [...list.children].map((r) => r.getBoundingClientRect().bottom - top).filter((y) => y <= room + 1);
    if (ends.length) list.style.maxHeight = ends.at(-1) + 'px';
  };
  const preview = async (btn, it, row) => {
    const old = row.querySelector('canvas');
    const show = (on) => {
      btn.textContent = on ? 'Masquer' : 'Aperçu';
      btn.setAttribute('aria-expanded', String(on));
    };
    if (old) {
      old.remove();
      fit();
      return show(false);
    }
    btn.disabled = true;
    try {
      const tris = modelTriangles(it.ext, await modelBytes(browser, it, it.url, 30 * 1024 * 1024));
      if (!tris.length) throw modelError('Aperçu impossible : modèle compressé.');
      const canvas = H('canvas');
      canvas.width = 640;
      canvas.height = 360;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Aperçu de ' + it.name);
      row.append(canvas);
      fit();
      row.scrollIntoView({ block: 'nearest' }); // aperçu ouvert en bas de liste : visible sans défiler
      show(true);
      modelDraw(canvas, tris, win.getComputedStyle(row).getPropertyValue('--k-muted'));
    } catch (e) {
      status.textContent = e.kaon ? e.message : 'Aperçu impossible pour ce fichier.';
    }
    btn.disabled = false;
  };
  const draw = () => {
    const items = [...st.items.values()], free = items.filter((i) => !i.locked), locked = items.length - free.length;
    const head = H('div', 'k3d-head');
    head.append(H('b', '', 'Modèles 3D'), H('small', '', free.length ? `${free.length} sur cette page` : ''));
    const list = H('div', 'k3d-list');
    for (const it of free) {
      const row = H('div', 'k3d-item'), line = H('div', 'k3d-row'), txt = H('div', 'k3d-txt');
      const name = H('b', '', it.name);
      name.id = 'k3d-n' + list.children.length;
      txt.append(name, H('small', '', [it.ext === 'gltf' ? 'glTF, réuni en GLB' : it.ext.toUpperCase(), it.ext === 'gltf' ? '' : modelSize(it.size), it.error || ''].filter(Boolean).join(' · ')));
      line.append(txt);
      if (it.ext === 'glb' || it.ext === 'stl') {
        const b = button('Aperçu', 'k3d-link', () => preview(b, it, row));
        b.setAttribute('aria-describedby', name.id);
        b.setAttribute('aria-expanded', 'false');
        line.append(b);
      }
      const dl = button('Télécharger', 'k3d-btn', () => run(dl, it));
      dl.setAttribute('aria-label', `Télécharger ${it.name}, ${it.ext.toUpperCase()}`);
      dl.disabled = !!it.busy;
      line.append(dl);
      row.append(line);
      list.append(row);
    }
    box.replaceChildren(head, list);
    if (free.length > 1) {
      const all = button('Tout télécharger', 'k3d-btn k3d-all', async () => {
        let ok = 0;
        for (const it of free) if (await run(all, it)) ok++; // un à la fois
        status.textContent = `${ok} modèle${ok > 1 ? 's' : ''} sur ${free.length} dans vos téléchargements.`;
      });
      box.append(all);
    }
    if (locked || st.embed) {
      const note = H('div', 'k3d-locked');
      note.append(H('span', '', 'Ce site protège son modèle : Kaon ne le télécharge pas.'));
      if (st.embed) note.append(button('Voir la page officielle du modèle', 'k3d-link', () => {
        panel.hidePopup();
        win.openWebLinkIn(st.embed, 'tab', { triggeringPrincipal: browser.contentPrincipal });
      }));
      else if (st.official) note.append(button('Voir le bouton de téléchargement du site', 'k3d-link', () => {
        panel.hidePopup();
        browser.browsingContext.currentWindowGlobal.getActor('KaonModel').sendAsyncMessage('show');
        browser.focus();
      }));
      box.append(note);
    }
    box.append(status, H('small', 'k3d-license', 'La licence de l\'auteur s\'applique avant toute réutilisation.'));
    fit();
  };
  draw();
  panel.replaceChildren(box);
  panel.openPopup(d.getElementById('kaon-model3d') || d.getElementById('urlbar'), 'bottomright topright', 0, 4, false, false);
  fit();
  await Promise.all([...st.items.values()].map((it) => modelProbe(browser, it)));
  try {
    st.official = await browser.browsingContext.currentWindowGlobal.getActor('KaonModel').sendQuery('official');
  } catch {
    // page interne ou fermée
  }
  draw();
  paintModels(win);
}

// ---------- marche et arrêt ----------
function model3dWindow(win) {
  if (!model3d.on || !win.gBrowser || win.__kaon3d) return;
  const listener = {
    onLocationChange(browser, progress, req, loc, flags) {
      if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      model3d.found.delete(browser);
      modelRepaint(browser);
    },
  };
  const select = () => paintModels(win);
  win.gBrowser.addTabsProgressListener(listener);
  win.gBrowser.tabContainer.addEventListener('TabSelect', select);
  win.windowUtils.loadSheetUsingURIString(model3d.root + 'model3d.css', win.windowUtils.AUTHOR_SHEET);
  win.__kaon3d = () => {
    win.gBrowser.removeTabsProgressListener(listener);
    win.gBrowser.tabContainer.removeEventListener('TabSelect', select);
    win.windowUtils.removeSheetUsingURIString(model3d.root + 'model3d.css', win.windowUtils.AUTHOR_SHEET);
    win.document.getElementById('kaon-model3d')?.remove();
    win.document.getElementById('kaon-model3d-panel')?.remove();
    delete win.__kaon3d;
  };
}
function model3dApply() {
  const on = Services.prefs.getBoolPref('kaon.model3d.enabled', false);
  if (on === model3d.on) return;
  model3d.on = on;
  const windows = [...Services.wm.getEnumerator('navigator:browser')].map((w) => Cu.waiveXrays(w));
  const actor = 'resource://builtin-addons/kaon-core/model3d-';
  if (on) {
    ChromeUtils.registerWindowActor('KaonModel', {
      parent: { esModuleURI: actor + 'parent.mjs' },
      child: { esModuleURI: actor + 'child.mjs', events: { DOMContentLoaded: {}, pageshow: {} } },
      allFrames: true, messageManagerGroups: ['browsers'], matches: ['http://*/*', 'https://*/*'],
    });
    ChromeUtils.importESModule(actor + 'parent.mjs').KaonModel.handler = modelFromPage;
    Services.obs.addObserver(modelObserver, 'http-on-examine-response');
    Services.obs.addObserver(modelObserver, 'http-on-examine-cached-response');
    for (const w of windows) {
      if (!w.__kaon) continue;
      model3dWindow(w);
      for (const b of w.gBrowser.browsers) if (b.isConnected && b.browsingContext) modelScan(b); // pages déjà ouvertes
    }
  } else {
    Services.obs.removeObserver(modelObserver, 'http-on-examine-response');
    Services.obs.removeObserver(modelObserver, 'http-on-examine-cached-response');
    ChromeUtils.unregisterWindowActor('KaonModel');
    for (const w of windows) w.__kaon3d?.();
    model3d.found = new WeakMap();
  }
}
function model3dInit(rootURI) {
  model3d.root = rootURI;
  Services.prefs.addObserver('kaon.model3d.enabled', () => {
    try {
      model3dApply();
    } catch (e) {
      Cu.reportError(e);
    }
  });
  model3dApply();
}
