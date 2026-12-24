/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, flèches de disposition, déplacement animé des barres, mode compact.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// ---------- Flèches à gauche des boutons de la fenêtre : barre d'outils en haut/en bas, barre latérale à gauche/à droite ----------
// Changement animé (transition de vue) ; les attributs de la racine orientent les flèches.
function layoutAttrs(win) {
  hideKaonUrls(win); // appelé dès la préparation de chaque fenêtre ; sans effet les fois suivantes
  const r = win.document.documentElement;
  r.toggleAttribute('kaon-tb-bottom', Services.prefs.getBoolPref('kaon.ui.toolbarBottom', false));
  r.toggleAttribute('kaon-vt', Services.prefs.getBoolPref('sidebar.verticalTabs', false));
  r.toggleAttribute('kaon-side-right', !Services.prefs.getBoolPref('sidebar.position_start', true));
}
// Déplacement animé (physique) : la barre d'outils tombe en bas (ou remonte), la barre latérale traverse la fenêtre.
// Les éléments restent collés un instant (fils de colle), se décrochent, s'étirent, puis tremblent en gelée à l'arrivée.
// Mesure avant / bascule du réglage (Firefox replace tout aussitôt) / mesure après, puis on anime l'écart. Couleurs : thème Kaon.
function animOverlay(win) {
  const d = win.document, W = win.innerWidth, H = win.innerHeight;
  let ov = win.__kaonOverlay;
  if (!ov) {
    const svg = d.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('style', 'position:fixed;width:0;height:0');
    svg.innerHTML = '<filter id="kaon-goo" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/><feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"/></filter>';
    const cv = d.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
    cv.setAttribute('style', 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;filter:url(#kaon-goo);opacity:.5');
    d.documentElement.append(svg, cv);
    ov = win.__kaonOverlay = { cv, tx: cv.getContext('2d'), W: 0, H: 0 };
  }
  if (ov.W !== W || ov.H !== H) { // taille de la fenêtre changée : nouvelle surface (rare)
    const res = 0.5 * (win.devicePixelRatio || 1);
    ov.cv.width = Math.ceil(W * res);
    ov.cv.height = Math.ceil(H * res);
    ov.cv.style.width = W + 'px';
    ov.cv.style.height = H + 'px';
    ov.tx.setTransform(res, 0, 0, res, 0, 0);
    ov.tx.lineCap = 'round';
    ov.W = W;
    ov.H = H;
  }
  return ov;
}
// préparé à l'avance, quand la fenêtre est au repos : le premier clic n'a rien à construire
function warmAnimOverlay(win) {
  // un point à peine dessiné (effacé par l'effet, donc invisible) oblige la carte graphique à préparer l'effet liquide maintenant
  const go = () => {
    try {
      const ov = animOverlay(win);
      ov.tx.fillStyle = 'rgba(0,0,0,.3)';
      ov.tx.beginPath();
      ov.tx.arc(ov.W - 4, ov.H - 4, 3, 0, 6.283);
      ov.tx.fill();
      ov.cv.style.display = '';
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
        if (!win.__kaonAnim) {
          ov.tx.clearRect(0, 0, ov.W, ov.H);
          ov.cv.style.display = 'none';
        }
      }));
    } catch (e) {
      Cu.reportError(e);
    }
  };
  if (win.requestIdleCallback) win.requestIdleCallback(go, { timeout: 4000 });
  else win.setTimeout(go, 1500);
}

