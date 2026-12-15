// Las manos, recortadas de la imagen de la cámara. Van en dos lienzos: debajo la foto, que el CSS
// tiñe de azul, y encima solo las manos, en blanco y negro.
// La silueta sale de los 21 puntos ya detectados: no hace falta otro modelo para separar el fondo.
const FINGER_BONES = [
  [1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20],
];
const PALM = [0, 1, 2, 5, 9, 13, 17];

// Grosor de cada trazo en proporción al tamaño de la mano, y hasta dónde sigue el antebrazo.
export function handShape(pts) {
  const dist = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
  // De perfil los nudillos se juntan: entonces manda el largo de la palma.
  const size = Math.max(dist(5, 17), dist(0, 9) * 0.62);
  const arm = [0, 1].map((i) => pts[0][i] + (pts[0][i] - pts[9][i]) * 0.5);
  return { finger: size * 0.37, palm: size * 0.42, wrist: size * 0.82, arm };
}

function traceHand(ctx, pts) {
  const { finger, palm, wrist, arm } = handShape(pts);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  PALM.forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](...pts[i]));
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = palm;
  ctx.stroke();
  ctx.beginPath();
  for (const bones of FINGER_BONES) bones.forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](...pts[i]));
  ctx.lineWidth = finger;
  ctx.stroke();
  // El antebrazo se desvanece: no hay un corte recto a media manga.
  const fade = ctx.createLinearGradient(...pts[0], ...arm);
  fade.addColorStop(0, '#000');
  fade.addColorStop(1, 'transparent');
  ctx.strokeStyle = fade;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo((pts[0][0] + pts[9][0]) / 2, (pts[0][1] + pts[9][1]) / 2);
  ctx.lineTo(...arm);
  ctx.lineWidth = wrist;
  ctx.stroke();
  ctx.strokeStyle = '#000';
}

// frame: el fotograma analizado; hands: { left, right } con los puntos de cada mano en él.
// La foto y las manos se pintan a la vez y de la misma imagen: así el recorte siempre encaja,
// aunque la mano vaya deprisa y el dispositivo tarde en analizarla.
export function drawStage({ photo, view }, frame, hands) {
  const w = frame.width;
  const h = frame.height;
  for (const canvas of [photo, view]) {
    if (canvas.width === w && canvas.height === h) continue;
    canvas.width = w;
    canvas.height = h;
  }
  const mirrored = (ctx) => {
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(frame, 0, 0);
    ctx.restore();
  };
  mirrored(photo.getContext('2d'));
  const ctx = view.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const seen = ['left', 'right'].map((side) => hands[side]).filter(Boolean);
  if (!seen.length) return;
  ctx.fillStyle = ctx.strokeStyle = '#000'; // solo cuenta la forma
  for (const hand of seen) traceHand(ctx, hand.landmarks.map((p) => [(1 - p.x) * w, p.y * h]));
  // La imagen, solo donde hay mano.
  ctx.globalCompositeOperation = 'source-in';
  mirrored(ctx);
  ctx.globalCompositeOperation = 'source-over';
}
