// Patrones propios (editor de patrones): rejilla editable → eventos del motor de sonido.
//
// Un patrón propio es { id, name, meter, legato, subdivisions, cells, lengths }:
// - subdivisions: casillas de cada pulso (1, 2, 3, 4 o 6).
// - cells: { fila: { unidad: 1 } } con las casillas encendidas. La unidad es la posición en el
//   compás en doceavos de pulso (ver timing.js). Todas las notas suenan con la misma intensidad
//   (el modo con intensidades se quitó a petición del usuario).
// - lengths: { fila: { unidad: duración } } en unidades. En una fila las notas no se pisan: cada una
//   dura como mucho hasta la siguiente (la última puede llegar hasta la primera del compás siguiente).
// - legato: solo para las notas sin duración guardada (patrones anteriores a las barras, o guardados
//   por una versión anterior de la app): hasta la siguiente de su fila o, si no, picado (media casilla).
import { PATTERNS, registerPatterns } from './patterns.js';
import { METERS, PPQ, unitsPerQuarter } from './timing.js';

// Nombre anterior de la app: no cambiar, o se pierden los patrones ya guardados.
const STORAGE_KEY = 'acordes-con-las-manos:patrones-v2';
// Formato de la fase 5 (rejilla fija). No se modifica: así la versión anterior de la app sigue
// encontrando los patrones que tenía.
const STORAGE_KEY_V1 = 'acordes-con-las-manos:patrones';
const MAX_PATTERNS = 60;
const MAX_NAME = 40;
export const VELOCITY = 0.7;
export const SUBDIVISIONS = [1, 2, 3, 4, 6];

// Filas de la rejilla, en orden. El id es también el evento del motor (ver patterns.js), salvo las
// notas del acorde, que son números.
const degreeRows = (prefix, group) => [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `${prefix}${n}`, group }));
export const ROWS = [
  { id: 'C', group: 'chord' },
  { id: 'P', group: 'chord' },
  ...[0, 1, 2, 3, 4].map((n) => ({ id: String(n), group: 'arp' })),
  { id: 'B', group: 'bass' },
  ...degreeRows('m', 'scale'),
  ...degreeRows('l', 'scaleLow'),
];
const ROW_IDS = ROWS.map((r) => r.id);
export const rowEvent = (rowId) => (/^\d$/.test(rowId) ? Number(rowId) : rowId);

// Subdivisión por defecto: la rejilla de los patrones de fábrica (semicorcheas o corcheas).
export const defaultSubdivision = (meter) => METERS[meter].grid;
const cellUnits = (sub) => METERS['4/4'].beat / sub;

// Posiciones (unidades) de las casillas de cada pulso.
export function cellPositions(pattern) {
  const { beat } = METERS[pattern.meter];
  return pattern.subdivisions.flatMap((sub, b) => Array.from({ length: sub }, (_, i) => b * beat + i * cellUnits(sub)));
}

// ---------- Notas ----------
const starts = (p, row) => Object.keys(p.cells[row] ?? {}).map(Number).sort((a, b) => a - b);
const cellAt = (p, unit) => cellUnits(p.subdivisions[Math.floor(unit / METERS[p.meter].beat)]);

// Unidades desde una posición hasta la siguiente nota de la fila (dando la vuelta al compás).
function gapAfter(p, row, unit) {
  const { steps } = METERS[p.meter];
  return Math.min(steps, ...starts(p, row).filter((u) => u !== unit).map((u) => (u - unit + steps) % steps));
}

export function lengthOf(p, row, unit) {
  const gap = gapAfter(p, row, unit);
  return Math.min(p.lengths?.[row]?.[unit] ?? (p.legato ? gap : cellAt(p, unit) / 2), gap);
}

// Comienzo de la nota que ocupa esa posición (o null).
export function noteAt(p, row, unit) {
  return starts(p, row).find((u) => u <= unit && unit < u + lengthOf(p, row, u)) ?? null;
}

// Pone una nota (por defecto, de una casilla). Si cae dentro de otra, la otra se acorta.
export function addNote(p, row, unit, length = cellAt(p, unit)) {
  fixLengths(p);
  (p.cells[row] ??= {})[unit] = 1;
  (p.lengths[row] ??= {})[unit] = length;
  fixLengths(p);
}

export function removeNote(p, row, unit) {
  fixLengths(p);
  for (const map of [p.cells, p.lengths]) {
    if (!map[row]) continue;
    delete map[row][unit];
    if (!Object.keys(map[row]).length) delete map[row];
  }
}

export function removeRow(p, row) {
  for (const unit of starts(p, row)) removeNote(p, row, unit);
}

