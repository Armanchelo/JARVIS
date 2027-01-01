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

async function posicionParaEnviar() {
  let permiso = 'prompt';
  try { permiso = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { /* navegador viejo */ }
  if (permiso === 'denied') return { sin_posicion: 'denegada' };
  if (permiso !== 'granted' && !ubicacionPermitida) return { sin_posicion: 'sin-permiso' };
  try { return { posicion: await leerPosicion(6000) }; } catch { return { sin_posicion: 'sin-senal' }; }
}

/** Lo que el modelo debe saber de sus acciones anteriores. */
const eventosDe = m => (m.acciones ?? []).slice(0, 50).map(a => a.texto + (a.boton === 'Deshacer' || a.metodo === 'DESCARGAR'
  ? (a.usada ? ' [el usuario lo deshizo]' : ' [hecho]')
  : (a.usada ? ' [el usuario lo confirmó: hecho]' : ' [sin confirmar: no se ha hecho]')));

// El servidor no guarda la plática: el nombre del adjunto viaja siempre, para que JARVIS pueda volver a leerlo.
const conAdjunto = m => m.archivo ? `${m.content}\n\n[Archivo adjunto: «${m.archivo}»]` : m.content;

const MAX_ARCHIVO = 25 * 1024 * 1024;

/** El iPhone guarda sus fotos en HEIC, que solo Safari sabe abrir: se manda en JPG. */
async function aJpeg(f) {
  const img = new Image(), url = URL.createObjectURL(f);
  try {
    img.src = url; await img.decode();
    const lienzo = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
    lienzo.getContext('2d').drawImage(img, 0, 0);
    const jpg = await new Promise(r => lienzo.toBlob(r, 'image/jpeg', .9));
    if (!jpg) throw new Error('sin memoria');
    return new File([jpg], f.name.replace(/\.\w+$/, '.jpg'));
  } finally { URL.revokeObjectURL(url); }
}

/** Clip y ficha para adjuntar un archivo, también arrastrándolo a `zona` o pegándolo en ella. Se guarda en JARVIS al elegirlo. */
export function crearAdjunto({ zona, avisar, cambio }) {
  let subida = null, archivo = null;                                           // archivo: { nombre, avance } y, ya guardado, { ruta }
  const elegir = h('input', { type: 'file', hidden: true, onchange() { subir(elegir.files[0]); elegir.value = ''; } });
  const boton = h('button', { type: 'button', class: 'clip', 'aria-label': 'Adjuntar un archivo', title: 'Adjuntar un archivo', onclick: () => elegir.click(),
    innerHTML: '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11l-8.500 8.500a5 5 0 0 1-7-7L13 4a3.400 3.400 0 0 1 4.800 4.800L9.500 17a1.700 1.700 0 0 1-2.400-2.400L14.500 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
  const nombre = h('span'), avance = h('small', { role: 'status' });
  const ficha = h('div', { class: 'ficha', hidden: true }, nombre, avance,
    h('button', { type: 'button', 'aria-label': 'Quitar el archivo de este mensaje', title: 'Quitar', onclick: () => poner(null) }, '×'));
  function pintar() {
    ficha.hidden = !archivo; nombre.textContent = archivo?.nombre ?? '';
    avance.textContent = !archivo ? '' : archivo.ruta ? 'Guardado en JARVIS' : `Subiendo ${archivo.avance} %`;
    cambio();
  }
  function poner(x) { const antes = subida; subida = null; antes?.abort(); archivo = x; pintar(); }
  async function subir(f) {
    if (!f || boton.disabled) return;
    if (/\.hei[cf]$/i.test(f.name)) {
      avisar(''); poner({ nombre: f.name, avance: 0 });                        // ya cuenta como subiendo: el mensaje no sale sin ella
      const este = archivo, jpg = await aJpeg(f).catch(() => null);
      if (archivo !== este) return;                                            // la quitó o eligió otra
      if (!jpg) { poner(null); return avisar('No se pudo convertir la foto HEIC. Mándala como JPG.'); }
      f = jpg;
    }
    if (f.size > MAX_ARCHIVO) return avisar('El archivo supera 25 MB.');
    avisar(''); poner({ nombre: f.name, avance: 0 });
    const x = subida = new XMLHttpRequest();                                   // fetch no dice cuánto lleva
    const falla = texto => { if (subida === x) { poner(null); avisar(texto); } };
    x.upload.onprogress = e => { if (subida === x && e.lengthComputable) { archivo.avance = Math.round(100 * e.loaded / e.total); pintar(); } };
    x.onload = () => {
      if (subida !== x) return;
      let r = null; try { r = JSON.parse(x.responseText); } catch { /* respuesta sin JSON */ }
      if (x.status !== 200 || !r?.archivo) return falla(typeof r?.detail === 'string' ? r.detail : `No se pudo subir (${x.status}).`);
      subida = null; poner({ nombre: r.archivo, ruta: r.archivo });
    };
    x.onerror = () => falla('Se cortó la conexión al subir el archivo.');
    x.open('PUT', `/api/archivos/${encodeURIComponent(f.name)}`); x.send(f);
  }
  const conArchivos = e => [...e.dataTransfer?.types ?? []].includes('Files');
  zona.addEventListener('dragover', e => { if (conArchivos(e)) { e.preventDefault(); zona.classList.add('soltar'); } });
  zona.addEventListener('dragleave', e => { if (!zona.contains(e.relatedTarget)) zona.classList.remove('soltar'); });
  zona.addEventListener('drop', e => { zona.classList.remove('soltar'); if (conArchivos(e)) { e.preventDefault(); subir(e.dataTransfer.files[0]); } });
  // Al copiar celdas de Excel vienen el texto y una imagen: ahí manda el texto.
  zona.addEventListener('paste', e => { const f = e.clipboardData?.files[0]; if (f && !e.clipboardData.types.includes('text/plain')) { e.preventDefault(); subir(f); } });
  return { nodos: [ficha, elegir, boton], boton, poner, ruta: () => archivo?.ruta, subiendo: () => !!archivo && !archivo.ruta, hay: () => !!archivo };
}

/** Pregunta con toda la plática y devuelve el mensaje de JARVIS, listo para agregarse a ella. */
export async function preguntar(platica, mensajes, buscar, signal) {
  const posicion = buscar ? {} : await posicionParaEnviar();
  // Con pláticas larguísimas basta el final; el servidor recorta aún más.
  const r = await api('POST', '/platica', {
    mensajes: mensajes.slice(-200).map(m => ({ role: m.role, content: conAdjunto(m), eventos: eventosDe(m), voz: m.voz })), platica, buscar, ...posicion,
  }, signal);
  return { role: 'assistant', content: r.texto, buscar, fuentes: r.fuentes, citadas: r.citadas, busquedas: r.busquedas, acciones: r.acciones, con_archivos: r.con_archivos, aviso: r.aviso };
}

/** Manda la plática a resumir. `keepalive` deja que termine aunque se cierre la página (máximo 64 KB). */
export function resumir(platica, mensajes) {
  // Lo que salió de internet no entra: una página no debe poder escribir en la memoria.
  const lista = mensajes.slice(-40).map(m => ({ role: m.role, content: m.buscar ? '(Contestó con una búsqueda en internet.)' : conAdjunto(m), eventos: eventosDe(m) }));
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
