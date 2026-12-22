'use strict';
// Description de tous les réglages de Kaon et fabrication de leurs lignes : partagé par la page Réglages (reglages.js) et le panneau rapide (qs.js).
// Chaque ligne lit et écrit directement la préférence du navigateur ; sync(p) la remet à jour quand une préférence change ailleurs.
/* global KAON_THEMES, KAON_ACCENTS, KaonTheme */
/* exported K, REGLAGES, buildRow, buildAccents, readPrefs, el, icon */
const K = browser.kaon;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== undefined && k !== null)); return n; };
// dessins 24×24 au trait ; contenu fixe, jamais une donnée
const icon = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return t.content.firstChild; };

// type : toggle (on/off = valeurs si ce n'est pas un booléen), addon, select, seg, dns
const REGLAGES = {
  session: { type: 'toggle', pref: 'browser.startup.page', on: 3, off: 1, name: 'Rouvrir mes onglets au démarrage', desc: 'Kaon reprend là où vous vous êtes arrêté.' },
  suggest: { type: 'toggle', pref: 'browser.search.suggest.enabled', name: 'Suggestions de recherche', desc: 'Le moteur propose des recherches pendant que vous tapez.' },
  dlDir: { type: 'toggle', pref: 'browser.download.useDownloadDir', name: 'Enregistrer sans demander', desc: "Sinon, Kaon demande l'emplacement à chaque fichier." },
  pipBtn: { type: 'toggle', pref: 'media.videocontrols.picture-in-picture.video-toggle.enabled', name: "Bouton d'incrustation sur les vidéos", desc: 'Sort une vidéo dans une petite fenêtre toujours visible.' },

  model3d: { type: 'toggle', pref: 'kaon.model3d.enabled', name: 'Télécharger les modèles 3D', desc: "Un bouton apparaît dans la barre d'adresse sur les pages qui en affichent. Les modèles protégés ne sont pas pris." },

  toolbar: { type: 'seg', pref: 'kaon.theme.tb', def: 'plain', theme: true, name: "Barre d'outils", options: [['plain', 'Unie'], ['tinted', 'Teintée'], ['gradient', 'Dégradée']] },
  newtab: { type: 'select', pref: 'kaon.theme.nt', def: 'theme', theme: true, name: "Fond de l'accueil", options: [['theme', 'Selon le thème'], ['glow', 'Halo'], ['solid', 'Uni'], ['grad', 'Dégradé'], ['mesh', 'Maillage'], ['grain', 'Grain'], ['image', 'Mon image']], desc: "Votre image se choisit avec Personnaliser, sur la page d'accueil." },
  radius: { type: 'seg', pref: 'kaon.theme.radius', def: 8, theme: true, name: 'Arrondis', options: [[3, 'Nets'], [8, 'Doux'], [12, 'Ronds'], [18, 'Bulle']] },
  density: { type: 'seg', pref: 'browser.uidensity', def: 0, name: 'Densité', options: [[1, 'Compacte'], [0, 'Normale'], [2, 'Aérée']] },
  darkSites: { type: 'toggle', pref: 'kaon.forceDark', name: 'Sites en sombre', desc: "Affiche la version sombre des sites qui en ont une. Les autres ne changent pas." },

  themeAuto: { type: 'toggle', pref: 'kaon.theme.auto', theme: true, name: 'Clair et sombre automatiques', desc: 'Suit le mode de Windows : un thème pour le jour, un autre pour la nuit.' },
  motion: { type: 'seg', pref: 'kaon.ui.motion', def: 'normal', theme: true, name: 'Animations', options: [['normal', 'Normales'], ['less', 'Discrètes'], ['none', 'Aucune']] },
  tabShape: { type: 'seg', pref: 'kaon.ui.tabShape', def: 'normal', name: 'Forme des onglets', options: [['normal', 'Arrondis'], ['pill', 'Pilule'], ['square', 'Droits']] },

  textSize: { type: 'seg', pref: 'kaon.ui.textSize', def: 'normal', theme: true, name: 'Taille du texte', options: [['small', 'Petite'], ['normal', 'Normale'], ['large', 'Grande']] },
  ntpTiles: { type: 'seg', pref: 'kaon.ntp.tiles', def: 'normal', theme: true, name: 'Taille des raccourcis', options: [['small', 'Petite'], ['normal', 'Normale'], ['large', 'Grande']] },
  ntpToplinks: { type: 'toggle', pref: 'kaon.ntp.toplinks', theme: true, name: 'Liens du haut', desc: 'Proton Mail et Images, en haut à droite.' },
  ntpClock: { type: 'toggle', pref: 'kaon.ntp.clock', theme: true, name: 'Horloge', desc: "L'heure, discrète, en haut à gauche." },

  bookmarks: { type: 'toggle', pref: 'browser.toolbars.bookmarks.visibility', on: 'always', off: 'never', name: 'Barre de favoris' },
  barBottom: { type: 'toggle', pref: 'kaon.ui.toolbarBottom', name: "Barre d'outils en bas" },
  vtabs: { type: 'toggle', pref: 'sidebar.verticalTabs', name: 'Onglets verticaux', desc: 'Les onglets passent sur le côté ; la barre s\'agrandit au survol.' },
  sideRight: { type: 'toggle', pref: 'sidebar.position_start', on: false, off: true, name: 'Barre latérale à droite' },
  sleep: { type: 'toggle', pref: 'kaon.sleep.enabled', name: 'Mettre les onglets inactifs en veille', desc: 'Libère de la mémoire ; ils se rechargent quand vous y revenez.' },
  sleepMin: { type: 'select', pref: 'kaon.sleep.minutes', def: 30, name: 'Mettre en veille après', options: [[10, '10 minutes'], [30, '30 minutes'], [60, '1 heure'], [120, '2 heures']], needs: 'kaon.sleep.enabled' },
  archive: { type: 'select', pref: 'kaon.archive.hours', def: 0, name: 'Fermer les onglets oubliés', desc: 'Jamais ceux épinglés, sonores ou en cours de saisie. Ctrl+Maj+T pour les rouvrir.', options: [[0, 'Jamais'], [12, 'Après 12 heures'], [24, 'Après 1 jour'], [168, 'Après 7 jours']] },

  ads: { type: 'addon', addon: 'uBlock0@raymondhill.net', name: 'Bloqueur de pubs', desc: 'uBlock Origin bloque les publicités et les scripts espions. Les pages chargent plus vite.' },
  tracking: { type: 'toggle', pref: 'browser.contentblocking.category', on: 'strict', off: 'standard', name: 'Anti-pistage strict', desc: "Bloque les traqueurs connus et isole les cookies de chaque site. Quelques sites peuvent mal fonctionner." },
  finger: { type: 'toggle', pref: 'privacy.fingerprintingProtection', name: 'Anti-empreinte', desc: 'Brouille les détails (écran, polices, carte graphique) qui permettent de vous reconnaître sans cookie.' },
  links: { type: 'toggle', pref: 'privacy.query_stripping.enabled', name: 'Nettoyer les liens', desc: 'Retire les identifiants de pistage des adresses, comme « fbclid ».' },
  popups: { type: 'toggle', pref: 'dom.disable_open_during_load', name: 'Bloquer les pop-ups' },
  https: { type: 'toggle', pref: 'dom.security.https_only_mode', name: 'HTTPS uniquement', desc: "Kaon vous prévient avant d'ouvrir un site dont la connexion n'est pas chiffrée." },
  dns: { type: 'dns', pref: 'network.trr.uri', name: 'DNS chiffré', desc: "Votre fournisseur d'accès ne voit plus le nom des sites que vous visitez.", options: [['off', 'Désactivé'], ['https://mozilla.cloudflare-dns.com/dns-query', 'Cloudflare'], ['https://dns.quad9.net/dns-query', 'Quad9'], ['https://dns.mullvad.net/dns-query', 'Mullvad']] },
  webrtc: { type: 'toggle', pref: 'media.peerconnection.ice.no_host', name: "Masquer l'adresse IP locale", desc: "Les sites d'appels vidéo ne voient pas l'adresse de votre ordinateur sur votre réseau." },
  passwords: { type: 'toggle', pref: 'signon.rememberSignons', name: "Proposer d'enregistrer les mots de passe" },
  clearExit: { type: 'toggle', pref: 'privacy.sanitize.sanitizeOnShutdown', name: 'Tout effacer à la fermeture', desc: 'Historique, cookies et cache. Vous serez déconnecté de vos sites.' },

  torSafest: { type: 'toggle', pref: 'kaon.tor.safest', name: 'Mode le plus sûr', desc: 'Coupe JavaScript. Protège beaucoup, mais beaucoup de sites ne marchent plus.' },
  torRtc: { type: 'toggle', pref: 'kaon.tor.nowebrtc', name: 'Couper WebRTC', desc: 'Les appels vidéo peuvent révéler votre vraie adresse IP, même avec Tor.' },
  torUtc: { type: 'toggle', pref: 'kaon.tor.utc', name: 'Heure universelle (UTC)', desc: 'Les sites ne devinent pas votre pays grâce à votre fuseau horaire.' },
  torLang: { type: 'toggle', pref: 'kaon.tor.lang', name: "Demander les sites en anglais", desc: "Comme la plupart des utilisateurs de Tor : vous passez inaperçu." },
  torBox: { type: 'toggle', pref: 'kaon.tor.letterbox', name: 'Arrondir la taille de la page', desc: 'La taille exacte de votre fenêtre est presque unique ; arrondie, elle ne vous trahit plus.' },

  gpu: { type: 'toggle', pref: 'layers.acceleration.disabled', on: false, off: true, name: 'Accélération graphique', desc: "Utilise la carte graphique. À couper seulement si l'affichage a des défauts." },
  overlay: { type: 'toggle', pref: 'gfx.webrender.dcomp-video-hw-overlay-win', name: 'Affichage direct des vidéos', desc: 'Plus économe, mais peut figer les vidéos avec certaines cartes NVIDIA.' },
};
const ALL_PREFS = [...new Set([...Object.values(REGLAGES).map((r) => r.pref).filter(Boolean), 'network.trr.mode', 'privacy.trackingprotection.enabled', 'kaon.accent', 'kaon.theme', 'kaon.version', 'kaon.themes.custom', 'kaon.theme.light', 'kaon.theme.dark', 'kaon.theme.systemDark', 'kaon.theme.draft', 'kaon.spaces', 'kaon.ntp.message'])];
const readPrefs = () => K.getPrefs(ALL_PREFS);

