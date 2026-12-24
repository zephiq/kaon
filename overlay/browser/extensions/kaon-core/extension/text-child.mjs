// Copier la page en texte : côté page. L'article seul si la page s'y prête (mode lecture de Firefox), sinon tout le texte visible.
// Mis en forme par le moteur, comme un copier-coller : titres, listes, tableaux et code gardent leur disposition.
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  isProbablyReaderable: 'resource://gre/modules/Readerable.sys.mjs',
  ReaderMode: 'moz-src:///toolkit/components/reader/ReaderMode.sys.mjs',
});
export class KaonTextChild extends JSWindowActorChild {
  async receiveMessage() {
    let doc = this.document, node = /^about:reader\?/.test(doc.documentURI) && doc.querySelector('.container');
    if (!node && lazy.isProbablyReaderable(doc)) {
      const article = await lazy.ReaderMode.parseDocument(doc);
      if (article?.content) doc = new DOMParser().parseFromString(article.content, 'text/html');
    }
    const E = Ci.nsIDocumentEncoder, enc = Cu.createDocumentEncoder('text/plain');
    enc.init(doc, 'text/plain', E.OutputFormatted | E.OutputLFLineBreak | (doc === this.document ? E.SkipInvisibleContent : 0));
    enc.setWrapColumn(0);
    if (node) enc.setNode(node);
    return enc.encodeToString();
  }
}
