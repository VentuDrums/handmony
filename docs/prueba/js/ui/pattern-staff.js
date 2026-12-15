// Dibuja un patrón en dos pentagramas: arriba las notas del acorde (clave de Sol con un 8 debajo: suena
// una octava más grave) y abajo el bajo (clave de Fa). La separación es proporcional al tiempo, para
// que la línea que recorre el compás vaya con las notas.
import { writeStaff } from '../music/rhythm.js';
import { layoutNotes } from '../music/notation.js';
import { METERS } from '../music/timing.js';

// Signos de la fuente Petaluma (estándar SMuFL).
const glyph = (code) => String.fromCodePoint(code);
const CLEF = { chord: glyph(0xe052), bass: glyph(0xe062) };
const HEAD = { 1: glyph(0xe0a2), 2: glyph(0xe0a3), 4: glyph(0xe0a4), 8: glyph(0xe0a4), 16: glyph(0xe0a4) };
const REST = { 1: glyph(0xe4e3), 2: glyph(0xe4e4), 4: glyph(0xe4e5), 8: glyph(0xe4e6), 16: glyph(0xe4e7) };
const FLAG = { up: { 8: glyph(0xe240), 16: glyph(0xe242) }, down: { 8: glyph(0xe241), 16: glyph(0xe243) } };
const SIGN = { '-2': glyph(0xe264), '-1': glyph(0xe260), 0: glyph(0xe261), 1: glyph(0xe262), 2: glyph(0xe263) };
const digits = (n) => [...String(n)].map((d) => glyph(0xe080 + Number(d))).join('');

// Altura de la línea de abajo, en grados desde el Do central (arriba, escrito una octava más agudo).
const BOTTOM = { chord: 2, bass: -10 };
const HEAD_WIDTH = 1.25; // en espacios del pentagrama, como todo lo demás
const STEM = 3.4;
const MIN_STEM = 2.6;
const NAME_SIZE = 1.5;

const round = (n) => Math.round(n * 100) / 100;

// Dirección de las plicas y límites de un pentagrama: todo en grados, sin tamaño.
function prepare(pattern, part, notesOf) {
  const { voices, ringing } = writeStaff(pattern, part);
  const middle = BOTTOM[part] + 4;
  const mean = (voice) => {
    const steps = voice.flatMap((f) => f.rows.flatMap((r) => notesOf(r).map((n) => n.step)));
    return steps.reduce((a, b) => a + b, 0) / Math.max(1, steps.length);
  };
  const upper = voices.length > 1 && mean(voices[1]) > mean(voices[0]) ? 1 : 0;
  const layers = voices.map((voice, index) => {
    const items = voice.map((f) => {
      const unique = new Map(f.rows.flatMap(notesOf).map((n) => [n.midi, n]));
      return { ...f, notes: layoutNotes([...unique.values()].sort((a, b) => a.step - b.step)) };
    });
    // Corcheas y semicorcheas seguidas de un mismo pulso, unidas con una barra.
    const groups = [];
    for (const item of items) {
      const beat = Math.floor(item.start / 12);
      const last = groups.at(-1);
      if (item.value < 8 || !item.rows.length) groups.push({ beat: null, items: [item] });
      else if (last && last.beat === beat) last.items.push(item);
      else groups.push({ beat, items: [item] });
    }
    for (const g of groups) {
      const steps = g.items.flatMap((i) => i.notes.map((n) => n.step));
      if (!steps.length) continue;
      const [low, high] = [Math.min(...steps), Math.max(...steps)];
      if (voices.length > 1) g.up = index === upper;
      else g.up = middle - low >= high - middle;
      for (const i of g.items) i.up = g.up;
    }
    return { items, groups, shift: voices.length > 1 ? (index === upper ? 1 : -1) : 0 };
  });
  const notes = layers.flatMap((l) => l.items.flatMap((i) => i.notes.map((n) => ({ step: n.step, up: i.up, stem: i.value > 1 }))));
  const reach = (n, up) => (n.stem && n.up === up ? STEM * 2 + 2 : 3);
  return {
    part, layers, ringing,
    top: Math.max(BOTTOM[part] + 9, ...notes.map((n) => n.step + reach(n, true))),
    bottom: Math.min(BOTTOM[part] - 1, ...notes.map((n) => n.step - reach(n, false))),
  };
}

