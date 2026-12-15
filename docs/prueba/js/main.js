// La mano izquierda elige el acorde (por escala o a tu gusto) y la derecha cómo suena (inversión o ritmo)
// y el volumen (puño + subir o bajar). Con configuración y calibración de gestos.
import { GESTURE_HOLD_MS, HAND_ABSENT_MS } from './config.js';
import { t, translatePage } from './i18n.js';
import { voiceChord, noteName } from './music/theory.js';
import { chordForGesture, describe, spellingFor, spellingForChord } from './music/left-hand.js';
import { METERS } from './music/timing.js';
import { rightAction } from './music/right-hand.js';
import { ASSIGNABLE, ABSENT, fingerStates, classify, GestureFilter } from './hands/gestures.js';
import { VolumeFader, palmY } from './hands/fader.js';
import { HandTracker } from './hands/tracker.js';
import { AudioEngine } from './audio/engine.js';
import { SOUNDS, BASS_SOUNDS } from './audio/instruments.js';
import { drawStage } from './ui/stage.js';
import { loadSettings, saveSettings, currentPattern, currentPatMap, engineTiming } from './settings.js';
import { initSettingsPanel } from './ui/settings-panel.js';
import { CalibrationPanel } from './ui/calibration-panel.js';
import { initPatternEditor } from './ui/pattern-editor.js';
import { Trail } from './music/trail.js';
import { Score } from './ui/score.js';
import { closeOnOutsideTap, closeMarginOnOutsideTap } from './ui/dismiss.js';
import { initViewPanel } from './ui/view-panel.js';
import { initMargin } from './ui/margin.js';
import { FingerTags, separate } from './ui/finger-tags.js';
import { handIcon, tipOf } from './ui/hand-icons.js';
import { loadPatterns, patternLabel } from './music/custom-patterns.js';

const LEGEND_ORDER = ['fist', 'one', 'two', 'three', 'four', 'five', 'shaka', 'rock', 'thumb'];
const NOTATION = 'latin';

const $ = (sel) => document.querySelector(sel);
// Los nombres de los patrones propios los escribe el usuario: se escapan antes de meterlos en HTML.
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Los patrones propios se registran antes de leer los ajustes, que los pueden usar.
const customPatterns = loadPatterns();
const settings = loadSettings();
const engine = new AudioEngine();
const tracker = new HandTracker();
const filters = {
  left: new GestureFilter({ holdMs: GESTURE_HOLD_MS, absentMs: HAND_ABSENT_MS }),
  right: new GestureFilter({ holdMs: GESTURE_HOLD_MS, absentMs: HAND_ABSENT_MS }),
};
// Último gesto estable de cada mano según la cámara (la cámara solo actúa cuando cambia).
const lastStable = { left: ABSENT, right: ABSENT };
const state = {
  started: false,
  delegate: null,
  camera: 'off',        // 'off' | 'loading' | 'on' | 'error'
  leftGesture: ABSENT,  // último gesto aplicado de la mano izquierda
  rightGesture: null,   // último gesto aplicado de la mano derecha
  playing: null,        // { chord, degree } que suena, o null en silencio
  previewPattern: null, // patrón que se escucha en el editor de patrones
};
const fader = new VolumeFader(settings.volume);
const trail = new Trail();
// Una mano visible cuyo gesto no se reconoce durante este tiempo hace aparecer la chuleta.
const VOLUME_BARS = 12;
const PEEK_AFTER_MS = 2000;
// Lo que tarda una imagen en llegar de la cámara a la app, aproximadamente.
const CAMERA_DELAY_MS = 60;
const unknownSince = { left: null, right: null };

// Tonalidad elegida: los grados de la escala de los patrones propios se cuentan en ella.
const keyOf = (s) => ({ tonic: s.tonic, scale: s.scale });

// Lleva al motor de sonido el acorde actual con la inversión actual (o el silencio).
function soundChord() {
  if (!state.playing) {
    engine.silence();
    return;
  }
  const voicing = voiceChord(state.playing.chord, settings.inversion, settings.bassFollows, keyOf(settings));
  engine.setChord(voicing, describe(settings, state.playing, NOTATION).name);
}