// Lleva una nota a otra fila o posición con su duración, sin salirse del compás. Si allí ya empieza
// otra nota, no hace nada (devuelve false).
export function moveNote(p, from, to) {
  if (p.cells[to.row]?.[to.unit] && (from.row !== to.row || from.unit !== to.unit)) return false;
  const length = Math.min(lengthOf(p, from.row, from.unit), METERS[p.meter].steps - to.unit);
  removeNote(p, from.row, from.unit);
  addNote(p, to.row, to.unit, length);
  return true;
}

// Todas las notas picadas (media casilla) o ligadas (hasta la siguiente de su fila).
export function setAllLengths(p, legato) {
  p.legato = legato;
  p.lengths = {};
  fixLengths(p);
}

// ¿Están todas picadas (false) o todas ligadas (true)? null si hay de todo o no hay notas.
export function commonLength(p) {
  const all = Object.keys(p.cells).flatMap((row) => starts(p, row).map((u) => [lengthOf(p, row, u), cellAt(p, u) / 2, gapAfter(p, row, u)]));
  if (!all.length) return null;
  if (all.every(([length, , gap]) => length === gap)) return true;
  return all.every(([length, half]) => length === half) ? false : null;
}

// Deja escrita la duración de cada nota, sin pisar a la siguiente.
function fixLengths(p) {
  p.lengths = Object.fromEntries(Object.keys(p.cells).map((row) => [row,
    Object.fromEntries(starts(p, row).map((u) => [u, lengthOf(p, row, u)]))]));
  return p;
}

// Convierte un patrón propio en el formato del motor: { meter, name, custom, events }.
export function compile(pattern) {
  const ticksPerUnit = PPQ / unitsPerQuarter(pattern.meter);
  const events = {};
  for (const rowId of ROW_IDS) {
    const row = pattern.cells[rowId];
    if (!row) continue;
    for (const unit of Object.keys(row).map(Number)) {
      (events[unit] ??= []).push([rowEvent(rowId), `${Math.round(lengthOf(pattern, rowId, unit) * ticksPerUnit)}i`, VELOCITY]);
    }
  }
  return { meter: pattern.meter, name: pattern.name, custom: true, events };
}

// Cambia la subdivisión de un pulso: cada nota del pulso pasa a la casilla más cercana de la nueva
// subdivisión (si dos coinciden, quedan en una). Las notas de hasta una casilla se ajustan a la nueva.
export function setSubdivision(pattern, beatIndex, sub) {
  const { beat } = METERS[pattern.meter];
  const size = cellUnits(sub);
  const before = cellUnits(pattern.subdivisions[beatIndex]);
  const start = beatIndex * beat;
  fixLengths(pattern);
  for (const [id, row] of Object.entries(pattern.cells)) {
    const lengths = pattern.lengths[id];
    const moved = Object.keys(row).map(Number).filter((u) => u >= start && u < start + beat).map((u) => [u, lengths[u]]);
    for (const [unit] of moved) {
      delete row[unit];
      delete lengths[unit];
    }
    for (const [unit, length] of moved) {
      const to = Math.min(start + Math.round((unit - start) / size) * size, start + beat - size);
      row[to] = 1;
      lengths[to] = Math.max(lengths[to] ?? 0, length <= before ? (length / before) * size : length);
    }
  }
  pattern.subdivisions[beatIndex] = sub;
  fixLengths(pattern);
}

// Fila del editor para un evento de un patrón de fábrica. Las notas del bajo pasan a los grados de la
// escala en el bajo: 3ª y 5ª siguen al acorde; 6ª y 7ª son las de la escala.
function rowForEvent(what) {
  if (typeof what === 'number') return String(Math.min(what, 4));
  if (what === 'T') return 'l3';
  if (what === 'F' || what === 'x7') return 'l5';
  if (what === 'x9') return 'l6';
  if (what === 'x10' || what === 'x11') return 'l7';
  return what;
}

// Duración de un evento del motor ('8n', '4n.' o '24i') en unidades.
function durationUnits(duration, meter) {
  const [, n, kind, dot] = /^(\d+)([in])(\.?)$/.exec(duration);
  if (kind === 'i') return Number(n) / (PPQ / unitsPerQuarter(meter));
  return (4 / Number(n)) * (dot ? 1.5 : 1) * unitsPerQuarter(meter);
}

// Casillas más grandes en las que caben todas las notas de un patrón de fábrica: corcheas si puede
// ser y, si no, la rejilla en la que está escrito.
function factorySubdivision(source, meter) {
  const simple = METERS[meter].compound ? 3 : 2;
  return Object.keys(source.events).every((u) => Number(u) % cellUnits(simple) === 0) ? simple : defaultSubdivision(meter);
}

