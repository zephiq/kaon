// Nettoyer la page : côté page. L'élément survolé est encadré ; un clic le fait disparaître.
// Le cadre et la barre sont du contenu anonyme : la page ne peut ni les voir, ni les modifier, ni recevoir les clics.

// nom qui a des chances d'être le même à la prochaine visite : ni fabriqué par un outil, ni lié à un état passager
const stable = (n) => /^[A-Za-z][A-Za-z0-9_-]{1,60}$/.test(n) && !/\d{3,}|^(css|sc|jss|jsx|emotion|svelte)-|__[A-Za-z0-9-]*\d/i.test(n)
  && !/[a-z]\d[a-zA-Z]|[A-Z]\d[a-z]|\d[A-Z]/.test(n) && !/^(is-|has-)?(active|open|opened|hover|focus|focused|show|shown|visible|selected|current|loaded)$/i.test(n);

// sélecteur qui ne désigne que cet élément, du plus durable (identifiant) au moins durable (position)
export function selectorFor(el, doc) {
  const only = (s) => doc.querySelectorAll(s).length === 1;
  let path = '';
  for (let e = el; e && e !== doc.documentElement; e = e.parentElement) {
    const tag = /^[a-z][a-z0-9-]*$/.test(e.localName) ? e.localName : '*';
    if (e === doc.body) return 'body > ' + path;
    if (stable(e.id) && only('#' + e.id)) return '#' + e.id + (path && ' > ' + path);
    const base = tag + [...e.classList].filter(stable).slice(0, 3).map((c) => '.' + c).join('');
    if (base !== tag && only(base + (path && ' > ' + path))) return base + (path && ' > ' + path);
    const same = tag === '*' ? [...e.parentElement?.children || []] : [...e.parentElement?.children || []].filter((x) => x.localName === tag);
    const part = same.length < 2 ? base : tag === '*' ? `*:nth-child(${same.indexOf(e) + 1})` : `${tag}:nth-of-type(${same.indexOf(e) + 1})`;
    path = part + (path && ' > ' + path);
  }
  return '';
}

const EVENTS = ['mousemove', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'keypress'];

export class KaonZapChild extends JSWindowActorChild {
  receiveMessage({ name, data }) {
    if (name === 'start') this.start();
    else if (name === 'stop') this.stop();
    else if (name === 'count') this.count(data.n);
    else if (name === 'sheet') this.sheet(data.css);
  }

  // éléments masqués en navigation privée : feuille posée sur cette page seulement
  sheet(css) {
    if (!this.docShell?.QueryInterface(Ci.nsILoadContext).usePrivateBrowsing) return;
    const u = this.contentWindow?.windowUtils;
    if (!u) return; // page déjà quittée
    const uri = (c) => 'data:text/css;charset=utf-8,' + encodeURIComponent(c);
    if (this.css) u.removeSheetUsingURIString(uri(this.css), u.USER_SHEET);
    this.css = css;
    if (css) u.loadSheetUsingURIString(uri(css), u.USER_SHEET);
  }

  start() {
    if (this.ui || !this.document?.body) return;
    const w = this.contentWindow, d = this.document;
    this.ui = d.insertAnonymousContent();
    const root = this.ui.root, H = (tag, cls, txt) => { const x = d.createElementNS('http://www.w3.org/1999/xhtml', tag); if (cls) x.className = cls; if (txt) x.textContent = txt; return x; };
    const css = new w.CSSStyleSheet(); // pas de balise <style> : la règle de sécurité (CSP) de certains sites la bloque
    css.replaceSync(`
      .cover { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; }
      .frame { position: fixed; box-sizing: border-box; border: 2px solid #8b7bff; border-radius: 6px; background: rgba(139,123,255,.22); pointer-events: none; transition: all .08s; }
      .bar { position: fixed; left: 0; right: 0; bottom: 18px; margin: auto; width: fit-content; display: flex; align-items: center; gap: 10px; max-width: calc(100vw - 40px); box-sizing: border-box; padding: 8px 10px 8px 16px; border-radius: 14px; background: #17171d; color: #eee; border: 1px solid rgba(255,255,255,.16); box-shadow: 0 8px 30px rgba(0,0,0,.45); font: 13px/1.35 system-ui, sans-serif; }
      .bar b { display: block; } .bar small { color: #aaa; font-size: 12px; }
      .btn { flex: none; padding: 7px 12px; border-radius: 9px; background: #2c2c36; cursor: pointer; } .btn:hover { background: #3a3a47; } .btn.main { background: #6a5af0; } .btn.off { color: #888; }
      @media (prefers-reduced-motion: reduce) { .frame { transition: none; } }`);
    root.adoptedStyleSheets = [css];
    this.cover = H('div', 'cover');
    this.frame = H('div', 'frame'); this.frame.style.display = 'none';
    const bar = H('div', 'bar'), txt = H('div');
    txt.append(this.title = H('b', '', 'Cliquez sur ce que vous voulez masquer'), H('small', '', '↑ ↓ agrandir ou réduire la sélection · Ctrl+Z annuler · Échap terminer'));
    bar.append(txt, this.undo = H('span', 'btn off', 'Annuler'), this.end = H('span', 'btn main', 'Terminer'));
    root.append(this.cover, this.frame, bar);
    this.bar = bar;
    this.target = this.docShell.chromeEventHandler;
    // capture au-dessus de la page : ses propres écouteurs ne voient aucun de ces événements
    for (const t of EVENTS) this.target.addEventListener(t, this, { capture: true, passive: false, mozSystemGroup: false });
    this.move = () => this.draw();
    w.addEventListener('scroll', this.move, { capture: true, passive: true });
    w.focus();
  }

