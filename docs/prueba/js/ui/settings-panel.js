// Configuración: un cuadro con cuatro apartados. El tempo, el compás y los sonidos están en sus pestañas.
import { t } from '../i18n.js';
import { SCALES, QUALITIES, NOTE_NAMES, INVERSIONS, chordName, noteName } from '../music/theory.js';
import { patternsFor } from '../music/patterns.js';
import { patternLabel } from '../music/custom-patterns.js';
import { currentPattern, currentPatMap } from '../settings.js';
import { chordForGesture, customFromScale, describe, spellingFor, spellingForChord } from '../music/left-hand.js';
import { ASSIGNABLE } from '../hands/gestures.js';
import { handIcon } from './hand-icons.js';

const $ = (sel) => document.querySelector(sel);

function options(entries, selected) {
  return entries
    .map(([value, label]) => `<option value="${value}"${String(value) === String(selected) ? ' selected' : ''}>${label}</option>`)
    .join('');
}

// Nombres de nota con sus dos grafías cuando las hay: «Do♯ / Re♭».
function pitchOptions(selected, notation) {
  const { sharp, flat } = NOTE_NAMES[notation];
  return options(sharp.map((s, pc) => [pc, s === flat[pc] ? s : `${s} / ${flat[pc]}`]), selected);
}