// container: donde va; notesOf(fila) → [{ midi, step, alter }]; nameOf(filas) → texto debajo de las notas.
// height: alto disponible (null = tamaño fijo). Devuelve { bars, ringing }: las figuras que se
// encienden al sonar, como las barras del editor.
export function drawStaff(container, { pattern, notesOf, nameOf, label, height }) {
  const { steps, beats, compound } = METERS[pattern.meter];
  container.innerHTML = ''; // el dibujo anterior no debe contar al medir el ancho
  const staffs = ['chord', 'bass'].map((part) => prepare(pattern, part, notesOf));

  // Alto total en espacios: cada pentagrama con lo que sobresale y sus nombres debajo.
  const above = (st) => (st.top - BOTTOM[st.part] - 8) / 2;
  const below = (st) => (BOTTOM[st.part] - st.bottom) / 2;
  const total = staffs.reduce((sum, st) => sum + above(st) + 4 + below(st) + NAME_SIZE + 1, 0);
  const dense = Math.max(...pattern.subdivisions) * beats;
  const s = Math.max(10, Math.min(height ? height / total : 11, container.clientWidth / (dense * 2.5 + 14), 22));
  const left = 1.2 * s;
  const wideTime = String(compound ? beats * 3 : beats).length > 1;
  const signed = staffs.some((st) => st.layers.some((l) => l.items.some((i) => i.start === 0 && i.notes.some((n) => n.alter))));
  const origin = left + ((wideTime ? 10.2 : 8.8) + (signed ? 1.8 : 0)) * s; // centro de la primera nota
  const width = Math.max(container.clientWidth, origin + dense * s * 2.5 + 2.4 * s);
  const right = width - 1.4 * s;
  const scale = (right - 1.2 * s - origin) / steps;
  const centre = (unit) => origin + unit * scale;
  const text = (code, x, y, extra = '', size = 4) => `<text class="music" x="${round(x)}" y="${round(y)}" font-size="${round(size * s)}" ${extra}>${code}</text>`;

  let offset = 0;
  const tops = [];
  const body = staffs.map((st) => {
    const { part } = st;
    const line0 = offset + (above(st) + 4) * s; // línea de abajo
    tops.push(line0 - 4 * s);
    const y = (step) => line0 - ((step - BOTTOM[part]) * s) / 2;
    const nameY = line0 + (below(st) + NAME_SIZE * 0.85) * s;
    offset = line0 + (below(st) + NAME_SIZE + 1) * s;
    let out = `<path class="ed-line" d="${[0, 1, 2, 3, 4].map((i) => `M${left} ${round(line0 - i * s)}H${right}`).join('')}"/>`;
    out += text(CLEF[part], left + 0.6 * s, part === 'chord' ? line0 - s : line0 - 3 * s);
    const time = left + (wideTime ? 6.1 : 5.4) * s;
    out += text(digits(compound ? beats * 3 : beats), time, line0 - 3 * s, 'text-anchor="middle"', 3)
      + text(digits(compound ? 8 : 4), time, line0 - s, 'text-anchor="middle"', 3);

    // Alteraciones: se escriben al cambiar, como en una partitura.
    const signs = new Map();
    const inTime = st.layers.flatMap((l) => l.items).filter((i) => i.rows.length).sort((a, b) => a.start - b.start);
    for (const item of inTime) {
      for (const n of item.notes) {
        n.sign = item.attack && (signs.get(n.step) ?? 0) !== n.alter;
        signs.set(n.step, n.alter);
      }
    }

    const names = new Map();
    for (const item of inTime) if (item.attack) names.set(item.start, [...(names.get(item.start) ?? []), ...item.rows]);

    for (const layer of st.layers) {
      const other = st.layers.find((l) => l !== layer);
      for (const g of layer.groups) {
        const [first] = g.items;
        if (!first.rows.length) {
          const x = first.bar ? centre(steps / 2) : centre(first.start);
          const shift = layer.shift * 2;
          const step = BOTTOM[part] + (first.value === 1 ? 6 : 4) + shift;
          out += text(REST[first.value], x, y(step), 'text-anchor="middle"');
          if (first.dots) out += `<circle cx="${round(x + 1.1 * s)}" cy="${round(y(step + 1))}" r="${round(0.2 * s)}"/>`;
          continue;
        }
        out += drawGroup(g, { layer, other, y, centre, s, text, right, part });
      }
      out += tuplets(layer, { y, centre, s, part });
    }
    // Nombres, todos del mismo tamaño: el que deja sitio a los que están más juntos.
    const starts = [...names.keys()];
    const values = starts.map((unit) => nameOf(names.get(unit)));
    const size = Math.max(10, Math.min(NAME_SIZE * s, ...starts.slice(1).map((unit, i) => {
      const room = centre(unit) - centre(starts[i]) - 0.4 * s;
      return (room * 1.75) / ((Math.max(2, values[i].length) + Math.max(2, values[i + 1].length)) / 2);
    })));
    starts.forEach((unit, i) => {
      out += `<text class="ed-name" x="${round(centre(unit))}" y="${round(nameY)}" text-anchor="middle" font-size="${round(size)}">${values[i]}</text>`;
    });
    return out;
  }).join('');

  // Barras de compás: la del final es de repetición, porque el patrón suena en bucle.
  const [y1, y2] = [tops[0], tops[1] + 4 * s];
  const dots = tops.flatMap((t) => [1.5, 2.5].map((k) => `<circle cx="${round(right - 1.35 * s)}" cy="${round(t + k * s)}" r="${round(0.22 * s)}"/>`)).join('');
  const frame = `<path class="ed-line" d="M${left} ${round(y1)}V${round(y2)}M${round(right - 0.85 * s)} ${round(y1)}V${round(y2)}"/>
    <rect x="${round(right - 0.5 * s)}" y="${round(y1)}" width="${round(0.5 * s)}" height="${round(y2 - y1)}"/>${dots}`;
  container.innerHTML = `<svg width="${round(width)}" height="${round(offset)}" viewBox="0 0 ${round(width)} ${round(offset)}" role="img" aria-label="${label}">${frame}${body}</svg>
    <div class="playhead" hidden style="inset:0 auto;left:${round(origin)}px;width:${round(steps * scale)}px"><i></i></div>`;
  const bars = [...container.querySelectorAll('[data-start]')].map((el) => ({ el, start: Number(el.dataset.start), length: Number(el.dataset.length) }));
  return { bars, ringing: staffs.some((st) => st.ringing) };
}

