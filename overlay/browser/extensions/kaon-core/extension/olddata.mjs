// Lecture (seule) des données de l'ancien Kaon (Electron) : stockage local de Chromium au format LevelDB.
// Fonctions pures (octets en entrée), testables hors du navigateur : node olddata.test.mjs

// Décompression Snappy (blocs des fichiers .ldb)
function snappy(src) {
  let p = 0, len = 0, shift = 0;
  for (;;) { if (p >= src.length) throw new Error('snappy'); const b = src[p++]; len |= (b & 0x7f) << shift; if (b < 0x80) break; shift += 7; }
  const out = new Uint8Array(len); let o = 0;
  while (p < src.length) {
    const tag = src[p++], t = tag & 3;
    if (t === 0) {
      let n = tag >> 2;
      if (n >= 60) { const k = n - 59; n = 0; for (let i = 0; i < k; i++) n |= src[p++] << (8 * i); }
      n += 1; out.set(src.subarray(p, p + n), o); p += n; o += n; continue;
    }
    let n, off;
    if (t === 1) { n = ((tag >> 2) & 7) + 4; off = ((tag >> 5) << 8) | src[p++]; }
    else if (t === 2) { n = (tag >> 2) + 1; off = src[p] | (src[p + 1] << 8); p += 2; }
    else { n = (tag >> 2) + 1; off = (src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24)) >>> 0; p += 4; }
    for (let i = 0; i < n; i++, o++) out[o] = out[o - off];
  }
  return out;
}

function varint(buf, pos) {
  let v = 0, shift = 0, b;
  do { b = buf[pos.p++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
  return v;
}

// Entrées d'un bloc de table (clés à préfixe partagé)
function blockEntries(block) {
  const n = block[block.length - 4] | (block[block.length - 3] << 8) | (block[block.length - 2] << 16) | (block[block.length - 1] << 24);
  const end = block.length - 4 - 4 * n, out = [], pos = { p: 0 };
  let key = new Uint8Array(0);
  while (pos.p < end) {
    const shared = varint(block, pos), unshared = varint(block, pos), vlen = varint(block, pos);
    const k = new Uint8Array(shared + unshared); k.set(key.subarray(0, shared)); k.set(block.subarray(pos.p, pos.p + unshared), shared);
    pos.p += unshared; key = k;
    out.push([k, block.subarray(pos.p, pos.p + vlen)]); pos.p += vlen;
  }
  return out;
}
function readBlock(file, off, size) {
  const raw = file.subarray(off, off + size);
  return file[off + size] === 1 ? snappy(raw) : raw; // octet de type après le bloc : 1 = Snappy
}
function* tableRecords(file) {
  const f = file.length - 48, pos = { p: f };
  varint(file, pos); varint(file, pos); // bloc de métadonnées
  const io = varint(file, pos), is = varint(file, pos);
  for (const [, h] of blockEntries(readBlock(file, io, is))) {
    const hp = { p: 0 }, o = varint(h, hp), s = varint(h, hp);
    for (const [ik, v] of blockEntries(readBlock(file, o, s))) {
      const tail = ik.subarray(ik.length - 8);
      let seq = 0; for (let i = 7; i >= 1; i--) seq = seq * 256 + tail[i];
      yield { key: ik.subarray(0, ik.length - 8), seq, del: tail[0] === 0, value: v };
    }
  }
}
// Journal .log : blocs de 32 Ko, enregistrements fragmentés, chacun est un lot d'écritures
function* logRecords(file) {
  let p = 0, parts = [];
  while (p + 7 <= file.length) {
    const blockLeft = 32768 - (p % 32768);
    if (blockLeft < 7) { p += blockLeft; continue; }
    const len = file[p + 4] | (file[p + 5] << 8), type = file[p + 6];
    if (type === 0 && len === 0) { p += blockLeft; continue; }
    const data = file.subarray(p + 7, p + 7 + len); p += 7 + len;
    if (type === 1 || type === 2) parts = [data]; else parts.push(data);
    if (type !== 1 && type !== 4) continue; // lot complet : FULL (1) ou LAST (4)
    const batch = parts.length === 1 ? parts[0] : Uint8Array.from(parts.flatMap((x) => [...x]));
    let seq = 0; for (let i = 7; i >= 0; i--) seq = seq * 256 + batch[i];
    const pos = { p: 12 };
    while (pos.p < batch.length) {
      const del = batch[pos.p++] === 0;
      const kl = varint(batch, pos); const key = batch.subarray(pos.p, pos.p + kl); pos.p += kl;
      let value = null;
      if (!del) { const vl = varint(batch, pos); value = batch.subarray(pos.p, pos.p + vl); pos.p += vl; }
      yield { key, seq: seq++, del, value };
    }
  }
}

// Valeur du stockage local de Chromium : 1er octet 0 = UTF-16LE, 1 = Latin-1
function lsString(v) {
  if (v[0] === 0) return new TextDecoder('utf-16le').decode(v.subarray(1));
  return new TextDecoder('latin1').decode(v.subarray(1));
}

// files : [{ name, bytes }] du dossier « Local Storage/leveldb ». Renvoie { clé: texte } pour l'origine de l'interface (file://).
export function readLocalStorage(files) {
  const best = new Map();
  for (const { name, bytes } of files) {
    let recs;
    try { recs = name.endsWith('.ldb') ? [...tableRecords(bytes)] : name.endsWith('.log') ? [...logRecords(bytes)] : []; } catch { continue; } // fichier abîmé : ignoré
    for (const r of recs) {
      const k = new TextDecoder('latin1').decode(r.key);
      if (!k.startsWith('_file://\x00\x01')) continue;
      const cur = best.get(k);
      if (!cur || r.seq >= cur.seq) best.set(k, r);
    }
  }
  const out = {};
  for (const [k, r] of best) if (!r.del && r.value?.length) out[k.slice(10)] = lsString(r.value);
  return out;
}
export const _test = { snappy };
