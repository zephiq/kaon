/* global ExtensionAPI, Services, ChromeUtils, Ci, Cu, Cc, L10nRegistry, L10nFileSource */
'use strict';
// Kaon, détacher une zone de page dans une mini-fenêtre au premier plan.
// Chargé par parent.js dans sa portée globale : voir docs/architecture.md.
// Détacher une zone : on dessine un rectangle sur la page, puis une mini-fenêtre au premier plan
// recopie cette zone en direct (comme l'ancien Kaon). La zone est fixe à l'écran : si la page défile, le contenu suit.
function selectZone(win) {
  const d = win.document, browser = win.gBrowser.selectedBrowser, b = browser.getBoundingClientRect();
  if (d.getElementById('kaon-zone-sel')) return;
  const H = (tag) => d.createElementNS('http://www.w3.org/1999/xhtml', tag);
  const sel = H('div'), box = H('div'), hint = H('div');
  sel.id = 'kaon-zone-sel';
  sel.style.cssText = `position:fixed;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.35)`;
  box.style.cssText = 'position:absolute;border:2px solid #8b7bff;background:rgba(139,123,255,.12);display:none';
  hint.textContent = 'Sélectionnez la zone à détacher (Échap pour annuler)';
  hint.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:10px;background:#15151b;color:#ececf3;font:13px system-ui;pointer-events:none';
  sel.append(box, hint);
  d.documentElement.append(sel);
  let x0, y0, r = null;
  const end = () => {
    sel.remove();
    win.removeEventListener('keydown', esc, true);
  };
  const esc = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      end();
    }
  };
  win.addEventListener('keydown', esc, true);
  sel.addEventListener('mousedown', (e) => {
    x0 = e.clientX - b.left;
    y0 = e.clientY - b.top;
    box.style.display = 'block';
  });
  sel.addEventListener('mousemove', (e) => {
    if (x0 === undefined) return;
    const x = e.clientX - b.left, y = e.clientY - b.top;
    r = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
    Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
  });
  sel.addEventListener('mouseup', () => {
    end();
    if (r && r.w > 20 && r.h > 20) openZone(win, browser, r);
  });
}

const zones = new Map(); // mini-fenêtre → page recopiée : cette page n'est jamais mise en veille
function openZone(win, browser, r) {
  const mini = Cu.waiveXrays(win.openDialog('chrome://browser/content/kaon-zone.xhtml', '_blank', `chrome,dialog=no,resizable,width=${Math.round(r.w)},height=${Math.round(r.h)}`));
  const setup = () => {
    zones.set(mini, browser);
    const d = mini.document, c = d.getElementById('c');
    d.getElementById('x')?.addEventListener('click', () => mini.close()); // le clic en ligne est bloqué par la règle de sécurité
    // quand on agrandit, la fenêtre garde les proportions de la zone : l'image grandit au lieu d'avoir des bandes noires
    const ratio = r.w / r.h;
    // le côté que l'on tire commande l'autre : tirer en largeur agrandit aussi la hauteur, et inversement
    let last = { w: mini.innerWidth, h: mini.innerHeight }, timer = 0;
    mini.addEventListener('resize', () => {
      mini.clearTimeout(timer);
      timer = mini.setTimeout(() => {
        const w = mini.innerWidth, h = mini.innerHeight;
        const byWidth = Math.abs(w - last.w) / last.w >= Math.abs(h - last.h) / last.h;
        const nw = byWidth ? w : Math.round(h * ratio), nh = byWidth ? Math.round(w / ratio) : h;
        last = { w: nw, h: nh };
        if (Math.abs(nw - w) > 1 || Math.abs(nh - h) > 1) mini.resizeTo(mini.outerWidth - w + nw, mini.outerHeight - h + nh);
      }, 60);
    });
    const ctx = c.getContext('2d');
    try {
      topmost(mini, true);
    } catch (e) {
      Cu.reportError(e);
    }
    let alive = true;
    mini.addEventListener('unload', () => {
      alive = false;
      zones.delete(mini);
    });
    // image inchangée (comparée en tout petit) : 5 images par seconde suffisent
    const tiny = d.createElementNS('http://www.w3.org/1999/xhtml', 'canvas').getContext('2d', { willReadFrequently: true });
    tiny.canvas.width = tiny.canvas.height = 64;
    let seen = null, calm = 0;
    const still = () => {
      tiny.drawImage(c, 0, 0, 64, 64);
      const old = seen;
      seen = new Uint32Array(tiny.getImageData(0, 0, 64, 64).data.buffer);
      return !!old && seen.every((v, i) => v === old[i]);
    };
    const frame = async () => {
      if (!alive || mini.closed) return;
      if (mini.document.hidden || mini.windowState === mini.STATE_MINIMIZED) {
        mini.setTimeout(frame, 500);
        return;
      } // invisible : pas de capture
      const wg = browser.browsingContext?.currentWindowGlobal;
      if (!wg) {
        mini.close();
        return;
      }
      const dpr = win.devicePixelRatio, zoom = browser.fullZoom || 1;
      let wait = 50; // environ 20 images par seconde
      try {
        // instantané de la partie visible de la page, puis on ne garde que la zone choisie
        const bmp = await wg.drawSnapshot(null, zoom * dpr, '#ffffff');
        const w = Math.round(r.w * dpr), h = Math.round(r.h * dpr);
        if (c.width !== w || c.height !== h) {
          c.width = w;
          c.height = h;
        }
        ctx.drawImage(bmp, r.x * dpr, r.y * dpr, w, h, 0, 0, w, h);
        bmp.close();
        calm = still() ? calm + 1 : 0;
        if (calm > 10) wait = 200;
      } catch {
        // page en cours de chargement ou fermée : nouvel essai à l'image suivante
      }
      mini.setTimeout(frame, wait);
    };
    frame();
  };
  mini.addEventListener('load', setup, { once: true });
}