// Lleva al motor de sonido el patrón, el tempo y el volumen de los ajustes.
function syncEngine() {
  engine.configure(engineTiming(settings));
  // Mientras se escucha un patrón en el editor, suena ese y no el de la mano derecha.
  engine.setPattern(state.previewPattern ?? currentPattern(settings));
  engine.setVolume(settings.volume);
  engine.setSounds({ sound: settings.sound, bassSound: settings.bassSound, bassVolume: settings.bassVolume });
}

// Instrumentos: listas de la pestaña Sonido. Los de muestras grabadas que aún no han cargado lo indican.
function renderSounds() {
  const catalogs = { chord: [SOUNDS, settings.sound], bass: [BASS_SOUNDS, settings.bassSound] };
  const label = (id) => {
    const name = t(`sound_${id}`);
    return engine.ready && !engine.isLoaded(id) ? t('loadingSound', { name }) : name;
  };
  document.querySelectorAll('[data-sound-list]').forEach((list) => {
    const [catalog, selected] = catalogs[list.dataset.soundList];
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.sound : null;
    list.innerHTML = Object.keys(catalog)
      .map((id) => `<button data-sound="${id}" aria-pressed="${id === selected}">${label(id)}</button>`).join('');
    if (focused) list.querySelector(`[data-sound="${focused}"]`)?.focus();
  });
  $('#bassVolumeRange').value = settings.bassVolume;
  $('#bassVolumeRange').disabled = settings.bassSound === 'none';
}

// Mientras se calibra o se edita un patrón, los gestos no cambian lo que suena.
const handsPaused = () => calibration.active || $('#editorDialog').open;

function applyLeft(g) {
  if (handsPaused()) return;
  if (g === 'fist' || g === ABSENT) {
    state.leftGesture = g;
    state.playing = null;
  } else {
    const next = chordForGesture(settings, g);
    if (!next) return; // gesto sin acorde: sigue sonando lo que había
    state.leftGesture = g;
    state.playing = next;
  }
  if (state.playing) trail.play(state.playing, settings.inversion);
  else trail.silence();
  soundChord();
  renderChord();
}

// Tocar un acorde ya escrito lo repite como estaba; si es el que suena, lo para.
async function replay(item) {
  await engine.start();
  syncEngine();
  if (state.playing && item === trail.items.at(-1)) {
    state.playing = null;
    trail.silence();
  } else {
    state.playing = item.entry;
    settings.inversion = item.inversion;
    saveSettings(settings);
    trail.play(item.entry, item.inversion);
  }
  state.leftGesture = null;
  soundChord();
  renderChord();
  renderRight();
}

// El puño derecho (fader) y la mano fuera de cámara no cambian la inversión ni el ritmo.
function applyRight(g) {
  if (handsPaused() || g === 'fist' || g === ABSENT) return;
  const action = rightAction(settings, g);
  if (!action) return;
  state.rightGesture = g;
  if (action.setting === 'pattern') settings.patternByMeter[settings.meter] = action.value;
  else settings.inversion = action.value;
  saveSettings(settings);
  syncEngine();
  if (action.setting === 'inversion') {
    if (state.playing) trail.play(state.playing, settings.inversion);
    soundChord();
    renderScore();
  }
  renderRight();
}

// Al cambiar los ajustes, el gesto que se está haciendo pasa a tocar su acorde nuevo.
function onSettingsChange() {
  saveSettings(settings);
  renderSounds();
  tracker.swap = settings.swapHands;
  syncEngine();
  renderLegend();
  renderRight();
  margin.render();
  if (state.playing && state.leftGesture && state.leftGesture !== ABSENT) applyLeft(state.leftGesture);
  else renderChord();
}

// ---------- Bucle de la cámara ----------

async function loop() {
  let hands = null;
  try {
    hands = await tracker.detect();
  } catch (err) {
    console.error(err);
  }
  if (hands) onFrame(hands);
  // Si ya hay otra imagen esperando se sigue sin pausa; si no, se espera a la siguiente.
  if (hands && tracker.hasNewFrame()) setTimeout(loop);
  else requestAnimationFrame(loop);
}

