// Nettoyer la page : côté Kaon. Transmet les choix faits dans la page à experiments/modules/zap.js.
export const KaonZap = { handler: null };
export class KaonZapParent extends JSWindowActorParent {
  receiveMessage(msg) {
    const browser = this.browsingContext.top.embedderElement;
    if (browser && this.browsingContext === this.browsingContext.top) KaonZap.handler?.(browser, msg.name, msg.data);
  }
}
