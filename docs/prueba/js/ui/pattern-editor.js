// Editor de patrones en barras: una fila por nota (de aguda a grave) y cada nota es una barra que mide
// lo que dura. Las filas llevan el nombre que tienen en el acorde elegido; el patrón se guarda sin
// acorde (nota 1 del acorde, 2ª de la escala…), así que vale para cualquiera.
import { t } from '../i18n.js';
import { PATTERNS, patternsFor, notesForEvent, partOf } from '../music/patterns.js';
import { METERS } from '../music/timing.js';
import { QUALITIES, voiceChord, noteName, degreeName, chordName } from '../music/theory.js';
import { SCALE_DEGREES, chordForGesture, describe, spellingForChord } from '../music/left-hand.js';
import {
  ROWS, SUBDIVISIONS, cellPositions, toEditable, emptyPattern, savePatterns, patternLabel, setSubdivision,
  addNote, removeNote, removeRow, moveNote, noteAt, lengthOf, setAllLengths, commonLength, rowEvent,
} from '../music/custom-patterns.js';
import { writtenNotes, writtenAs } from '../music/notation.js';
import { drawStaff } from './pattern-staff.js';
import { handIcon } from './hand-icons.js';
import { initRecorder } from './pattern-recorder.js';

const $ = (sel) => document.querySelector(sel);
const DELETE_CONFIRM_MS = 3000;
const MAX_UNDO = 50;
const MOVE_AFTER_PX = 8; // menos que esto es un toque
// Grado de cada intervalo de un acorde (en semitonos desde la fundamental).
const DEGREE = { 0: 1, 2: 2, 3: 3, 4: 3, 5: 4, 6: 5, 7: 5, 8: 5, 9: 6, 10: 7, 11: 7, 14: 9 };
// Casillas que se pueden poner de una vez en todo el compás.
const GRIDS = { simple: [2, 3, 4], compound: [3, 6] };
const pc = (midi) => midi % 12;

