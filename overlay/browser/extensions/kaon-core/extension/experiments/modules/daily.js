/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc */
'use strict';
// Kaon, petites fonctions du quotidien : sites jamais mis en veille, lien copié sans pistage, page copiée en texte, calcul dans la palette.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// fenêtre privée : absent de l'historique du presse-papiers de Windows (Win+V) et de sa copie en ligne
const copyText = (win, s) => Cc['@mozilla.org/widget/clipboardhelper;1'].getService(Ci.nsIClipboardHelper)
  .copyString(s, null, PrivateBrowsingUtils.isWindowPrivate(win) ? Ci.nsIClipboardHelper.Sensitive : Ci.nsIClipboardHelper.NotSensitive);
// bulle de Firefox sous la barre d'adresse, avec un texte de Kaon : ses propres messages n'ont pas d'équivalent
function copyHint(win, text, done = true) {
  win.ConfirmationHint.show(win.document.getElementById('urlbar-input-container'), 'confirmation-hint-screenshot-copied', { hideCheckmark: !done });
  const m = win.document.getElementById('confirmation-hint-message');
  m.removeAttribute('data-l10n-id');
  m.textContent = text;
}

// ---------- Sites jamais mis en veille ni fermés d'office (kaon.sleep.never : ["exemple.fr"]) ----------
const siteOf = (t) => /^https?:\/\/(?:[^/@]*@)?(?:www\.)?([^/:]+|\[[^\]]+\])/i.exec(t.linkedBrowser.currentURI.spec)?.[1].toLowerCase() || '';
function neverSleepList() {
  try {
    const l = JSON.parse(Services.prefs.getStringPref('kaon.sleep.never', '[]'));
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
const neverSleep = (t) => {
  const s = siteOf(t);
  return !!s && neverSleepList().includes(s);
};
function sleepTabMenu(win) {
  const d = win.document, ctx = d.getElementById('tabContextMenu');
  if (!ctx || d.getElementById('kaon-tab-awake') || PrivateBrowsingUtils.isWindowPrivate(win)) return; // le site choisi est écrit sur le disque
  const m = d.createXULElement('menuitem');
  m.id = 'kaon-tab-awake';
  m.setAttribute('type', 'checkbox');
  m.setAttribute('label', 'Toujours garder ce site éveillé');
  const at = d.getElementById('context_unloadTab') || d.getElementById('context_openTabInWindow');
  if (at) at.after(m);
  else ctx.append(m);
  ctx.addEventListener('popupshowing', (e) => {
    if (e.target !== ctx) return;
    const t = win.TabContextMenu.contextTab;
    m.hidden = !t || !siteOf(t);
    if (!m.hidden && neverSleep(t)) m.setAttribute('checked', 'true');
    else m.removeAttribute('checked');
  });
  m.addEventListener('command', () => {
    const s = siteOf(win.TabContextMenu.contextTab), l = neverSleepList();
    if (s) Services.prefs.setStringPref('kaon.sleep.never', JSON.stringify(l.includes(s) ? l.filter((x) => x !== s) : [...l, s]));
  });
}

// ---------- Copier l'adresse sans pistage ----------
// la liste de Firefox n'est pas toujours chargée : les identifiants les plus courants sont retirés ici aussi
const TRACKERS = /^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|twclid|igshid|mc_eid|_hsenc|_hsmi)=/i;
function cleanAddress(uri) {
  let out = uri;
  try {
    out = Cc['@mozilla.org/url-query-string-stripper;1'].getService(Ci.nsIURLQueryStringStripper).stripForCopyOrShare(uri) || uri;
  } catch (e) {
    Cu.reportError(e);
  }
  // à la main : les autres paramètres gardent leur écriture exacte
  return out.spec.replace(/\?([^#]*)/, (_, q) => {
    const kept = q.split('&').filter((p) => !TRACKERS.test(p)).join('&');
    return kept && '?' + kept;
  });
}
function copyCleanLink(win) {
  const uri = win.gBrowser.selectedBrowser.currentURI;
  if (!/^https?$/.test(uri.scheme)) return;
  copyText(win, cleanAddress(uri));
  copyHint(win, 'Lien copié');
}

// ---------- Copier la page en texte : titre, adresse, puis l'article sans menus ni publicités ----------
// Rien ne quitte l'ordinateur. Côté page : text-child.mjs ; les PDF passent par le lecteur de Firefox.
function registerText(rootURI) {
  try {
    ChromeUtils.registerWindowActor('KaonText', { child: { esModuleURI: rootURI + 'text-child.mjs' }, messageManagerGroups: ['browsers'] });
  } catch {} // déjà enregistré
}
const readerUrl = (uri) => (uri.schemeIs('about') && ChromeUtils.importESModule('moz-src:///toolkit/components/reader/ReaderMode.sys.mjs').ReaderMode.getOriginalUrl(uri.spec)) || '';
const canCopyPage = (b) => /^(https?|file)$/.test(b.currentURI.scheme) || !!readerUrl(b.currentURI);
async function copyPageText(win) {
  const b = win.gBrowser.selectedBrowser, uri = b.currentURI, title = b.contentTitle;
  if (!canCopyPage(b)) return;
  let text = '';
  try {
    const page = b.browsingContext.currentWindowGlobal;
    text = page.documentPrincipal.originNoSuffix === 'resource://pdf.js' ? await page.getActor('Pdfjs').getTextContent() : await page.getActor('KaonText').sendQuery('text');
    text = String(text || '').replace(/[\t \u00a0]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  } catch {
    // page d'erreur, ou quittée entre-temps
  }
  if (win.closed) return;
  if (!text) return copyHint(win, 'Pas de texte à copier sur cette page', false);
  const url = readerUrl(uri) || uri.spec;
  copyText(win, [title, /^http/.test(url) && cleanAddress(Services.io.newURI(url))].filter(Boolean).join('\n') + '\n\n' + text);
  copyHint(win, 'Texte de la page copié');
}

// ---------- Calcul et conversion dans la palette (sans réseau, sans eval) ----------
// unités : [famille, valeur en unité de base] ; températures à part
const UNITS = {};
for (const [family, list] of [
  ['longueur', 'mm:0.001 cm:0.01 m:1 km:1000 po,pouce,pouces,inch:0.0254 pi,pied,pieds,ft:0.3048 yd:0.9144 mi,mile,miles:1609.344'],
  ['masse', 'mg:0.000001 g:0.001 kg:1 t:1000 oz:0.028349523125 lb,lbs,livre,livres:0.45359237'],
  ['volume', 'ml:0.001 cl:0.01 dl:0.1 l,litre,litres:1 gal,gallon,gallons:3.785411784'],
  ['vitesse', 'm/s:1 km/h,kmh:0.2777777777777778 mph:0.44704 noeud,noeuds,nœud,nœuds:0.5144444444444445'],
  ['durée', 's,sec:1 min:60 h,heure,heures:3600 j,jour,jours:86400 semaine,semaines:604800'],
  ['données', 'o:1 ko:1000 mo:1000000 go:1000000000 to:1000000000000 kio:1024 mio:1048576 gio:1073741824'],
]) for (const part of list.split(' ')) {
  const [names, factor] = part.split(':');
  for (const n of names.split(',')) UNITS[n] = [family, +factor];
}
const TEMP = { c: 'c', '°c': 'c', f: 'f', '°f': 'f', k: 'k' };
const frNumber = (n) => String(Number.isSafeInteger(n) ? n : +n.toPrecision(15)).replace('.', ',');
// à lire, pas à copier : milliers espacés ; très grands ou très petits, l'écriture d'origine est plus courte
const readable = (v) => (v.includes('e') ? v : v.replace(/^-?\d+/, (n) => n.replace(/\B(?=(\d{3})+$)/g, '\u202f')));
function evalMath(src) {
  const tok = src.match(/\d+(?:\.\d+)?|[-+*/^()%]|\S/g) || [];
  let i = 0;
  const atom = () => {
    const t = tok[i++];
    if (t === '-') return -power();
    if (t === '+') return power();
    let v;
    if (t === '(') {
      v = sum();
      if (tok[i++] !== ')') throw new Error('parenthèse');
    } else if (/^\d/.test(t || '')) v = +t;
    else throw new Error('symbole');
    if (tok[i] === '%') { // « 15% » vaut 0,15
      i++;
      v /= 100;
    }
    return v;
  };
  const power = () => {
    const v = atom();
    return tok[i] === '^' ? (i++, v ** power()) : v;
  };
  const product = () => {
    let v = power();
    while (tok[i] === '*' || tok[i] === '/') v = tok[i++] === '*' ? v * power() : v / power();
    return v;
  };
  const sum = () => {
    let v = product();
    while (tok[i] === '+' || tok[i] === '-') {
      const sign = tok[i++] === '+' ? 1 : -1, part = tok[i + 1] === '%' && !/^[*/^]$/.test(tok[i + 2] || ''); // « 100 - 20% » vaut 80
      const x = product();
      v += sign * (part ? v * x : x);
    }
    return v;
  };
  const v = sum();
  if (i !== tok.length) throw new Error('reste');
  return v;
}
// « 12*(3+4) », « 15% de 80 », « 10 km en miles » ; null si ce n'est ni un calcul ni une conversion
function calculate(raw) {
  const s = String(raw).trim().toLowerCase().replace(/(\d)[\s  ](?=\d{3}(\D|$))/g, '$1').replace(/,/g, '.');
  if (!/\d/.test(s) || s.length > 100) return null;
  const conv = /^(-?\d+(?:\.\d+)?)\s*([^\d\s]+)\s+(?:en|in|to|vers)\s+([^\d\s]+)$/.exec(s);
  if (conv) {
    const [, n, from, to] = conv, a = TEMP[from], b = TEMP[to];
    if (a && b) {
      const c = a === 'c' ? +n : a === 'f' ? (+n - 32) / 1.8 : +n - 273.15;
      const v = b === 'c' ? c : b === 'f' ? c * 1.8 + 32 : c + 273.15;
      return { value: frNumber(Math.round(v * 100) / 100), unit: b === 'k' ? 'K' : '°' + b.toUpperCase() };
    }
    const u = UNITS[from], w = UNITS[to];
    if (!u || !w || u[0] !== w[0]) return null;
    const v = +n * u[1] / w[1]; // six chiffres, davantage pour les grands nombres : la partie entière est toujours exacte
    return { value: frNumber(+v.toPrecision(Math.min(15, Math.max(6, Math.trunc(Math.abs(v)).toFixed(0).length + 2)))), unit: to };
  }
  const expr = s.replace(/%\s*(de|of)\s+/g, '%*').replace(/(\d|\))\s*[x×]\s*(?=\d|\()/g, '$1*').replace(/÷/g, '/').replace(/[=\s]+$/, '');
  // dates et numéros (12/05/2026, 06-12-34) : pas des calculs
  if (!/^[\d.\s+\-*/^()%]+$/.test(expr) || !/[\d)%]\s*[-+*/^]|%/.test(expr) || /^\d+([-/.])\d+(\1\d+)+$/.test(expr)) return null;
  try {
    const v = evalMath(expr);
    return Number.isFinite(v) ? { value: frNumber(v), unit: '' } : null;
  } catch {
    return null;
  }
}