// Copia editable de un patrón (de fábrica o propio), con las mismas duraciones.
export function toEditable(id, name) {
  const source = PATTERNS[id];
  const meter = source.meter ?? '4/4';
  const cells = {};
  const lengths = {};
  for (const [unit, events] of Object.entries(source.events)) {
    for (const [what, duration] of events) {
      const row = rowForEvent(what);
      (cells[row] ??= {})[unit] = 1;
      (lengths[row] ??= {})[unit] = durationUnits(duration, meter);
    }
  }
  const subdivisions = Array.from({ length: METERS[meter].beats }, () => factorySubdivision(source, meter));
  // Un patrón propio conserva su subdivisión.
  const own = source.custom ? source.subdivisions : null;
  return fixLengths({ id: newId(), name, meter, legato: true, subdivisions: own ? [...own] : subdivisions, cells, lengths });
}

export function emptyPattern(meter, name) {
  const subdivisions = Array.from({ length: METERS[meter].beats }, () => (METERS[meter].compound ? 3 : 2));
  return { id: newId(), name, meter, legato: false, subdivisions, cells: {}, lengths: {} };
}

export function newId() {
  return `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Patrón del formato de la fase 5 (rejilla fija de semicorcheas o corcheas, notas extra con registro)
// al formato actual.
export function migrateV1(p) {
  if (!p || typeof p !== 'object' || !Object.hasOwn(METERS, p.meter)) return null;
  const m = METERS[p.meter];
  const factor = m.beat / m.grid;
  const extra = { e2: 2, e5: 4, e9: 6, e10: 7, e11: 7 };
  const cells = {};
  for (const [row, steps] of Object.entries(p.cells ?? {})) {
    let target = row;
    if (row === 'T') target = 'l3';
    else if (row === 'F') target = 'l5';
    else if (extra[row]) target = `${p.registers?.[row] === 'mid' ? 'm' : 'l'}${extra[row]}`;
    for (const step of Object.keys(steps ?? {})) (cells[target] ??= {})[Number(step) * factor] = 1;
  }
  return { ...p, subdivisions: Array.from({ length: m.beats }, () => m.grid), cells };
}

// Valida los patrones guardados: descarta lo que no encaje (casillas fuera de su subdivisión,
// filas o valores raros…). Las casillas con intensidad (1, 2 o 3, de versiones anteriores) quedan
// encendidas.
export function sanitizePatterns(saved) {
  if (!Array.isArray(saved)) return [];
  const out = [];
  for (const p of saved.slice(0, MAX_PATTERNS)) {
    if (!p || typeof p !== 'object' || !/^u[a-z0-9]+$/.test(p.id) || !Object.hasOwn(METERS, p.meter)) continue;
    const { beats } = METERS[p.meter];
    const subdivisions = Array.from({ length: beats }, (_, b) => (SUBDIVISIONS.includes(p.subdivisions?.[b])
      ? p.subdivisions[b] : defaultSubdivision(p.meter)));
    const valid = new Set(cellPositions({ meter: p.meter, subdivisions }));
    const cells = {};
    const lengths = {};
    for (const rowId of ROW_IDS) {
      const row = p.cells?.[rowId];
      if (!row || typeof row !== 'object') continue;
      const clean = Object.fromEntries(Object.entries(row)
        .filter(([unit, level]) => valid.has(Number(unit)) && [1, 2, 3].includes(level))
        .map(([unit]) => [Number(unit), 1]));
      if (!Object.keys(clean).length) continue;
      cells[rowId] = clean;
      // Duraciones en medias unidades (la más corta es media casilla de un seisillo: 1).
      lengths[rowId] = Object.fromEntries(Object.keys(clean)
        .map((unit) => [unit, p.lengths?.[rowId]?.[unit]])
        .filter(([, n]) => Number.isInteger(n * 2) && n >= 1 && n <= METERS[p.meter].steps));
    }
    out.push(fixLengths({
      id: p.id,
      name: String(p.name ?? '').slice(0, MAX_NAME).trim() || p.id,
      meter: p.meter,
      legato: p.legato === true,
      subdivisions,
      cells,
      lengths,
    }));
  }
  return out;
}

// Registra los patrones propios en el motor (y quita los que ya no existen).
export function applyPatterns(list) {
  registerPatterns(Object.fromEntries(list.map((p) => [p.id, { ...compile(p), subdivisions: p.subdivisions }])));
}

export function loadPatterns() {
  let list = [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) list = sanitizePatterns(JSON.parse(saved));
    else list = sanitizePatterns((JSON.parse(localStorage.getItem(STORAGE_KEY_V1)) ?? []).map(migrateV1));
  } catch { /* sin almacenamiento o datos dañados: sin patrones propios */ }
  applyPatterns(list);
  return list;
}

export function savePatterns(list) {
  applyPatterns(list);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch { /* sin almacenamiento disponible: duran lo que dure la página */ }
}

// Nombre para mostrar: el propio o el de fábrica traducido.
export function patternLabel(id, t) {
  return PATTERNS[id]?.custom ? PATTERNS[id].name : t(`pattern_${id}`);
}
