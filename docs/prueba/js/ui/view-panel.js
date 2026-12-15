// Pestaña «Vista»: qué se ve de la cámara, cómo se dibujan las manos y de qué color es todo.
import { t } from '../i18n.js';
import { BACKDROPS, HAND_STYLES, INKS } from '../settings.js';
import { handIcon, handBones } from './hand-icons.js';

const $ = (sel) => document.querySelector(sel);
const CHOICES = { backdrop: BACKDROPS, handStyle: HAND_STYLES, ink: Object.keys(INKS) };

const picture = {
  backdrop: (v) => `<span class="swatch backdrop-${v}"></span>`,
  handStyle: (v) => `<span class="swatch hands-${v}">${v === 'skeleton' ? '' : handIcon('five')}${v === 'cutout' ? '' : handBones()}</span>`,
  ink: (v) => `<span class="swatch" style="background:${INKS[v]}"></span>`,
};

export function initViewPanel({ settings, onChange }) {
  for (const [key, values] of Object.entries(CHOICES)) {
    const list = $(`[data-view-list="${key}"]`);
    list.innerHTML = values
      .map((v) => `<button data-value="${v}">${picture[key](v)}<span>${t(`${key}_${v}`)}</span></button>`).join('');
    list.addEventListener('click', (e) => {
      const value = e.target.closest('[data-value]')?.dataset.value;
      if (!value) return;
      settings[key] = value;
      render();
      onChange();
    });
  }
  // El aspecto va en <html>: los estilos hacen el resto.
  function render() {
    for (const key of Object.keys(CHOICES)) {
      document.documentElement.dataset[key] = settings[key];
      for (const b of $(`[data-view-list="${key}"]`).children) b.setAttribute('aria-pressed', b.dataset.value === settings[key]);
    }
    document.documentElement.style.setProperty('--blue', INKS[settings.ink]);
    $('meta[name="theme-color"]').content = INKS[settings.ink];
  }
  render();
}
