// Modèles 3D, côté page : liens, <model-viewer>, lecteur Sketchfab intégré, contenu des blob: cités. Enregistré
// seulement quand le téléchargeur est activé. Ne lit que des adresses écrites dans la page.
const EXT = /\.(glb|gltf|obj|stl|ply|fbx|dae|3mf|usdz|step|stp|binz|mview)$/i;
export class KaonModelChild extends JSWindowActorChild {
  handleEvent() {
    const data = this.scan();
    if (data.links.length || data.embed) this.sendAsyncMessage('found', data);
  }

  async receiveMessage(msg) {
    if (msg.name === 'scan') return this.scan();
    if (msg.name === 'official') return !!this.official();
    if (msg.name === 'show') {
      const el = this.official();
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
      return true;
    }
    if (msg.name === 'blob') {
      const { url, max } = msg.data;
      if (!url.startsWith('blob:')) return null;
      try {
        const blob = await (await this.contentWindow.fetch(url)).blob();
        return blob.size > max ? null : blob; // un Blob passe d'un processus à l'autre tel quel
      } catch {
        return null; // adresse révoquée par la page
      }
    }
    return null;
  }

  scan() {
    const d = this.document, links = [], seen = new Set();
    let embed = '';
    const add = (value, name, any) => {
      if (!value || links.length >= 100) return;
      try {
        const u = new URL(value, d.baseURI);
        const known = EXT.test(u.pathname) || EXT.test(name || '') || (any && u.protocol === 'blob:');
        if (!known || !/^(https?|blob):$/.test(u.protocol) || seen.has(u.href)) return;
        seen.add(u.href);
        links.push({ url: u.href, name: String(name || '').slice(0, 200) });
      } catch {
        // adresse illisible
      }
    };
    if (d) {
      for (const v of d.querySelectorAll('model-viewer')) {
        const alt = v.getAttribute('alt') || '', src = v.getAttribute('src') || '', ios = v.getAttribute('ios-src') || '';
        // blob: sans extension : le nom en donne une, le contenu sera vérifié
        add(src, src.startsWith('blob:') ? (alt || 'modele') + '.glb' : '');
        add(ios, ios.startsWith('blob:') ? (alt || 'modele') + '.usdz' : '');
      }
      for (const a of d.querySelectorAll('a[href], link[rel="preload"][href]')) add(a.getAttribute('href'), a.getAttribute('download'));
      for (const f of d.querySelectorAll('iframe[src*="sketchfab.com"]')) {
        const id = /^https:\/\/(?:www\.)?sketchfab\.com\/(?:models\/|3d-models\/(?:[\w-]*-)?)([0-9a-f]{32})\/embed/.exec(f.src)?.[1];
        if (id) embed = 'https://sketchfab.com/3d-models/' + id;
      }
    }
    return { links, embed };
  }

  // bouton de téléchargement que le site propose lui-même pour son modèle
  official() {
    return [...(this.document?.querySelectorAll('a[href], button') || [])].slice(0, 2000).find((e) => {
      const t = [e.textContent, e.getAttribute('aria-label'), e.title].join(' ').slice(0, 200);
      return /t[ée]l[ée]charger|download/i.test(t) && /3d|mod[èe]l|stl|glb|gltf|\bobj\b/i.test(t);
    }) || null;
  }
}
