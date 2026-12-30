// La plática del panel y de la portada. Solo vive en esta página: al cerrarla queda el resumen.

import { crearAdjunto, ejecutarAccion, fuentes, preguntar, resumir } from '../assets/chat.js';
import { h } from '../assets/common.js';
import { markdown } from '../assets/markdown.js';
import { pideBusqueda } from '../assets/search-request.js';

const ESPERA = 180e3;                                                          // con herramientas, el modelo contesta varias veces
const cortada = e => e instanceof TypeError || e.name === 'TimeoutError';

const DEL_PANEL = { escribe: 'Escribe aquí', vacia: 'Escribe para empezar. Al terminar o pasar a reposo se cierra y solo queda un resumen breve.', revisa: 'revisa', terminar: 'Terminar' };

/** pinta() rehace el centro; cambio() avisa que JARVIS pudo tocar datos; enReposo() si nadie mira; llevar() si puede cambiar de sección sin que toquen el botón. `varias`: el mensaje puede llevar varios renglones. `adjuntos`: con clip; la app de la tablet no sabe elegir archivos. */
export function crearPlatica({ pinta, cambio, enReposo, llevar = () => false, textos = DEL_PANEL, varias = false, adjuntos = false }) {
  let mensajes = [], id, resumidos = 0, esperando = '', manual = false;

  const lista = h('ul', { id: 'mensajes', 'aria-live': 'polite' });
  const inp = h(varias ? 'textarea' : 'input', { 'aria-label': 'Mensaje para JARVIS', autocomplete: 'off', maxLength: 8000, ...(varias ? { rows: 1 } : { enterKeyHint: 'send' }), oninput: () => barra(), onkeydown(e) {
    if (!varias || e.key !== 'Enter' || e.shiftKey || e.isComposing || matchMedia('(hover: none)').matches) return;   // en el teléfono, Enter baja de renglón
    e.preventDefault(); forma.requestSubmit();
  } });
  const globo = h('button', { type: 'button', class: 'globo', 'aria-label': 'Buscar en internet', onclick() { manual = !manual; barra(); inp.focus(); },
    innerHTML: '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5.5 5.5 5.5 12.5 0 18M12 3c-5.5 5.5-5.5 12.5 0 18"/></svg>' });
  const enviar = h('button', {}, varias ? h('span', {}, 'Enviar') : 'Enviar');
  const terminar = h('button', { type: 'button', id: 'terminar', class: 'marco', onclick: () => cerrar() }, textos.terminar);
  const forma = h('form', { onsubmit: pregunta }, globo, inp, enviar);
  const adjunto = adjuntos ? crearAdjunto({ zona: forma, avisar: t => avisar(t), cambio: () => barra() }) : null;
  if (adjunto) { forma.prepend(adjunto.nodos[0]); globo.after(...adjunto.nodos.slice(1)); }
  const falla = h('p', { class: 'falla', role: 'status', hidden: true });                       // aquí y no en el panel: si se cambia de herramienta, al volver sigue
  const avisar = texto => { falla.textContent = texto; falla.hidden = !texto; };
  const nodos = [terminar, lista, falla, forma];

  const buscar = () => !adjunto?.hay() && (manual || pideBusqueda(inp.value));  // archivos e internet nunca van juntos
  function barra() {
    globo.setAttribute('aria-pressed', String(buscar()));
    inp.placeholder = adjunto?.hay() ? textos.archivo : buscar() ? '¿Qué busco?' : textos.escribe;
    enviar.disabled = !!esperando || !!adjunto?.subiendo(); globo.disabled = !!esperando || !!adjunto?.hay(); inp.readOnly = !!esperando;
    if (adjunto) adjunto.boton.disabled = !!esperando;
  }
  function pintar() {
    lista.replaceChildren(...mensajes.map(m => m.role === 'user' ? h('li', { class: 'mio' }, m.content, m.archivo && h('small', { class: 'adjunto' }, m.archivo))
      : h('li', { class: 'suyo' }, markdown(m.content, !m.con_archivos), fuentes(m), acciones(m))));
    if (!mensajes.length) lista.append(h('li', { class: 'nota' }, textos.vacia));
    if (esperando) lista.append(h('li', { class: 'nota' }, esperando));
    terminar.hidden = !mensajes.length || !!esperando;
    barra(); alUltimo(); pinta();
  }
  const alUltimo = () => { const m = [...lista.querySelectorAll('.mio')].at(-1); lista.scrollTop = m ? m.offsetTop : 0; };  // una respuesta larga se lee desde su inicio

  const acciones = m => m.acciones?.length ? h('ul', { class: 'acciones' }, m.acciones.map(a => h('li', {}, h('span', {}, a.texto),
    a.usada ? h('strong', {}, a.listo) : h('button', { type: 'button', class: a.boton === 'Deshacer' ? 'marco' : 'confirmar', onclick: e => usar(a, e.currentTarget) }, a.boton)))) : null;
  async function usar(a, boton) {
    boton.disabled = true; avisar('');
    try {
      await ejecutarAccion(a);
      a.usada = true; boton.replaceWith(h('strong', {}, a.listo));
      if (a.metodo === 'UBICACION') { inp.value ||= mensajes.findLast(m => m.role === 'user')?.content ?? ''; barra(); }  // para enviarla de nuevo, ya con la ubicación
    } catch (e) {
      boton.disabled = false;
      avisar(cortada(e) ? 'JARVIS no respondió. Puede que sí se haya hecho.' : `No se pudo ${a.boton.toLowerCase()}. ${e.message}`);
    }
    cambio();
  }

  async function pregunta(e) {
    e.preventDefault();
    const texto = inp.value.trim(), conBusqueda = buscar(), eraManual = manual, archivo = adjunto?.ruta();
    if (!texto || esperando || adjunto?.subiendo()) return;
    if (!mensajes.length) id = Date.now();
    mensajes.push({ role: 'user', content: texto, archivo });
    adjunto?.poner(null); inp.value = ''; manual = false; esperando = conBusqueda ? 'Buscando en internet…' : 'Pensando…';
    if (matchMedia('(hover: none)').matches) inp.blur();                       // baja el teclado para leer la respuesta
    avisar(''); pintar();
    try {
      const r = await preguntar(id, mensajes, conBusqueda, AbortSignal.timeout(ESPERA));
      mensajes.push(r);
      if (r.acciones.length) cambio();
    } catch (err) {                                                            // sin respuesta no cuenta: el texto vuelve para reintentar
      mensajes.pop(); inp.value = texto; manual = eraManual; if (archivo) adjunto.poner({ nombre: archivo, ruta: archivo });
      if (cortada(err)) cambio();
      avisar(cortada(err) ? `Se cortó la conexión. Puede que sí se haya hecho: ${textos.revisa} antes de reenviar.` : `No hubo respuesta. ${err.message}`);
    }
    esperando = '';
    const ida = mensajes.at(-1)?.acciones?.find(a => a.metodo === 'IR' && !a.usada);
    if (ida && llevar()) { ida.usada = true; ejecutarAccion(ida); }
    if (enReposo()) cerrar(); else pintar();
  }

  function guardar() {
    if (mensajes.length < 4 || mensajes.length <= resumidos) return;           // un solo turno no da para resumen
    resumidos = mensajes.length;
    resumir(id, mensajes).catch(() => { resumidos = 0; });
  }
  function cerrar() {
    if (esperando) return;                                                     // al llegar la respuesta se vuelve a revisar
    guardar();
    mensajes = []; resumidos = 0; inp.value = ''; manual = false; adjunto?.poner(null); avisar(''); pintar();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) guardar(); });

  return {
    nodos, pintar, cerrar, alUltimo, inp, hay: () => mensajes.length > 0,
    esperando: () => !!esperando,
    enUso: () => !!(esperando || mensajes.length || inp.value || document.activeElement === inp),
    centro: () => esperando ? ['···', 'pensando'] : mensajes.length ? [mensajes.length, mensajes.length === 1 ? 'mensaje' : 'mensajes'] : ['Hola', 'toca para escribirme'],
  };
}