// settings: objeto de ajustes (se modifica aquí); onChange(): se llama tras cada cambio.
export function initSettingsPanel({ settings, notation, onChange, onCalibrate }) {
  const dialog = $('#settingsDialog');

  function openSection(name) {
    document.querySelectorAll('[data-section]').forEach((b) => {
      const on = b.dataset.section === name;
      if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
      $(`#section-${b.dataset.section}`).hidden = !on;
    });
    $('#configBody').scrollTop = 0;
  }
  $('.config-nav').addEventListener('click', (e) => {
    const name = e.target.closest('[data-section]')?.dataset.section;
    if (name) openSection(name);
  });
  openSection('left');

  // Una octava de piano para elegir la tónica.
  const BLACK_KEYS = { 1: 1, 3: 2, 6: 4, 8: 5, 10: 6 }; // tecla negra → blancas que tiene a la izquierda
  function renderKeyboard() {
    const { sharp, flat } = NOTE_NAMES[notation];
    $('#tonicKeys').innerHTML = sharp.map((name, pc) => {
      const at = BLACK_KEYS[pc];
      return `<button data-tonic="${pc}" class="${at ? 'black' : 'white'}" aria-pressed="${pc === settings.tonic}"${at ? ` style="--at: ${at}"` : ''}>${
        at ? `<span>${name}</span><span>${flat[pc]}</span>` : `<span>${name}</span>`}</button>`;
    }).join('');
  }

  // Qué hay puesto en cada apartado, en el propio menú.
  function renderSummary() {
    $('#sumLeft').textContent = settings.leftMode === 'custom' ? t('sumCustom')
      : `${noteName(settings.tonic, notation, spellingFor(settings))} ${t(`scale_${settings.scale}`).replace(/ \(.*/, '').toLowerCase()}`;
    $('#sumRight').textContent = t(settings.rightMode === 'inversion' ? 'modeInversion' : 'modeRhythm');
    $('#sumTime').textContent = t(settings.timeMode === 'free' ? 'freeMode' : 'metronomeMode');
    $('#sumHands').textContent = t(settings.swapHands ? 'sumSwapped' : 'sumNormal');
  }

  function render() {
    const custom = settings.leftMode === 'custom';
    document.querySelectorAll('[data-left-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.leftMode === settings.leftMode);
    });
    $('#leftModeHelp').textContent = t(custom ? 'modeCustomHelp' : 'modeScaleHelp');
    renderSummary();
    renderKeyboard();
    $('#scalePicks').innerHTML = Object.keys(SCALES)
      .map((id) => `<button data-scale="${id}" aria-pressed="${id === settings.scale}">${t(`scale_${id}`)}</button>`).join('');
    $('#scaleResult').hidden = custom;
    $('#seventhsCheck').checked = settings.sevenths;
    $('#customEditor').hidden = !custom;
    $('#swapHandsCheck').checked = settings.swapHands;
    if (custom) renderCustom();
    else renderScaleChords();
    renderTime();
    renderRight();
  }

  function renderScaleChords() {
    $('#scaleChords').innerHTML = ASSIGNABLE.map((g) => [g, chordForGesture(settings, g)]).filter(([, entry]) => entry)
      .map(([g, entry]) => {
        const d = describe(settings, entry, notation);
        return `<li>${handIcon(g, 'left')}<b>${d.name}</b><small>${d.degree}</small></li>`;
      }).join('');
  }

  function renderTime() {
    document.querySelectorAll('[data-change-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.changeMode === settings.changeMode);
    });
    const help = { instant: 'changeInstantHelp', beat: 'changeBeatHelp', bar: 'changeBarHelp' };
    $('#changeModeHelp').textContent = t(help[settings.changeMode]);
    document.querySelectorAll('[data-restart]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.restart === String(settings.restartOnChange));
    });
    const free = settings.timeMode === 'free';
    document.querySelectorAll('[data-time-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.timeMode === settings.timeMode);
    });
    $('#timeModeHelp').textContent = t(free ? 'freeModeHelp' : 'metronomeModeHelp');
    $('#metronomeOptions').hidden = free;
    $('#clickCheck').checked = settings.click;
    $('#metronomeVolumeRange').value = settings.metronomeVolume;
    $('#countInCheck').checked = settings.countIn;
  }

  const inversionOptions = (selected) => options(INVERSIONS.map((id) => [id, t(`inversion_${id}`)]), selected);
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const patternOptions = (selected) => options(patternsFor(settings.meter).map((id) => [id, escapeHtml(patternLabel(id, t))]), selected);

  function renderRight() {
    const inversion = settings.rightMode === 'inversion';
    document.querySelectorAll('[data-right-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.rightMode === settings.rightMode);
    });
    $('#rightModeHelp').textContent = t(inversion ? 'modeInversionHelp' : 'modeRhythmHelp');
    $('#inversionSelect').innerHTML = inversionOptions(settings.inversion);
    $('#patternSelect').innerHTML = patternOptions(currentPattern(settings));
    $('#fixedPattern').hidden = !inversion;
    $('#fixedInversion').hidden = inversion;
    $('#bassFollowsCheck').checked = settings.bassFollows;
    $('#rightMapList').innerHTML = ASSIGNABLE.map((g) => `<li>
        ${handIcon(g, 'right')}
        <span class="label">${t(`gesture_${g}`)}</span>
        <select data-right-map="${g}" aria-label="${t('gestureAction', { gesture: t(`gesture_${g}`) })}">${
          inversion ? inversionOptions(settings.invMap[g]) : patternOptions(currentPatMap(settings)[g])}</select>
      </li>`).join('');
  }

  function renderCustom() {
    const qualities = Object.keys(QUALITIES).map((id) => [id, t(`quality_${id}`)]);
    $('#customList').innerHTML = ASSIGNABLE.map((g) => {
      const c = settings.custom[g];
      return `<li>
        ${handIcon(g, 'left')}
        <span class="what"><b class="name">${chordName(c, notation, spellingForChord(settings, c))}</b><span class="label">${t(`gesture_${g}`)}</span></span>
        <select data-root="${g}" aria-label="${t(`gesture_${g}`)}: ${t('chordRoot')}">${pitchOptions(c.root, notation)}</select>
        <select data-quality="${g}" aria-label="${t(`gesture_${g}`)}: ${t('chordQuality')}">${options(qualities, c.quality)}</select>
      </li>`;
    }).join('');
  }

  // Las teclas y las listas se vuelven a dibujar: el foco sigue donde estaba.
  const changed = () => {
    const focused = Object.entries(document.activeElement?.dataset ?? {})[0];
    render();
    if (focused) {
      const attr = focused[0].replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      dialog.querySelector(`[data-${attr}="${focused[1]}"]`)?.focus();
    }
    onChange();
  };

  $('#settingsBtn').addEventListener('click', () => {
    render();
    dialog.showModal();
  });
  document.querySelectorAll('[data-left-mode]').forEach((b) => b.addEventListener('click', () => {
    settings.leftMode = b.dataset.leftMode;
    changed();
  }));
  $('#tonicKeys').addEventListener('click', (e) => {
    const tonic = e.target.closest('[data-tonic]')?.dataset.tonic;
    if (tonic === undefined) return;
    settings.tonic = Number(tonic);
    changed();
  });
  $('#scalePicks').addEventListener('click', (e) => {
    const scale = e.target.closest('[data-scale]')?.dataset.scale;
    if (!scale) return;
    settings.scale = scale;
    changed();
  });
  $('#seventhsCheck').addEventListener('change', (e) => { settings.sevenths = e.target.checked; changed(); });
  $('#swapHandsCheck').addEventListener('change', (e) => { settings.swapHands = e.target.checked; changed(); });
  $('#fillFromScaleBtn').addEventListener('click', () => {
    settings.custom = customFromScale(settings);
    changed();
  });
  $('#customList').addEventListener('change', (e) => {
    const { root, quality } = e.target.dataset;
    if (root) settings.custom[root] = { ...settings.custom[root], root: Number(e.target.value) };
    if (quality) settings.custom[quality] = { ...settings.custom[quality], quality: e.target.value };
    changed();
  });
  document.querySelectorAll('[data-right-mode]').forEach((b) => b.addEventListener('click', () => {
    settings.rightMode = b.dataset.rightMode;
    changed();
  }));
  $('#inversionSelect').addEventListener('change', (e) => { settings.inversion = e.target.value; changed(); });
  $('#patternSelect').addEventListener('change', (e) => { settings.patternByMeter[settings.meter] = e.target.value; changed(); });
  document.querySelectorAll('[data-change-mode]').forEach((b) => b.addEventListener('click', () => {
    settings.changeMode = b.dataset.changeMode;
    changed();
  }));
  document.querySelectorAll('[data-restart]').forEach((b) => b.addEventListener('click', () => {
    settings.restartOnChange = b.dataset.restart === 'true';
    changed();
  }));
  document.querySelectorAll('[data-time-mode]').forEach((b) => b.addEventListener('click', () => {
    settings.timeMode = b.dataset.timeMode;
    changed();
  }));
  $('#clickCheck').addEventListener('change', (e) => { settings.click = e.target.checked; changed(); });
  $('#metronomeVolumeRange').addEventListener('input', (e) => { settings.metronomeVolume = Number(e.target.value); onChange(); });
  $('#countInCheck').addEventListener('change', (e) => { settings.countIn = e.target.checked; changed(); });
  $('#bassFollowsCheck').addEventListener('change', (e) => { settings.bassFollows = e.target.checked; changed(); });
  $('#rightMapList').addEventListener('change', (e) => {
    const g = e.target.dataset.rightMap;
    if (!g) return;
    (settings.rightMode === 'inversion' ? settings.invMap : currentPatMap(settings))[g] = e.target.value;
    changed();
  });
  $('#calibrateBtn').addEventListener('click', () => {
    dialog.close();
    onCalibrate();
  });
}