function onFrame(hands) {
  const now = performance.now();
  const seen = {};
  const fingersUp = {};
  for (const side of ['left', 'right']) {
    const hand = hands[side];
    const fingers = hand ? fingerStates(hand.world) : null;
    fingersUp[side] = fingers;
    seen[side] = fingers ? classify(fingers) : null;
    const stable = filters[side].update(hand ? seen[side] : ABSENT, now);
    if (stable !== lastStable[side]) {
      lastStable[side] = stable;
      (side === 'left' ? applyLeft : applyRight)(stable);
    }
    renderHand(side, hand, seen[side]);
    const unknown = hand && !seen[side] && !calibration.active;
    unknownSince[side] = unknown ? unknownSince[side] ?? now : null;
  }
  renderPeek(now);
  updateFader(hands.right);
  calibration.onFrame(hands, now);
  editor.onHands(hands, performance.now() - tracker.frameTime + CAMERA_DELAY_MS);
  // Detrás del editor no hace falta dibujar: al grabar un ritmo, cada milisegundo cuenta.
  if (editor.recorderOpen) return;
  const lit = Object.fromEntries(['left', 'right'].map((side) => [side, seen[side] && seen[side] === soundingGesture(side) ? fingersUp[side] : []]));
  drawStage({ photo: $('#photo'), view: $('#view'), bones: $('#bones') }, tracker.frame, hands, settings, lit);
  for (const side of ['left', 'right']) tags.update(side, hands[side], fingersUp[side], soundingGesture(side), tracker.frame);
}

// Gesto que manda ahora en cada mano: el de la etiqueta amarilla.
function soundingGesture(side) {
  if (side === 'left') return state.playing || state.leftGesture === 'fist' ? state.leftGesture : null;
  return lastStable.right === 'fist' ? 'fist' : state.rightGesture;
}

// Lo que hace un gesto, en corto, para escribirlo en un dedo.
function tagLabel(side, gesture) {
  if (gesture === 'fist') return side === 'left' ? t('silence') : `${t('volume')} ${Math.round(settings.volume * 100)} %`;
  if (side === 'left') {
    const entry = chordForGesture(settings, gesture);
    return entry ? describe(settings, entry, NOTATION).name : '';
  }
  if (settings.rightMode === 'inversion') return t(`short_${settings.invMap[gesture]}`);
  // Los nombres de los ritmos no caben en todos los dedos: solo se escribe el que suena.
  return gesture === soundingGesture('right') ? patternLabel(currentPatMap(settings)[gesture], t) : '';
}

// La portada enseña la idea: las dos manos con lo que hace cada dedo.
function renderCover() {
  if ($('#startPanel').hidden) return;
  const fingers = { index: 'one', middle: 'two', ring: 'three', pinky: 'four', thumb: 'five' };
  for (const side of ['left', 'right']) {
    const list = [];
    const box = $(side === 'left' ? '#coverLeft' : '#coverRight');
    box.innerHTML = handIcon('five', side);
    for (const [finger, gesture] of Object.entries(fingers)) {
      const text = tagLabel(side, gesture);
      if (!text || (side === 'right' && settings.rightMode === 'rhythm')) continue; // los ritmos no caben
      const tag = document.createElement('span');
      tag.className = `tag${gesture === (side === 'left' ? state.leftGesture : state.rightGesture) ? ' active' : ''}`;
      tag.textContent = text;
      box.append(tag);
      list.push({ el: tag, finger, active: tag.classList.contains('active'), width: tag.offsetWidth, height: tag.offsetHeight });
    }
    const spots = list.map(({ finger }) => {
      const { left, top } = tipOf(finger, side);
      return { x: (left / 100) * box.clientWidth + 500, y: (top / 100) * box.clientHeight + 500 };
    });
    const wanted = spots.map((s) => ({ ...s }));
    separate(spots, list, { width: 2000, height: 2000 }); // pueden salirse del dibujo
    // Si los nombres son tan largos que acabarían en otro dedo, solo se deja el que suena.
    const crowded = spots.some((s, i) => Math.hypot(s.x - wanted[i].x, s.y - wanted[i].y) > box.clientWidth * 0.3);
    spots.forEach(({ x, y }, i) => {
      list[i].el.hidden = crowded && !list[i].active;
      list[i].el.style.left = `${x - 500}px`;
      list[i].el.style.top = `${y - 500}px`;
    });
  }
}

function updateFader(hand) {
  const wasGrabbing = fader.grabbing;
  const gesture = handsPaused() ? null : lastStable.right;
  if (fader.update(gesture, hand ? palmY(hand.landmarks) : null)) {
    settings.volume = fader.volume;
    engine.setVolume(settings.volume);
  }
  if (wasGrabbing && !fader.grabbing) saveSettings(settings);
  renderVolume();
}

