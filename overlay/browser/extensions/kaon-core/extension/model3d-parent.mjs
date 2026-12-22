// Modèles 3D : relais des adresses signalées par les pages vers le code de Kaon (experiments/modules/model3d.js).
export const KaonModel = { handler: null };
export class KaonModelParent extends JSWindowActorParent {
  receiveMessage(msg) {
    const browser = this.browsingContext.top.embedderElement;
    if (browser && msg.name === 'found') KaonModel.handler?.(browser, msg.data, this.browsingContext);
  }
}