// une exception pendant la préparation remet tout en place : __kaonAnim ne reste jamais bloqué
function moveBarAnimated(win, pref, def) {
  try {
    moveBar(win, pref, def);
  } catch (e) {
    Cu.reportError(e);
    if (win.__kaonAnim) win.__kaonAnimStop?.();
  }
}
function moveBar(win, pref, def) {
  const d = win.document, root = d.documentElement;
  const flip = () => Services.prefs.setBoolPref(pref, !Services.prefs.getBoolPref(pref, def));
  if (win.matchMedia('(prefers-reduced-motion: reduce)').matches || Services.prefs.getStringPref('kaon.ui.motion', 'normal') !== 'normal') return flip();
  if (win.__kaonAnim) win.__kaonAnimStop?.();
  const side = pref === 'sidebar.position_start';
  const hostEl = d.getElementById(side ? 'sidebar-container' : 'navigator-toolbox'), page = d.getElementById('tabbrowser-tabbox');
  const vis = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  if (!hostEl || !vis(hostEl)) return flip();
  const pageBefore = page?.getBoundingClientRect(), before = hostEl.getBoundingClientRect();
  flip();
  const hb = hostEl.getBoundingClientRect(), d0 = side ? before.left - hb.left : before.top - hb.top;
  if (Math.abs(d0) < 4) return;
  const els = (side ? [...d.querySelectorAll('#vertical-tabs .tabbrowser-tab:not([hidden]), #vertical-tabs #tabs-newtab-button')]
    : [...hostEl.querySelectorAll('.customization-target > *, .titlebar-buttonbox-container')]).filter(vis);
  win.__kaonAnim = true;
  win.__kaonAnimStop = () => { // remplacé par finish() une fois l'animation prête
    win.__kaonAnim = false;
    win.__kaonAnimStop = null;
    for (const e of [hostEl, ...els]) {
      e.style.transform = '';
      e.style.transformOrigin = '';
    }
    hostEl.style.position = '';
    hostEl.style.zIndex = '';
    if (page) {
      page.style.transition = '';
      page.style.transform = '';
    }
    const o = win.__kaonOverlay;
    if (o) {
      o.tx.clearRect(0, 0, o.W, o.H);
      o.cv.style.display = 'none';
    }
  };
  const cs = win.getComputedStyle(root),
    ACC = cs.getPropertyValue('--k-accent').trim() || '#f6c33c',
    BAR = cs.getPropertyValue('--k-s3').trim() || '#272732';
  const dist = Math.abs(d0), sc = Math.sqrt(Math.max(1, dist / 344)), A = Math.max(2600, 3.6 * dist), dir = -Math.sign(d0);
  const mode = side ? 'throw' : dir > 0 ? 'fall' : 'push', ax = side ? 'X' : 'Y';
  // calque de dessin (traînée liquide et fils) au-dessus de la fenêtre, préparé à l'avance et réutilisé
  const ov = animOverlay(win), cv = ov.cv, tx = ov.tx, W = ov.W, H = ov.H;
  tx.clearRect(0, 0, W, H);
  cv.style.display = '';
  // l'hôte passe au-dessus de la page pendant le trajet ; la page glisse avec un léger ressort
  hostEl.style.position = 'relative';
  hostEl.style.zIndex = '10';
  if (page && pageBefore) {
    const pa = page.getBoundingClientRect();
    page.style.transition = 'none';
    page.style.transform = `translate(${pageBefore.left - pa.left}px,${pageBefore.top - pa.top}px)`;
    page.getBoundingClientRect();
    page.style.transition = 'transform .6s cubic-bezier(.3,1.15,.5,1) .18s';
    page.style.transform = '';
  }
  const cx = hb.left + hb.width / 2, tFall = Math.sqrt(2 * dist / A);
  const host = {
    d: d0,
    v: 0,
    th: 0,
    w: mode === 'fall' ? (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.008) / tFall : 0,
    hw: hb.width / 2,
    I: hb.width * hb.width / 12,
    j: 0,
    jt: 9,
    done: false
  };
  const items = els.map((el) => {
    const r = el.getBoundingClientRect(),
      along = side ? (r.top - hb.top) / Math.max(1, hb.height) : (r.left - hb.left) / Math.max(1, hb.width);
    const vt = (0.72 + Math.random() * 0.3) * Math.sqrt(2 * A * dist);
    return { el, r, xi: r.left + r.width / 2 - cx, d: d0, v: 0, th: 0, c: A / (vt * vt), stuck: mode !== 'push', set: false, snap: 0, j: 0, jt: 9,
      L: (22 + along * 70 + Math.random() * 40) * sc * 0.6, ph: Math.random() * 6.3, fl: 4 + Math.random() * 4, rr: 0, u: 0, k: 260 + Math.random() * 220 };
  });
  const jel = (o, dt) => {
    o.jt += dt;
    return o.j * Math.exp(-o.jt * 7) * Math.cos(o.jt * 26);
  };
  const step = (dt) => {
    const v0 = host.v;
    if (!host.done) {
      host.v += A * dir * dt;
      host.d += host.v * dt;
      if (mode === 'fall') {
        host.th += host.w * dt;
        for (const xi of [-host.hw, host.hw]) { // un coin touche le sol, puis l'autre
          const yi = host.d + xi * Math.sin(host.th);
          if (yi > 0) {
            const vi = host.v + host.w * xi * Math.cos(host.th);
            if (vi > 0) {
              const e = vi > 500 * sc ? 0.12 : 0, jj = (1 + e) * vi / (1 + xi * xi / host.I);
              host.v -= jj;
              host.w -= jj * xi / host.I;
              host.j = Math.min(0.05, vi / (26000 * sc));
              host.jt = 0;
            }
            host.d -= yi;
          }
        }
        const yl = host.d - host.hw * Math.sin(host.th), yr = host.d + host.hw * Math.sin(host.th);
        if (yl > -2 && yr > -2 && Math.abs(host.v) < 90 * sc && Math.abs(host.w * host.hw) < 90 * sc)
          Object.assign(host, { done: true, d: 0, v: 0, th: 0, w: 0 });
      } else if (host.d * dir >= 0) {
        host.j = Math.min(side ? 0.12 : 0.05, Math.abs(host.v) / (16000 * sc));
        host.jt = 0;
        Object.assign(host, { done: true, d: 0, v: 0 });
      }
    }
    const ah = (host.v - v0) / dt;
    for (const it of items) {
      if (mode === 'push') { // remontée : éléments retenus par des ressorts
        it.u += (-ah - it.k * it.rr - 2 * 0.4 * Math.sqrt(it.k) * it.u) * dt;
        it.rr += it.u * dt;
        const lim = 30 * sc;
        if (Math.abs(it.rr) > lim) {
          it.rr = Math.sign(it.rr) * lim;
          it.u *= -0.2;
        }
        continue;
      }
      const s = host.d + (mode === 'fall' ? it.xi * Math.sin(host.th) : 0),
        vs = host.v + (mode === 'fall' ? host.w * it.xi * Math.cos(host.th) : 0);
      it.snap = Math.max(0, it.snap - dt * 7);
      if (it.stuck) {
        const gap = (s - it.d) * dir;
        if (gap > it.L) {
          it.stuck = false;
          it.snap = 1;
          it.v = dir * Math.min(1100 * sc, gap * 9);
        } else continue;
      }
      if (it.set) {
        it.d = s;
        it.v = vs;
        it.th += ((mode === 'fall' ? host.th : 0) - it.th) * Math.min(1, dt * 18);
        continue;
      }
      it.v += (A * dir - it.c * it.v * Math.abs(it.v)) * dt;
      it.d += it.v * dt;
      it.ph += dt * it.fl;
      it.th = Math.sin(it.ph) * 0.08 * Math.min(1, Math.abs(it.v) / (900 * sc));
      if ((it.d - s) * dir > 0) {
        const rv = (it.v - vs) * dir;
        if (rv > 0) {
          it.j = Math.min(0.28, rv / (3800 * sc));
          it.jt = 0;
          it.set = true;
        } it.d = s;
      }
    }
  };
  const done = () => host.done && items.every((i) => mode === 'push' ? Math.abs(i.rr) < 0.4 && Math.abs(i.u) < 6 : i.set && Math.abs(i.th) < 0.002);
  const finish = () => {
    win.__kaonAnim = false;
    win.__kaonAnimStop = null;
    stopped = true;
    tx.clearRect(0, 0, W, H);
    cv.style.display = 'none';
    for (const e of [hostEl, ...els]) {
      e.style.transform = '';
      e.style.transformOrigin = '';
    }
    hostEl.style.position = '';
    hostEl.style.zIndex = '';
    if (page) {
      page.style.transition = '';
      page.style.transform = '';
    }
  };
  const lead = dir > 0 ? (side ? '100% 50%' : '50% 100%') : (side ? '0% 50%' : '50% 0%'),
    trail = dir > 0 ? (side ? '0% 50%' : '50% 0%') : (side ? '100% 50%' : '50% 100%');
  let last = win.performance.now(), T = 0, stopped = false;
  win.__kaonAnimStop = () => finish();
  const frame = (now) => {
    if (stopped) return;
    try {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      T += dt;
      const n = Math.ceil(dt / 0.005);
      for (let i = 0; i < n; i++) step(dt / n);
      tx.globalCompositeOperation = 'destination-out';
      tx.fillStyle = `rgba(0,0,0,${Math.min(1, 12 * dt).toFixed(3)})`;
      tx.fillRect(0, 0, W, H);
      tx.globalCompositeOperation = 'source-over';
      const hj = jel(host, dt);
      let wob = Math.abs(hj) > 0.002;
      const st = mode === 'throw' && !host.done ? Math.min(0.5, Math.abs(host.v) / (3200 * sc)) : 0,
        hs = (1 + st) * (1 - hj),
        hv = (1 / Math.sqrt(1 + st)) * (1 + hj * 0.35);
      hostEl.style.transformOrigin = host.done ? lead : trail;
      hostEl.style.transform = side ? `translateX(${host.d}px) scale(${hs},${hv})` : `translateY(${host.d}px) rotate(${host.th}rad) scale(${1 + hj * 0.5},${1 - hj})`;
      if (Math.abs(host.v) > 200 * sc) { // traînée de la barre (couleur des surfaces du thème)
        tx.fillStyle = BAR;
        if (side) {
          const tw = 14 + st * 30;
          tx.fillRect(dir > 0 ? hb.left + host.d - tw * 0.4 : hb.right + host.d - tw * 0.6, hb.top + 6, tw, hb.height - 12);
        }
        else tx.fillRect(hb.left, dir > 0 ? hb.top + host.d - 4 : hb.bottom + host.d - 10, hb.width, 14);
      }
      tx.strokeStyle = ACC;
      tx.fillStyle = ACC;
      for (const it of items) {
        const r = it.r, ccx = r.left + r.width / 2, ccy = r.top + r.height / 2, rad = Math.min(r.width, r.height);
        if (mode === 'push') {
          const g = Math.min(0.4, Math.abs(it.u) / (1400 * sc)), a = 1 + g, b = 1 / Math.sqrt(a);
          it.el.style.transform = `translateY(${it.rr}px) scale(${b},${a})`;
          if (Math.abs(it.rr) > 3) {
            tx.lineWidth = Math.max(1.5, rad * 0.4 * (1 - Math.min(0.7, Math.abs(it.rr) / 60)));
            tx.beginPath();
            tx.moveTo(ccx, ccy + host.d);
            tx.lineTo(ccx, ccy + host.d + it.rr);
            tx.stroke();
          }
          if (Math.abs(it.rr) > 0.4 || Math.abs(it.u) > 6) wob = true;
          continue;
        }
        const s = host.d + (mode === 'fall' ? it.xi * Math.sin(host.th) : 0), loc = it.d - s;
        let sx = 1, sy = 1, org = '50% 50%';
        const at = (p) => side ? [ccx + p, ccy] : [ccx, ccy + p];
        if (it.stuck) { // collé : étiré vers la barre, relié par un fil
          const g = Math.min(0.55, (-loc * dir) / (200 * sc));
          if (side) {
            sx = 1 + g;
            sy = 1 / Math.sqrt(sx);
          } else {
            sy = 1 + g;
            sx = 1 / Math.sqrt(sy);
          } org = trail;
          tx.lineWidth = Math.max(1.5, rad * 0.42 * (1 - Math.min(0.75, (-loc * dir) / (150 * sc))));
          tx.beginPath();
          tx.moveTo(...at(it.d));
          tx.lineTo(...at(s));
          tx.stroke();
        } else if (!it.set) { // en vol : allongé, petite goutte derrière
          const g = Math.min(0.45, Math.abs(it.v) / (2800 * sc));
          if (side) {
            sx = 1 + g;
            sy = 1 / Math.sqrt(sx);
          } else {
            sy = 1 + g;
            sx = 1 / Math.sqrt(sy);
          }
          if (Math.abs(it.v) > 200 * sc) {
            const [bx, by] = at(it.d - dir * rad * 0.25);
            tx.beginPath();
            tx.arc(bx, by, rad * 0.3, 0, 6.283);
            tx.fill();
          }
        }
        if (it.snap > 0) {
          tx.lineWidth = Math.max(1.5, rad * 0.3 * it.snap);
          tx.beginPath();
          tx.moveTo(...at(it.d));
          tx.lineTo(...at(it.d - dir * it.snap * 40 * sc));
          tx.stroke();
        }
        if (it.set) {
          const ij = jel(it, dt);
          if (Math.abs(ij) > 0.002) wob = true;
          if (side) {
            sx = 1 - ij;
            sy = 1 + ij * 0.7;
          } else {
            sx = 1 + ij * 0.7;
            sy = 1 - ij;
          } org = lead;
        }
        it.el.style.transformOrigin = org;
        const rot = it.th - (mode === 'fall' ? host.th : 0);
        it.el.style.transform = side ? `translateX(${loc / hs}px) rotate(${rot}rad) scale(${sx / hs},${sy / hv})` : `translateY(${loc}px) rotate(${rot}rad) scale(${sx},${sy})`;
      }
      if ((done() && !wob) || T > 5) return finish();
      win.requestAnimationFrame(frame);
    } catch (e) {
      Cu.reportError(e);
      finish();
    }
  };
  frame(last); // première image tout de suite : aucun saut visible avant l'animation
}

