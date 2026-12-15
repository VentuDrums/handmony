// El pentagrama de la pantalla de tocar: los últimos acordes, escritos con notas de verdad.
// Clave de Sol con un 8 debajo: suena una octava más grave de lo escrito.
import { writtenNotes, layoutNotes } from '../music/notation.js';
import { voiceChord } from '../music/theory.js';

// Signos de la fuente Petaluma (estándar SMuFL).
const CLEF = '';
const ALTER = { '-2': '', '-1': '', 1: '', 2: '' };
const OCTAVE = { octUp: '8va', octDown: '8vb' };
const BOTTOM_LINE = 2; // Mi: dos grados por encima del Do central escrito

export class Score {
  // describe(entry) → { name, spelling }; onPick(item) al tocar un acorde escrito.
  constructor(svg, { describe, onPick }) {
    this.svg = svg;
    this.describe = describe;
    this.items = [];
    this.currentId = null;
    this.drawnId = 0; // el último acorde ya dibujado: solo el nuevo se anima
    svg.addEventListener('click', (e) => this.pick(e, onPick));
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.pick(e, onPick);
    });
    new ResizeObserver(() => this.draw()).observe(svg);
  }

  pick(e, onPick) {
    const id = Number(e.target.closest('[data-item]')?.dataset.item);
    const item = this.items.find((x) => x.id === id);
    if (item) onPick(item);
  }

  update(items, currentId) {
    this.items = items;
    this.currentId = currentId;
    this.draw();
  }

  draw() {
    const { width, height } = this.svg.getBoundingClientRect();
    if (!width || !height) return;
    const space = Math.min(height / 10.6, width / 30); // distancia entre líneas
    const bottom = height - space * 3; // línea de abajo; debajo caben las líneas adicionales
    const y = (step) => bottom - ((step - BOTTOM_LINE) * space) / 2;
    const left = space * 1.2;
    const lines = [0, 1, 2, 3, 4].map((i) => `M${left} ${bottom - i * space}H${width - left}`).join('');
    const start = space * 5;
    // En pantallas estrechas caben menos acordes: se ven los últimos.
    const count = Math.max(3, Math.min(8, Math.floor((width - start) / (space * 6.2))));
    const slot = (width - start - left) / count;
    const shown = this.items.slice(-count);
    const placed = shown.map((item) => this.place(item));
    // Todos los nombres a la misma altura: la del acorde más agudo.
    const tops = placed.map((notes) => y(notes.at(-1).step) - space * (notes.at(-1).alter ? 2 : 1.1));
    const nameY = Math.max(space * 1.5, Math.min(y(10) - space * 1.1, ...tops));
    const chords = shown.map((item, i) => this.chord(item, placed[i], start + slot * (i + 0.5), slot, space, y, nameY)).join('');
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svg.innerHTML = `<path class="staff" d="${lines}"/>
      <text class="music" x="${left + space * 0.6}" y="${y(4)}" font-size="${space * 4}">${CLEF}</text>${chords}`;
    this.drawnId = Math.max(this.drawnId, ...shown.map((x) => x.id));
  }

  // Notas escritas. Las octavas se escriben en su sitio con la indicación 8va u 8vb.
  place(item) {
    const shape = OCTAVE[item.inversion] ? 'root' : item.inversion;
    const { notes } = voiceChord(item.entry.chord, shape);
    // Escrito una octava más agudo de lo que suena (clave de Sol con 8).
    return layoutNotes(writtenNotes(item.entry.chord, notes.map((n) => n + 12), this.describe(item.entry).spelling));
  }

  chord(item, placed, x, slot, space, y, nameY) {
    const { name } = this.describe(item.entry);
    const octave = OCTAVE[item.inversion] ?? '';
    const r = space * 0.66; // medio ancho de la cabeza
    const ledgers = [];
    for (let s = 0; s >= placed[0].step; s -= 2) ledgers.push(s);
    for (let s = 12; s <= placed.at(-1).step; s += 2) ledgers.push(s);
    const wide = placed.some((n) => n.shifted) ? r * 1.8 : 0;
    const ledgerPath = ledgers.map((s) => `M${x - r * 1.6} ${y(s)}H${x + r * 1.6 + wide}`).join('');
    const heads = placed.map((n) => {
      const hx = x + (n.shifted ? r * 1.9 : 0);
      const sign = n.alter
        ? `<text x="${x - r * 1.35 - n.column * space * 1.15}" y="${y(n.step)}" text-anchor="end" font-size="${space * 4}">${ALTER[n.alter]}</text>` : '';
      return `<ellipse cx="${hx}" cy="${y(n.step)}" rx="${r}" ry="${space * 0.46}" transform="rotate(-18 ${hx} ${y(n.step)})"/>${sign}`;
    }).join('');
    const current = item.id === this.currentId;
    const fit = Math.min(space * 2, (slot * 1.45) / Math.max(3, name.length));
    const cls = `written${current ? ' current' : ''}${item.id > this.drawnId ? ' new' : ''}`;
    return `<g class="${cls}" data-item="${item.id}" role="button" tabindex="0" aria-label="${name}">
      <rect class="hit" x="${x - slot / 2 + 2}" y="0" width="${slot - 4}" height="100%"/>
      <path class="staff" d="${ledgerPath}"/>
      <text class="written-name" x="${x}" y="${nameY}" text-anchor="middle" font-size="${fit}">${name}</text>
      <g class="music">${heads}</g>
      ${octave ? `<text class="written-octave" x="${x + r * 2}" y="${y(octave === '8va' ? 11 : 0)}" font-size="${space * 1.2}">${octave}</text>` : ''}
    </g>`;
  }
}
