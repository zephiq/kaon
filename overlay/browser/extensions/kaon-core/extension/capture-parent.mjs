// Capture en direct : côté Kaon. Transmet les morceaux reçus des pages au code de Kaon (experiments/parent.js),
// et répond aux pages qui demandent si une capture est en cours (nouvelle page ou rechargement pendant la capture).
export const KaonCapture = { handler: null };
export class KaonCaptureParent extends JSWindowActorParent {
  receiveMessage(msg) {
    const browser = this.browsingContext.top.embedderElement;
    return browser && KaonCapture.handler ? KaonCapture.handler(browser, msg.name, msg.data, this.browsingContext.id) : null;
  }
}