function layoutArrows(win) {
  const d = win.document;
  for (const box of d.querySelectorAll('.titlebar-buttonbox-container')) {
    if (box.querySelector('.kaon-arrows')) continue;
    const wrap = d.createXULElement('hbox');
    wrap.className = 'kaon-arrows';
    for (const [id, tip, pref, def] of [
      ['kaon-arr-tb', "Barre d'outils en haut / en bas", 'kaon.ui.toolbarBottom', false],
      ['kaon-arr-side', 'Barre latérale à gauche / à droite', 'sidebar.position_start', true]
    ]) {
      const b = d.createXULElement('toolbarbutton');
      b.className = 'kaon-cb ' + id;
      b.setAttribute('tooltiptext', tip);
      b.addEventListener('command', () => moveBarAnimated(win, pref, def));
      wrap.append(b);
    }
    box.prepend(wrap); // juste à gauche du bouton « réduire »
  }
}

// ---------- Mode compact (comme l'ancien Kaon) ----------
// Toutes les barres disparaissent ; une fine bande en haut (qui sert à déplacer la fenêtre) garde 4 boutons :
// quitter le mode compact, toujours au premier plan, détacher une zone, fermer la fenêtre.
function toggleCompact(win) {
  const d = win.document, root = d.documentElement, on = !root.hasAttribute('kaon-compact');
  if (on && !d.getElementById('kaon-compactbar')) {
    const bar = d.createXULElement('hbox');
    bar.id = 'kaon-compactbar';
    bar.style.setProperty('-moz-window-dragging', 'drag'); // la bande déplace la fenêtre (posé en style direct)
    const sp = d.createXULElement('spacer');
    sp.setAttribute('flex', '1');
    bar.append(sp);
    for (const [id, tip, fn] of [
      ['kaon-cb-exit', `Quitter le mode compact (${shortcutText('compact')})`, () => toggleCompact(win)],
      ['kaon-cb-top', `Toujours au premier plan (${shortcutText('ontop')})`, () => ACTIONS['kaon-ontop'](win)],
      ['kaon-cb-zone', 'Détacher une zone', () => selectZone(win)],
      ['kaon-cb-close', 'Fermer la fenêtre', () => win.BrowserCommands?.tryToCloseWindow ? win.BrowserCommands.tryToCloseWindow() : win.close()],
    ]) {
      const b = d.createXULElement('toolbarbutton');
      b.id = id;
      b.className = 'kaon-cb';
      b.setAttribute('tooltiptext', tip);
      b.addEventListener('command', fn);
      bar.append(b);
    }
    d.getElementById('navigator-toolbox').before(bar);
    // barres masquées : une demande d'autorisation (position, caméra…) n'aurait pas d'ancre visible et Ctrl+L
    // viserait une barre d'adresse invisible. On quitte le mode compact juste avant.
    const leave = () => d.documentElement.hasAttribute('kaon-compact') && toggleCompact(win);
    d.addEventListener('PopupNotificationsBeforeAnchor', leave, true);
    d.getElementById('notification-popup')?.addEventListener('popupshowing', leave); // l'ancre peut être cachée sans être « invisible »
    d.getElementById('Browser:OpenLocation')?.addEventListener('command', () => {
      if (!d.documentElement.hasAttribute('kaon-compact')) return;
      leave();
      win.gURLBar.select();
    });
    // nouvel onglet : Firefox vise la barre d'adresse, masquée ; la frappe va dans la page (recherche de l'accueil)
    // (« Done » peut tarder de plusieurs secondes quand d'autres onglets chargent, d'où les deux événements)
    for (const ev of ['TabSwitched', 'TabSwitchDone']) win.gBrowser.addEventListener(ev, () => {
      const a = d.activeElement;
      if (d.documentElement.hasAttribute('kaon-compact') && (!a || a === d.body || a === d.documentElement || d.getElementById('navigator-toolbox').contains(a))) win.gBrowser.selectedBrowser.focus();
    });
  }
  root.toggleAttribute('kaon-compact', on);
  paint(win);
}
