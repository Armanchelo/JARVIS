// La plática que comparten la portada y el panel: preguntar, resumir, fuentes, ubicación y acciones.

import { api, h } from './common.js';

/** Al pie de una respuesta con búsqueda: de dónde salió, o que no hay fuentes. */
export function fuentes(m) {
  if (!m.buscar) return null;
  if (!m.fuentes.length) return h('p', { class: 'pl-fuentes' }, m.busquedas ? 'Buscó en internet, pero no dio ninguna fuente.' : 'No llegó a buscar en internet.');
  return h('div', { class: 'pl-fuentes' }, m.citadas ? 'Fuentes citadas' : 'Páginas consultadas (no indicó cuáles usó)', h('ol', {}, m.fuentes.map(f =>
    h('li', {}, h('a', { href: f.url, target: '_blank', rel: 'noopener' }, f.titulo), ` ${new URL(f.url).hostname.replace(/^www\./, '')}`))));
}

// Ubicación: se lee al enviar, solo si el navegador ya tiene el permiso. Nunca se pide sola:
// si JARVIS la necesita, aparece un botón.
let ubicacionPermitida = false; // Safari puede seguir diciendo "prompt" después de aceptar
const leerPosicion = espera => new Promise((ok, mal) => {
  if (!navigator.geolocation) return mal(new Error('Este navegador no da la ubicación (hace falta HTTPS).'));
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => { ubicacionPermitida = true; ok({ lat: c.latitude, lon: c.longitude, precision_m: c.accuracy }); },
    e => mal(new Error(e.code === 1 ? 'El navegador no dio permiso. Revise los ajustes del sitio.' : 'No hubo señal de ubicación. Intente de nuevo.')),
    { enableHighAccuracy: true, timeout: espera, maximumAge: 60000 });
});

export async function posicionParaEnviar() {
  let permiso = 'prompt';
  try { permiso = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { /* navegador viejo */ }
  if (permiso === 'denied') return { sin_posicion: 'denegada' };
  if (permiso !== 'granted' && !ubicacionPermitida) return { sin_posicion: 'sin-permiso' };
  try { return { posicion: await leerPosicion(6000) }; } catch { return { sin_posicion: 'sin-senal' }; }
}

/** Lo que el modelo debe saber de sus acciones anteriores. */
const eventosDe = m => (m.acciones ?? []).slice(0, 50).map(a => a.texto + (a.boton === 'Deshacer'
  ? (a.usada ? ' [el usuario lo deshizo]' : ' [hecho]')
  : (a.usada ? ' [el usuario lo confirmó: hecho]' : ' [sin confirmar: no se ha hecho]')));

/** Pregunta con toda la plática y devuelve el mensaje de JARVIS, listo para agregarse a ella. */
export async function preguntar(platica, mensajes, buscar, signal) {
  const posicion = buscar ? {} : await posicionParaEnviar();
  // Con pláticas larguísimas basta el final; el servidor recorta aún más.
  const r = await api('POST', '/platica', {
    mensajes: mensajes.slice(-200).map(m => ({ role: m.role, content: m.content, eventos: eventosDe(m) })), platica, buscar, ...posicion,
  }, signal);
  return { role: 'assistant', content: r.texto, buscar, fuentes: r.fuentes, citadas: r.citadas, busquedas: r.busquedas, acciones: r.acciones };
}

/** Manda la plática a resumir. `keepalive` deja que termine aunque se cierre la página (máximo 64 KB). */
export function resumir(platica, mensajes) {
  // Lo que salió de internet no entra: una página no debe poder escribir en la memoria.
  const lista = mensajes.slice(-40).map(m => ({ role: m.role, content: m.buscar ? '(Contestó con una búsqueda en internet.)' : m.content, eventos: eventosDe(m) }));
  const cuerpo = () => JSON.stringify({ platica, mensajes: lista });
  while (lista.length > 1 && new Blob([cuerpo()]).size > 60000) lista.shift();
  return fetch('/api/platica/resumen', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: cuerpo() });
}

/** Lo que hace el botón de una acción. Antes de deshacer o borrar comprueba que nadie la haya cambiado. */
export async function ejecutarAccion(a) {
  if (a.metodo === 'UBICACION') return leerPosicion(20000);
  if (a.metodo === 'IR') { location.href = a.ruta; return; }
  if (a.revisar) {
    const x = (await api('GET', a.revisar.ruta)).find(e => e.id === a.revisar.id);
    if (!x || Object.entries(a.revisar.valor).some(([k, v]) => x[k] !== v)) {
      throw new Error('Ese elemento cambió o ya no existe; no toqué nada.');
    }
  }
  return api(a.metodo, a.ruta, a.cuerpo);
}
