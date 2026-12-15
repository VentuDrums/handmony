// Manos dibujadas a pluma para cada gesto. Un solo trazo de contorno: primero se pinta todo en
// tinta y encima, algo más fino, el papel.
const FOLDED = { // dedo: [base x, base y, punta x, punta y]
  index: [23, 33, 23, 27], middle: [31, 32, 31, 25], ring: [39, 33, 39, 26.5], pinky: [46, 36, 46, 30.5],
};
const EXTENDED = {
  index: [23, 33, 19.5, 10], middle: [31, 32, 31, 6], ring: [39, 33, 42, 10], pinky: [46, 37, 54, 18],
};
const THUMB = { out: [[22, 48], [13, 41], [6, 32]], in: [[22, 49], [27, 44], [36, 43]] };

// Punta de cada dedo en el dibujo, en tanto por ciento (para poner etiquetas encima).
export const tipOf = (finger, side) => {
  const [x, y] = finger === 'thumb' ? THUMB.out[2] : EXTENDED[finger].slice(2);
  return { left: ((side === 'left' ? 64 - x : x) / 64) * 100, top: (y / 66) * 100 };
};

// La mano abierta como esqueleto: huesos y articulaciones.
export function handBones() {
  const wrist = [33, 59];
  const fingers = [[[22, 48], THUMB.out[1], THUMB.out[2]], ...Object.values(EXTENDED).map(([x1, y1, x2, y2]) => [[x1, y1 + 3], [(x1 + x2) / 2, (y1 + y2) / 2], [x2, y2]])];
  const line = (pts) => `M${pts.map((p) => p.join(' ')).join('L')}`;
  return `<svg class="hand-bones" viewBox="0 0 64 66" aria-hidden="true"><path d="${fingers.map((f) => line([wrist, ...f])).join('')}${line(fingers.slice(1).map((f) => f[0]))}"/>
    ${[wrist, ...fingers.flat()].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6"/>`).join('')}</svg>`;
}

const SHAPES = {
  fist: [], one: ['index'], two: ['index', 'middle'], three: ['index', 'middle', 'ring'],
  four: ['index', 'middle', 'ring', 'pinky'], five: ['thumb', 'index', 'middle', 'ring', 'pinky'],
  shaka: ['thumb', 'pinky'], rock: ['index', 'pinky'], thumb: ['thumb'],
};

const flipFor = (side) => (side === 'left' ? ' transform="matrix(-1 0 0 1 64 0)"' : '');

// Pulgar arriba, como el de siempre: la mano de perfil, con los cuatro dedos cerrados uno sobre otro.
function thumbsUp(flip) {
  const fist = 'M5 35L16 34C23 31 26 25 27 17L27.5 11C28 5 37 5 37.5 12C38 18 36 24 34 29L42 29L42 58L29 58Q22 58 17 55L5 55Z';
  const fingers = [32.5, 40.2, 47.9, 55.6].map((y, i) => `M${[37, 35, 35, 37][i]} ${y}H${[51, 53, 52, 49][i]}`);
  return `<svg class="hand-icon" viewBox="0 0 64 66" aria-hidden="true"><g${flip}>
    <path class="h-palm" d="${fist}"/><path class="h-fill" d="${fist}"/>
    ${fingers.map((d) => `<path class="h-ink" d="${d}"/><path class="h-paper" d="${d}"/>`).join('')}</g></svg>`;
}

// side: 'left' dibuja la mano izquierda como se ve en el espejo (pulgar hacia el centro de la pantalla).
export function handIcon(gesture, side = 'right') {
  if (!SHAPES[gesture]) return '';
  return gesture === 'thumb' ? thumbsUp(flipFor(side)) : drawHand(SHAPES[gesture], side);
}

// La mano con los dedos de `open` estirados y los demás doblados.
export function drawHand(open, side = 'right') {
  const fingers = ['index', 'middle', 'ring', 'pinky'].map((f) => {
    const [x1, y1, x2, y2] = (open.includes(f) ? EXTENDED : FOLDED)[f];
    return `M${x1} ${y1}Q${(x1 + x2) / 2 + 0.6} ${(y1 + y2) / 2} ${x2} ${y2}`;
  }).join('');
  const thumbKey = open.includes('thumb') ? 'out' : 'in';
  const [a, b, c] = THUMB[thumbKey];
  const thumb = `M${a}Q${b} ${c}`.replaceAll(',', ' ');
  const palm = 'M20 34Q33 29 49 35Q51 46 45 55L44 63L26 63L25 56Q18 48 20 34Z';
  const creases = ['index', 'middle', 'ring', 'pinky'].filter((f) => !open.includes(f)).map((f) => {
    const [x, y] = FOLDED[f];
    return `M${x - 2.6} ${y + 5}q2.6 2 5.2 0`;
  }).join('');
  const under = thumbKey === 'in' ? '' : thumb;
  const over = thumbKey === 'in' ? `<path class="h-ink" d="${thumb}"/><path class="h-paper" d="${thumb}"/>` : '';
  return `<svg class="hand-icon" viewBox="0 0 64 66" aria-hidden="true"><g${flipFor(side)}>
    <path class="h-ink" d="${fingers}${under}"/><path class="h-palm" d="${palm}"/>
    <path class="h-paper" d="${fingers}${under}"/><path class="h-fill" d="${palm}"/>
    <path class="h-line" d="${creases}"/>${over}</g></svg>`;
}
