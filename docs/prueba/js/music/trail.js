// Los últimos acordes tocados, para verlos escritos y poder repetirlos. Solo viven en pantalla.
export const TRAIL_LENGTH = 8;

const same = (a, b) => a.chord.root === b.chord.root && a.chord.quality === b.chord.quality;

export class Trail {
  constructor(length = TRAIL_LENGTH) {
    this.length = length;
    this.items = [];
    this.nextId = 1;
    this.open = false; // el último acorde sigue sonando
  }

  // Un acorde nuevo se añade; si es el mismo que suena, solo cambia su inversión.
  play(entry, inversion) {
    const last = this.items.at(-1);
    if (this.open && last && same(last.entry, entry)) {
      last.entry = entry;
      last.inversion = inversion;
      return last;
    }
    const item = { id: this.nextId++, entry, inversion };
    this.items = [...this.items, item].slice(-this.length);
    this.open = true;
    return item;
  }

  silence() { this.open = false; }

  clear() {
    this.items = [];
    this.open = false;
  }
}