async function start() {
  if (state.started) return;
  state.started = true;
  $('#startBtn').hidden = true;
  $('#intro').hidden = true;
  $('#palmTip').hidden = true;
  state.camera = 'loading';
  await engine.start();
  syncEngine();
  renderChord();
  try {
    setStatus(t('loadingModel'));
    // Por defecto se usa el procesador: en algunas tablets Android la GPU detecta peor las manos.
    // ?delegate=GPU prueba la tarjeta gráfica.
    state.delegate = new URLSearchParams(location.search).get('delegate') === 'GPU' ? 'GPU' : 'CPU';
    await tracker.loadModel(state.delegate);
    tracker.swap = settings.swapHands;
    setStatus(t('askingCamera'));
    await tracker.startCamera($('#cam'));
    state.camera = 'on';
    $('#startPanel').hidden = true;
    document.body.classList.add('live');
    if (!calibration.active) margin.open(null);
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    state.camera = 'error';
    setStatus(t('cameraError', { error: err.message }));
  }
}

// ---------- Interfaz ----------

function setStatus(text) {
  $('#status').textContent = text;
  $('#status').hidden = !text;
}

// El acorde se escribe con un trazo, solo cuando cambia de verdad.
function writeChordName(name) {
  const el = $('#chordName');
  if (el.textContent === name) return;
  el.textContent = name;
  el.classList.remove('writing');
  void el.offsetWidth;
  el.classList.add('writing');
}

function renderScore() {
  score.update(trail.items, state.playing ? trail.items.at(-1)?.id : null);
  $('#clearTrail').hidden = !trail.items.length;
}

function renderChord() {
  if (!state.playing) {
    writeChordName(engine.ready ? t('silence') : '—');
    $('#chordDegree').textContent = '';
  } else {
    const d = describe(settings, state.playing, NOTATION);
    writeChordName(d.name);
    $('#chordDegree').textContent = d.degree;
  }
  // Acorde pedido que espera al siguiente pulso o compás (o a que acabe la cuenta previa).
  $('.chord').style.setProperty('--len', $('#chordName').textContent.length + $('#chordDegree').textContent.length * 0.4);
  $('.chord').classList.toggle('silent', !state.playing);
  $('.chord').classList.toggle('empty', !state.playing && !engine.ready);
  renderScore();
  renderCover();
  $('.chord').classList.toggle('pending', Boolean(state.playing && engine.pending));
  document.querySelectorAll('#legend button').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.gesture === state.leftGesture);
  });
}

function renderRight() {
  const inversion = settings.rightMode === 'inversion';
  document.querySelectorAll('[data-quick-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.quickMode === settings.rightMode);
  });
  const patMap = currentPatMap(settings);
  const pattern = currentPattern(settings);
  $('#rightLegend').innerHTML = ['fist', ...ASSIGNABLE].map((g) => {
    let what = t('faderLabel');
    if (g !== 'fist') what = inversion ? t(`inversion_${settings.invMap[g]}`) : escapeHtml(patternLabel(patMap[g], t));
    const current = g !== 'fist' && (inversion ? settings.invMap[g] === settings.inversion : patMap[g] === pattern);
    return `<li><button data-gesture="${g}" aria-pressed="${g === state.rightGesture && current}">
      ${handIcon(g, 'right')}<span class="what">${what}</span><span class="label">${t(`gesture_${g}`)}</span>
    </button></li>`;
  }).join('');
  $('#soundInfo').textContent = `${settings.meter} · ${settings.bpm} ${t('bpmUnit')} · ${t(`inversion_${settings.inversion}`)} · ${patternLabel(pattern, t)} · ${t(`sound_${settings.sound}`)}`;
  const withMetronome = settings.timeMode === 'metronome';
  $('#metronomeBtn').setAttribute('aria-pressed', withMetronome);
  $('#metronomeBtn').textContent = t(withMetronome ? 'metronomeMode' : 'freeMode');
  $('#metronomeBtn').title = t(withMetronome ? 'toFreeMode' : 'toMetronomeMode');
  document.body.classList.toggle('free-mode', !withMetronome);
  renderVolume();
  renderCover();
}

