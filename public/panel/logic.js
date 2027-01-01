// Cuentas del panel, sin pantalla. Prueba: node tests/panel.mjs

export const MIN = 3, MAX = 8;                                                 // herramientas que caben bien en la rueda

// La rueda tiene n sectores; el elegido queda en 0 grados (a la derecha) y los ángulos crecen con el reloj.
export const sectorEn = (angulo, n) => ((Math.round(-angulo * n / 360) % n) + n) % n;
export const vuelta = grados => ((grados + 180) % 360 + 360) % 360 - 180;      // de -180 a 180: el camino corto
export const hacia = (i, angulo, n) => angulo + vuelta(-i * 360 / n - angulo);

/** El recordatorio que sigue; si ya no hay futuros, el último que venció sin marcarse. */
export function siguiente(recordatorios, ahora) {
  const vivos = recordatorios.filter(r => !r.hecho).sort((a, b) => new Date(a.cuando) - new Date(b.cuando));
  const futuro = vivos.find(r => new Date(r.cuando) >= ahora);
  return futuro ?? (vivos.length ? { ...vivos.at(-1), vencido: true } : null);
}

/** El temporizador que termina primero, o nada. */
export const temporizador = (alarmas, ahora) => alarmas.filter(a => a.tipo === 'temporizador' && a.activa && new Date(a.cuando) > ahora).sort((a, b) => a.cuando.localeCompare(b.cuando))[0];

const FASES = ['Nueva', 'Creciente', 'Cuarto creciente', 'Casi llena', 'Llena', 'Menguante', 'Cuarto menguante', 'Casi nueva'];
/** shortcut: mes lunar medio, puede errar medio día; usar la efeméride de Mary si se necesita la hora exacta. */
export const faseLuna = cuando => FASES[Math.round(((cuando - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / 29.530588853 % 1 + 1) % 1 * 8) % 8];

/** Lo guardado puede venir de otra versión: se descarta lo que ya no exista y entra lo nuevo. */
export function revisarAjustes(g, fabrica, rotar, descanso) {
  g ??= {};
  const ids = fabrica.orden, orden = Array.isArray(g.orden) ? [...new Set([...g.orden.filter(i => ids.includes(i)), ...ids])] : [...ids];
  let fuera = Array.isArray(g.fuera) ? ids.filter(i => g.fuera.includes(i)) : [...fabrica.fuera];
  if (orden.length - fuera.length < MIN) fuera = [...fabrica.fuera];
  fuera = [...fuera, ...orden.filter(i => !fuera.includes(i)).slice(MAX)];
  return { orden, fuera, rotar: rotar.includes(g.rotar) ? g.rotar : fabrica.rotar, descanso: descanso.includes(g.descanso) ? g.descanso : fabrica.descanso };
}