let rowId = 0;
// p : valeurs lues ; changed(pref, valeur, theme) : prévenir la page après écriture
function buildRow(key, changed) {
  const r = REGLAGES[key], id = 'r' + ++rowId;
  const row = el('div', { className: 'item' }); row.dataset.key = key;
  const name = el(['toggle', 'addon', 'select', 'dns'].includes(r.type) ? 'label' : 'span', { className: 'name', textContent: r.name });
  const desc = r.desc && el('span', { className: 'desc', id: id + 'd', textContent: r.desc });
  row.append(el('div', { className: 'txt' }, name, desc));
  // l'écriture échoue : la ligne reprend sa vraie valeur
  const write = async (v, pref = r.pref) => { try { await K.setPref(pref, v); await changed(pref, v, r.theme); } catch (e) { console.error(e); changed(); } };
  let ctl;
  if (r.type === 'toggle' || r.type === 'addon') {
    ctl = el('input', { type: 'checkbox', id }); name.htmlFor = id;
    const on = r.on ?? true, off = r.off ?? false;
    if (r.type === 'addon') {
      const paint = async () => { const s = await K.getAddonEnabled(r.addon); ctl.checked = !!s; ctl.disabled = s === null; };
      ctl.onchange = async () => { try { await K.setAddonEnabled(r.addon, ctl.checked); } finally { changed(); } };
      row.sync = paint;
    } else {
      ctl.onchange = () => write(ctl.checked ? on : off);
      row.sync = (p) => {
        ctl.checked = p[r.pref] === on;
        // Firefox passe la catégorie à « custom » dès qu'un réglage lié change : le blocage des traqueurs reste actif
        if (key === 'tracking' && p[r.pref] === 'custom') ctl.checked = !!p['privacy.trackingprotection.enabled'];
      };
    }
    row.classList.add('click');
    row.onclick = (e) => { if (!e.target.closest('label, input, button, a')) ctl.click(); };
  } else if (r.type === 'select' || r.type === 'dns') {
    ctl = el('select', { id }, ...r.options.map(([v, l]) => new Option(l, v))); name.htmlFor = id;
    if (r.type === 'dns') {
      ctl.onchange = async () => { if (ctl.value !== 'off') await write(ctl.value); await write(ctl.value === 'off' ? 5 : 2, 'network.trr.mode'); };
      row.sync = (p) => {
        const uri = p[r.pref], on = ![0, 5].includes(p['network.trr.mode']) && !!uri;
        if (on && ![...ctl.options].some((o) => o.value === uri)) ctl.add(new Option(uri, uri)); // serveur choisi ailleurs : affiché tel quel
        ctl.value = on ? uri : 'off';
      };
    } else {
      ctl.onchange = () => write(typeof r.def === 'number' ? +ctl.value : ctl.value);
      row.sync = (p) => { ctl.value = String(p[r.pref] ?? r.def); if (r.needs) ctl.disabled = !p[r.needs]; };
    }
  } else {
    ctl = el('div', { className: 'seg' }, ...r.options.map(([v, l]) => { const b = el('button', { type: 'button', textContent: l, onclick: () => write(v) }); b.dataset.v = v; return b; }));
    ctl.setAttribute('role', 'group'); ctl.setAttribute('aria-label', r.name);
    row.sync = (p) => {
      const on = () => ctl.querySelector('[aria-pressed="true"]'), old = on(), from = KaonTheme.place(old);
      for (const b of ctl.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(p[r.pref] || r.def)));
      if (on() !== old) KaonTheme.slide(from, on());
    };
  }
  if (desc) ctl.setAttribute('aria-describedby', desc.id);
  row.append(ctl);
  return row;
}
// pastilles d'accent ; la première rend l'accent du thème
function buildAccents(changed) {
  const box = el('div', { className: 'swatches' }); box.setAttribute('role', 'group'); box.setAttribute('aria-label', "Couleur d'accent");
  const set = async (c) => { await K.setPref('kaon.accent', c); changed('kaon.accent', c, true); };
  const add = (c, label) => { const b = el('button', { type: 'button', className: 'swatch', title: label, onclick: () => set(c) }); b.dataset.c = c || ''; b.setAttribute('aria-label', label); box.append(b); return b; };
  const own = add(null, 'Accent du thème');
  for (const [c, n] of KAON_ACCENTS) add(c, n).style.setProperty('--c', c);
  box.sync = (p) => {
    const draft = !!p['kaon.theme.draft'], t = draft ? KaonTheme.tokens(p) : KaonTheme.all(p).find((x) => x.id === p[KaonTheme.themeSlot(p)]) || KAON_THEMES[0];
    const theme = t.accent.toLowerCase(), cur = draft ? '' : (p['kaon.accent'] || '').toLowerCase();
    own.style.setProperty('--c', t.accent);
    for (const b of box.querySelectorAll('.swatch')) {
      b.hidden = b !== own && b.dataset.c === theme;
      b.setAttribute('aria-pressed', String(b.dataset.c === cur || (b === own && cur === theme)));
    }
  };
  return box;
}
