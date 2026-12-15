// Busca una mano en un proceso aparte: las dos manos se analizan a la vez y la página no se frena.
// Es un worker clásico (no de tipo módulo) porque MediaPipe carga su programa con importScripts().
let detector;
let detectHand;

self.onmessage = async ({ data: { options, image, time } }) => {
  try {
    if (options) {
      const model = await import('./hand-model.js');
      detectHand = model.detectHand;
      detector = await model.createDetector(options);
      self.postMessage({ result: true });
      return;
    }
    const result = detectHand(detector, image, time);
    image.close();
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: String(err?.message ?? err) });
  }
};