  stop() {
    if (!this.ui) return;
    for (const t of EVENTS) this.target.removeEventListener(t, this, { capture: true });
    try {
      this.contentWindow.removeEventListener('scroll', this.move, { capture: true });
      this.document.removeAnonymousContent(this.ui);
    } catch {} // page déjà partie
    this.ui = this.el = this.base = null;
  }

  count(n) {
    if (!this.ui) return;
    this.title.textContent = n ? `${n} élément${n > 1 ? 's' : ''} masqué${n > 1 ? 's' : ''}` : 'Cliquez sur ce que vous voulez masquer';
    this.undo.className = n ? 'btn' : 'btn off';
    this.pick(null);
    if (this.at) this.hover(...this.at);
  }

  handleEvent(e) {
    if (e.type === 'DOMWindowCreated') {
      const css = Services.cpmm.sharedData.get('kaon:zapPriv');
      if (css) this.sheet(css);
      return;
    }
    if (!this.ui) return;
    if (e.type === 'wheel' && !e.shiftKey) return; // la page défile normalement
    if (e.type.startsWith('key') && !['Escape', 'ArrowUp', 'ArrowDown', 'z', 'Z'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.isTrusted) return; // clic fabriqué par la page
    if (e.type === 'mousemove') this.hover(e.clientX, e.clientY);
    else if (e.type === 'wheel') this.resize((e.deltaY || e.deltaX) < 0);
    else if (e.type === 'keydown') {
      if (e.key === 'Escape') this.sendAsyncMessage('done');
      else if (e.key === 'ArrowUp') this.resize(true);
      else if (e.key === 'ArrowDown') this.resize(false);
      else if (e.ctrlKey || e.metaKey) this.sendAsyncMessage('undo');
    } else if (e.type === 'click' && e.button === 0) {
      const on = (x) => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
      if (on(this.end)) this.sendAsyncMessage('done');
      else if (on(this.undo)) this.sendAsyncMessage('undo');
      else if (!on(this.bar)) { this.hover(e.clientX, e.clientY); this.zap(); }
    }
  }

  under(x, y) {
    this.cover.style.pointerEvents = this.bar.style.pointerEvents = 'none';
    const el = this.document.elementFromPoint(x, y);
    this.cover.style.pointerEvents = this.bar.style.pointerEvents = '';
    return el;
  }

  hover(x, y) {
    this.at = [x, y];
    const r = this.bar.getBoundingClientRect();
    const el = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? null : this.under(x, y);
    if (el === this.base) return;
    this.pick(el);
  }

  // élément de départ : la boîte entière quand elle ne contient rien d'autre (sinon un cadre vide resterait) ; ↓ la réduit
  pick(el) {
    const d = this.document, root = (x) => !x || x === d.body || x === d.documentElement;
    const alone = (x) => [...x.parentElement.childNodes].every((n) => n === x || (n.nodeType === 1 ? !n.getClientRects().length : n.nodeType !== 3 || !n.data.trim()));
    this.base = el;
    this.el = root(el) ? null : el;
    this.path = [];
    while (this.el && !root(this.el.parentElement) && alone(this.el)) {
      this.path.push(this.el);
      this.el = this.el.parentElement;
    }
    this.draw();
  }

  resize(bigger) {
    if (!this.el) return;
    const p = this.el.parentElement;
    if (bigger && p && p !== this.document.body && p !== this.document.documentElement) { this.path.push(this.el); this.el = p; }
    else if (!bigger && this.path.length) this.el = this.path.pop();
    this.draw();
  }

  draw() {
    if (!this.ui) return;
    const r = this.el?.isConnected && this.el.getBoundingClientRect();
    Object.assign(this.frame.style, r ? { display: 'block', left: r.left - 2 + 'px', top: r.top - 2 + 'px', width: r.width + 4 + 'px', height: r.height + 4 + 'px' } : { display: 'none' });
  }

  async zap() {
    const el = this.el, d = this.document, w = this.contentWindow;
    if (!el || this.busy) return;
    const s = selectorFor(el, d);
    if (!s || d.querySelectorAll(s).length !== 1) return;
    const kind = { iframe: 'Cadre intégré', img: 'Image', video: 'Vidéo', picture: 'Image', svg: 'Image' }[el.localName] || 'Bloc';
    const l = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 40) || `${kind} ${Math.round(el.getBoundingClientRect().width)} × ${Math.round(el.getBoundingClientRect().height)}`;
    this.busy = true;
    let anim;
    if (!w.matchMedia('(prefers-reduced-motion: reduce)').matches) try {
      anim = el.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.92 }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
      await anim.finished;
    } catch {} // page qui retire l'élément pendant l'animation
    this.busy = false;
    this.sendAsyncMessage('pick', { s, l });
    w.setTimeout(() => anim?.cancel(), 150); // l'élément doit revenir intact si on annule
  }

  didDestroy() { this.stop(); }
}