// Puntos del pulso: uno por pulso del compás; durante la cuenta previa, también el número.
function renderBeat(beat, beats, countingIn) {
  const box = $('#beats');
  if (box.children.length !== beats) box.innerHTML = '<span></span>'.repeat(beats);
  [...box.children].forEach((dot, i) => dot.classList.toggle('on', i === beat));
  box.classList.toggle('count-in', countingIn);
  $('#countIn').hidden = !countingIn;
  $('#countIn').textContent = countingIn ? String(beat + 1) : '';
}

function renderVolume() {
  const percent = Math.round(settings.volume * 100);
  $('#volumeFill').style.height = `${(Math.round(settings.volume * VOLUME_BARS) / VOLUME_BARS) * 100}%`; // franjas enteras
  $('#volume').classList.toggle('grabbing', fader.grabbing);
  $('#volume').setAttribute('aria-valuenow', percent);
}

function renderHand(side, hand, gesture) {
  const el = $(`#${side}Seen`);
  const key = !hand ? 'none' : gesture ?? 'unknown';
  if (el.dataset.seen === key) return;
  el.dataset.seen = key;
  const text = !hand ? t('notSeen') : gesture ? t(`gesture_${gesture}`) : t('unknownGesture');
  el.innerHTML = `${gesture ? handIcon(gesture, side) : ''}<span>${text}</span>`;
}

// Chuleta que aparece sola cuando se ve una mano pero no se reconoce su gesto.
function renderPeek(now) {
  const side = ['left', 'right'].find((s) => unknownSince[s] !== null && now - unknownSince[s] > PEEK_AFTER_MS);
  const box = $('#peek');
  const key = side && !margin.current ? side : '';
  if ((box.dataset.side ?? '') === key) return;
  box.dataset.side = key;
  box.hidden = !key;
  if (!key) return;
  box.setAttribute('aria-label', t(side === 'left' ? 'peekLeft' : 'peekRight'));
  box.innerHTML = [...document.querySelectorAll(`${side === 'left' ? '#legend' : '#rightLegend'} button:not(:disabled)`)]
    .map((b) => `<div>${b.querySelector('svg').outerHTML}<span>${b.querySelector('.what').innerHTML}</span></div>`).join('');
}

function renderLegend() {
  $('#legendTitle').textContent = settings.leftMode === 'scale'
    ? t('legendTitleScale', {
      scale: `${noteName(settings.tonic, NOTATION, spellingFor(settings))} ${t(`scale_${settings.scale}`).toLowerCase()}`,
    })
    : t('legendTitleCustom');
  $('#legend').innerHTML = LEGEND_ORDER.map((g) => {
    const entry = g === 'fist' ? null : chordForGesture(settings, g);
    let what = t('unassigned');
    if (g === 'fist') what = t('silence');
    else if (entry) {
      const d = describe(settings, entry, NOTATION);
      what = d.degree ? `${d.name} <b>${d.degree}</b>` : d.name;
    }
    const disabled = !entry && g !== 'fist' ? ' disabled' : '';
    return `<li><button data-gesture="${g}" aria-pressed="false"${disabled}>
      ${handIcon(g, 'left')}<span class="what">${what}</span><span class="label">${t(`gesture_${g}`)}</span>
    </button></li>`;
  }).join('');
  renderChord();
}

const calibration = new CalibrationPanel({
  onEnter: () => {
    margin.open(null);
    document.body.classList.add('margin-open');
    state.playing = null;
    trail.silence();
    engine.silence();
    renderChord();
  },
  onExit: () => {
    margin.open('gestures');
    // Al salir, la mano izquierda vuelve a mandar desde su gesto actual.
    if (lastStable.left !== ABSENT) applyLeft(lastStable.left);
  },
  getMeta: () => ({
    userAgent: navigator.userAgent,
    delegate: state.delegate,
    video: tracker.video ? { width: tracker.video.videoWidth, height: tracker.video.videoHeight } : null,
    swapHands: settings.swapHands,
  }),
});

const score = new Score($('#score'), {
  describe: (entry) => ({
    name: describe(settings, entry, NOTATION).name,
    spelling: spellingForChord(settings, entry.chord),
  }),
  onPick: replay,
});
const tags = new FingerTags($('#tags'), { label: tagLabel });
const margin = initMargin({ settings, onChange: onSettingsChange });
initViewPanel({ settings, onChange: () => saveSettings(settings) });
document.querySelectorAll('dialog').forEach(closeOnOutsideTap);
closeMarginOnOutsideTap(margin, [$('.stage'), $('header')]);
$('#clearTrail').addEventListener('click', () => {
  trail.clear();
  if (state.playing) trail.play(state.playing, settings.inversion); // lo que suena sigue escrito
  renderScore();
});