function options(entries, selected) {
  return entries
    .map(([value, label]) => `<option value="${value}"${String(value) === String(selected) ? ' selected' : ''}>${label}</option>`)
    .join('');
}
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// settings y patterns se modifican aquí. onChange(): ajustes o patrones cambiados.
// preview(id, voicing, nombre, desdeElPrincipio) hace sonar un patrón en bucle; stopPreview() para; position() dice
// por qué unidad del compás va; audition(evento, voicing) hace sonar una nota suelta.
// live: sonido y cámara para grabar con la mano (ver pattern-recorder.js).
export function initPatternEditor({ settings, patterns, notation, onChange, preview, stopPreview, position, audition, live }) {
  const dialog = $('#editorDialog');
  const grid = $('#edGrid');
  let selected = null; // id del patrón que se ve
  let view = 'bars'; // 'bars' | 'staff': el mismo patrón, en barras o escrito
  let previewing = false;
  let chord = { root: 0, quality: 'maj' }; // acorde con el que se ve y se escucha
  let confirming = null; // borrar pide un segundo toque
  let shown = new Set(); // filas añadidas a mano
  let undo = []; // estados anteriores del patrón, en JSON

  const custom = () => patterns.find((p) => p.id === selected) ?? null;
  let source = null; // lo que se ve: el patrón propio o una copia del de fábrica

  // ---------- Acorde ----------
  // Siempre en estado fundamental, para que los nombres de las filas sean los que suenan.
  const voicing = () => voiceChord(chord, 'root', true, { tonic: settings.tonic, scale: settings.scale });
  const name = (midi, degree) => degreeName(chord.root, pc(midi), degree, notation, spellingForChord(settings, chord));
  const label = () => chordName(chord, notation, spellingForChord(settings, chord));
  const isChord = (c) => c.root === chord.root && c.quality === chord.quality;

  // Los acordes de la mano izquierda, cada uno con su gesto.
  const handChords = () => Object.keys(settings.leftMode === 'custom' ? settings.custom : SCALE_DEGREES)
    .map((gesture) => ({ gesture, entry: chordForGesture(settings, gesture) }))
    .filter(({ entry }) => entry);

  function renderChords() {
    $('#edChords').innerHTML = handChords().map(({ gesture, entry }) => `<button data-gesture="${gesture}" aria-pressed="${isChord(entry.chord)}">${handIcon(gesture, 'left')}<b>${describe(settings, entry, notation).name}</b></button>`).join('');
    $('#edRoot').innerHTML = options(Array.from({ length: 12 }, (_, n) => [n, noteName(n, notation, 'mixed')]), chord.root);
    $('#edQuality').innerHTML = options(Object.keys(QUALITIES).map((q) => [q, t(`quality_${q}`)]), chord.quality);
    $('#edRoot').setAttribute('aria-label', t('chordRoot'));
    $('#edQuality').setAttribute('aria-label', t('chordQuality'));
  }

  function setChord(next) {
    chord = { root: next.root, quality: next.quality };
    if (previewing) startPreview();
    render();
  }

  // ---------- Filas ----------
  // Nombre, grado y altura de una fila en el acorde elegido.
  function rowInfo(id) {
    const v = voicing();
    const midi = notesForEvent(rowEvent(id), v)[0];
    const inChord = v.notes.some((n) => pc(n) === pc(midi));
    const bass = partOf(rowEvent(id)) === 'bass';
    if (id === 'C') return { id, title: t('rowChord'), detail: '', bar: label(), midi: 200, inChord: true, bass };
    if (id === 'P') return { id, title: chordName({ root: chord.root, quality: '5' }, notation, spellingForChord(settings, chord)), detail: t('rowPower'), midi: 199, inChord: true, bass };
    let degree = id === 'B' ? 1 : Number(id.slice(1));
    let high = false;
    if (/^\d$/.test(id)) {
      const { intervals } = QUALITIES[chord.quality];
      const step = intervals[Number(id) % intervals.length];
      degree = chord.quality === 'dim7' && step === 9 ? 7 : DEGREE[step];
      high = Number(id) >= intervals.length;
    }
    const note = name(midi, degree);
    return { id, title: bass ? t('rowBass', { note }) : note, detail: t(high ? 'degreeHigh' : 'degreeN', { n: degree }), bar: note, midi, inChord, bass };
  }

  const used = (id) => Boolean(source.cells[id]);
  // Siempre a la vista: el acorde entero, sus notas (cuatro como poco) y el bajo.
  const always = () => ['C', 'B', ...Array.from({ length: Math.max(4, QUALITIES[chord.quality].intervals.length) }, (_, n) => String(n))];

  function visibleRows() {
    const base = always();
    return ROWS.map((r) => r.id)
      .filter((id) => base.includes(id) || shown.has(id) || used(id) || recorder.rows().includes(id))
      .map(rowInfo)
      .sort((a, b) => a.bass - b.bass || b.midi - a.midi);
  }

  // Botones para añadir o quitar filas: notas de la escala que no están en el acorde, notas del bajo y otras.
  function renderAdd() {
    $('#edAdd').hidden = !custom() || view === 'staff' || recorder.open;
    if ($('#edAdd').hidden) return;
    const base = always();
    const extra = (id) => !base.includes(id) && (shown.has(id) || used(id));
    const groups = {
      addScale: ROWS.filter((r) => r.group === 'scale').map((r) => r.id).filter((id) => extra(id) || !rowInfo(id).inChord),
      addBass: ROWS.filter((r) => r.group === 'scaleLow').map((r) => r.id).filter((id) => extra(id) || id !== 'l1'),
      addMore: ['4', 'P'].filter((id) => !base.includes(id)),
    };
    $('#edAdd').innerHTML = Object.entries(groups).map(([key, ids]) => `<div class="add-group" role="group" aria-label="${t(key)}"><b>${t(key)}</b>${ids.map((id) => {
      const { bar, title, detail, inChord } = rowInfo(id);
      const text = id === '4' ? `${title} <small>${detail}</small>` : bar ?? title;
      return `<button data-add="${id}" class="${inChord ? 'tone' : ''}" aria-pressed="${extra(id)}">${text}</button>`;
    }).join('')}</div>`).join('');
  }

  // ---------- Dibujo ----------
  function open() {
    if (!PATTERNS[selected] || (PATTERNS[selected].meter && PATTERNS[selected].meter !== settings.meter)) {
      choose(patternsFor(settings.meter).find((id) => !PATTERNS[id].sustain));
    }
    if (!dialog.open) {
      const chords = handChords();
      if (chords.length && !chords.some(({ entry }) => isChord(entry.chord))) ({ chord } = chords[0].entry);
    }
    if (!dialog.open) dialog.showModal(); // antes de dibujar: el pentagrama necesita las medidas
    render();
  }

  // Cambia el patrón que se ve: ni las filas añadidas ni lo que se puede deshacer pasan de uno a otro.
  function choose(id) {
    selected = id;
    shown = new Set();
    undo = [];
  }

  function renderPatternList() {
    const ids = patternsFor(settings.meter).filter((id) => !PATTERNS[id].sustain);
    $('#edPattern').innerHTML = options(ids.map((id) => [id, `${PATTERNS[id].custom ? '★ ' : ''}${escapeHtml(patternLabel(id, t))}`]), selected);
  }

  function render() {
    $('#edMeter').innerHTML = options(Object.keys(METERS).map((m) => [m, m]), settings.meter);
    renderPatternList();
    const editable = custom();
    stopConfirming();
    $('#edDelete').hidden = !editable;
    $('#edUndo').hidden = !editable;
    $('#edDuplicate').textContent = t(editable ? 'duplicateOwn' : 'duplicatePattern');
    $('#edDuplicate').classList.toggle('primary', !editable);
    $('#edReadonlyHint').hidden = Boolean(editable);
    $('#edNameField').hidden = !editable;
    if (editable) $('#edName').value = editable.name;
    renderChords();
    source = editable ?? toEditable(selected, '');
    recorder.render(); // antes de la rejilla: decide el ancho que le queda
    renderGrid();
    $('#edPlay').textContent = t(previewing ? 'stop' : 'listen');
    $('#edPlay').classList.toggle('playing', previewing);
  }

  let columns = []; // posiciones de las casillas, en unidades
  let bars = []; // barras dibujadas: { el, start, length }, para encender las que suenan

  function renderGrid() {
    const editable = custom();
    source = editable ?? toEditable(selected, '');
    const { beat, compound, steps } = METERS[settings.meter];
    const { subdivisions } = source;
    columns = cellPositions({ meter: settings.meter, subdivisions });
    const subOptions = (b) => options(SUBDIVISIONS.map((n) => [n, t(`sub${compound ? 'C' : 'S'}_${n}`)]), subdivisions[b]);
    const heads = subdivisions.map((_, b) => `<div class="beat-head"><span class="beat-number">${b + 1}</span>
        <select data-subdiv="${b}" aria-label="${t('subdivisionOf', { n: b + 1 })}"${editable ? '' : ' disabled'}>${subOptions(b)}</select></div>`).join('');
    const percent = (units) => `${(units / steps) * 100}%`;
    const lanes = visibleRows().map((row) => {
      const cells = subdivisions.map((sub, b) => `<div class="beat-cells">${Array.from({ length: sub }, (_, i) => {
        const unit = b * beat + i * (beat / sub);
        const on = Boolean(source.cells[row.id]?.[unit]);
        const text = t('cellLabel', { row: `${row.title} ${row.detail}`.trim(), place: t('beatPart', { beat: b + 1, part: i + 1 }) });
        return `<button class="cell${on ? ' on' : ''}" data-row="${row.id}" data-unit="${unit}" aria-pressed="${on}" aria-label="${text}"${editable ? '' : ' disabled'}></button>`;
      }).join('')}</div>`).join('');
      const notes = Object.keys(source.cells[row.id] ?? {}).map((u) => {
        const length = lengthOf(source, row.id, Number(u));
        // La que llega hasta el compás siguiente se dibuja hasta el final de este.
        const width = Math.min(length, steps - u);
        return `<i class="bar${width < length ? ' open' : ''}" data-row="${row.id}" data-unit="${u}" data-length="${length}" style="left:${percent(u)};width:${percent(width)}"><span>${row.bar ?? row.title}</span>${editable ? '<i class="grip"></i>' : ''}</i>`;
      }).join('');
      return `<div class="lane${row.inChord ? ' tone' : ''}${row.bass ? ' bass' : ''}" data-lane="${row.id}">
        <button class="key" data-hear="${row.id}" aria-label="${t('hearRow', { name: row.title })}"><b>${row.title}</b><small>${row.detail}</small></button>
        <div class="track">${cells}${notes}</div></div>`;
    }).join('');
    grid.style.setProperty('--beats', subdivisions.length);
    grid.style.setProperty('--most', Math.max(...subdivisions));
    grid.innerHTML = `<div class="lane heads"><span class="corner"></span><div class="track">${heads}</div></div>
      <div class="lanes">${lanes}<div class="playhead" hidden><i></i></div></div>`;
    bars = [...grid.querySelectorAll('.bar')].map((el) => ({ el, start: Number(el.dataset.unit), length: Number(el.dataset.length) }));

    document.querySelectorAll('[data-ed-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.edView === view));
    grid.hidden = view === 'staff';
    $('#edStaff').hidden = view !== 'staff';
    renderAdd();
    $('#edUndo').disabled = !undo.length;
    const all = new Set(subdivisions).size === 1 ? subdivisions[0] : null;
    $('#edCells').hidden = !editable || (view === 'staff' && !recorder.open);
    $('#edCells > span').textContent = t(recorder.open ? 'snapLabel' : 'cellsLabel');
    $('#edCells .segmented').innerHTML = GRIDS[compound ? 'compound' : 'simple']
      .map((n) => `<button data-cells="${n}" aria-pressed="${n === all}">${t(`cells${compound ? 'C' : ''}_${n}`)}</button>`).join('');
    $('#edLength').hidden = !editable || recorder.open;
    const common = commonLength(source);
    document.querySelectorAll('[data-ed-legato]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.edLegato === String(common));
      b.disabled = !Object.keys(source.cells).length;
    });
    $('#edHelp').textContent = t(view === 'staff' ? 'staffHelp' : 'gridHelp');
    $('#edHelp').hidden = recorder.open || (view === 'bars' && !editable);
    if (view === 'staff') renderStaff();
    showPosition();
  }

  // ---------- Pentagrama ----------
  // Notas escritas de una fila en el acorde elegido. Las del acorde, con la ortografía del acorde.
  function writtenRow(id) {
    const v = voicing();
    const spelling = spellingForChord(settings, chord);
    const bass = partOf(rowEvent(id)) === 'bass';
    const own = id === 'P' ? { root: chord.root, quality: '5' } : chord;
    const tones = QUALITIES[own.quality].intervals.map((i) => pc(own.root + i));
    return notesForEvent(rowEvent(id), v).map((sounding) => {
      const midi = sounding + (bass ? 0 : 12); // arriba se escribe una octava más agudo
      if (tones.includes(pc(midi))) return writtenNotes(own, [midi], spelling)[0];
      return writtenAs(midi, degreeName(chord.root, pc(midi), Number(id.slice(1)), 'latin', spelling));
    });
  }

  // Nombre debajo de las notas: el del acorde si suena entero; si no, el de cada nota.
  function namesOf(rows) {
    if (rows.includes('C')) return label();
    return [...new Set(rows.map(rowInfo).sort((a, b) => a.midi - b.midi).map((r) => r.bar ?? r.title))].join(' ');
  }

  function renderStaff() {
    const wrap = $('.grid-wrap');
    // En pantallas pequeñas se desplaza el cuadro entero: el pentagrama lleva su tamaño.
    const fits = getComputedStyle(wrap).overflowY !== 'hidden';
    const drawn = drawStaff($('#edStaff'), {
      pattern: source,
      notesOf: writtenRow,
      nameOf: namesOf,
      label: escapeHtml(t('staffLabel', { name: custom()?.name ?? patternLabel(selected, t) })),
      height: fits ? wrap.clientHeight - 64 : null, // deja sitio al texto de debajo
    });
    bars = drawn.bars;
    if (drawn.ringing) $('#edHelp').textContent = `${t('staffRinging')} ${t('staffHelp')}`;
  }

  // Mientras suena: una línea recorre el compás y las notas que suenan se encienden.
  function showPosition() {
    const at = previewing ? position() : null;
    const { steps } = METERS[settings.meter];
    const line = (view === 'staff' ? $('#edStaff') : grid).querySelector('.playhead');
    if (line) {
      line.hidden = at === null;
      if (at !== null) line.firstChild.style.left = `${(at / steps) * 100}%`;
    }
    for (const { el, start, length } of bars) el.classList.toggle('now', at !== null && (at - start + steps) % steps < length);
  }
  function followPlayback() {
    showPosition();
    recorder.frame();
    if (previewing) requestAnimationFrame(followPlayback);
  }

  // ---------- Grabar ----------
  // Notas que se pueden tocar: el bajo, el acorde entero y, de grave a aguda, las del acorde y la escala.
  function playable() {
    const ids = ROWS.map((r) => r.id).filter((id) => always().includes(id) || shown.has(id) || used(id) || recorder.rows().includes(id)
      || (/^m/.test(id) && !rowInfo(id).inChord));
    return ids.map(rowInfo)
      .map((r) => ({ ...r, pad: r.id === 'B' ? t('padBass') : r.title, detail: ['B', 'C'].includes(r.id) ? r.bar : r.detail }))
      .sort((a, b) => b.bass - a.bass || (b.id === 'C') - (a.id === 'C') || a.midi - b.midi);
  }

  let createdToRecord = null; // { id, from }: patrón nuevo que se quita si al final no se graba nada
  const recorder = initRecorder({
    settings,
    live,
    editor: {
      pattern: custom,
      voicing,
      playable,
      renderGrid,
      snapshot: () => snapshot(),
      restore: (json) => restore(json),
      remember: (before) => remember(before),
      canUndo: () => undo.length > 0,
      undo: () => { if (undo.length) restore(undo.pop()); },
      settingsChanged: onChange,
      // Nota apuntada: el motor ya la tiene y solo hay que dibujarla.
      written: () => {
        savePatterns(patterns);
        renderGrid();
      },
      enterRecording: () => {
        endPreview();
        if (custom()) render();
        else {
          const from = selected;
          createPattern();
          createdToRecord = { id: selected, from };
        }
      },
      leaveRecording: () => {
        endPreview();
        if (createdToRecord?.id === selected && !Object.keys(custom().cells).length) {
          patterns.splice(patterns.indexOf(custom()), 1);
          choose(createdToRecord.from);
        }
        createdToRecord = null;
        changed();
      },
      startRecording: () => {
        if (!previewing) requestAnimationFrame(followPlayback);
        previewing = true;
        return live.record(selected, voicing(), label());
      },
      stopRecording: () => {
        endPreview();
        changed();
      },
    },
  });

  // ---------- Cambios ----------
  const snapshot = () => JSON.stringify({ cells: custom().cells, lengths: custom().lengths, subdivisions: custom().subdivisions, legato: custom().legato });
  const restore = (json) => Object.assign(custom(), JSON.parse(json));
  function remember(before) {
    if (before === snapshot()) return;
    undo.push(before);
    if (undo.length > MAX_UNDO) undo.shift();
  }

  // Hace un cambio en el patrón, que se puede deshacer, y lo guarda.
  function edit(change) {
    if (!custom()) return;
    const before = snapshot();
    change(custom());
    remember(before);
    changed();
  }

  function changed() {
    savePatterns(patterns);
    onChange();
    render();
  }

  function select(id) {
    choose(id);
    if (previewing) startPreview();
    render();
  }

  function startPreview() {
    // «Escuchar» empieza siempre en el primer pulso; los cambios mientras suena no cortan el compás.
    const fromStart = !previewing;
    if (fromStart) requestAnimationFrame(followPlayback);
    previewing = true;
    preview(selected, voicing(), label(), fromStart);
  }

  function endPreview() {
    if (!previewing) return;
    previewing = false;
    stopPreview();
  }

  function stopConfirming() {
    clearTimeout(confirming);
    confirming = null;
    $('#edDelete').textContent = t('deletePattern');
    $('#edDelete').classList.remove('confirm');
  }

  $('#edMeter').addEventListener('change', (e) => {
    settings.meter = e.target.value;
    choose(null);
    endPreview();
    onChange();
    open();
  });
  $('#edPattern').addEventListener('change', (e) => select(e.target.value));
  function createPattern() {
    const p = emptyPattern(settings.meter, t('newPatternName', { n: patterns.filter((x) => x.meter === settings.meter).length + 1 }));
    patterns.push(p);
    choose(p.id);
    savePatterns(patterns);
    if (previewing) startPreview();
    changed();
  }
  $('#edNew').addEventListener('click', createPattern);
  $('#edDuplicate').addEventListener('click', () => {
    const p = toEditable(selected, t('copyName', { name: patternLabel(selected, t) }).slice(0, 40));
    const rows = shown;
    patterns.push(p);
    choose(p.id);
    shown = rows;
    savePatterns(patterns);
    if (previewing) startPreview();
    changed();
  });
  $('#edDelete').addEventListener('click', () => {
    if (!confirming) {
      $('#edDelete').textContent = t('deleteConfirm');
      $('#edDelete').classList.add('confirm');
      confirming = setTimeout(stopConfirming, DELETE_CONFIRM_MS);
      return;
    }
    const id = selected;
    patterns.splice(patterns.findIndex((p) => p.id === id), 1);
    // Los gestos que tocaban este patrón vuelven al bloque sostenido.
    for (const meter of Object.keys(settings.patMaps)) {
      for (const g of Object.keys(settings.patMaps[meter])) if (settings.patMaps[meter][g] === id) settings.patMaps[meter][g] = 'block';
      if (settings.patternByMeter[meter] === id) settings.patternByMeter[meter] = 'block';
    }
    choose(null);
    endPreview();
    savePatterns(patterns);
    onChange();
    open();
  });
  // Solo se actualiza la lista: si se redibujara la rejilla, el clic en una casilla que hace perder
  // el foco al nombre se perdería.
  $('#edName').addEventListener('input', (e) => {
    custom().name = e.target.value.slice(0, 40);
    savePatterns(patterns);
    onChange();
    renderPatternList();
  });
  document.querySelectorAll('[data-ed-legato]').forEach((b) => b.addEventListener('click', () => {
    edit((p) => setAllLengths(p, b.dataset.edLegato === 'true'));
  }));
  $('#edUndo').addEventListener('click', () => {
    if (!undo.length) return;
    restore(undo.pop());
    changed();
  });

  // ---------- Notas con el dedo o el ratón ----------
  // - En un hueco: pone una nota; al arrastrar a la derecha, se alarga.
  // - En el borde derecho de una barra: cambia su duración.
  // - En una barra: al arrastrar, la mueve (también de fila); un toque la quita.
  // Durante el arrastre, cada paso se calcula desde el estado inicial: nada se pierde por el camino.
  let drag = null; // { kind, row, unit, before, x, y, grab, last, moved }

  const trackOf = (row) => grid.querySelector(`[data-lane="${row}"] .track`);
  function unitAt(row, x) {
    const box = trackOf(row).getBoundingClientRect();
    return ((x - box.left) / box.width) * METERS[settings.meter].steps;
  }
  const columnAt = (unit) => columns.findLast((u) => u <= unit) ?? 0;
  const endOfColumn = (unit) => columns.find((u) => u > unit) ?? METERS[settings.meter].steps;
  const nearest = (list, value) => list.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));

  function rowAt(y) {
    const lane = [...grid.querySelectorAll('[data-lane]')].find((el) => {
      const box = el.getBoundingClientRect();
      return y >= box.top && y < box.bottom;
    });
    return lane?.dataset.lane ?? null;
  }

  // Duración más cercana al puntero: hasta el borde de una casilla o media casilla (picada).
  function stretched(unit, pointer) {
    const { steps } = METERS[settings.meter];
    const short = unit + (endOfColumn(unit) - unit) / 2;
    return nearest([short, ...columns.filter((u) => u > unit), steps], pointer) - unit;
  }

  const hear = (row) => { if (!previewing) audition(rowEvent(row), voicing()); };

  // Aplica lo que lleva el arrastre (si ha cambiado algo desde el último paso).
  function dragTo(key, change) {
    if (drag.last === key) return;
    drag.last = key;
    restore(drag.before);
    change(custom());
    savePatterns(patterns);
    onChange();
    renderGrid();
  }

  grid.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    const cell = e.target.closest('.cell');
    if ((!grip && !cell) || drag || recorder.recording || !custom() || e.button > 0 || !e.isPrimary) return;
    e.preventDefault();
    const { row } = (grip?.parentElement ?? cell).dataset;
    const before = snapshot();
    const pointer = unitAt(row, e.clientX);
    const here = grip ? Number(grip.parentElement.dataset.unit) : noteAt(custom(), row, Math.max(pointer, 0));
    if (here !== null) {
      drag = { kind: grip ? 'stretch' : 'move', row, unit: here, grab: pointer - here };
    } else {
      drag = { kind: 'draw', row, unit: Number(cell.dataset.unit) };
    }
    Object.assign(drag, { before, x: e.clientX, y: e.clientY, last: null, moved: false, id: e.pointerId });
    // La rejilla se redibuja durante el arrastre: los movimientos los recibe ella, no la casilla.
    try { grid.setPointerCapture(e.pointerId); } catch { /* puntero simulado en los tests */ }
    if (drag.kind === 'draw') {
      const { unit } = drag;
      dragTo(endOfColumn(unit) - unit, (p) => addNote(p, row, unit));
      hear(row);
    }
  });

  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > MOVE_AFTER_PX;
    if (!drag.moved) return;
    const { kind, row, unit } = drag;
    const pointer = unitAt(row, e.clientX);
    if (kind === 'stretch') {
      const length = stretched(unit, pointer);
      dragTo(length, (p) => addNote(p, row, unit, length));
    } else if (kind === 'draw') {
      const length = Math.max(endOfColumn(unit), endOfColumn(Math.min(pointer, columns.at(-1)))) - unit;
      dragTo(length, (p) => addNote(p, row, unit, length));
    } else {
      const to = { row: rowAt(e.clientY) ?? drag.to?.row ?? row, unit: nearest(columns, pointer - drag.grab) };
      const start = JSON.parse(drag.before).cells;
      const taken = start[to.row]?.[to.unit] && !(to.row === row && to.unit === unit);
      if (taken) return;
      const from = drag.to?.row ?? row;
      drag.to = to;
      dragTo(`${to.row}:${to.unit}`, (p) => moveNote(p, { row, unit }, to));
      if (from !== to.row) hear(to.row);
    }
  });

  function endDrag(e, cancel = false) {
    if (!drag || e.pointerId !== drag.id) return;
    const { kind, row, unit, before, moved } = drag;
    drag = null;
    if (cancel) restore(before);
    else if (kind === 'move' && !moved) removeNote(custom(), row, unit);
    remember(before);
    changed();
  }
  document.addEventListener('pointerup', (e) => endDrag(e));
  document.addEventListener('pointercancel', (e) => endDrag(e, true));

  // Teclado sobre una casilla: Intro o espacio pone o quita la nota; con Mayús, las flechas la alargan o acortan.
  const focusCell = (row, unit) => grid.querySelector(`.cell[data-row="${row}"][data-unit="${unit}"]`)?.focus();
  grid.addEventListener('click', (e) => {
    const key = e.target.closest('[data-hear]');
    if (key) {
      audition(rowEvent(key.dataset.hear), voicing());
      return;
    }
    const cell = e.target.closest('.cell');
    if (!cell || !custom() || recorder.recording || e.detail !== 0) return;
    const { row } = cell.dataset;
    const unit = Number(cell.dataset.unit);
    const here = noteAt(custom(), row, unit);
    edit((p) => (here === null ? addNote(p, row, unit) : removeNote(p, row, here)));
    if (here === null) hear(row);
    focusCell(row, unit);
  });
  grid.addEventListener('keydown', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell || !custom() || recorder.recording || !e.shiftKey || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    const { row } = cell.dataset;
    const start = noteAt(custom(), row, Number(cell.dataset.unit));
    if (start === null) return;
    e.preventDefault();
    const { steps } = METERS[settings.meter];
    const end = start + lengthOf(custom(), row, start);
    const ends = [start + (endOfColumn(start) - start) / 2, ...columns.filter((u) => u > start), steps];
    const next = e.key === 'ArrowRight' ? ends.find((u) => u > end) : ends.findLast((u) => u < end);
    if (next !== undefined) edit((p) => addNote(p, row, start, next - start));
    focusCell(row, Number(cell.dataset.unit));
  });

  grid.addEventListener('change', (e) => {
    const b = e.target.dataset.subdiv;
    if (b !== undefined) edit((p) => setSubdivision(p, Number(b), Number(e.target.value)));
  });
  $('#edCells').addEventListener('click', (e) => {
    const n = Number(e.target.closest('[data-cells]')?.dataset.cells);
    if (n) edit((p) => p.subdivisions.forEach((_, b) => setSubdivision(p, b, n)));
  });
  $('#edAdd').addEventListener('click', (e) => {
    const id = e.target.closest('[data-add]')?.dataset.add;
    if (!id) return;
    if (shown.has(id) || used(id)) {
      shown.delete(id);
      edit((p) => removeRow(p, id));
    } else {
      shown.add(id);
      render();
      hear(id);
    }
    $(`[data-add="${id}"]`)?.focus({ preventScroll: true });
  });
  $('#edChords').addEventListener('click', (e) => {
    const gesture = e.target.closest('[data-gesture]')?.dataset.gesture;
    if (!gesture) return;
    setChord(chordForGesture(settings, gesture).chord);
    hear('C');
  });
  $('.ed-view').addEventListener('click', (e) => {
    const next = e.target.closest('[data-ed-view]')?.dataset.edView;
    if (!next || next === view) return;
    view = next;
    $('.grid-wrap').scrollTo(0, 0);
    render();
  });
  $('#edStaff').addEventListener('click', (e) => {
    const note = e.target.closest('.ed-note');
    if (note) for (const row of note.dataset.rows.split(' ')) audition(rowEvent(row), voicing());
  });
  window.addEventListener('resize', () => { if (dialog.open && (view === 'staff' || recorder.open)) render(); });
  $('#edRoot').addEventListener('change', (e) => setChord({ ...chord, root: Number(e.target.value) }));
  $('#edQuality').addEventListener('change', (e) => setChord({ ...chord, quality: e.target.value }));
  $('#edPlay').addEventListener('click', () => {
    if (previewing) endPreview();
    else startPreview();
    render();
  });
  dialog.addEventListener('close', () => {
    recorder.leave();
    endPreview();
    onChange();
  });

  for (const [way, text] of [['-1', 'slower'], ['1', 'faster']]) $(`[data-bpm="${way}"]`).setAttribute('aria-label', t(text));
  $('#edPads').setAttribute('aria-label', t('recPads'));

  return { open, onHands: recorder.onHands, get recorderOpen() { return recorder.open; } };
}
