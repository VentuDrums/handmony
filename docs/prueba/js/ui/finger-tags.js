// Etiquetas que siguen a los dedos: cada uno lleva lo que suena al levantar hasta él
// (índice = 1 dedo, corazón = 2…, pulgar = mano abierta). La amarilla es la que suena.
const TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const BEFORE_TIP = { thumb: 3, index: 6, middle: 10, ring: 14, pinky: 18 };
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']; // el mismo orden que fingerStates()
const GESTURE = { index: 'one', middle: 'two', ring: 'three', pinky: 'four', thumb: 'five' };
// Gestos que no son «levantar hasta este dedo»: su etiqueta va entre los dedos que se usan.
const BETWEEN = { shaka: ['thumb', 'pinky'], rock: ['index', 'pinky'], thumb: ['thumb'], fist: ['index', 'ring'] };
const GAP = 6;

const clamp = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max));

// Del vídeo (0 a 1, sin espejo) a píxeles de la caja donde se ve, en espejo.
export function videoToBox({ x, y }, video, box, fit) {
  const ratios = [box.width / video.width, box.height / video.height];
  const scale = fit === 'contain' ? Math.min(...ratios) : Math.max(...ratios);
  return {
    x: (box.width - video.width * scale) / 2 + (1 - x) * video.width * scale,
    y: (box.height - video.height * scale) / 2 + y * video.height * scale,
  };
}

// Aparta las etiquetas que se pisan, sin salirse de la caja; la que suena solo se mueve si no cabe.
export function separate(spots, tags, box) {
  const keepInside = () => spots.forEach((s, i) => {
    s.x = clamp(s.x, tags[i].width / 2, box.width - tags[i].width / 2);
    s.y = clamp(s.y, (box.top ?? 0) + tags[i].height / 2, box.height - tags[i].height / 2);
  });
  keepInside();
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]];
        const overlapX = (tags[i].width + tags[j].width) / 2 + GAP - Math.abs(a.x - b.x);
        const overlapY = (tags[i].height + tags[j].height) / 2 + GAP - Math.abs(a.y - b.y);
        if (overlapX <= 0.5 || overlapY <= 0.5) continue;
        moved = true;
        // Por donde menos hay que moverse; si no se arregla (hay un borde), por el otro lado.
        const axis = (overlapX < overlapY) === (pass % 8 < 6) ? 'x' : 'y';
        const push = (axis === 'x' ? overlapX : overlapY) * (a[axis] <= b[axis] ? -1 : 1);
        const share = tags[i].active ? 0 : tags[j].active ? 1 : 0.5;
        a[axis] += push * share;
        b[axis] -= push * (1 - share);
      }
    }
    if (!moved) break;
    keepInside();
  }
}

// Sitio de cada etiqueta, sin pisarse. tags: [{ finger|null, active, width, height }];
// pts: los 21 puntos en píxeles; up: dedos estirados. Devuelve [{ x, y, from }] (from: de dónde sale la línea).
export function placeTags(tags, pts, up, side, box, activeGesture) {
  const xs = pts.map((p) => p.x);
  const widest = Math.max(...tags.map((tag) => tag.width));
  // Los dedos doblados se anotan por fuera de la mano; si ahí no caben, por dentro.
  let out = side === 'left' ? -1 : 1;
  const edge = () => (out < 0 ? Math.min(...xs) : Math.max(...xs));
  const fits = (x) => x - widest / 2 >= 0 && x + widest / 2 <= box.width;
  if (!fits(edge() + out * (widest / 2 + 16))) out = -out;
  const column = edge() + out * (widest / 2 + 16);

  const spots = tags.map((tag) => {
    if (!tag.finger) {
      const used = BETWEEN[activeGesture].map((f) => pts[TIP[f]]);
      const x = used.reduce((sum, p) => sum + p.x, 0) / used.length;
      const top = activeGesture === 'fist' ? Math.min(...pts.map((p) => p.y)) : Math.min(...used.map((p) => p.y));
      return { x, y: top - tag.height * 0.7, from: null };
    }
    const tip = pts[TIP[tag.finger]];
    if (up.includes(tag.finger)) {
      const base = pts[BEFORE_TIP[tag.finger]];
      const length = Math.hypot(tip.x - base.x, tip.y - base.y) || 1;
      const reach = tag.height * 0.35;
      return { x: tip.x + ((tip.x - base.x) / length) * reach, y: tip.y + ((tip.y - base.y) / length) * reach, from: null };
    }
    return { x: column, y: tip.y, from: { x: tip.x, y: tip.y } };
  });

  // Columna de doblados: en el orden de altura de sus puntas, para que las líneas no se crucen.
  const folded = spots.map((s, i) => ({ s, tag: tags[i] })).filter(({ s }) => s.from).sort((a, b) => a.s.y - b.s.y);
  if (folded.length) {
    const total = folded.reduce((sum, { tag }) => sum + tag.height + GAP, -GAP);
    const middle = folded.reduce((sum, { s }) => sum + s.y, 0) / folded.length;
    let y = clamp(middle - total / 2, box.top ?? 0, box.height - total);
    for (const { s, tag } of folded) {
      s.y = y + tag.height / 2;
      y += tag.height + GAP;
    }
  }

  separate(spots, tags, box);
  return spots;
}

