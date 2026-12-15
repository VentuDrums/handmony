// Los dedos como teclas: con la mano abierta, doblar un dedo es pulsar y estirarlo es soltar.
import { HAND_ABSENT_MS } from '../config.js';
import { fingerMeasures } from './gestures.js';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']; // el orden de fingerMeasures()
// Entre los dos umbrales el dedo sigue como estaba: así no repite la nota si se queda a medias.
// En la calibración real, un dedo estirado mide 1,22 o más y uno doblado, 1,00 o menos.
export const PRESS_BELOW = 1.1;
export const RELEASE_ABOVE = 1.18;

export class FingerKeys {
  constructor() {
    this.reset();
  }

  // Cada dedo: null (aún no se ha visto estirado: no toca), 'up' o 'down'.
  reset() {
    this.lostAt = null; // desde cuándo no se ve la mano
    this.state = Object.fromEntries(FINGERS.map((f) => [f, null]));
  }

  isDown(finger) {
    return this.state[finger] === 'down';
  }

  // world: los 21 puntos en metros, o null si no se ve la mano; now: en milisegundos.
  // Con un gesto rápido la cámara puede perderla un instante: solo se suelta todo si no vuelve.
  // Devuelve los dedos que acaban de doblarse y de estirarse: { pressed, released }.
  update(world, now) {
    const pressed = [];
    const released = [];
    if (!world) {
      this.lostAt ??= now;
      if (now - this.lostAt < HAND_ABSENT_MS) return { pressed, released };
      released.push(...FINGERS.filter((f) => this.isDown(f)));
      this.reset();
      return { pressed, released };
    }
    this.lostAt = null;
    fingerMeasures(world).forEach((measure, i) => {
      const finger = FINGERS[i];
      if (measure > RELEASE_ABOVE) {
        if (this.isDown(finger)) released.push(finger);
        this.state[finger] = 'up';
      } else if (measure < PRESS_BELOW && this.state[finger] === 'up') {
        this.state[finger] = 'down';
        pressed.push(finger);
      }
    });
    return { pressed, released };
  }
}