// Un grupo de notas con su plica: una figura suelta o varias unidas con barra.
function drawGroup(g, { layer, other, y, centre, s, text, right, part }) {
  const dir = g.up ? -1 : 1;
  const half = (HEAD_WIDTH * s) / 2;
  const place = g.items.map((item) => {
    // Dos voces con notas pegadas a la vez: la de abajo se aparta un poco.
    const clash = other && !g.up && other.items.some((o) => o.rows.length && o.start === item.start
      && o.notes.some((a) => item.notes.some((b) => Math.abs(a.step - b.step) <= 1)));
    const x = centre(item.start) + (clash ? HEAD_WIDTH * s : 0);
    const seconds = item.notes.some((n) => n.shifted);
    const stemX = x + (g.up || seconds ? half - 0.06 * s : -half + 0.06 * s);
    const [low, high] = [item.notes[0].step, item.notes.at(-1).step];
    return { item, x, stemX, from: y(g.up ? low : high), tip: y(g.up ? high : low) };
  });

  // Final de las plicas. Con barra: una recta algo inclinada, sin plicas demasiado cortas.
  const [a, b] = [place[0], place.at(-1)];
  const beamed = place.length > 1;
  const tilt = beamed ? Math.max(-0.8 * s, Math.min(0.8 * s, (b.tip - a.tip) / 3)) : 0;
  const at = (p) => (beamed ? ((p.stemX - a.stemX) / (b.stemX - a.stemX)) * tilt : 0);
  const need = place.map((p) => p.tip + dir * (beamed ? MIN_STEM : STEM) * s - at(p));
  const base = g.up ? Math.min(...need) : Math.max(...need);
  for (const p of place) p.end = base + at(p);
  g.beam = { base, tilt, a, b, at };

  let out = '';
  for (const { item, x, stemX, from, end } of place) {
    const steps = item.notes.map((n) => n.step);
    const [low, high] = [steps[0], steps.at(-1)];
    const bottom = BOTTOM[part];
    const ledgers = [];
    for (let k = bottom - 2; k >= low; k -= 2) ledgers.push(k);
    for (let k = bottom + 10; k <= high; k += 2) ledgers.push(k);
    const wide = item.notes.some((n) => n.shifted) ? HEAD_WIDTH * s : 0;
    let inner = `<rect class="lit" x="${round(x - half - 0.35 * s)}" y="${round(y(high) - 0.85 * s)}" width="${round(2 * half + wide + 0.7 * s)}" height="${round(y(low) - y(high) + 1.7 * s)}" rx="${round(0.4 * s)}"/>`;
    inner += ledgers.length ? `<path class="ed-line" d="${ledgers.map((k) => `M${round(x - half - 0.4 * s)} ${round(y(k))}H${round(x + half + wide + 0.4 * s)}`).join('')}"/>` : '';
    for (const n of item.notes) {
      const hx = x - half + (n.shifted ? HEAD_WIDTH * s - 0.1 * s : 0);
      inner += text(HEAD[item.value], hx, y(n.step));
      if (n.sign) inner += text(SIGN[n.alter], x - half - 0.25 * s - n.column * 1.1 * s, y(n.step), 'text-anchor="end"');
      const dotY = y(n.step % 2 ? n.step : n.step + 1);
      if (item.dots) inner += `<circle cx="${round(x + half + wide + 0.5 * s)}" cy="${round(dotY)}" r="${round(0.2 * s)}"/>`;
      // Ligadura a la siguiente figura (o hacia el compás que viene).
      if (item.tie || item.open) {
        const x1 = x + half + 0.1 * s;
        const x2 = item.tie ? centre(item.start + item.length) - half - 0.1 * s : Math.min(right - 1.8 * s, x1 + 2.4 * s);
        const ty = y(n.step) - dir * 0.75 * s;
        out += `<path class="ed-tie" stroke-width="${round(0.16 * s)}" d="M${round(x1)} ${round(ty)}Q${round((x1 + x2) / 2)} ${round(ty - dir * 0.9 * s)} ${round(x2)} ${round(ty)}"/>`;
      }
    }
    if (item.staccato && item.attack) {
      const edge = g.up ? y(low) + 1.1 * s : y(high) - 1.1 * s;
      inner += `<circle cx="${round(x)}" cy="${round(edge)}" r="${round(0.22 * s)}"/>`;
    }
    if (item.value > 1) inner += `<path class="ed-stem" stroke-width="${round(0.14 * s)}" d="M${round(stemX)} ${round(from)}V${round(end)}"/>`;
    if (!beamed && item.value >= 8) inner += text(FLAG[g.up ? 'up' : 'down'][item.value], stemX - 0.06 * s, end);
    out += `<g class="ed-note" data-start="${item.start}" data-length="${item.length}" data-rows="${item.rows.join(' ')}">${inner}</g>`;
  }
  if (beamed) {
    const thick = 0.5 * s;
    const beam = (p, q, level) => {
      const d = -dir * level * 0.78 * s;
      const [x1, x2] = [p.stemX - 0.07 * s, q.stemX + 0.07 * s];
      const [y1, y2] = [p.end + d, q.end + d];
      return `<path d="M${round(x1)} ${round(y1)}L${round(x2)} ${round(y2)}v${round(-dir * thick)}L${round(x1)} ${round(y1 - dir * thick)}z"/>`;
    };
    out += beam(a, b, 0);
    // Segunda barra entre semicorcheas; la que va sola lleva un trozo hacia su compañera.
    place.forEach((p, i) => {
      if (p.item.value !== 16) return;
      const next = place[i + 1];
      const prev = place[i - 1];
      if (next?.item.value === 16) out += beam(p, next, 1);
      else if (prev?.item.value !== 16) {
        const near = prev ?? next;
        const ratio = Math.min(1, (1.1 * s) / Math.abs(near.stemX - p.stemX));
        const stub = { stemX: p.stemX + (near.stemX - p.stemX) * ratio, end: p.end + (near.end - p.end) * ratio };
        out += prev ? beam(stub, p, 1) : beam(p, stub, 1);
      }
    });
  }
  return out;
}

