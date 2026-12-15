// De un patrón a figuras escritas: qué figura, silencio, ligadura o grupo irregular lleva cada nota.
// Sin dependencias del dibujo (se prueba con node). Unidades del reloj: doceavos de pulso (timing.js).
import { METERS } from './timing.js';
import { partOf } from './patterns.js';
import { lengthOf, rowEvent } from './custom-patterns.js';

const BEAT = 12;

// ¿Es un pulso de grupo irregular? (tresillo o seisillo en los binarios; dosillo o cuatrillo en los ternarios)
const isTuplet = (compound, sub) => (compound ? [2, 4] : [3, 6]).includes(sub);
// Unidades de una «semicorchea» escrita en un pulso con esa subdivisión.
const sixteenth = (compound, sub) => (compound !== isTuplet(compound, sub) ? 2 : 3);

// Parte un tramo [start, end) en figuras que se puedan escribir y que dejen ver los pulsos:
// [{ start, length, value, dots, tuplet }]. value: 1 redonda, 2 blanca, 4 negra, 8 corchea, 16 semicorchea.
export function splitSpan(start, end, { meter, subdivisions }, rest = false) {
  const { beats, compound } = METERS[meter];
  const out = [];
  let s = start;
  const add = (length, value, dots = 0, tuplet = 0) => {
    out.push({ start: s, length, value, dots, tuplet });
    s += length;
  };
  const plain = (b) => b < beats && !isTuplet(compound, subdivisions[b]);
  // En 4/4 y 12/8 la mitad del compás se deja a la vista.
  const sameHalf = (b) => beats !== 4 || b % 2 === 0;

  while (s < end) {
    const b = Math.floor(s / BEAT);
    const offset = s - b * BEAT;
    const left = end - s;
    if (!offset && left >= BEAT) {
      const whole = Math.floor(left / BEAT);
      if (compound) {
        if (!rest && whole >= 4) add(48, 1, 1);
        else if (!rest && whole >= 2 && sameHalf(b)) add(24, 2, 1);
        else add(12, 4, 1);
      } else if (!rest && left === 18 && plain(b + 1)) add(18, 4, 1);
      else if (whole >= 4) add(48, 1);
      else if (!rest && whole === 3) add(36, 2, 1);
      else if (whole >= 2 && (!rest || (beats === 4 && b % 2 === 0))) add(24, 2);
      else add(12, 4);
      continue;
    }
    // Síncopa dentro de la misma mitad: negra (o negra con puntillo) desde la segunda corchea.
    if (!rest && !compound && offset === 6 && (left === 12 || left === 18) && plain(b) && plain(b + 1) && sameHalf(b)) {
      add(left, 4, left === 18 ? 1 : 0);
      continue;
    }
    const sub = subdivisions[b];
    const q = sixteenth(compound, sub);
    const tuplet = isTuplet(compound, sub) ? sub : 0;
    let n = Math.max(1, Math.round(Math.min(left, BEAT - offset) / q));
    const at = Math.round(offset / q);
    if (rest) n = [4, 2, 1].find((p) => p <= n && at % p === 0);
    else if (n === 5) n = at === 0 ? 4 : 1;
    add(n * q, { 1: 16, 2: 8, 3: 8, 4: 4, 6: 4 }[n], n === 3 || n === 6 ? 1 : 0, tuplet);
  }
  return out;
}

// Final escrito de una nota: en la rejilla de su pulso, para que tenga una figura.
function writtenEnd(end, { meter, subdivisions }) {
  const { compound, steps } = METERS[meter];
  if (end >= steps) return steps;
  const b = Math.floor(end / BEAT);
  const sub = subdivisions[b];
  const grid = isTuplet(compound, sub) ? BEAT / sub : sixteenth(compound, sub);
  return b * BEAT + Math.round((end - b * BEAT) / grid) * grid;
}

// Notas de una parte ('chord' o 'bass') agrupadas por comienzo y duración: { start, end, rows, staccato, open }.
// Las de media casilla (picadas) se escriben de una casilla con un punto encima.
function groupsOf(pattern, part) {
  const { steps } = METERS[pattern.meter];
  const groups = new Map();
  for (const [row, cells] of Object.entries(pattern.cells)) {
    if (partOf(rowEvent(row)) !== part) continue;
    for (const start of Object.keys(cells).map(Number)) {
      const length = lengthOf(pattern, row, start);
      const cell = BEAT / pattern.subdivisions[Math.floor(start / BEAT)];
      const staccato = length <= cell / 2;
      let end = staccato ? start + cell : writtenEnd(start + length, pattern);
      if (end <= start) end = start + cell;
      const key = `${start}:${end}:${staccato}`;
      if (!groups.has(key)) groups.set(key, { start, end, rows: [], staccato, open: start + length > steps });
      groups.get(key).rows.push(row);
    }
  }
  return [...groups.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

// Reparte los grupos en dos voces: la principal y la de las notas que se mantienen mientras suenan
// otras. null si harían falta más de dos.
function twoVoices(groups) {
  const main = [];
  const held = [];
  const free = (voice, g) => !voice.length || voice.at(-1).end <= g.start;
  for (const g of groups) {
    const holds = groups.some((o) => o !== g && ((o.start > g.start && o.start < g.end) || (o.start === g.start && o.end < g.end)));
    const voice = (holds ? [held, main] : [main, held]).find((v) => free(v, g));
    if (!voice) return null;
    voice.push(g);
  }
  return main.length >= held.length ? [main, held] : [held, main];
}

// Una sola voz: cada nota se escribe hasta la siguiente, aunque siga sonando.
function oneVoice(groups) {
  const starts = [...new Set(groups.map((g) => g.start))];
  return starts.map((start, i) => {
    const same = groups.filter((g) => g.start === start);
    const end = Math.min(Math.max(...same.map((g) => g.end)), starts[i + 1] ?? Infinity);
    return { start, end, rows: same.flatMap((g) => g.rows), staccato: same.every((g) => g.staccato), open: false };
  });
}

// Un pentagrama escrito: { voices: [[figura]], ringing }. Cada figura lleva lo de splitSpan y, además:
// rows (filas que suenan; vacío = silencio), attack (empieza aquí, no viene ligada), tie (ligada a la
// siguiente), open (sigue en el compás que viene) y staccato.
// La segunda voz no lleva silencios. ringing: se dejan sonar unas sobre otras y se escriben en una voz.
export function writeStaff(pattern, part) {
  const { steps } = METERS[pattern.meter];
  const groups = groupsOf(pattern, part);
  const split = twoVoices(groups);
  const layers = (split ?? [oneVoice(groups)]).filter((voice, i) => !i || voice.length);
  const voices = layers.map((layer, index) => {
    const out = [];
    const rest = (from, to) => {
      if (index || to <= from) return;
      if (from === 0 && to === steps) out.push({ start: 0, length: steps, value: 1, dots: 0, tuplet: 0, rows: [], bar: true });
      else out.push(...splitSpan(from, to, pattern, true).map((p) => ({ ...p, rows: [] })));
    };
    let at = 0;
    for (const g of layer) {
      rest(at, g.start);
      const pieces = splitSpan(g.start, g.end, pattern);
      out.push(...pieces.map((p, i) => ({
        ...p, rows: g.rows, attack: i === 0, tie: i < pieces.length - 1, open: g.open && i === pieces.length - 1, staccato: g.staccato,
      })));
      at = g.end;
    }
    rest(at, steps);
    return out;
  });
  return { voices, ringing: !split };
}