initSettingsPanel({
  settings,
  notation: NOTATION,
  onChange: onSettingsChange,
  onCalibrate: async () => {
    calibration.enter();
    await start();
  },
});

const editor = initPatternEditor({
  settings,
  patterns: customPatterns,
  onChange: onSettingsChange,
  notation: NOTATION,
  preview: async (id, voicing, name, fromStart) => {
    await engine.start();
    if (fromStart) engine.silence(); // lo que tocaran las manos
    state.previewPattern = id;
    syncEngine();
    engine.playNow(voicing, name, fromStart);
  },
  audition: async (what, voicing) => {
    await engine.start();
    engine.audition(what, voicing);
  },
  position: () => {
    if (engine.countInUntil !== null) return null; // la cuenta previa, al grabar
    const { steps } = METERS[settings.meter];
    const unit = engine.ready ? engine.unitAt(Tone.immediate()) - engine.phase : -1;
    return unit < 0 ? null : unit % steps; // null: el compás aún no ha empezado
  },
  // Al dejar de escuchar vuelve lo que tocaban las manos.
  stopPreview: () => {
    state.previewPattern = null;
    engine.recording = false;
    engine.silence();
    syncEngine();
    soundChord();
  },
  // Grabar tocando con la mano o con los botones.
  live: {
    camera: () => state.camera,
    startCamera: start,
    press: (what, voicing) => engine.press(what, voicing),
    release: (sound) => engine.release(sound),
    skip: (what, unit) => engine.skip.add(`${what}:${unit}`),
    clock: (msAgo) => engine.heardUnit(msAgo),
    record: async (id, voicing, name) => {
      await engine.start();
      engine.silence();
      state.previewPattern = id;
      syncEngine();
      return engine.startRecording(voicing, name);
    },
  },
});
$('#openEditorBtn').addEventListener('click', () => {
  $('#settingsDialog').close();
  editor.open();
});

$('#startBtn').addEventListener('click', start);
$('#metronomeBtn').addEventListener('click', async () => {
  settings.timeMode = settings.timeMode === 'free' ? 'metronome' : 'free';
  await engine.start();
  onSettingsChange();
});
engine.onBeat = renderBeat;
engine.onLoadingChange = renderSounds;
document.querySelectorAll('[data-sound-list]').forEach((list) => list.addEventListener('click', async (e) => {
  const id = e.target.closest('[data-sound]')?.dataset.sound;
  if (!id) return;
  settings[list.dataset.soundList === 'chord' ? 'sound' : 'bassSound'] = id;
  await engine.start();
  onSettingsChange();
}));
$('#bassVolumeRange').addEventListener('input', (e) => {
  settings.bassVolume = Number(e.target.value);
  saveSettings(settings);
  syncEngine();
});
engine.onApplied = renderChord;
// Cambio rápido de modo de la mano derecha desde la pantalla principal (las tablas se editan en la configuración).
document.querySelectorAll('[data-quick-mode]').forEach((b) => b.addEventListener('click', () => {
  settings.rightMode = b.dataset.quickMode;
  state.rightGesture = null;
  onSettingsChange();
}));
$('#rightLegend').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-gesture]');
  if (!btn) return;
  await engine.start();
  syncEngine();
  applyRight(btn.dataset.gesture);
});
$('#legend').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-gesture]');
  if (!btn) return;
  await engine.start();
  syncEngine();
  applyLeft(btn.dataset.gesture);
});

translatePage();
$('#leftSeen').dataset.hand = t('leftHand');
$('#rightSeen').dataset.hand = t('rightHand');
margin.render();
renderLegend();
renderRight();
renderSounds();
syncEngine(); // el motor conoce los ajustes antes de arrancar (carga primero los sonidos elegidos)

// Acceso para depurar y para los tests automáticos.
new ResizeObserver(renderCover).observe($('#startPanel'));
document.fonts.ready.then(renderCover);

window.acordes = { engine, state, filters, settings, calibration, fader, customPatterns, trail, tracker };