export class FingerTags {
  // root: capa encima del vídeo. label(side, gesture) → texto corto, o '' si el gesto no hace nada.
  constructor(root, { label }) {
    this.root = root;
    this.label = label;
    this.hands = {};
    for (const side of ['left', 'right']) {
      const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      lines.append(path);
      root.append(lines);
      const tags = [...FINGERS, null].map((finger) => {
        const el = document.createElement('span');
        el.className = 'tag';
        el.hidden = true;
        root.append(el);
        return { finger, el, text: '', active: false, width: 0, height: 0, x: null, y: null };
      });
      this.hands[side] = { path, tags };
    }
    this.measure = () => {
      const css = getComputedStyle(root);
      this.frame = { width: root.clientWidth, height: root.clientHeight };
      // Las etiquetas dejan libre el menú, arriba, y el volumen, a la derecha.
      const keep = (side) => parseFloat(css.getPropertyValue(`--keep-${side}`)) || 0;
      this.box = { width: this.frame.width - keep('right'), height: this.frame.height, top: keep('top') };
      this.fit = css.getPropertyValue('--fit').trim() || 'cover';
      for (const { tags } of Object.values(this.hands)) tags.forEach((tag) => { tag.width = 0; });
    };
    new ResizeObserver(this.measure).observe(root);
    document.fonts?.ready.then(this.measure);
    this.measure();
  }

  // hand: { landmarks } o null; up: lista de fingerStates(); active: gesto que suena, o null.
  update(side, hand, up, active, video) {
    const { path, tags } = this.hands[side];
    const shown = [];
    if (hand) {
      const pts = hand.landmarks.map((p) => videoToBox(p, video, this.frame, this.fit));
      const palm = Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y);
      const own = BETWEEN[active] ? active : null;
      for (const tag of tags) {
        // Con el puño, los dedos no se distinguen: solo se dice qué hace.
        const gesture = tag.finger ? GESTURE[tag.finger] : own;
        const hidden = !gesture || (tag.finger && (active === 'fist' || (active === 'thumb' && tag.finger === 'thumb')));
        const text = hidden ? '' : this.label(side, gesture);
        const isActive = Boolean(text) && gesture === active;
        if (text !== tag.text || isActive !== tag.active) {
          Object.assign(tag, { text, active: isActive, width: 0 });
          tag.el.textContent = text;
          tag.el.classList.toggle('active', isActive);
        }
        if (text) shown.push(tag);
      }
      // Manos lejos de la cámara: solo cabe la que suena.
      const far = palm < this.frame.height * 0.11;
      const visible = far ? shown.filter((tag) => tag.active) : shown;
      for (const tag of tags) tag.el.hidden = !visible.includes(tag);
      for (const tag of visible) {
        if (!tag.width) Object.assign(tag, { width: tag.el.offsetWidth, height: tag.el.offsetHeight });
      }
      const raised = FINGERS.filter((_, i) => up[i]);
      let d = '';
      if (visible.length) {
        placeTags(visible, pts, raised, side, this.box, active).forEach((spot, i) => {
          const tag = visible[i];
          // Sigue de cerca los movimientos grandes y calma el temblor de los pequeños.
          if (tag.x === null) Object.assign(tag, { x: spot.x, y: spot.y });
          const follow = clamp(Math.hypot(spot.x - tag.x, spot.y - tag.y) / 60, 0.18, 0.6);
          tag.x += (spot.x - tag.x) * follow;
          tag.y += (spot.y - tag.y) * follow;
          tag.el.style.transform = `translate(${tag.x.toFixed(1)}px, ${tag.y.toFixed(1)}px) translate(-50%, -50%)`;
          if (spot.from) d += `M${spot.from.x.toFixed(1)} ${spot.from.y.toFixed(1)}L${tag.x.toFixed(1)} ${tag.y.toFixed(1)}`;
        });
      }
      path.setAttribute('d', d);
      for (const tag of tags) if (tag.el.hidden) tag.x = null;
      return;
    }
    path.setAttribute('d', '');
    for (const tag of tags) {
      tag.el.hidden = true;
      tag.x = null;
    }
  }
}
