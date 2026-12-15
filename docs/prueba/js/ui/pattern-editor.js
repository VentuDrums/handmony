// Editor de patrones: rejilla tipo step sequencer para crear patrones propios.
import { t } from '../i18n.js';
import { PATTERNS, patternsFor } from '../music/patterns.js';
import { METERS } from '../music/timing.js';
import {
  ROWS, SUBDIVISIONS, cellPositions, toEditable, emptyPattern, savePatterns, patternLabel, setSubdivision,
} from '../music/custom-patterns.js';

const $ = (sel) => document.querySelector(sel);
// Grupos de filas tal como se ven: en cada uno, arriba lo agudo y abajo lo grave, como en el
// pentagrama. Las de la escala, que se usan menos, van al final.
const GROUPS = ['chord', 'arp', 'bass', 'scale', 'scaleLow'].map((group) => {
  const rows = ROWS.filter((r) => r.group === group).map((r) => r.id);
  return { group, rows: group === 'chord' ? rows : rows.reverse(), foldable: group.startsWith('scale') };
});
const DELETE_CONFIRM_MS = 3000;
const PREVIEW_CHORDS = {
  maj: { root: 0, quality: 'maj', name: 'Do' },
  min: { root: 0, quality: 'min', name: 'Dom' },
  '7': { root: 0, quality: '7', name: 'Do7' },
};

