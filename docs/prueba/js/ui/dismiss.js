// Cerrar tocando fuera.

// Cuadros: tanto el toque como el levantar el dedo tienen que ser fuera. Así no se cierran al
// arrastrar desde dentro ni al elegir en una lista desplegable.
export function closeOnOutsideTap(dialog) {
  const outside = (e) => {
    if (e.target !== dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let started = false;
  dialog.addEventListener('pointerdown', (e) => { started = outside(e); });
  dialog.addEventListener('click', (e) => {
    if (started && outside(e)) dialog.close();
    started = false;
  });
}

// Pestañas: se cierran al tocar la imagen o la cabecera. Los botones y los acordes hacen lo suyo.
export function closeMarginOnOutsideTap(margin, zones) {
  for (const zone of zones) {
    zone.addEventListener('click', (e) => {
      if (margin.current && !e.target.closest('button, [data-item]')) margin.open(null);
    });
  }
}
