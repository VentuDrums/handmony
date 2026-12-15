// Grabar un patrón tocándolo: cada dedo de la mano lleva una nota, que suena y se apunta al doblarlo.
// También se puede tocar con los botones. El compás da vueltas y cada una se suma a lo que ya hay.
import { t } from '../i18n.js';
import { METERS } from '../music/timing.js';
import { addNote, rowEvent } from '../music/custom-patterns.js';
import { nearestCell, playedNote } from '../music/recording.js';
import { FINGERS, FingerKeys } from '../hands/finger-keys.js';
import { BPM_RANGE } from '../settings.js';
import { drawHand, tipOf } from './hand-icons.js';
import { separate } from './finger-tags.js';

const $ = (sel) => document.querySelector(sel);
const BPM_STEP = 5;
const TAP_MS = 250; // lo que dura un toque con el teclado

// editor: lo que el panel necesita del editor de patrones (ver pattern-editor.js).
// live: el sonido y la cámara { press, release, skip, record, clock, camera, startCamera } (ver main.js).
export function initRecorder({ settings, editor, live }) {
  const panel = $('#edHand');
  const pads = $('#edPads');
  const keys = { left: new FingerKeys(), right: new FingerKeys() };
  let open = false;
  let recording = false; // también durante la cuenta previa
  let origin = null; // unidad del reloj en la que empieza el primer compás grabado
  let lap = { number: 0, before: '' }; // vuelta actual y cómo estaba el patrón al empezarla
  let side = 'right'; // mano que se dibuja
  let seen = false;
  const held = new Map(); // lo que está pulsado: { dedo o puntero: { row, sound, start, length } }

  const rowOf = (finger) => settings.fingerRows[finger];
  const sounding = (row) => [...held.values()].some((h) => h.row === row);

  // ---------- Tocar ----------
  // msAgo: cuánto hace que se movió el dedo (la cámara y el análisis tardan un poco).
  function press(source, row, msAgo = 0) {
    if (held.has(source) || sounding(row)) return;
    const note = { row, sound: live.press(rowEvent(row), editor.voicing()), start: null, length: 0 };
    held.set(source, note);
    const at = recording && origin !== null ? live.clock(msAgo) - origin : null;
    // Lo que se toca en la cuenta previa solo suena, salvo el primer golpe si llega un poco pronto.
    const start = at === null ? -1 : nearestCell(editor.pattern(), at);
    if (start >= 0) {
      note.start = start;
      live.skip(rowEvent(row), origin + start); // ya ha sonado: que no se repita en esta vuelta
      write(note, at);
    }
    show();
  }

  function release(source, msAgo = 0) {
    const note = held.get(source);
    if (!note) return;
    held.delete(source);
    live.release(note.sound);
    if (note.start !== null && recording) write(note, live.clock(msAgo) - origin);
    show();
  }

  // Apunta la nota con lo que dura hasta `end` (si no ha cambiado de casilla, no hay nada que hacer).
  function write(note, end) {
    const { unit, length } = playedNote(editor.pattern(), note.start, end);
    if (length === note.length) return;
    note.length = length;
    addNote(editor.pattern(), note.row, unit, length);
    editor.written();
  }

  const releaseAll = () => { for (const source of [...held.keys()]) release(source); };

  // ---------- Grabar ----------
  async function start() {
    releaseAll();
    origin = null;
    recording = true;
    lap = { number: 0, before: editor.snapshot() };
    render();
    origin = await editor.startRecording();
  }

  function stop() {
    if (!recording) return;
    releaseAll();
    recording = false;
    origin = null;
    editor.remember(lap.before);
    editor.stopRecording();
  }

  // En cada imagen de la pantalla: cuenta previa, cambio de vuelta y alargar lo que sigue pulsado.
  function frame() {
    if (!recording || origin === null) return;
    const { steps, beat, beats } = METERS[settings.meter];
    const now = live.clock() - origin;
    const count = now < 0 ? String(Math.max(1, Math.floor(now / beat) + beats + 1)) : '';
    if ($('#edCount').textContent !== count) $('#edCount').textContent = count;
    const number = Math.max(0, Math.floor(now / steps));
    if (number !== lap.number) {
      editor.remember(lap.before);
      lap = { number, before: editor.snapshot() };
    }
    for (const note of held.values()) if (note.start !== null) write(note, now);
  }

  function undo() {
    for (const note of held.values()) note.start = null; // lo que aún suena ya no se apunta
    if (recording && editor.snapshot() !== lap.before) editor.restore(lap.before);
    else editor.undo();
    lap.before = editor.snapshot();
    editor.written();
    show();
  }

  // ---------- Panel ----------
  function show() {
    // La mano del dibujo dobla los mismos dedos que la tuya; los botones también los doblan.
    const down = FINGERS.filter((f) => keys.left.isDown(f) || keys.right.isDown(f) || sounding(rowOf(f)));
    const drawing = `${side}:${down}`;
    const box = panel.querySelector('.drawing');
    if (box.dataset.drawing !== drawing) {
      box.dataset.drawing = drawing;
      box.innerHTML = drawHand(FINGERS.filter((f) => !down.includes(f)), side);
    }
    panel.querySelectorAll('.tag').forEach((tag) => tag.classList.toggle('active', down.includes(tag.dataset.finger)));
    pads.querySelectorAll('button').forEach((b) => b.classList.toggle('active', sounding(b.dataset.pad)));
    const camera = live.camera();
    const status = { on: seen ? 'recPlay' : 'recShowHand', error: 'recNoCamera' }[camera] ?? 'recLoading';
    panel.classList.toggle('unseen', camera === 'on' && !seen);
    if ($('#edRecStatus').textContent !== t(status)) $('#edRecStatus').textContent = t(status);
    $('#edRecUndo').disabled = !editor.canUndo() && !(recording && editor.snapshot() !== lap.before);
  }

  // Nota de cada dedo: se elige tocándola.
  function renderTags() {
    const rows = editor.playable();
    const box = panel.querySelector('.rec-hand');
    box.querySelectorAll('.tag').forEach((el) => el.remove());
    const tags = FINGERS.map((finger) => {
      const row = rows.find((r) => r.id === rowOf(finger));
      const options = rows.map((r) => `<option value="${r.id}"${r === row ? ' selected' : ''}>${r.pad}${r.detail ? ` · ${r.detail}` : ''}</option>`).join('');
      const tag = document.createElement('label');
      tag.className = 'tag';
      tag.dataset.finger = finger;
      tag.innerHTML = `<span>${row.pad}</span><select aria-label="${t('recFinger', { finger: t(`finger_${finger}`) })}">${options}</select>`;
      box.append(tag);
      return { el: tag, finger, active: false, width: tag.offsetWidth, height: tag.offsetHeight };
    });
    // Los nombres largos se apartan; pueden salirse un poco del dibujo.
    const spots = tags.map(({ finger }) => {
      const { left, top } = tipOf(finger, side);
      return { x: (left / 100) * box.clientWidth + 500, y: (top / 100) * box.clientHeight + 500 };
    });
    separate(spots, tags, { width: 2000, height: 2000 });
    spots.forEach(({ x, y }, i) => {
      tags[i].el.style.left = `${x - 500}px`;
      tags[i].el.style.top = `${y - 500}px`;
    });
  }

  function render() {
    $('#editorDialog').classList.toggle('recording-open', open);
    panel.hidden = !open;
    panel.classList.toggle('on', recording);
    pads.hidden = !open;
    $('#edBpm').hidden = !open;
    $('#edRecUndo').hidden = !open;
    $('#edRecDone').hidden = !open || recording;
    $('#edPlay').hidden = open && recording;
    $('#edRec').textContent = t(recording ? 'stop' : 'record');
    $('#edRec').classList.toggle('on', recording);
    if (!open) return;
    if (!recording) $('#edCount').textContent = '';
    $('#edBpmValue').textContent = settings.bpm;
    pads.innerHTML = editor.playable().map((r) => `<button data-pad="${r.id}" class="${r.inChord ? 'tone' : ''}"><b>${r.pad}</b><small>${r.detail}</small></button>`).join('');
    renderTags();
    show();
  }

  async function enter() {
    open = true;
    editor.enterRecording();
    if (live.camera() !== 'off') return;
    const ready = live.startCamera();
    show();
    await ready;
    if (open) show();
  }

  function leave() {
    if (!open) return;
    stop();
    releaseAll();
    open = false;
    keys.left.reset();
    keys.right.reset();
    seen = false;
    editor.leaveRecording();
  }

  $('#edRec').addEventListener('click', () => {
    if (!open) enter();
    else if (recording) stop();
    else start();
  });
  $('#edRecDone').addEventListener('click', leave);
  $('#edRecUndo').addEventListener('click', undo);
  $('#edBpm').addEventListener('click', (e) => {
    const way = Number(e.target.closest('[data-bpm]')?.dataset.bpm);
    if (!way) return;
    settings.bpm = Math.min(BPM_RANGE[1], Math.max(BPM_RANGE[0], settings.bpm + way * BPM_STEP));
    $('#edBpmValue').textContent = settings.bpm;
    editor.settingsChanged();
  });
  panel.addEventListener('change', (e) => {
    const finger = e.target.closest('.tag')?.dataset.finger;
    if (!finger) return;
    settings.fingerRows[finger] = e.target.value;
    editor.settingsChanged();
    editor.renderGrid(); // la fila nueva, a la vista
    renderTags();
    show();
  });

  // Botones: cada dedo en la pantalla, o el ratón, toca el suyo mientras está apoyado.
  pads.addEventListener('pointerdown', (e) => {
    const pad = e.target.closest('[data-pad]');
    if (!pad || e.button > 0) return;
    e.preventDefault();
    press(`pointer:${e.pointerId}`, pad.dataset.pad);
  });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, (e) => release(`pointer:${e.pointerId}`));
  pads.addEventListener('contextmenu', (e) => e.preventDefault()); // dejar el dedo apoyado es tocar
  pads.addEventListener('click', (e) => {
    const pad = e.target.closest('[data-pad]');
    if (!pad || e.detail !== 0) return; // solo con el teclado
    press('key', pad.dataset.pad);
    setTimeout(() => release('key'), TAP_MS);
  });

  return {
    render,
    frame,
    leave,
    get open() { return open; },
    get recording() { return recording; },
    rows: () => (open ? FINGERS.map(rowOf) : []), // las de los dedos se ven aunque estén vacías
    // Manos de cada imagen de la cámara; msAgo: cuánto hace que se tomó.
    onHands(hands, msAgo) {
      if (!open) return;
      const visible = ['right', 'left'].filter((s) => hands[s]);
      const before = side;
      if (visible.length && !visible.includes(side)) [side] = visible;
      seen = visible.length > 0;
      for (const s of ['left', 'right']) {
        const { pressed, released } = keys[s].update(hands[s]?.world ?? null, performance.now());
        for (const finger of released) release(`${s}:${finger}`, msAgo);
        for (const finger of pressed) press(`${s}:${finger}`, rowOf(finger), msAgo);
      }
      if (side !== before) renderTags();
      show();
    },
  };
}
