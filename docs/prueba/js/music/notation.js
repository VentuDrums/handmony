// De un acorde a notas escritas: qué nota es (Do, Re…), con qué alteración y a qué altura del pentagrama.
import { QUALITIES, noteName } from './theory.js';

const LETTERS = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11];
const mod = (n, m) => ((n % m) + m) % m;

// Distancia en letras desde la fundamental según el intervalo en semitonos. La 9 (en °7) es una
// séptima disminuida; en los acordes de sexta, una sexta.
function letterSteps(quality, interval) {
  if (interval === 9) return quality === 'dim7' ? 6 : 5;
  return { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 10: 6, 11: 6, 14: 1 }[interval];
}

// Notas escritas del acorde, de grave a aguda: { midi, step, alter }.
// - step: altura en grados de la escala; 0 es el Do central (MIDI 60) sin contar alteraciones.
// - alter: -2 doble bemol … 2 doble sostenido.
export function writtenNotes(chord, midiNotes, spelling = 'mixed') {
  const rootName = noteName(chord.root, 'latin', spelling);
  const rootLetter = LETTERS.indexOf(rootName.replace(/[♯♭]/, ''));
  return [...midiNotes].sort((a, b) => a - b).map((midi) => {
    const interval = QUALITIES[chord.quality].intervals.find((i) => mod(chord.root + i - midi, 12) === 0);
    const letter = mod(rootLetter + letterSteps(chord.quality, interval), 7);
    const alter = mod(midi - NATURAL_PC[letter] + 6, 12) - 6;
    const octave = (midi - alter - NATURAL_PC[letter]) / 12 - 5;
    return { midi, step: octave * 7 + letter, alter };
  });
}

// Nota escrita a partir de su nombre (Mi♭, Fa♯…), para las que no son del acorde.
export function writtenAs(midi, name) {
  const letter = LETTERS.indexOf(name.replace(/[♯♭]+/, ''));
  const alter = name.split('♯').length - name.split('♭').length;
  return { midi, step: ((midi - alter - NATURAL_PC[letter]) / 12 - 5) * 7 + letter, alter };
}

// Colocación de las cabezas y alteraciones para que no se pisen.
// - shifted: la cabeza va a la derecha porque está a un grado de la anterior (Do-Re).
// - column: columna de la alteración (0 = pegada a la nota).
export function layoutNotes(notes) {
  let shifted = false;
  const placed = notes.map((n, i) => {
    shifted = i > 0 && n.step - notes[i - 1].step === 1 && !shifted;
    return { ...n, shifted, column: 0 };
  });
  const columns = []; // último grado ocupado en cada columna, de aguda a grave
  for (const n of [...placed].reverse()) {
    if (!n.alter) continue;
    let c = columns.findIndex((last) => last - n.step >= 6);
    if (c < 0) c = columns.length;
    columns[c] = n.step;
    n.column = c;
  }
  return placed;
}
