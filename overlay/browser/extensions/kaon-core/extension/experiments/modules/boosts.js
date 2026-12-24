/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, Boosts : CSS personnel par site.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Personnalisation par site (comme les Boosts d'Arc) ----------
// kaon.boosts : { "domaine": { css, on } }. Une seule feuille utilisateur (@-moz-document domain(...)), refaite à chaque changement.
let boostURI = null;
function boostsList() {
  try {
    const o = JSON.parse(Services.prefs.getStringPref('kaon.boosts', '{}'));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
function applyBoosts() {
  const sss = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
  if (boostURI && sss.sheetRegistered(boostURI, sss.USER_SHEET)) sss.unregisterSheet(boostURI, sss.USER_SHEET);
  boostURI = null;
  const css = [logic().boostSheet(boostsList()), logic().zapSheet(zapList())].filter(Boolean).join('\n');
  if (!css) return;
  boostURI = Services.io.newURI('data:text/css;charset=utf-8,' + encodeURIComponent(css));
  sss.loadAndRegisterSheet(boostURI, sss.USER_SHEET);
}
const siteDomain = (b) => {
  try {
    return /^https?$/.test(b.currentURI.scheme) ? b.currentURI.host.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};
function openBoost(win) {
  const d = win.document, dom = siteDomain(win.gBrowser.selectedBrowser);
  // fenêtre privée : le site serait écrit dans prefs.js
  if (!dom || d.getElementById('kaon-boost') || PrivateBrowsingUtils.isWindowPrivate(win)) return;
  const H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  const cur = boostsList()[dom] || { css: '', on: true };
  const back = H('div');
  back.id = 'kaon-boost';
  back.className = 'k-veil kaon-boost';
  const box = H('div', 'kbo-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-labelledby', 'kaon-boost-t');
  const h = H('b', 'kbo-title', 'Personnaliser ' + dom);
  h.id = 'kaon-boost-t';
  const help = H('small', 'kbo-msg', 'CSS appliqué à toutes les pages de ce site. Exemple : body { font-size: 18px !important }. « !important » passe devant le style du site.');
  const ta = H('textarea', 'kbo-css');
  ta.value = cur.css;
  ta.spellcheck = false;
  ta.setAttribute('aria-label', 'CSS pour ' + dom);
  const row = H('div', 'kbo-row');
  const save = H('button', 'kgl-btn kbo-main', 'Enregistrer'),
    toggle = H('button', 'kgl-btn', cur.on === false ? 'Activer' : 'Désactiver'),
    del = H('button', 'kgl-btn', 'Supprimer'),
    close = H('button', 'kgl-btn', 'Fermer');
  toggle.hidden = del.hidden = !boostsList()[dom];
  row.append(save, toggle, del, close);
  box.append(h, help, ta, row);
  back.append(box);
  d.documentElement.append(back);
  const done = () => {
    closeLayer(win, back);
    win.gBrowser.selectedBrowser.focus();
  };
  const write = (fn) => {
    const l = boostsList();
    fn(l);
    Services.prefs.setStringPref('kaon.boosts', JSON.stringify(l));
  };
  save.onclick = () => {
    const css = ta.value.trim();
    // adresse que @-moz-document domain() ne sait pas viser (IPv6, nom sans point) : message plutôt qu'un réglage sans effet
    if (css && !logic().okDomain(dom)) {
      help.textContent = 'Ce site (adresse ' + dom + ') ne peut pas être personnalisé.';
      return;
    }
    if (css && !logic().okCss(css)) {
      help.textContent = 'CSS refusé : accolades non équilibrées, commentaire ou chaîne non fermé, barre oblique inverse hors d\'une chaîne ou règle @import / @namespace.';
      return;
    }
    write((l) => {
      if (css) l[dom] = { css, on: true };
      else delete l[dom];
    });
    done();
  };
  toggle.onclick = () => {
    write((l) => {
      if (l[dom]) l[dom].on = l[dom].on === false;
    });
    done();
  };
  del.onclick = () => {
    write((l) => {
      delete l[dom];
    });
    done();
  };
  close.onclick = done;
  back.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      done();
    }
  };
  back.onmousedown = (e) => {
    if (e.target === back && ta.value === cur.css) done(); // un clic à côté ne jette pas le texte tapé
  };
  ta.focus();
}