function options(entries, selected) {
  return entries
    .map(([value, label]) => `<option value="${value}"${String(value) === String(selected) ? ' selected' : ''}>${label}</option>`)
    .join('');
}
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// settings y patterns se modifican aquí. onChange(): ajustes o patrones cambiados.
// preview(id, chord) empieza a sonar un patrón en bucle; stopPreview() para; position() dice por qué
// unidad del compás va.
export function initPatternEditor({ settings, patterns, onChange, preview, stopPreview, position }) {
  const dialog = $('#editorDialog');
  let selected = null; // id del patrón que se ve en la rejilla
  let previewing = false;
  let chord = 'maj';
  let confirming = null; // borrar pide un segundo toque
  const unfolded = new Set(); // grupos de la escala desplegados a mano

  const custom = () => patterns.find((p) => p.id === selected) ?? null;

  function open() {
    if (!PATTERNS[selected] || (PATTERNS[selected].meter && PATTERNS[selected].meter !== settings.meter)) {
      selected = patternsFor(settings.meter).find((id) => !PATTERNS[id].sustain);
    }
    render();
    if (!dialog.open) dialog.showModal();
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
    $('#edDuplicate').textContent = t(editable ? 'duplicateOwn' : 'duplicatePattern');
    $('#edDuplicate').classList.toggle('primary', !editable);
    $('#edReadonlyHint').hidden = Boolean(editable);
    $('#edNameField').hidden = !editable;
    $('#edLength').hidden = !editable;
    document.querySelectorAll('[data-ed-chord]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.edChord === chord));
    if (editable) {
      $('#edName').value = editable.name;
      document.querySelectorAll('[data-ed-legato]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.edLegato === String(editable.legato)));
    }
    renderGrid();
    $('#edPlay').textContent = t(previewing ? 'stop' : 'listen');
    $('#edPlay').classList.toggle('playing', previewing);
  }

  // Rejilla: una fila por tipo de nota, de aguda a grave, y una columna por pulso, partida en las
  // casillas de su subdivisión. Las filas de la escala están plegadas mientras no se usan.
  function renderGrid() {
    const editable = custom();
    const source = editable ?? toEditable(selected, '');
    const { beat, compound } = METERS[settings.meter];
    const beats = source.subdivisions.length;
    const subOptions = (b) => options(SUBDIVISIONS.map((n) => [n, t(`sub${compound ? 'C' : 'S'}_${n}`)]), source.subdivisions[b]);
    const head = source.subdivisions.map((_, b) => `<th scope="col" class="beat-head"><div class="beat-title">
        <span class="beat-number">${b + 1}</span>
        <select data-subdiv="${b}" aria-label="${t('subdivisionOf', { n: b + 1 })}"${editable ? '' : ' disabled'}>${subOptions(b)}</select>
      </div></th>`).join('');
    const rows = GROUPS.map(({ group, rows: ids, foldable }) => {
      const used = ids.some((id) => Object.keys(source.cells[id] ?? {}).length);
      const open = !foldable || used || unfolded.has(group);
      const toggle = foldable ? `<tr class="group-toggle"><th colspan="${beats + 1}"><button data-group="${group}" aria-expanded="${open}"${used ? ' disabled' : ''}>${t(`group_${group}`)}</button></th></tr>` : '';
      return toggle + ids.map((id, n) => {
        const cells = source.subdivisions.map((sub, b) => `<td><div class="beat-cells">${Array.from({ length: sub }, (_, i) => {
          const unit = b * beat + i * (beat / sub);
          const on = Boolean(source.cells[id]?.[unit]);
          const label = `${t(`group_${group}`)} · ${t(`row_${id}`)}, ${t('beatPart', { beat: b + 1, part: i + 1 })}`;
          return `<button class="cell${on ? ' on' : ''}" data-row="${id}" data-unit="${unit}" aria-pressed="${on}" aria-label="${label}"${editable ? '' : ' disabled'}></button>`;
        }).join('')}</div></td>`).join('');
        return `<tr class="group-${group}${n || foldable ? '' : ' group-start'}"${open ? '' : ' hidden'}><th scope="row">${t(`row_${id}`)}</th>${cells}</tr>`;
      }).join('');
    }).join('');
    const grid = $('#edGrid');
    grid.style.setProperty('--beats', beats);
    grid.style.setProperty('--most', Math.max(...source.subdivisions));
    grid.innerHTML = `<thead><tr><th class="corner"></th>${head}</tr></thead><tbody>${rows}</tbody>`;
    columns = cellPositions({ meter: settings.meter, subdivisions: source.subdivisions });
    current = null;
  }

  // Mientras suena, la columna que toca se enciende.
  let columns = [];
  let current = null;
  function followPlayback() {
    const at = previewing ? position() : null;
    const unit = at === null ? null : columns.findLast((u) => u <= at) ?? null;
    if (unit !== current) {
      document.querySelectorAll('#edGrid .cell.now').forEach((c) => c.classList.remove('now'));
      if (unit !== null) document.querySelectorAll(`#edGrid [data-unit="${unit}"]`).forEach((c) => c.classList.add('now'));
      current = unit;
    }
    if (previewing) requestAnimationFrame(followPlayback);
  }

  function changed() {
    savePatterns(patterns);
    onChange();
    render();
  }

  function select(id) {
    selected = id;
    if (previewing) startPreview();
    render();
  }

  function startPreview() {
    if (!previewing) requestAnimationFrame(followPlayback);
    previewing = true;
    preview(selected, PREVIEW_CHORDS[chord]);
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

  $('#edChord').innerHTML = ['maj', 'min', '7'].map((id) => `<button data-ed-chord="${id}">${PREVIEW_CHORDS[id].name}</button>`).join('');
  $('#edMeter').addEventListener('change', (e) => {
    settings.meter = e.target.value;
    selected = null;
    endPreview();
    onChange();
    open();
  });
  $('#edPattern').addEventListener('change', (e) => select(e.target.value));
  $('#edNew').addEventListener('click', () => {
    const p = emptyPattern(settings.meter, t('newPatternName', { n: patterns.filter((x) => x.meter === settings.meter).length + 1 }));
    patterns.push(p);
    selected = p.id;
    changed();
  });
  $('#edDuplicate').addEventListener('click', () => {
    const p = toEditable(selected, t('copyName', { name: patternLabel(selected, t) }).slice(0, 40));
    if (custom()) Object.assign(p, { legato: custom().legato, subdivisions: [...custom().subdivisions] });
    patterns.push(p);
    selected = p.id;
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
    selected = null;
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
    custom().legato = b.dataset.edLegato === 'true';
    changed();
  }));
  // ---------- Pincel ----------
  // Se pulsa una casilla y se arrastra: si la primera estaba vacía, se pintan todas las casillas por
  // las que pasa el puntero; si estaba llena, se borran. Vale para ratón y para el dedo (con el dedo,
  // el navegador manda los movimientos a la primera casilla, así que se busca la casilla bajo el dedo).
  let brush = null; // { on, touched }

  function setCell(cell, on) {
    const p = custom();
    const { row } = cell.dataset;
    const unit = Number(cell.dataset.unit);
    if (on) (p.cells[row] ??= {})[unit] = 1;
    else if (p.cells[row]) {
      delete p.cells[row][unit];
      if (!Object.keys(p.cells[row]).length) delete p.cells[row];
    }
    cell.classList.toggle('on', on);
    cell.setAttribute('aria-pressed', on);
    // Se guarda y suena al momento, sin redibujar la rejilla (se perdería el arrastre).
    savePatterns(patterns);
    onChange();
  }

  function paint(cell) {
    const key = `${cell.dataset.row}:${cell.dataset.unit}`;
    if (brush.touched.has(key)) return;
    brush.touched.add(key);
    setCell(cell, brush.on);
  }

  const cellAt = (x, y) => {
    const cell = document.elementFromPoint(x, y)?.closest('.cell');
    return cell && !cell.disabled && $('#edGrid').contains(cell) ? cell : null;
  };

  $('#edGrid').addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell || cell.disabled || !custom() || e.button > 0) return;
    e.preventDefault();
    brush = { on: !cell.classList.contains('on'), touched: new Set() };
    paint(cell);
  });
  document.addEventListener('pointermove', (e) => {
    if (!brush) return;
    const cell = cellAt(e.clientX, e.clientY);
    if (cell) paint(cell);
  });
  const endBrush = () => { brush = null; };
  document.addEventListener('pointerup', endBrush);
  document.addEventListener('pointercancel', endBrush);
  // Teclado (Intro o espacio sobre una casilla): enciende o apaga esa casilla.
  $('#edGrid').addEventListener('click', (e) => {
    const group = e.target.closest('[data-group]')?.dataset.group;
    if (group) {
      if (!unfolded.delete(group)) unfolded.add(group);
      renderGrid();
      $(`[data-group="${group}"]`).focus();
      return;
    }
    const cell = e.target.closest('.cell');
    if (!cell || cell.disabled || !custom() || e.detail !== 0) return;
    setCell(cell, !cell.classList.contains('on'));
  });
  $('#edGrid').addEventListener('change', (e) => {
    const p = custom();
    const b = e.target.dataset.subdiv;
    if (!p || b === undefined) return;
    setSubdivision(p, Number(b), Number(e.target.value));
    changed();
  });
  $('#edPlay').addEventListener('click', () => {
    if (previewing) endPreview();
    else startPreview();
    render();
  });
  $('#edChord').addEventListener('click', (e) => {
    const id = e.target.closest('[data-ed-chord]')?.dataset.edChord;
    if (!id) return;
    chord = id;
    if (previewing) startPreview();
    render();
  });
  dialog.addEventListener('close', () => {
    endPreview();
    onChange();
  });

  return { open };
}
