// Crea un detector de una mano. Lo usan el proceso aparte (hand-worker.js) y, de reserva, la página.
export async function createDetector({ mediapipeUrl, modelUrl, delegate, detection, presence }) {
  const { FilesetResolver, HandLandmarker } = await import(`${mediapipeUrl}/vision_bundle.mjs`);
  const vision = await FilesetResolver.forVisionTasks(`${mediapipeUrl}/wasm`);
  const create = (d) => HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: modelUrl, delegate: d },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: detection,
    minHandPresenceConfidence: presence,
  });
  try {
    return await create(delegate);
  } catch {
    return create('CPU');
  }
}

// Solo lo que usa la app: los puntos en la imagen y en metros, o null si no se ve la mano.
export function detectHand(detector, image, time) {
  const r = detector.detectForVideo(image, time);
  return r.landmarks.length ? { landmarks: r.landmarks[0], world: r.worldLandmarks[0] } : null;
}
