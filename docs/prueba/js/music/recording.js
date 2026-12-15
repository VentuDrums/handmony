// De lo que se toca a las casillas del patrón. Los momentos se cuentan en unidades desde el primer
// compás de la grabación (con decimales; negativos si se toca un poco antes de que empiece).
import { METERS, mod } from './timing.js';
import { cellPositions } from './custom-patterns.js';

// La casilla que empieza más cerca de ese momento, contando el principio del compás siguiente.
export function nearestCell(pattern, at) {
  const { steps } = METERS[pattern.meter];
  const bar = Math.floor(at / steps) * steps;
  const cells = [...cellPositions(pattern), steps];
  return bar + cells.reduce((a, b) => (Math.abs(b - (at - bar)) < Math.abs(a - (at - bar)) ? b : a));
}

// Nota tocada desde `start` (ya en su casilla) hasta `end`: su sitio en el compás y lo que dura,
// como poco una casilla y como mucho un compás.
export function playedNote(pattern, start, end) {
  const { steps, beat } = METERS[pattern.meter];
  const unit = mod(start, steps);
  const cell = beat / pattern.subdivisions[Math.floor(unit / beat)];
  return { unit, length: Math.min(steps, Math.max(cell, nearestCell(pattern, end) - start)) };
}
