// El margen de la página: pestañas de Gestos, Sonido y Tiempo. Se abren sin parar la música.
import { t } from '../i18n.js';
import { METERS } from '../music/timing.js';
import { BPM_RANGE } from '../settings.js';
import { createTapTempo } from '../music/tap-tempo.js';

const $ = (sel) => document.querySelector(sel);

export function initMargin({ settings, onChange }) {
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const margin = {
    current: null, // pestaña abierta, o null
    open(name) {
      margin.current = name;
      document.body.classList.toggle('margin-open', Boolean(name));
      for (const b of tabs) {
        const on = b.dataset.tab === name;
        b.setAttribute('aria-expanded', on);
        $(`#tab-${b.dataset.tab}`).hidden = !on;
      }
    },
    render() {
      if (Number($('#bpmInput').value) !== settings.bpm) $('#bpmInput').value = settings.bpm;
      $('#quickMeters').innerHTML = Object.keys(METERS)
        .map((m) => `<button data-meter="${m}" aria-pressed="${m === settings.meter}">${m}</button>`).join('');
      $('#quickTimeHelp').textContent = t(settings.timeMode === 'free' ? 'quickFreeHelp' : 'quickMetronomeHelp');
    },
  };
  margin.open('gestures');

  tabs.forEach((b) => b.addEventListener('click', () => {
    margin.open(margin.current === b.dataset.tab ? null : b.dataset.tab);
    // En el móvil el margen queda debajo de la página.
    if (margin.current && matchMedia('(max-width: 900px)').matches) $('#margin').scrollIntoView({ block: 'start' });
  }));
  document.addEventListener('keydown', (e) => {
    const playing = document.body.classList.contains('live') && !document.querySelector('dialog[open]');
    if (e.key === 'Escape' && margin.current && playing) margin.open(null);
  });

  $('#quickMeters').addEventListener('click', (e) => {
    const meter = e.target.closest('[data-meter]')?.dataset.meter;
    if (!meter) return;
    settings.meter = meter;
    onChange();
    $(`[data-meter="${meter}"]`).focus(); // la lista se ha vuelto a dibujar
  });
  const setBpm = (bpm) => {
    settings.bpm = Math.min(BPM_RANGE[1], Math.max(BPM_RANGE[0], bpm));
    onChange();
  };
  $('#bpmDown').addEventListener('click', () => setBpm(settings.bpm - 2));
  $('#bpmUp').addEventListener('click', () => setBpm(settings.bpm + 2));

  Object.assign($('#bpmInput'), { min: BPM_RANGE[0], max: BPM_RANGE[1] });
  // Mientras se escribe solo cuentan los números válidos (al escribir «1» camino de «120» no cambia nada).
  $('#bpmInput').addEventListener('input', (e) => {
    const n = Number(e.target.value);
    if (Number.isInteger(n) && n >= BPM_RANGE[0] && n <= BPM_RANGE[1]) setBpm(n);
  });
  // Al terminar (Intro o salir del campo): se ajusta al rango, o vuelve al tempo actual si está vacío.
  $('#bpmInput').addEventListener('change', (e) => {
    setBpm(e.target.value === '' ? settings.bpm : Math.round(Number(e.target.value)));
  });
  $('#bpmInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

  const taps = createTapTempo(BPM_RANGE);
  let tapHint = null;
  const tap = (time) => {
    const button = $('#quickTap');
    const bpm = taps.tap(time);
    button.classList.remove('tapped');
    void button.offsetWidth; // reinicia la animación del toque
    button.classList.add('tapped');
    button.textContent = bpm === null ? t('tapTempoMore') : `${bpm} ${t('bpmUnit')}`;
    if (bpm !== null) setBpm(bpm);
    // Si se deja de tocar, el botón vuelve a su texto.
    clearTimeout(tapHint);
    tapHint = setTimeout(() => { button.textContent = t('tapTempo'); }, 2500);
  };
  // pointerdown: responde en cuanto se toca. El clic con detail 0 es el del teclado.
  $('#quickTap').addEventListener('pointerdown', (e) => { if (e.button <= 0) tap(e.timeStamp); });
  $('#quickTap').addEventListener('click', (e) => { if (e.detail === 0) tap(e.timeStamp); });
  return margin;
}