// Número de los grupos irregulares (3, 6, 2 o 4) y corchete si no van unidos por una barra.
function tuplets(layer, { y, centre, s, part }) {
  let out = '';
  const beats = new Set(layer.items.filter((i) => i.tuplet).map((i) => Math.floor(i.start / 12)));
  for (const beat of beats) {
    const items = layer.items.filter((i) => Math.floor(i.start / 12) === beat);
    if (!items.some((i) => i.rows.length)) continue;
    const groups = layer.groups.filter((g) => g.items.some((i) => items.includes(i)));
    const played = groups.filter((g) => g.beam);
    const up = layer.shift ? layer.shift > 0 : played[0].up;
    const dir = up ? -1 : 1;
    const joined = groups.length === 1 && groups[0].items.length === items.length;
    const x1 = centre(items[0].start) - 0.7 * s;
    const x2 = centre(items.at(-1).start) + 0.9 * s;
    const edge = BOTTOM[part] + (up ? 8 : 0);
    const reach = [y(edge), ...played.flatMap((g) => [g.beam.base, g.beam.base + g.beam.tilt, ...g.items.flatMap((i) => i.notes.map((n) => y(n.step)))])];
    const ty = (up ? Math.min(...reach) : Math.max(...reach)) + dir * 0.9 * s;
    const mid = (x1 + x2) / 2;
    out += `<text class="ed-tuplet" x="${round(mid)}" y="${round(ty + 0.45 * s)}" text-anchor="middle" font-size="${round(1.5 * s)}">${items[0].tuplet || items.find((i) => i.tuplet).tuplet}</text>`;
    if (!joined) out += `<path class="ed-line" d="M${round(x1)} ${round(ty - dir * 0.5 * s)}V${round(ty)}H${round(mid - 0.8 * s)}M${round(mid + 0.8 * s)} ${round(ty)}H${round(x2)}V${round(ty - dir * 0.5 * s)}"/>`;
  }
  return out;
}
