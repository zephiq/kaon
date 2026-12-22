/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, bouclier : compteur des éléments bloqués et son panneau.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Bouclier (comme l'ancien Kaon) : compteur de blocages par page et panneau ----------
// Compte les requêtes bloquées par uBlock (annulées par une extension) et par la protection contre le pistage,
// par onglet, avec le détail par domaine. Total conservé dans kaon.shield.total.
const { ContentBlockingAllowList } = ChromeUtils.importESModule('resource://gre/modules/ContentBlockingAllowList.sys.mjs');
const shield = { counts: new WeakMap(), total: Services.prefs.getIntPref('kaon.shield.total', 0), saveTimer: 0 };
const BLOCKED_STATUS = new Set([
  Components.results.NS_ERROR_TRACKING_URI,
  Components.results.NS_ERROR_FINGERPRINTING_URI,
  Components.results.NS_ERROR_CRYPTOMINING_URI,
  Components.results.NS_ERROR_SOCIALTRACKING_URI
].filter(Boolean));
const shieldObserver = {
  observe(subject) {
    try {
      const ch = subject.QueryInterface(Ci.nsIHttpChannel);
      if (ch.status === 0) return; // requête aboutie : jamais bloquée (un blocage donne toujours un code d'erreur)
      const li = ch.loadInfo;
      const byExt = li?.requestBlockingReason === Ci.nsILoadInfo.BLOCKING_REASON_EXTENSION_WEBREQUEST;
      if (!byExt && !BLOCKED_STATUS.has(ch.status)) return;
      const browser = li?.browsingContext?.top?.embedderElement;
      if (!browser) return;
      let c = shield.counts.get(browser);
      if (!c) shield.counts.set(browser, (c = { n: 0, hosts: {}, urls: new Set() }));
      // une ressource bloquée compte une fois (Firefox notifie parfois deux fois, le préchargement double les requêtes)
      if (c.urls.has(ch.URI.spec)) return;
      if (c.urls.size >= 3000) c.urls.clear(); // pages qui ne se rechargent jamais : mémoire bornée
      c.urls.add(ch.URI.spec);
      c.n++;
      const h = ch.URI.host.replace(/^www\./, '');
      c.hosts[h] = (c.hosts[h] || 0) + 1;
      // navigation privée : le total est écrit dans prefs.js, il ne doit pas en garder trace
      if (!browser.browsingContext?.usePrivateBrowsing) {
        shield.total++;
        shield.saveTimer ||= setTimeout(() => {
          shield.saveTimer = 0;
          Services.prefs.setIntPref('kaon.shield.total', shield.total);
        }, 300000);
      }
      // repeint l'onglet visible de la fenêtre (comparer les deux vues d'un même onglet n'est pas fiable)
      const win = Cu.waiveXrays(browser.ownerDocument.defaultView); // ownerGlobal n'est pas visible à travers le filtre
      if (win.gBrowser?.selectedBrowser === browser && !win.__kaonShieldPaint) win.__kaonShieldPaint = win.setTimeout(() => {
        win.__kaonShieldPaint = 0;
        paintShield(win);
      }, 200);
    } catch (e) {
      console.warn('[kaon] compteur du bouclier', e);
    }
  },
};
const shieldCount = (browser) => shield.counts.get(browser) || { n: 0, hosts: {} };
const isWeb = (b) => /^https?:/.test(b.currentURI.spec);
const siteAllowed = (win, b) => {
  try {
    return ContentBlockingAllowList.includes(b);
  } catch {
    return false;
  }
};

function paintShield(win) {
  const btn = win.document.getElementById('kaon-shield');
  if (!btn) return;
  const b = win.gBrowser.selectedBrowser, web = isWeb(b), off = !web || siteAllowed(win, b);
  const n = off ? 0 : shieldCount(b).n;
  btn.setAttribute('kaon-count', n > 99 ? '99+' : n ? String(n) : '');
  btn.toggleAttribute('kaon-off', off);
  btn.setAttribute('tooltiptext', !web ? 'Bouclier' : off ? 'Bouclier désactivé sur ce site' : `Bouclier : ${n} élément${n > 1 ? 's' : ''} bloqué${n > 1 ? 's' : ''} sur cette page`);
}

// préférence, nom dans KAON_LABELS (themes.js), explication
const SHIELD_OPTS = [
  ['ublock', 'ads', 'Bloque les publicités et le pistage sur tous les sites (uBlock Origin).'],
  ['dom.disable_open_during_load', 'popups', 'Fenêtres et changements de page non demandés.'],
  ['cookiebanners.service.mode', 'cookies', 'Répond « Tout refuser » à votre place.', 1, 0],
  ['privacy.fingerprintingProtection', 'finger', 'Brouille les informations qui permettent de vous reconnaître.'],
  ['dom.security.https_only_mode', 'https', 'Connexion sécurisée automatique.'],
];
async function openShield(win) {
  const d = win.document, H = (tag, cls, txt) => {
    const x = d.createElementNS(XHTML, tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  };
  let panel = d.getElementById('kaon-shield-panel');
  if (!panel) {
    panel = d.createXULElement('panel');
    panel.id = 'kaon-shield-panel';
    panel.setAttribute('type', 'arrow');
    panel.setAttribute('role', 'dialog');
    d.getElementById('mainPopupSet').append(panel);
  }
  const b = win.gBrowser.selectedBrowser, web = isWeb(b), allowed = web && siteAllowed(win, b);
  const ub = await AddonManager.getAddonByID('uBlock0@raymondhill.net');
  const active = web && !allowed && (ub?.isActive ?? false);
  const c = shieldCount(b), hosts = Object.entries(c.hosts).sort((x, y) => y[1] - x[1]);
  const box = H('div', 'ksh');
  // en-tête : site et protection sur ce site
  const head = H('div', 'ksh-head' + (active ? ' on' : ''));
  const info = H('div');
  info.append(H('b', '', web ? b.currentURI.host.replace(/^www\./, '') : 'Nouvel onglet'),
    H(
      'small',
      '',
      !web ? 'Page du navigateur' : !ub?.isActive ? 'Blocage désactivé partout' : allowed ? 'Protection contre le pistage désactivée sur ce site (uBlock reste actif)' : 'Protection activée'
    ));
  const site = H('input', 'ksw');
  site.type = 'checkbox';
  site.checked = web && !allowed;
  site.disabled = !web;
  site.title = 'Protection contre le pistage sur ce site';
  site.onchange = () => {
    // exception du site (protection contre le pistage de Kaon) ; la page est rechargée
    if (site.checked) ContentBlockingAllowList.remove(b);
    else ContentBlockingAllowList.add(b);
    shield.counts.delete(b);
    panel.hidePopup();
    win.setTimeout(() => b.reload(), 120);
  };
  head.append(H('span', 'ksh-ico'), info, site);
  box.append(head);
  if (web) {
    const count = H('div', 'ksh-count');
    const shown = active ? c.n : 0; // le pluriel suit le nombre affiché, pas le compteur caché quand le bouclier est coupé
    count.append(H('b', '', String(shown)), H('span', '', `élément${shown > 1 ? 's' : ''} bloqué${shown > 1 ? 's' : ''} sur cette page`));
    const list = H('div', 'ksh-list');
    list.hidden = true;
    for (const [h, n] of hosts.slice(0, 30)) {
      const r = H('div', 'ksh-host');
      r.append(H('span', '', h), H('b', '', String(n)));
      list.append(r);
    }
    if (hosts.length > 30) list.append(H('small', '', `et ${hosts.length - 30} autre(s) domaine(s)`));
    if (active && hosts.length) {
      const more = H('button', 'ksh-link', 'Détails');
      more.onclick = () => {
        list.hidden = !list.hidden;
        more.textContent = list.hidden ? 'Détails' : 'Masquer';
      };
      count.append(more);
    }
    box.append(count, list);
  }
  // éléments masqués à la main sur ce site
  if (canZap(b)) {
    const zaps = H('div', 'ksh-count'), hidden = H('div', 'ksh-list'), label = H('span'), see = H('button', 'ksh-link', 'Voir'), go = H('button', 'kgl-btn', 'Nettoyer la page');
    hidden.hidden = true;
    const draw = () => {
      const l = siteZaps(b);
      label.textContent = l.length ? `${l.length} masqué${l.length > 1 ? 's' : ''} sur tout le site` : 'Un bloc vous gêne ?'; // la règle vise le domaine : sous-domaines compris
      see.hidden = !l.length;
      if (!l.length) hidden.hidden = true;
      hidden.replaceChildren(...l.map((x) => {
        const r = H('div', 'ksh-host'), back = H('button', 'ksh-link', 'Remettre');
        back.setAttribute('aria-label', 'Remettre ' + x.l);
        back.onclick = () => {
          writeZaps(b, (all) => all.filter((y) => y.s !== x.s));
          draw();
        };
        r.title = x.s;
        r.append(H('span', '', x.l || x.s), back);
        return r;
      }));
    };
    see.onclick = () => {
      hidden.hidden = !hidden.hidden;
      see.textContent = hidden.hidden ? 'Voir' : 'Masquer';
    };
    go.title = 'Valable pour tout le site (' + siteDomain(b) + ' et ses sous-domaines)';
    go.onclick = () => {
      panel.hidePopup();
      startZap(win);
    };
    draw();
    zaps.append(label, see, go);
    box.append(zaps, hidden);
  }
  // options générales
  const reload = H('div', 'ksh-reload');
  reload.hidden = true;
  const rb = H('button', 'ksh-btn', 'Recharger');
  rb.onclick = () => {
    panel.hidePopup();
    b.reload();
  };
  reload.append(H('span', '', 'Rechargez la page pour appliquer.'), rb);
  const opts = H('div', 'ksh-opts');
  box.append(opts);
  for (const [k, id, sub, on, offv] of SHIELD_OPTS) {
    const title = themeLib().KAON_LABELS[id].name;
    const row = H('label', 'ksh-opt');
    const sw = H('input', 'ksw');
    sw.type = 'checkbox';
    if (k === 'ublock') {
      sw.checked = !!ub?.isActive;
      sw.disabled = !ub; // pas installé : l'interrupteur ne ferait rien (le message de la barre propose de réessayer l'installation)
      if (!ub) row.title = 'uBlock Origin n\'est pas installé';
    }
    else sw.checked = on !== undefined ? Services.prefs.getIntPref(k, 0) === on : Services.prefs.getBoolPref(k, false);
    sw.onchange = async () => {
      try {
        if (k === 'ublock') await (sw.checked ? ub?.enable() : ub?.disable());
        else if (on !== undefined) {
          Services.prefs.setIntPref(k, sw.checked ? on : offv);
          if (k === 'cookiebanners.service.mode') Services.prefs.setIntPref(k + '.privateBrowsing', sw.checked ? on : offv);
        }
        else {
          Services.prefs.setBoolPref(k, sw.checked);
          if (k === 'privacy.fingerprintingProtection') Services.prefs.setBoolPref(k + '.pbmode', sw.checked);
        }
      } catch (e) {
        Cu.reportError(e);
        sw.checked = !sw.checked;
        return;
      } // refusé : l'interrupteur reprend sa position
      reload.hidden = false;
    };
    const txt = H('span');
    const desc = H('small', '', sub);
    desc.id = 'ksh-d-' + k.replace(/\W/g, '-');
    sw.setAttribute('aria-label', title);
    sw.setAttribute('aria-describedby', desc.id);
    txt.append(H('b', '', title), desc);
    row.append(txt, sw);
    opts.append(row);
  }
  box.append(reload);
  const foot = H('div', 'ksh-foot');
  const settings = H('button', 'ksh-link', 'Réglages');
  settings.onclick = () => {
    panel.hidePopup();
    openReglages(win, 'confidentialite');
  };
  const boost = H('button', 'ksh-link', 'Personnaliser ce site');
  boost.hidden = !web || PrivateBrowsingUtils.isWindowPrivate(win); // en privé, openBoost() ne fait rien : pas de bouton muet
  boost.onclick = () => {
    panel.hidePopup();
    openBoost(win);
  };
  const links = H('div');
  links.append(boost, settings);
  foot.append(H('small', '', `${shield.total.toLocaleString('fr-FR')} bloqué${shield.total > 1 ? 's' : ''} au total`), links);
  box.append(foot);
  panel.replaceChildren(box);
  panel.openPopup(
    d.getElementById('kaon-shield') || d.getElementById('urlbar-container') || d.getElementById('nav-bar'),
    'bottomright topright',
    0,
    0,
    false
  );
}
function watchShield(win) {
  if (!win.gBrowser) return;
  win.gBrowser.addTabsProgressListener({
    onLocationChange(browser, progress, req, loc, flags) {
      if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) return;
      shield.counts.delete(browser); // nouvelle page : compteur à zéro
      if (win.gBrowser.selectedBrowser === browser) paintShield(win);
    },
  });
  win.gBrowser.tabContainer.addEventListener('TabSelect', () => paintShield(win));
  paintShield(win);
}
